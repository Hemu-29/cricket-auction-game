import { isOnLadder, nextPrice } from './money';
import { applyRetentions } from './retentions';
import type {
  ActionResult, AuctionEvent, AuctionEventType, BidResult, Franchise, FranchiseSetup,
  LiveLot, LotOutcome, Phase, Player, RejectReason, RetentionInput, RtmState, Ruleset,
} from './types';

export interface AuctionInit {
  ruleset: Ruleset;
  franchises: FranchiseSetup[];
  /** lots in auction order */
  players: Player[];
  seed: number;
  /** optional pre-auction retentions */
  retentions?: RetentionInput[];
}

export interface BidCommand {
  franchiseId: string;
  amount: number;
  /** same key => processed once */
  commandId: string;
  now: number;
  /** optional optimistic-concurrency check against the current lot version */
  expectedSequence?: number;
}

export interface RtmDecisionCommand {
  franchiseId: string;
  exercise: boolean;
  commandId: string;
  now: number;
}

export interface RtmRaiseCommand {
  franchiseId: string;
  /** null = decline to raise, keep provisional bid */
  raiseTo: number | null;
  commandId: string;
  now: number;
}

export interface RtmMatchCommand {
  franchiseId: string;
  match: boolean;
  commandId: string;
  now: number;
}

export interface RecallCommand {
  franchiseId: string;
  playerId: string;
  commandId: string;
  now: number;
}

export interface AuctionSnapshot {
  ruleset: Ruleset;
  seed: number;
  franchises: Franchise[];
  phase: Phase;
  index: number;
  order: string[];
  live: LiveLot | null;
  rtm: RtmState | null;
  nextLotAt: number;
  pausedFromPhase: Phase | null;
  pausedAt: number | null;
  sequence: number;
  results: LotOutcome[];
  unsoldIds: string[];
  recalledIds: string[];
  withdrawnIds: string[];
  acceleratedStarted: boolean;
  players: Player[];
}

/**
 * Authoritative auction state machine. Pure logic, no I/O, no wall-clock reads:
 * the caller supplies `now`. A server (or the local solo host) wraps this.
 * Human and AI bids go through the exact same `bid()` method.
 */
export class Auction {
  readonly ruleset: Ruleset;
  readonly seed: number;
  readonly players: ReadonlyMap<string, Player>;
  order: string[];
  franchises: Franchise[];
  phase: Phase = 'LOBBY';
  index = -1;
  live: LiveLot | null = null;
  rtm: RtmState | null = null;
  nextLotAt = 0;
  pausedFromPhase: Phase | null = null;
  pausedAt: number | null = null;
  sequence = 0;
  events: AuctionEvent[] = [];
  results: LotOutcome[] = [];
  unsoldIds: string[] = [];
  recalledIds: string[] = [];
  withdrawnIds: Set<string> = new Set();
  acceleratedStarted = false;
  private recallCountsByFranchise = new Map<string, number>();
  private processedBids = new Map<string, BidResult>();
  private processedActions = new Map<string, ActionResult>();

  constructor(init: AuctionInit) {
    this.ruleset = init.ruleset;
    this.seed = init.seed;
    this.players = new Map(init.players.map((p) => [p.id, p]));
    const applied = applyRetentions(init.ruleset, init.franchises, init.retentions ?? [], this.players);
    if (applied.errors.length > 0) {
      throw new Error(`Invalid retentions: ${applied.errors.map((e) => `${e.franchiseId}/${e.playerId}: ${e.message}`).join('; ')}`);
    }
    this.franchises = applied.franchises;
    for (const p of init.players) {
      if (p.withdrawn) this.withdrawnIds.add(p.id);
    }
    this.order = init.players
      .filter((p) => !applied.retainedPlayerIds.has(p.id) && !p.withdrawn)
      .map((p) => p.id);
  }

  franchise(id: string): Franchise | undefined { return this.franchises.find((f) => f.id === id); }
  player(id: string): Player { const p = this.players.get(id); if (!p) throw new Error(`unknown player ${id}`); return p; }

  private emit(type: AuctionEventType, at: number, payload: Record<string, unknown>): AuctionEvent {
    const e: AuctionEvent = { sequence: ++this.sequence, type, at, payload };
    this.events.push(e);
    return e;
  }

  start(now: number): void {
    if (this.phase !== 'LOBBY') return;
    this.emit('AUCTION_STARTED', now, { ruleset: this.ruleset.id, rulesetVersion: this.ruleset.version, seed: this.seed });
    this.openNext(now);
  }

