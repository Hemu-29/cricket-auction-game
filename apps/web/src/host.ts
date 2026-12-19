import { io, type Socket } from 'socket.io-client';
import {
  Auction,
  buildAuctionInit,
  decideRtm,
  explainValuation,
  nextAiBidDelayMs,
  pickRealisticAiBid,
  type ActionResult,
  type AiDifficulty,
  type AuctionEvent,
  type AuctionSnapshot,
  type BidResult,
  type CustomRulesetInput,
  type Franchise,
  type LiveLot,
  type LotOutcome,
  type Phase,
  type Player,
  type RtmState,
  type Ruleset,
} from '@cricket/engine';
import { isIntroSpeaking, isOutcomeSpeaking, isVoiceActive } from './sound';

export interface HostParticipant {
  clientId: string;
  displayName: string;
  role: 'OWNER' | 'PLAYER' | 'SPECTATOR';
  franchiseId: string | null;
  ready: boolean;
  connected: boolean;
  muted: boolean;
}

export interface HostJoinRequest {
  clientId: string;
  displayName: string;
  asSpectator: boolean;
  requestedAt: number;
}

export interface HostChatMessage {
  id: string;
  clientId: string;
  displayName: string;
  franchiseId: string | null;
  text: string;
  at: number;
}

export interface AuctionViewModel {
  ruleset: Ruleset;
  seed: number;
  franchises: Franchise[];
  phase: Phase;
  index: number;
  order: string[];
  live: LiveLot | null;
  rtm: RtmState | null;
  pausedFromPhase: Phase | null;
  sequence: number;
  results: LotOutcome[];
  unsoldIds: string[];
  recalledIds: string[];
  withdrawnIds: string[];
  acceleratedStarted: boolean;
  playersById: ReadonlyMap<string, Player>;
  events: AuctionEvent[];
}

export interface AuctionHost {
  readonly mode: 'SOLO' | 'MULTIPLAYER';
  readonly userId: string;
  readonly clientId: string;
  readonly isOwner: boolean;
  readonly isSpectator: boolean;
  readonly introHold?: boolean;
  readonly difficulty: AiDifficulty;
  readonly aiFill?: boolean;
  readonly roomCode?: string;
  readonly inviteToken?: string;
  readonly roomTitle?: string;
  readonly connected: boolean;
  readonly participants: HostParticipant[];
  readonly joinRequests?: HostJoinRequest[];
  readonly chat: HostChatMessage[];
  lastRejection: { reason: string; at: number } | null;

  subscribe(fn: () => void): () => void;
  getVersion(): number;
  state(): AuctionViewModel;
  player(id: string): Player;
  franchise(id: string): Franchise | undefined;
  minimumBid(): number | null;
  checkBid(franchiseId: string, amount: number, now?: number): string | null;
  now?(): number;
  squadReport(franchiseId: string): ReturnType<Auction['squadReport']>;
  aiHintForCurrent(): { maxValuation: number; explanation: string } | null;

  start(opts?: { aiFill?: boolean }): void;
  stop(): void;
  leave?(): void;
  humanBid(): Promise<BidResult | null> | BidResult | null;
  passLot(): ActionResult | null;
  rtmDecision(exercise: boolean): void;
  rtmRaise(raiseTo: number | null): void;
  rtmMatch(match: boolean): void;
  recallPlayer(playerId: string): void;
  startAccelerated(includeAll?: boolean): void;
  pause(): void;
  resume(): void;
  selectFranchise?(franchiseId: string | null): void;
  setReady?(ready: boolean): void;
  sendChat?(text: string): Promise<{ ok: boolean; error?: string }> | void;
  moderate?(targetClientId: string, action: 'MUTE' | 'UNMUTE' | 'KICK'): void;
  respondJoinRequest?(targetClientId: string, approve: boolean): void;
  eventsSince(seq: number): AuctionEvent[];
}

