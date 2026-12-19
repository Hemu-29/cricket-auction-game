import { decideBid, decideRtm } from './ai';
import { Auction, type AuctionInit } from './auction';
import type { AiDifficulty, AuctionEvent } from './types';

export interface SimulationResult {
  auction: Auction;
  events: AuctionEvent[];
  ticks: number;
}

/**
 * Run a complete deterministic AI auction from a given init and difficulty.
 * Can be used for instant simulation, seed verification, and replay generation.
 */
export function runDeterministicSimulation(
  init: AuctionInit,
  difficulty: AiDifficulty = 'competitive',
  stepMs = 500,
): SimulationResult {
  const auction = new Auction(init);
  let now = 0;
  let ticks = 0;
  let cmd = 0;
  auction.start(now);

  while (auction.phase !== 'COMPLETE' && ticks++ < 250_000) {
    if (auction.phase === 'LIVE') {
      for (const f of auction.franchises) {
        const amt = decideBid(auction, f.id, now, difficulty);
        if (amt !== null) {
          auction.bid({ franchiseId: f.id, amount: amt, commandId: `sim-${f.id}-${++cmd}`, now });
        }
      }
    } else if (auction.phase === 'RTM' && auction.rtm) {
      const targetId = auction.rtm.stage === 'RAISE'
        ? auction.rtm.provisionalWinnerId
        : auction.rtm.formerFranchiseId;
      const decision = decideRtm(auction, targetId, difficulty);
      if (decision) {
        if (decision.stage === 'DECISION') {
          auction.rtmDecision({ franchiseId: targetId, exercise: decision.exercise, commandId: `sim-rtm-${++cmd}`, now });
        } else if (decision.stage === 'RAISE') {
          auction.rtmRaise({ franchiseId: targetId, raiseTo: decision.raiseTo, commandId: `sim-rtm-${++cmd}`, now });
        } else if (decision.stage === 'MATCH') {
          auction.rtmMatch({ franchiseId: targetId, match: decision.match, commandId: `sim-rtm-${++cmd}`, now });
        }
      }
    } else if (auction.phase === 'ACCELERATED_PREP') {
      // Recall top-rated unsold players (up to 6) for accelerated round
      const topUnsold = [...auction.unsoldIds]
        .sort((a, b) => auction.player(b).rating - auction.player(a).rating)
        .slice(0, 6);
      for (const pid of topUnsold) {
        const f = auction.franchises.find((fr) => fr.squad.length < auction.ruleset.squadMax && fr.purse >= auction.player(pid).basePrice);
        if (f) {
          auction.recallPlayer({ franchiseId: f.id, playerId: pid, commandId: `sim-rec-${++cmd}`, now });
        }
      }
      auction.startAccelerated(now);
      continue;
    }

    now += stepMs;
    auction.tick(now);
  }

  return { auction, events: auction.events, ticks };
}

export interface ReplayStep {
  sequence: number;
  at: number;
  type: AuctionEvent['type'];
  playerId?: string;
  franchiseId?: string;
  amount?: number;
  summary: string;
  lotIndex: number;
}

/**
 * Index an immutable event stream into human-readable replay frames with lot markers.
 */
export function buildReplayTimeline(auction: Auction): ReplayStep[] {
  let lotIndex = 0;
  return auction.events.map((e) => {
    if (e.type === 'LOT_OPENED') lotIndex = Number(e.payload.lot ?? lotIndex + 1);
    const pid = e.payload.playerId ? String(e.payload.playerId) : undefined;
    const fid = e.payload.franchiseId ? String(e.payload.franchiseId) : undefined;
    const pname = pid ? auction.player(pid).name : '';
    const fname = fid ? (auction.franchise(fid)?.short ?? fid) : '';
    const amount = typeof e.payload.amount === 'number'
      ? e.payload.amount
      : typeof e.payload.price === 'number'
        ? e.payload.price
        : undefined;

    let summary: string = e.type;
    switch (e.type) {
      case 'AUCTION_STARTED': summary = `Auction started (${e.payload.ruleset})`; break;
      case 'LOT_OPENED': summary = `Lot #${lotIndex}: ${pname} opened at ${e.payload.basePrice} L`; break;
      case 'BID_ACCEPTED': summary = `${fname} bid ${amount} L for ${pname}`; break;
      case 'LOT_PASSED': summary = `${fname} passed on ${pname}`; break;
      case 'BID_REJECTED': summary = `Rejected bid from ${fname} (${e.payload.reason})`; break;
      case 'TIMER_EXTENDED': summary = `Timer extended`; break;
      case 'RTM_OPENED': summary = `RTM window opened for ${pname} (${auction.franchise(String(e.payload.formerFranchiseId))?.short})`; break;
      case 'RTM_EXERCISED': summary = `${auction.franchise(String(e.payload.formerFranchiseId))?.short} exercised RTM on ${pname}`; break;
      case 'RTM_PASSED': summary = `${auction.franchise(String(e.payload.formerFranchiseId))?.short} passed RTM on ${pname}`; break;
      case 'RTM_RAISED': summary = `${auction.franchise(String(e.payload.provisionalWinnerId))?.short} raised RTM price to ${e.payload.raisedBid} L`; break;
      case 'RTM_MATCHED': summary = `RTM matched! ${pname} joins ${fname} for ${amount} L`; break;
      case 'RTM_DECLINED': summary = `RTM declined; ${pname} goes to ${auction.franchise(String(e.payload.winnerId))?.short} for ${e.payload.price} L`; break;
      case 'PLAYER_SOLD': summary = `SOLD: ${pname} → ${fname} for ${amount} L (${e.payload.acquisitionType ?? 'AUCTION'})`; break;
      case 'PLAYER_UNSOLD': summary = `UNSOLD: ${pname}`; break;
      case 'PLAYER_WITHDRAWN': summary = `WITHDRAWN: ${pname}`; break;
      case 'ACCELERATED_PREP_OPENED': summary = `Accelerated round prep (${e.payload.unsoldCount} unsold)`; break;
      case 'PLAYER_RECALLED': summary = `${fname} recalled ${pname}`; break;
      case 'ACCELERATED_STARTED': summary = `Accelerated round started (${e.payload.count} players)`; break;
      case 'AUCTION_PAUSED': summary = `Auction paused`; break;
      case 'AUCTION_RESUMED': summary = `Auction resumed`; break;
      case 'AUCTION_COMPLETED': summary = `Auction completed (${e.payload.sold} sold)`; break;
    }

    return {
      sequence: e.sequence,
      at: e.at,
      type: e.type,
      playerId: pid,
      franchiseId: fid,
      amount,
      summary,
      lotIndex,
    };
  });
}