  /** Smallest legal bid for the live lot. */
  minimumBid(): number | null {
    if (!this.live) return null;
    return this.live.bid === null ? this.live.basePrice : nextPrice(this.live.bid, this.ruleset.increments);
  }

  /** Why this franchise could not bid at `amount` right now, or null if it could. */
  checkBid(franchiseId: string, amount: number, now: number): RejectReason | null {
    if (this.phase === 'PAUSED') return 'PAUSED';
    const live = this.live;
    if (this.phase !== 'LIVE' || !live) return 'NOT_LIVE';
    if (this.withdrawnIds.has(live.playerId)) return 'WITHDRAWN';
    if (now >= live.deadline) return 'DEADLINE_PASSED';
    const f = this.franchise(franchiseId);
    if (!f) return 'UNKNOWN_FRANCHISE';
    if (live.passedIds?.includes(franchiseId)) return 'PASSED';
    if (live.leader === franchiseId) return 'ALREADY_LEADING';
    const min = this.minimumBid()!;
    if (!Number.isSafeInteger(amount) || amount < min) return 'BELOW_MINIMUM';
    if (!isOnLadder(amount, live.basePrice, this.ruleset.increments)) return 'INVALID_INCREMENT';
    if (amount > f.purse) return 'INSUFFICIENT_PURSE';
    if (f.squad.length >= this.ruleset.squadMax) return 'SQUAD_FULL';
    if (this.player(live.playerId).overseas && f.overseasCount >= this.ruleset.overseasMax) return 'OVERSEAS_FULL';
    return null;
  }

  bid(cmd: BidCommand): BidResult {
    const seen = this.processedBids.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    let result: BidResult;
    if (cmd.expectedSequence !== undefined && cmd.expectedSequence !== this.sequence) {
      result = { ok: false, reason: 'STALE_VERSION' };
    } else {
      const reason = this.checkBid(cmd.franchiseId, cmd.amount, cmd.now);
      if (reason) {
        result = { ok: false, reason };
      } else {
        const live = this.live!;
        live.bid = cmd.amount;
        live.leader = cmd.franchiseId;
        const allowExtend = this.ruleset.antiSniping !== false;
        const target = cmd.now + this.ruleset.timer.resetMs;
        const extended = allowExtend && target > live.deadline;
        if (extended) live.deadline = target;
        const ev = this.emit('BID_ACCEPTED', cmd.now, {
          playerId: live.playerId, franchiseId: cmd.franchiseId, amount: cmd.amount, deadline: live.deadline,
        });
        if (extended) this.emit('TIMER_EXTENDED', cmd.now, { deadline: live.deadline });
        result = { ok: true, sequence: ev.sequence, amount: cmd.amount, deadline: live.deadline };
      }
    }
    this.processedBids.set(cmd.commandId, result);
    if (!result.ok) this.emit('BID_REJECTED', cmd.now, { franchiseId: cmd.franchiseId, amount: cmd.amount, reason: result.reason });
    return result;
  }

  /** Mark a franchise as passed for the current live lot (they cannot bid again on this player). */
  passLot(cmd: { franchiseId: string; commandId: string; now: number }): ActionResult {
    const seen = this.processedActions.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    const res = this.execPassLot(cmd);
    this.processedActions.set(cmd.commandId, res);
    return res;
  }

  private execPassLot(cmd: { franchiseId: string; commandId: string; now: number }): ActionResult {
    if (this.phase === 'PAUSED') return { ok: false, reason: 'PAUSED' };
    const live = this.live;
    if (this.phase !== 'LIVE' || !live) return { ok: false, reason: 'NOT_LIVE' };
    if (cmd.now >= live.deadline) return { ok: false, reason: 'DEADLINE_PASSED' };
    if (!this.franchise(cmd.franchiseId)) return { ok: false, reason: 'UNKNOWN_FRANCHISE' };
    if (live.leader === cmd.franchiseId) return { ok: false, reason: 'ALREADY_LEADING' };

    const passed = live.passedIds ?? [];
    if (!passed.includes(cmd.franchiseId)) {
      live.passedIds = [...passed, cmd.franchiseId];
    }
    const ev = this.emit('LOT_PASSED', cmd.now, { playerId: live.playerId, franchiseId: cmd.franchiseId });
    return { ok: true, sequence: ev.sequence };
  }