export interface SoloConfig {
  franchiseId: string;
  seasonId: string;
  difficulty: AiDifficulty;
  seed?: number;
  includeRetentions?: boolean;
  customOverrides?: CustomRulesetInput;
}

export class SoloHost implements AuctionHost {
  readonly mode = 'SOLO' as const;
  readonly auction: Auction;
  readonly userId: string;
  readonly clientId = 'local-player';
  readonly isOwner = true;
  readonly isSpectator = false;
  readonly difficulty: AiDifficulty;
  readonly connected = true;
  readonly participants: HostParticipant[];
  readonly chat: HostChatMessage[] = [];
  private listeners = new Set<() => void>();
  private timer = 0;
  private cmd = 0;
  private nextAiAt = 0;
  private lastAiSeq = -1;
  private betweenStartedAt = 0;
  private lastPhase: Phase = 'LOBBY';
  private lastLotPlayerId: string | null = null;
  private introStartedAt = 0;
  introHold = false;
  version = 0;
  lastRejection: { reason: string; at: number } | null = null;

  constructor(cfg: SoloConfig | string, seedArg?: number) {
    const normalized: SoloConfig = typeof cfg === 'string'
      ? { franchiseId: cfg, seasonId: 'ipl-2025-mega-rules', difficulty: 'competitive', seed: seedArg, includeRetentions: true }
      : cfg;

    this.userId = normalized.franchiseId;
    this.difficulty = normalized.difficulty;
    const seed = normalized.seed ?? Math.floor(Math.random() * 1e9);
    const init = buildAuctionInit({
      seasonId: normalized.seasonId,
      seed,
      includeRetentions: normalized.includeRetentions,
      customOverrides: normalized.customOverrides,
      humanFranchiseIds: [this.userId],
    });
    this.auction = new Auction(init);
    this.participants = [{
      clientId: this.clientId,
      displayName: 'You',
      role: 'OWNER',
      franchiseId: this.userId,
      ready: true,
      connected: true,
      muted: false,
    }];
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  private notify() { this.version++; this.listeners.forEach((l) => l()); }

  state(): AuctionViewModel {
    return {
      ruleset: this.auction.ruleset,
      seed: this.auction.seed,
      franchises: this.auction.franchises,
      phase: this.auction.phase,
      index: this.auction.index,
      order: this.auction.order,
      live: this.auction.live,
      rtm: this.auction.rtm,
      pausedFromPhase: this.auction.pausedFromPhase,
      sequence: this.auction.sequence,
      results: this.auction.results,
      unsoldIds: this.auction.unsoldIds,
      recalledIds: this.auction.recalledIds,
      withdrawnIds: [...this.auction.withdrawnIds],
      acceleratedStarted: this.auction.acceleratedStarted,
      playersById: this.auction.players,
      events: this.auction.events,
    };
  }

  player(id: string) { return this.auction.player(id); }
  franchise(id: string) { return this.auction.franchise(id); }
  minimumBid() { return this.auction.minimumBid(); }
  checkBid(fid: string, amount: number, now = Date.now()) {
    if (this.introHold) return 'INTRO_ANNOUNCING';
    return this.auction.checkBid(fid, amount, now);
  }
  squadReport(fid: string) { return this.auction.squadReport(fid); }

  aiHintForCurrent() {
    if (!this.auction.live) return null;
    const f = this.auction.franchise(this.userId);
    if (!f) return null;
    const p = this.auction.player(this.auction.live.playerId);
    const info = explainValuation(this.auction, f, p, this.difficulty);
    return { maxValuation: info.maxValuation, explanation: info.explanation };
  }

  start() {
    const now = Date.now();
    this.auction.start(now);
    this.lastAiSeq = this.auction.sequence;
    this.lastPhase = this.auction.phase;
    this.lastLotPlayerId = this.auction.live?.playerId ?? null;
    if (this.auction.phase === 'LIVE' && this.auction.live && isVoiceActive()) {
      this.introHold = true;
      this.introStartedAt = now;
      this.auction.live.deadline = now + this.auction.ruleset.timer.openMs;
    } else {
      this.introHold = false;
      this.nextAiAt = now + nextAiBidDelayMs(this.auction, new Set([this.userId]), this.difficulty);
    }
    this.notify();
    if (!this.timer) this.timer = window.setInterval(() => this.step(), 150);
  }

  stop() {
    if (this.timer) {
      window.clearInterval(this.timer);
      this.timer = 0;
    }
  }

  private step() {
    const now = Date.now();
    const before = this.auction.sequence;
    const exclude = new Set([this.userId]);
    let changed = false;

    if (this.auction.phase === 'BETWEEN') {
      if (this.lastPhase !== 'BETWEEN') {
        this.lastPhase = 'BETWEEN';
        this.betweenStartedAt = now;
      }
      const holdForSoldVoice = isVoiceActive() && (now - this.betweenStartedAt < 450 || isOutcomeSpeaking());
      if (holdForSoldVoice) {
        if (this.auction.nextLotAt < now + 220) {
          this.auction.nextLotAt = now + 220;
        }
        return;
      }
      this.auction.tick(now);
    } else if (this.auction.phase === 'LIVE' && this.auction.live) {
      if (this.introHold) {
        this.auction.live.deadline = now + this.auction.ruleset.timer.openMs;
        const doneAnnouncing = !isVoiceActive() || (now - this.introStartedAt >= 450 && !isIntroSpeaking());
        if (doneAnnouncing) {
          this.introHold = false;
          this.auction.live.deadline = now + this.auction.ruleset.timer.openMs;
          this.nextAiAt = now + nextAiBidDelayMs(this.auction, exclude, this.difficulty);
          changed = true;
        }
        if (changed) this.notify();
        return;
      }
      this.auction.tick(now);
    } else {
      this.auction.tick(now);
    }

    if (this.auction.phase !== this.lastPhase) {
      this.lastPhase = this.auction.phase;
      if (this.auction.phase === 'BETWEEN') {
        this.betweenStartedAt = now;
      }
    }

    // Detect newly opened lot -> hold bidding until player details announcement completes
    if (this.auction.phase === 'LIVE' && this.auction.live && this.auction.live.playerId !== this.lastLotPlayerId) {
      this.lastLotPlayerId = this.auction.live.playerId;
      this.lastAiSeq = this.auction.sequence;
      if (isVoiceActive()) {
        this.introHold = true;
        this.introStartedAt = now;
        this.auction.live.deadline = now + this.auction.ruleset.timer.openMs;
        this.notify();
        return;
      }
      this.introHold = false;
      this.nextAiAt = now + nextAiBidDelayMs(this.auction, exclude, this.difficulty);
    }

    if (this.auction.sequence !== this.lastAiSeq) {
      this.lastAiSeq = this.auction.sequence;
      if (this.auction.phase === 'LIVE') {
        this.nextAiAt = now + nextAiBidDelayMs(this.auction, exclude, this.difficulty);
      } else if (this.auction.phase === 'RTM') {
        this.nextAiAt = now + 2200;
      }
    }

    if (now >= this.nextAiAt) {
      if (this.auction.phase === 'LIVE' && !this.introHold) {
        const pick = pickRealisticAiBid(this.auction, exclude, now, this.difficulty);
        if (pick) {
          this.auction.bid({ franchiseId: pick.franchiseId, amount: pick.amount, commandId: `ai-${pick.franchiseId}-${++this.cmd}`, now });
          this.lastAiSeq = this.auction.sequence;
          this.nextAiAt = now + nextAiBidDelayMs(this.auction, exclude, this.difficulty);
        } else {
          this.nextAiAt = now + 2000;
        }
      } else if (this.auction.phase === 'RTM' && this.auction.rtm) {
        const actorId = this.auction.rtm.stage === 'RAISE'
          ? this.auction.rtm.provisionalWinnerId
          : this.auction.rtm.formerFranchiseId;
        if (actorId !== this.userId) {
          const dec = decideRtm(this.auction, actorId, this.difficulty);
          if (dec) {
            if (dec.stage === 'DECISION') {
              this.auction.rtmDecision({ franchiseId: actorId, exercise: dec.exercise, commandId: `ai-rtm-${++this.cmd}`, now });
            } else if (dec.stage === 'RAISE') {
              this.auction.rtmRaise({ franchiseId: actorId, raiseTo: dec.raiseTo, commandId: `ai-rtm-${++this.cmd}`, now });
            } else if (dec.stage === 'MATCH') {
              this.auction.rtmMatch({ franchiseId: actorId, match: dec.match, commandId: `ai-rtm-${++this.cmd}`, now });
            }
            this.lastAiSeq = this.auction.sequence;
            this.nextAiAt = now + 2200;
          }
        }
      }
    }

    if (this.auction.sequence !== before || changed) this.notify();
  }

  humanBid(): BidResult | null {
    if (this.introHold) return null;
    const amount = this.auction.minimumBid();
    if (amount === null) return null;
    const now = Date.now();
    const res = this.auction.bid({ franchiseId: this.userId, amount, commandId: `me-${++this.cmd}`, now });
    if (!res.ok) {
      this.lastRejection = { reason: res.reason, at: now };
    } else {
      // Ensure bots pause at least 2 seconds (variable) after a human bid
      this.lastAiSeq = this.auction.sequence;
      this.nextAiAt = now + nextAiBidDelayMs(this.auction, new Set([this.userId]), this.difficulty);
    }
    this.notify();
    return res;
  }

  passLot(): ActionResult | null {
    if (this.introHold || this.auction.phase !== 'LIVE' || !this.auction.live) return null;
    let now = Date.now();
    const res = this.auction.passLot({ franchiseId: this.userId, commandId: `pass-${++this.cmd}`, now });
    if (!res.ok) {
      this.lastRejection = { reason: res.reason, at: now };
      this.notify();
      return res;
    }

    // In Solo mode, fast-forward remaining AI bidding on this lot so the player skips waiting
    const exclude = new Set([this.userId]);
    let guard = 0;
    while (this.auction.phase === 'LIVE' && this.auction.live && guard++ < 80) {
      const pick = pickRealisticAiBid(this.auction, exclude, now, this.difficulty);
      if (!pick) break;
      now += 100;
      this.auction.bid({ franchiseId: pick.franchiseId, amount: pick.amount, commandId: `ai-skip-${pick.franchiseId}-${++this.cmd}`, now });
    }
    if (this.auction.phase === 'LIVE' && this.auction.live) {
      this.auction.tick(this.auction.live.deadline + 1);
    }
    this.lastAiSeq = this.auction.sequence;
    this.nextAiAt = Date.now() + 2200;
    this.notify();
    return res;
  }

  rtmDecision(exercise: boolean): ActionResult {
    const res = this.auction.rtmDecision({ franchiseId: this.userId, exercise, commandId: `rtm-${++this.cmd}`, now: Date.now() });
    this.notify();
    return res;
  }

  rtmRaise(raiseTo: number | null): ActionResult {
    const res = this.auction.rtmRaise({ franchiseId: this.userId, raiseTo, commandId: `rtm-${++this.cmd}`, now: Date.now() });
    this.notify();
    return res;
  }

  rtmMatch(match: boolean): ActionResult {
    const res = this.auction.rtmMatch({ franchiseId: this.userId, match, commandId: `rtm-${++this.cmd}`, now: Date.now() });
    this.notify();
    return res;
  }

  recallPlayer(playerId: string): ActionResult {
    const res = this.auction.recallPlayer({ franchiseId: this.userId, playerId, commandId: `rec-${++this.cmd}`, now: Date.now() });
    this.notify();
    return res;
  }

  startAccelerated(includeAll = false): void {
    this.auction.startAccelerated(Date.now(), includeAll);
    this.notify();
  }

  pause(): void {
    this.auction.pause(Date.now());
    this.notify();
  }

  resume(): void {
    this.auction.resume(Date.now());
    this.notify();
  }

  now = (): number => Date.now();

  eventsSince(seq: number): AuctionEvent[] {
    return this.auction.events.filter((e) => e.sequence > seq);
  }
}

export class RemoteHost implements AuctionHost {
  readonly mode = 'MULTIPLAYER' as const;
  readonly clientId: string;
  userId = '';
  isOwner = false;
  isSpectator = false;
  difficulty: AiDifficulty = 'competitive';
  aiFill = true;
  roomCode = '';
  inviteToken?: string;
  roomTitle = '';
  connected = false;
  participants: HostParticipant[] = [];
  joinRequests: HostJoinRequest[] = [];
  pendingApproval: { roomTitle: string; code: string } | null = null;
  kickedReason: string | null = null;
  chat: HostChatMessage[] = [];
  lastRejection: { reason: string; at: number } | null = null;