  /** Pause the auction safely, preserving remaining timer durations. */
  pause(now: number): boolean {
    if (this.phase === 'LOBBY' || this.phase === 'COMPLETE' || this.phase === 'PAUSED') return false;
    this.pausedFromPhase = this.phase;
    this.pausedAt = now;
    this.phase = 'PAUSED';
    this.emit('AUCTION_PAUSED', now, { fromPhase: this.pausedFromPhase });
    return true;
  }

  /** Resume from PAUSED, extending active deadlines by the paused interval. */
  resume(now: number): boolean {
    if (this.phase !== 'PAUSED' || !this.pausedFromPhase || this.pausedAt === null) return false;
    const delta = Math.max(0, now - this.pausedAt);
    if (this.pausedFromPhase === 'LIVE' && this.live) this.live.deadline += delta;
    else if (this.pausedFromPhase === 'RTM' && this.rtm) this.rtm.deadline += delta;
    else if (this.pausedFromPhase === 'BETWEEN') this.nextLotAt += delta;
    const resumedTo = this.pausedFromPhase;
    this.phase = resumedTo;
    this.pausedFromPhase = null;
    this.pausedAt = null;
    this.emit('AUCTION_RESUMED', now, { phase: resumedTo, deltaMs: delta });
    return true;
  }

  /** Withdraw a queued or live player cleanly. Terminal for this auction. */
  withdrawPlayer(playerId: string, now: number, reason = 'UNAVAILABLE'): boolean {
    if (!this.players.has(playerId) || this.withdrawnIds.has(playerId)) return false;
    if (this.results.some((r) => r.playerId === playerId && r.outcome === 'SOLD')) return false;

    this.withdrawnIds.add(playerId);
    this.unsoldIds = this.unsoldIds.filter((id) => id !== playerId);
    this.recalledIds = this.recalledIds.filter((id) => id !== playerId);
    this.results.push({ playerId, outcome: 'WITHDRAWN' });
    this.emit('PLAYER_WITHDRAWN', now, { playerId, reason });

    if (this.live?.playerId === playerId && (this.phase === 'LIVE' || (this.phase === 'PAUSED' && this.pausedFromPhase === 'LIVE'))) {
      this.live = null;
      if (this.phase === 'PAUSED') {
        this.pausedFromPhase = 'BETWEEN';
      } else {
        this.phase = 'BETWEEN';
      }
      this.nextLotAt = now + this.ruleset.timer.betweenMs;
    } else if (this.rtm?.playerId === playerId) {
      this.rtm = null;
      this.phase = 'BETWEEN';
      this.nextLotAt = now + this.ruleset.timer.betweenMs;
    }
    return true;
  }

  /** Former franchise decides whether to exercise RTM (stage: DECISION). */
  rtmDecision(cmd: RtmDecisionCommand): ActionResult {
    const seen = this.processedActions.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    const res = this.execRtmDecision(cmd);
    this.processedActions.set(cmd.commandId, res);
    return res;
  }

  private execRtmDecision(cmd: RtmDecisionCommand): ActionResult {
    if (this.phase === 'PAUSED') return { ok: false, reason: 'PAUSED' };
    if (this.phase !== 'RTM' || !this.rtm || this.rtm.stage !== 'DECISION') return { ok: false, reason: 'NOT_RTM_PHASE' };
    if (cmd.now >= this.rtm.deadline) return { ok: false, reason: 'DEADLINE_PASSED' };
    if (cmd.franchiseId !== this.rtm.formerFranchiseId) return { ok: false, reason: 'NOT_AUTHORIZED' };

    const rtm = this.rtm;
    const rtmRules = this.ruleset.rtm!;

    if (!cmd.exercise) {
      const ev = this.emit('RTM_PASSED', cmd.now, { playerId: rtm.playerId, formerFranchiseId: rtm.formerFranchiseId });
      this.finalizeSale(rtm.playerId, rtm.provisionalWinnerId, rtm.provisionalBid, 'AUCTION', cmd.now);
      return { ok: true, sequence: ev.sequence };
    }

    const former = this.franchise(rtm.formerFranchiseId)!;
    const player = this.player(rtm.playerId);
    if (
      former.rtmRemaining <= 0
      || former.purse < rtm.provisionalBid
      || former.squad.length >= this.ruleset.squadMax
      || (player.overseas && former.overseasCount >= this.ruleset.overseasMax)
    ) {
      return { ok: false, reason: 'NOT_ELIGIBLE_RTM' };
    }

    if (rtmRules.mode === 'DIRECT_MATCH') {
      former.rtmRemaining -= 1;
      const ev = this.emit('RTM_MATCHED', cmd.now, {
        playerId: rtm.playerId,
        franchiseId: former.id,
        price: rtm.provisionalBid,
        rtmRemaining: former.rtmRemaining,
      });
      this.finalizeSale(rtm.playerId, former.id, rtm.provisionalBid, 'RTM', cmd.now);
      return { ok: true, sequence: ev.sequence };
    }

    // 2025 RAISE_AND_MATCH procedure
    const ev = this.emit('RTM_EXERCISED', cmd.now, {
      playerId: rtm.playerId,
      formerFranchiseId: rtm.formerFranchiseId,
      provisionalWinnerId: rtm.provisionalWinnerId,
      provisionalBid: rtm.provisionalBid,
    });
    rtm.stage = 'RAISE';
    rtm.deadline = cmd.now + rtmRules.raiseMs;
    return { ok: true, sequence: ev.sequence };
  }