  private socket: Socket;
  private listeners = new Set<() => void>();
  private version = 0;
  private cmd = 0;
  private roomId = '';
  private snap: AuctionSnapshot | null = null;
  private playersMap = new Map<string, Player>();
  private eventLog: AuctionEvent[] = [];
  private clockOffsetMs = 0;
  private hasClockSync = false;
  private joinTarget: { roomId?: string; code?: string; inviteToken?: string; displayName: string; asSpectator?: boolean };

  constructor(params: {
    clientId: string;
    displayName: string;
    roomId?: string;
    code?: string;
    inviteToken?: string;
    asSpectator?: boolean;
  }) {
    this.clientId = params.clientId;
    this.joinTarget = {
      roomId: params.roomId,
      code: params.code,
      inviteToken: params.inviteToken,
      displayName: params.displayName,
      asSpectator: params.asSpectator,
    };

    this.socket = io('/', { transports: ['websocket', 'polling'] });
    this.socket.on('connect', () => {
      this.connected = true;
      this.join();
    });
    this.socket.on('disconnect', () => {
      this.connected = false;
      this.notify();
    });
    this.socket.on('room:snapshot', (env: any) => this.applySnapshot(env));
    this.socket.on('room:join-pending', (data: any) => {
      this.pendingApproval = {
        roomTitle: String(data?.roomTitle ?? 'Private Room'),
        code: String(data?.code ?? this.joinTarget.code ?? ''),
      };
      this.notify();
    });
    this.socket.on('room:join-approved', (env: any) => {
      this.pendingApproval = null;
      if (env) this.applySnapshot(env);
    });
    this.socket.on('room:join-declined', (data: any) => {
      this.pendingApproval = null;
      this.kickedReason = data?.reason === 'ROOM_FULL'
        ? `Could not join "${data?.roomTitle ?? 'room'}": room is full.`
        : `The host declined your request to join "${data?.roomTitle ?? 'this room'}".`;
      this.notify();
    });
    this.socket.on('room:kicked', () => {
      this.kickedReason = 'You were removed from the room by the host.';
      this.notify();
    });
    this.socket.on('room:closed', (data: any) => {
      this.kickedReason = String(data?.reason ?? 'The host closed this room.');
      this.notify();
    });
    this.socket.on('room:participant-joined', (data: any) => {
      if (Array.isArray(data?.participants)) {
        this.participants = data.participants;
        this.syncSelfRole();
        this.notify();
      }
    });
    this.socket.on('room:connection-status', (data: any) => {
      if (Array.isArray(data?.participants)) {
        this.participants = data.participants;
        this.notify();
      }
    });
    this.socket.on('chat:message', (msg: HostChatMessage) => {
      if (!this.chat.some((m) => m.id === msg.id)) {
        this.chat = [...this.chat, msg].slice(-80);
        this.notify();
      }
    });
    this.socket.on('auction:event', (env: any) => {
      const ev: AuctionEvent = { sequence: env.sequence, type: env.eventType, at: env.serverTimestamp, payload: env.payload };
      if (!this.snap) return;
      // Detect sequence gaps -> request authoritative snapshot recovery
      if (ev.sequence > this.snap.sequence + 1) {
        this.socket.emit('auction:request-snapshot', { lastSequence: this.snap.sequence });
        return;
      }
      if (ev.sequence <= this.snap.sequence) return;
      this.snap.sequence = ev.sequence;
      this.eventLog = [...this.eventLog, ev].slice(-200);
      if (ev.type === 'BID_ACCEPTED' && this.snap.live) {
        this.snap.live = {
          ...this.snap.live,
          bid: Number(ev.payload.amount),
          leader: String(ev.payload.franchiseId),
          deadline: Number(ev.payload.deadline),
        };
      } else if (ev.type === 'TIMER_EXTENDED' && this.snap.live) {
        this.snap.live = { ...this.snap.live, deadline: Number(ev.payload.deadline) };
      } else if (ev.type === 'LOT_PASSED' && this.snap.live) {
        const fid = String(ev.payload.franchiseId);
        const cur = this.snap.live.passedIds ?? [];
        if (!cur.includes(fid)) {
          this.snap.live = { ...this.snap.live, passedIds: [...cur, fid] };
        }
      }
      this.notify();
    });
  }