  /** Original bidding franchise gets one opportunity to raise (or keep) the bid (stage: RAISE). */
  rtmRaise(cmd: RtmRaiseCommand): ActionResult {
    const seen = this.processedActions.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    const res = this.execRtmRaise(cmd);
    this.processedActions.set(cmd.commandId, res);
    return res;
  }

  private execRtmRaise(cmd: RtmRaiseCommand): ActionResult {
    if (this.phase === 'PAUSED') return { ok: false, reason: 'PAUSED' };
    if (this.phase !== 'RTM' || !this.rtm || this.rtm.stage !== 'RAISE') return { ok: false, reason: 'NOT_RTM_PHASE' };
    if (cmd.now >= this.rtm.deadline) return { ok: false, reason: 'DEADLINE_PASSED' };
    if (cmd.franchiseId !== this.rtm.provisionalWinnerId) return { ok: false, reason: 'NOT_AUTHORIZED' };

    const rtm = this.rtm;
    const winner = this.franchise(rtm.provisionalWinnerId)!;
    const rtmRules = this.ruleset.rtm!;

    let finalRaise = rtm.provisionalBid;
    if (cmd.raiseTo !== null) {
      if (!Number.isSafeInteger(cmd.raiseTo) || cmd.raiseTo <= rtm.provisionalBid) {
        return { ok: false, reason: 'INVALID_RAISE' };
      }
      if (cmd.raiseTo > winner.purse) return { ok: false, reason: 'INSUFFICIENT_PURSE' };
      finalRaise = cmd.raiseTo;
    }

    rtm.raisedBid = finalRaise;
    rtm.stage = 'MATCH';
    rtm.deadline = cmd.now + rtmRules.matchMs;
    const ev = this.emit('RTM_RAISED', cmd.now, {
      playerId: rtm.playerId,
      provisionalWinnerId: rtm.provisionalWinnerId,
      raisedBid: finalRaise,
      deadline: rtm.deadline,
    });
    return { ok: true, sequence: ev.sequence };
  }

  /** Former franchise decides whether to match the raised bid (stage: MATCH). */
  rtmMatch(cmd: RtmMatchCommand): ActionResult {
    const seen = this.processedActions.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    const res = this.execRtmMatch(cmd);
    this.processedActions.set(cmd.commandId, res);
    return res;
  }

  private execRtmMatch(cmd: RtmMatchCommand): ActionResult {
    if (this.phase === 'PAUSED') return { ok: false, reason: 'PAUSED' };
    if (this.phase !== 'RTM' || !this.rtm || this.rtm.stage !== 'MATCH') return { ok: false, reason: 'NOT_RTM_PHASE' };
    if (cmd.now >= this.rtm.deadline) return { ok: false, reason: 'DEADLINE_PASSED' };
    if (cmd.franchiseId !== this.rtm.formerFranchiseId) return { ok: false, reason: 'NOT_AUTHORIZED' };

    const rtm = this.rtm;
    const finalBid = rtm.raisedBid ?? rtm.provisionalBid;
    const former = this.franchise(rtm.formerFranchiseId)!;

    if (cmd.match) {
      if (former.purse < finalBid) return { ok: false, reason: 'INSUFFICIENT_PURSE' };
      former.rtmRemaining -= 1;
      const ev = this.emit('RTM_MATCHED', cmd.now, {
        playerId: rtm.playerId,
        franchiseId: former.id,
        price: finalBid,
        rtmRemaining: former.rtmRemaining,
      });
      this.finalizeSale(rtm.playerId, former.id, finalBid, 'RTM', cmd.now);
      return { ok: true, sequence: ev.sequence };
    }

    const ev = this.emit('RTM_DECLINED', cmd.now, {
      playerId: rtm.playerId,
      formerFranchiseId: former.id,
      winnerId: rtm.provisionalWinnerId,
      price: finalBid,
    });
    this.finalizeSale(rtm.playerId, rtm.provisionalWinnerId, finalBid, 'AUCTION', cmd.now);
    return { ok: true, sequence: ev.sequence };
  }