  private join() {
    this.socket.emit('room:join', {
      roomId: this.joinTarget.roomId,
      code: this.joinTarget.code,
      inviteToken: this.joinTarget.inviteToken,
      clientId: this.clientId,
      displayName: this.joinTarget.displayName,
      asSpectator: this.joinTarget.asSpectator,
    }, (res: any) => {
      if (res?.ok && res.snapshot) {
        this.pendingApproval = null;
        this.applySnapshot(res.snapshot);
      } else if (res?.pending) {
        this.pendingApproval = {
          roomTitle: String(res.roomTitle ?? 'Private Room'),
          code: String(res.code ?? this.joinTarget.code ?? ''),
        };
        this.notify();
      } else if (res && !res.ok) {
        this.pendingApproval = null;
        this.lastRejection = { reason: res.error ?? 'JOIN_FAILED', at: Date.now() };
        this.notify();
      }
    });
  }

  private applySnapshot(env: any) {
    this.roomId = env.roomId;
    this.roomCode = env.code;
    this.inviteToken = env.inviteToken;
    this.roomTitle = env.title;
    this.difficulty = env.aiDifficulty;
    this.aiFill = Boolean(env.aiFill);
    this.isOwner = env.ownerClientId === this.clientId;
    this.participants = env.participants ?? [];
    this.joinRequests = env.joinRequests ?? [];
    this.pendingApproval = null;
    this.kickedReason = null;
    this.chat = env.chat ?? [];
    if (typeof env.serverTimestamp === 'number' && Number.isFinite(env.serverTimestamp)) {
      this.clockOffsetMs = env.serverTimestamp - Date.now();
      this.hasClockSync = true;
    }
    this.snap = env.auction;
    this.eventLog = env.events ?? [];
    this.playersMap = new Map((env.auction?.players ?? []).map((p: Player) => [p.id, p]));
    this.syncSelfRole();
    this.notify();
  }