  /** Request recall of an unsold player into the accelerated round. */
  recallPlayer(cmd: RecallCommand): ActionResult {
    const seen = this.processedActions.get(cmd.commandId);
    if (seen) return seen.ok ? { ...seen, duplicate: true } : seen;

    const res = this.execRecall(cmd);
    this.processedActions.set(cmd.commandId, res);
    return res;
  }

  private execRecall(cmd: RecallCommand): ActionResult {
    if (!this.ruleset.accelerated?.enabled) return { ok: false, reason: 'INVALID_RECALL' };
    if (this.phase !== 'ACCELERATED_PREP' && this.phase !== 'LIVE' && this.phase !== 'BETWEEN') {
      return { ok: false, reason: 'INVALID_RECALL' };
    }
    if (!this.franchise(cmd.franchiseId)) return { ok: false, reason: 'UNKNOWN_FRANCHISE' };
    if (this.withdrawnIds.has(cmd.playerId)) return { ok: false, reason: 'WITHDRAWN' };
    if (this.live?.playerId === cmd.playerId) return { ok: false, reason: 'CANNOT_RECALL_DUP' };
    if (this.results.some((r) => r.playerId === cmd.playerId && r.outcome === 'SOLD')) {
      return { ok: false, reason: 'CANNOT_RECALL_DUP' };
    }
    if (!this.unsoldIds.includes(cmd.playerId) || this.recalledIds.includes(cmd.playerId)) {
      return { ok: false, reason: 'CANNOT_RECALL_DUP' };
    }

    const maxRecalls = this.ruleset.accelerated.maxRecallsPerFranchise;
    const currentCount = this.recallCountsByFranchise.get(cmd.franchiseId) ?? 0;
    if (maxRecalls !== undefined && currentCount >= maxRecalls) {
      return { ok: false, reason: 'INVALID_RECALL' };
    }

    this.recallCountsByFranchise.set(cmd.franchiseId, currentCount + 1);
    this.recalledIds.push(cmd.playerId);
    const ev = this.emit('PLAYER_RECALLED', cmd.now, { playerId: cmd.playerId, franchiseId: cmd.franchiseId });
    return { ok: true, sequence: ev.sequence };
  }

  /** Begin the accelerated round with recalled players (or complete if none recalled). */
  startAccelerated(now: number, includeAllRemainingUnsold = false): void {
    if (this.phase !== 'ACCELERATED_PREP') return;
    this.acceleratedStarted = true;
    const queue = includeAllRemainingUnsold
      ? [...new Set([...this.recalledIds, ...this.unsoldIds])]
      : [...this.recalledIds];

    if (queue.length === 0) {
      this.phase = 'COMPLETE';
      this.live = null;
      this.emit('AUCTION_COMPLETED', now, { sold: this.results.filter((r) => r.outcome === 'SOLD').length });
      return;
    }

    // Remove recalled players' prior UNSOLD entries from final results when they re-enter?
    // Keep historical events immutable, and update results when recalled lot finishes.
    this.unsoldIds = this.unsoldIds.filter((id) => !queue.includes(id));
    this.order.push(...queue);
    this.emit('ACCELERATED_STARTED', now, { count: queue.length, playerIds: queue });
    this.openNext(now);
  }

  /** Drive the automatic auctioneer. Call frequently with the current server time. */
  tick(now: number): void {
    if (this.phase === 'PAUSED' || this.phase === 'LOBBY' || this.phase === 'COMPLETE' || this.phase === 'ACCELERATED_PREP') return;
    if (this.phase === 'LIVE' && this.live && now >= this.live.deadline) {
      this.closeLot(now);
    } else if (this.phase === 'RTM' && this.rtm && now >= this.rtm.deadline) {
      this.timeoutRtm(now);
    } else if (this.phase === 'BETWEEN' && now >= this.nextLotAt) {
      this.openNext(now);
    }
  }

  private timeoutRtm(now: number): void {
    const rtm = this.rtm!;
    if (rtm.stage === 'DECISION') {
      this.emit('RTM_PASSED', now, { playerId: rtm.playerId, formerFranchiseId: rtm.formerFranchiseId, timeout: true });
      this.finalizeSale(rtm.playerId, rtm.provisionalWinnerId, rtm.provisionalBid, 'AUCTION', now);
    } else if (rtm.stage === 'RAISE') {
      rtm.raisedBid = rtm.provisionalBid;
      rtm.stage = 'MATCH';
      rtm.deadline = now + this.ruleset.rtm!.matchMs;
      this.emit('RTM_RAISED', now, {
        playerId: rtm.playerId,
        provisionalWinnerId: rtm.provisionalWinnerId,
        raisedBid: rtm.provisionalBid,
        deadline: rtm.deadline,
        timeout: true,
      });
    } else if (rtm.stage === 'MATCH') {
      const finalBid = rtm.raisedBid ?? rtm.provisionalBid;
      this.emit('RTM_DECLINED', now, {
        playerId: rtm.playerId,
        formerFranchiseId: rtm.formerFranchiseId,
        winnerId: rtm.provisionalWinnerId,
        price: finalBid,
        timeout: true,
      });
      this.finalizeSale(rtm.playerId, rtm.provisionalWinnerId, finalBid, 'AUCTION', now);
    }
  }

  private openNext(now: number): void {
    while (true) {
      this.index += 1;
      const id = this.order[this.index];
      if (!id) {
        if (this.ruleset.accelerated?.enabled && !this.acceleratedStarted && this.unsoldIds.length > 0) {
          this.index -= 1;
          this.phase = 'ACCELERATED_PREP';
          this.live = null;
          this.emit('ACCELERATED_PREP_OPENED', now, { unsoldCount: this.unsoldIds.length, unsoldIds: [...this.unsoldIds] });
          return;
        }
        this.phase = 'COMPLETE';
        this.live = null;
        this.emit('AUCTION_COMPLETED', now, { sold: this.results.filter((r) => r.outcome === 'SOLD').length });
        return;
      }
      if (this.withdrawnIds.has(id)) continue;
      const p = this.player(id);
      this.phase = 'LIVE';
      this.live = { playerId: id, basePrice: p.basePrice, bid: null, leader: null, deadline: now + this.ruleset.timer.openMs, passedIds: [] };
      this.emit('LOT_OPENED', now, {
        playerId: id,
        basePrice: p.basePrice,
        deadline: this.live.deadline,
        lot: this.index + 1,
        of: this.order.length,
        set: p.set ?? null,
        accelerated: this.acceleratedStarted,
      });
      return;
    }
  }

  private canUseRtm(player: Player, provisionalWinnerId: string, price: number): Franchise | null {
    const rtm = this.ruleset.rtm;
    if (!rtm?.enabled || !player.formerFranchiseId) return null;
    if (player.formerFranchiseId === provisionalWinnerId) return null;
    const former = this.franchise(player.formerFranchiseId);
    if (!former) return null;
    if (former.rtmRemaining <= 0) return null;
    if (former.purse < price) return null;
    if (former.squad.length >= this.ruleset.squadMax) return null;
    if (player.overseas && former.overseasCount >= this.ruleset.overseasMax) return null;
    return former;
  }

  private closeLot(now: number): void {
    const live = this.live!;
    if (live.leader !== null && live.bid !== null) {
      const p = this.player(live.playerId);
      const rtmFranchise = this.canUseRtm(p, live.leader, live.bid);
      if (rtmFranchise) {
        this.live = null;
        this.phase = 'RTM';
        const deadline = now + this.ruleset.rtm!.decisionMs;
        this.rtm = {
          stage: 'DECISION',
          playerId: p.id,
          formerFranchiseId: rtmFranchise.id,
          provisionalWinnerId: live.leader,
          provisionalBid: live.bid,
          raisedBid: null,
          deadline,
        };
        this.emit('RTM_OPENED', now, {
          playerId: p.id,
          formerFranchiseId: rtmFranchise.id,
          provisionalWinnerId: live.leader,
          provisionalBid: live.bid,
          mode: this.ruleset.rtm!.mode,
          deadline,
        });
        return;
      }
      this.finalizeSale(p.id, live.leader, live.bid, 'AUCTION', now);
    } else {
      // Remove any previous UNSOLD result if re-entering in accelerated round, then record fresh result
      this.results = this.results.filter((r) => r.playerId !== live.playerId);
      this.results.push({ playerId: live.playerId, outcome: 'UNSOLD' });
      if (!this.acceleratedStarted && !this.unsoldIds.includes(live.playerId)) {
        this.unsoldIds.push(live.playerId);
      }
      this.emit('PLAYER_UNSOLD', now, { playerId: live.playerId });
      this.live = null;
      this.phase = 'BETWEEN';
      this.nextLotAt = now + this.ruleset.timer.betweenMs;
    }
  }