  private syncSelfRole() {
    const me = this.participants.find((p) => p.clientId === this.clientId);
    this.userId = me?.franchiseId ?? '';
    this.isSpectator = !me || me.role === 'SPECTATOR' || !me.franchiseId;
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getVersion = () => this.version;
  private notify() { this.version++; this.listeners.forEach((l) => l()); }

  state(): AuctionViewModel {
    const s = this.snap;
    if (!s) {
      throw new Error('Snapshot not loaded yet');
    }
    return {
      ruleset: s.ruleset,
      seed: s.seed,
      franchises: s.franchises,
      phase: s.phase,
      index: s.index,
      order: s.order,
      live: s.live,
      rtm: s.rtm,
      pausedFromPhase: s.pausedFromPhase,
      sequence: s.sequence,
      results: s.results,
      unsoldIds: s.unsoldIds,
      recalledIds: s.recalledIds,
      withdrawnIds: s.withdrawnIds,
      acceleratedStarted: s.acceleratedStarted,
      playersById: this.playersMap,
      events: this.eventLog,
    };
  }

  hasLoaded(): boolean { return this.snap !== null; }

  player(id: string): Player {
    const p = this.playersMap.get(id);
    if (!p) throw new Error(`unknown player ${id}`);
    return p;
  }

  franchise(id: string) { return this.snap?.franchises.find((f) => f.id === id); }

  minimumBid(): number | null {
    const live = this.snap?.live;
    if (!live || !this.snap) return null;
    if (live.bid === null) return live.basePrice;
    for (const t of this.snap.ruleset.increments) {
      if (t.upTo === null || live.bid < t.upTo) return live.bid + t.step;
    }
    return live.bid + 25;
  }

  checkBid(franchiseId: string, amount: number, now = this.now()): string | null {
    const s = this.snap;
    if (!s || this.isSpectator) return 'NOT_AUTHORIZED';
    if (s.phase === 'PAUSED') return 'PAUSED';
    if (s.phase !== 'LIVE' || !s.live) return 'NOT_LIVE';
    if (now >= s.live.deadline) return 'DEADLINE_PASSED';
    const f = this.franchise(franchiseId);
    if (!f) return 'UNKNOWN_FRANCHISE';
    if (s.live.passedIds?.includes(franchiseId)) return 'PASSED';
    if (s.live.leader === franchiseId) return 'ALREADY_LEADING';
    const min = this.minimumBid()!;
    if (amount < min) return 'BELOW_MINIMUM';
    if (amount > f.purse) return 'INSUFFICIENT_PURSE';
    if (f.squad.length >= s.ruleset.squadMax) return 'SQUAD_FULL';
    if (this.player(s.live.playerId).overseas && f.overseasCount >= s.ruleset.overseasMax) return 'OVERSEAS_FULL';
    return null;
  }

  squadReport(franchiseId: string) {
    const s = this.snap!;
    const f = this.franchise(franchiseId)!;
    const n = f.squad.length;
    const spent = f.squad.filter((e) => e.acquisitionType !== 'RETENTION').reduce((acc, e) => acc + e.price, 0);
    const totalSpent = f.squad.reduce((acc, e) => acc + e.price, 0);
    const minSpendRequired = s.ruleset.minSpendPct ? Math.round((s.ruleset.purse * s.ruleset.minSpendPct) / 100) : 0;
    return {
      size: n,
      overseas: f.overseasCount,
      meetsMinimum: n >= s.ruleset.squadMin,
      withinMaximum: n <= s.ruleset.squadMax,
      overseasOk: f.overseasCount <= s.ruleset.overseasMax,
      spent,
      totalSpent,
      retentionSpent: f.retentionSpent,
      retentions: f.retentionsCount,
      rtmRemaining: f.rtmRemaining,
      welfareExcessTotal: f.welfareExcessTotal,
      minSpendRequired,
      minSpendMet: totalSpent >= minSpendRequired,
    };
  }

  aiHintForCurrent() { return null; }

  start(opts?: { aiFill?: boolean }) {
    this.socket.emit('auction:start', { aiFill: opts?.aiFill }, (res: any) => {
      if (res && !res.ok) {
        this.lastRejection = { reason: res.error ?? 'START_FAILED', at: Date.now() };
        this.notify();
      }
    });
  }

  stop() {
    this.socket.disconnect();
  }

  leave() {
    if (this.socket.connected) {
      this.socket.emit('room:leave', {}, () => {
        this.socket.disconnect();
      });
      setTimeout(() => this.socket.disconnect(), 150);
    } else {
      this.socket.disconnect();
    }
  }

  async humanBid(): Promise<BidResult | null> {
    const amount = this.minimumBid();
    if (amount === null || !this.snap) return null;
    const idempotencyKey = `${this.clientId}-${++this.cmd}`;
    return new Promise((resolve) => {
      this.socket.emit('player:bid', {
        roomId: this.roomId,
        amount,
        idempotencyKey,
        expectedSequence: this.snap?.sequence,
      }, (res: BidResult) => {
        if (res && !res.ok) {
          this.lastRejection = { reason: res.reason, at: Date.now() };
          this.notify();
        }
        resolve(res);
      });
    });
  }

  passLot(): ActionResult | null {
    if (!this.snap || this.isSpectator) return null;
    this.socket.emit('auction:pass', { idempotencyKey: `${this.clientId}-pass-${++this.cmd}` });
    return null;
  }

  rtmDecision(exercise: boolean) {
    this.socket.emit('auction:rtm', { action: 'DECISION', exercise, idempotencyKey: `${this.clientId}-rtm-${++this.cmd}` });
  }

  rtmRaise(raiseTo: number | null) {
    this.socket.emit('auction:rtm', { action: 'RAISE', raiseTo, idempotencyKey: `${this.clientId}-rtm-${++this.cmd}` });
  }

  rtmMatch(match: boolean) {
    this.socket.emit('auction:rtm', { action: 'MATCH', match, idempotencyKey: `${this.clientId}-rtm-${++this.cmd}` });
  }

  recallPlayer(playerId: string) {
    this.socket.emit('auction:recall', { playerId, idempotencyKey: `${this.clientId}-rec-${++this.cmd}` });
  }

  startAccelerated(includeAll = false) {
    this.socket.emit('auction:start-accelerated', { includeAll });
  }

  pause() { this.socket.emit('auction:pause', {}); }
  resume() { this.socket.emit('auction:resume', {}); }
  selectFranchise(franchiseId: string | null) {
    this.socket.emit('franchise:select', { franchiseId, roomId: this.roomId, clientId: this.clientId }, (res: any) => {
      if (res && !res.ok) {
        this.lastRejection = { reason: res.error ?? 'SELECT_FAILED', at: Date.now() };
        this.notify();
      }
    });
  }
  setReady(ready: boolean) {
    this.socket.emit('auction:ready', { ready, roomId: this.roomId, clientId: this.clientId }, (res: any) => {
      if (res && !res.ok) {
        this.lastRejection = { reason: res.error ?? 'READY_FAILED', at: Date.now() };
        this.notify();
      }
    });
  }
  sendChat(text: string): Promise<{ ok: boolean; error?: string }> {
    return new Promise((resolve) => {
      if (!this.socket.connected) {
        resolve({ ok: false, error: 'Reconnecting to server…' });
        return;
      }
      this.socket.emit('chat:send', { message: text, roomId: this.roomId, clientId: this.clientId }, (res: any) => {
        if (res?.ok && res.msg) {
          if (!this.chat.some((m) => m.id === res.msg.id)) {
            this.chat = [...this.chat, res.msg].slice(-80);
            this.notify();
          }
          resolve({ ok: true });
          return;
        }
        const err = res?.error ?? 'Send failed';
        this.lastRejection = { reason: err, at: Date.now() };
        this.notify();
        resolve({ ok: false, error: err });
      });
    });
  }
  moderate(targetClientId: string, action: 'MUTE' | 'UNMUTE' | 'KICK') {
    this.socket.emit('room:moderate', { targetClientId, action });
  }
  respondJoinRequest(targetClientId: string, approve: boolean) {
    this.socket.emit('room:join-response', { targetClientId, approve });
  }

  now = (): number => (this.hasClockSync ? Date.now() + this.clockOffsetMs : Date.now());

  eventsSince(seq: number): AuctionEvent[] {
    return this.eventLog.filter((e) => e.sequence > seq);
  }
}