  private finalizeSale(
    playerId: string,
    franchiseId: string,
    price: number,
    acquisitionType: 'AUCTION' | 'RTM',
    now: number,
  ): void {
    const f = this.franchise(franchiseId)!;
    const p = this.player(playerId);
    const feeCap = this.ruleset.specialFeeCap;
    const capped = Boolean(feeCap && p.overseas && price > feeCap);
    const contractedFee = capped ? feeCap! : price;
    const welfareExcess = capped ? price - feeCap! : 0;

    f.purse -= price;
    f.welfareExcessTotal += welfareExcess;
    f.squad.push({
      playerId: p.id,
      price,
      contractedFee,
      welfareExcess,
      acquisitionType,
    });
    if (p.overseas) f.overseasCount += 1;

    this.results = this.results.filter((r) => r.playerId !== p.id);
    this.unsoldIds = this.unsoldIds.filter((id) => id !== p.id);
    this.results.push({
      playerId: p.id,
      outcome: 'SOLD',
      franchiseId: f.id,
      price,
      contractedFee,
      welfareExcess,
      acquisitionType,
    });
    this.emit('PLAYER_SOLD', now, {
      playerId: p.id,
      franchiseId: f.id,
      price,
      contractedFee,
      welfareExcess,
      acquisitionType,
      purse: f.purse,
    });
    this.live = null;
    this.rtm = null;
    this.phase = 'BETWEEN';
    this.nextLotAt = now + this.ruleset.timer.betweenMs;
  }

  /** Squad legality at any moment (used by the results screen and tests). */
  squadReport(franchiseId: string) {
    const f = this.franchise(franchiseId)!;
    const n = f.squad.length;
    const auctionSpent = f.squad
      .filter((s) => s.acquisitionType !== 'RETENTION')
      .reduce((s, e) => s + e.price, 0);
    const totalSpent = f.squad.reduce((s, e) => s + e.price, 0);
    const minSpendRequired = this.ruleset.minSpendPct
      ? Math.round((this.ruleset.purse * this.ruleset.minSpendPct) / 100)
      : 0;
    return {
      size: n,
      overseas: f.overseasCount,
      meetsMinimum: n >= this.ruleset.squadMin,
      withinMaximum: n <= this.ruleset.squadMax,
      overseasOk: f.overseasCount <= this.ruleset.overseasMax,
      spent: auctionSpent,
      totalSpent,
      retentionSpent: f.retentionSpent,
      retentions: f.retentionsCount,
      rtmRemaining: f.rtmRemaining,
      welfareExcessTotal: f.welfareExcessTotal,
      minSpendRequired,
      minSpendMet: totalSpent >= minSpendRequired,
    };
  }

  snapshot(): AuctionSnapshot {
    return {
      ruleset: this.ruleset,
      seed: this.seed,
      franchises: this.franchises.map((f) => ({ ...f, squad: f.squad.map((s) => ({ ...s })) })),
      phase: this.phase,
      index: this.index,
      order: [...this.order],
      live: this.live ? { ...this.live, passedIds: [...(this.live.passedIds ?? [])] } : null,
      rtm: this.rtm ? { ...this.rtm } : null,
      nextLotAt: this.nextLotAt,
      pausedFromPhase: this.pausedFromPhase,
      pausedAt: this.pausedAt,
      sequence: this.sequence,
      results: this.results.map((r) => ({ ...r })),
      unsoldIds: [...this.unsoldIds],
      recalledIds: [...this.recalledIds],
      withdrawnIds: [...this.withdrawnIds],
      acceleratedStarted: this.acceleratedStarted,
      players: [...this.players.values()],
    };
  }
}
