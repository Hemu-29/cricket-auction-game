import crypto from 'node:crypto';
import {
  Auction,
  buildAuctionInit,
  decideRtm,
  findCatalogueEntry,
  nextAiBidDelayMs,
  pickRealisticAiBid,
  type AiDifficulty,
  type AuctionEvent,
  type AuctionInit,
  type BidResult,
  type ActionResult,
} from '@cricket/engine';
import type {
  ChatMessage,
  JoinRequest,
  PublicRoomSummary,
  RoomConfigPayload,
  RoomParticipant,
  RoomSnapshotEnvelope,
  RoomVisibility,
} from './protocol';
import type { PersistedRoomRecord, RoomStore } from './store';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeCode(len = 6): string {
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += ROOM_ALPHABET[bytes[i]! % ROOM_ALPHABET.length];
  return out;
}

function sanitizeText(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240);
}

export interface RoomBroadcaster {
  emitToRoom(roomId: string, event: string, data: unknown): void;
  emitToClient(socketId: string, event: string, data: unknown): void;
}

class SlidingRateLimiter {
  private hits = new Map<string, number[]>();

  allow(key: string, maxRequests: number, windowMs: number, now = Date.now()): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= maxRequests) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }
}

export class ManagedRoom {
  readonly roomId: string;
  readonly code: string;
  readonly inviteToken: string;
  readonly title: string;
  readonly visibility: RoomVisibility;
  readonly seasonId: string;
  aiFill: boolean;
  readonly aiDifficulty: AiDifficulty;
  readonly spectatorsAllowed: boolean;
  readonly createdAt: number;
  readonly init: AuctionInit;
  readonly auction: Auction;
  ownerClientId: string;
  participants: RoomParticipant[] = [];
  joinRequests: JoinRequest[] = [];
  chat: ChatMessage[] = [];
  private kickedClients = new Set<string>();
  private cmdCounter = 0;
  private socketByClient = new Map<string, string>();
  private clientBySocket = new Map<string, string>();
  private pendingSocketByClient = new Map<string, string>();
  private pendingClientBySocket = new Map<string, string>();
  private everConnected = false;
  readonly fromStorage: boolean;
  nextAiAt = 0;
  lastAiSeq = -1;

  constructor(rec: PersistedRoomRecord, fromStorage = false) {
    this.fromStorage = fromStorage;
    this.roomId = rec.roomId;
    this.code = rec.code;
    this.inviteToken = rec.inviteToken;
    this.title = rec.title;
    this.visibility = rec.visibility;
    this.seasonId = rec.seasonId;
    this.aiFill = rec.aiFill;
    this.aiDifficulty = rec.aiDifficulty;
    this.spectatorsAllowed = rec.spectatorsAllowed;
    this.ownerClientId = rec.ownerClientId;
    this.participants = rec.participants.map((p) => ({ ...p, connected: false }));
    this.joinRequests = (rec.joinRequests ?? []).map((r) => ({ ...r }));
    this.chat = [...rec.chat];
    this.createdAt = rec.createdAt;
    this.init = rec.init;
    this.auction = new Auction(rec.init);
    this.replayStoredEvents(rec.events);
  }

  private replayStoredEvents(events: AuctionEvent[]): void {
    // Rehydrate durable event log on restart if any events occurred
    if (events.length === 0) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'AUCTION_STARTED':
          this.auction.start(ev.at);
          break;
        case 'BID_ACCEPTED': {
          const fid = String(ev.payload.franchiseId);
          const amt = Number(ev.payload.amount);
          this.auction.bid({ franchiseId: fid, amount: amt, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        }
        case 'LOT_PASSED':
          this.auction.passLot({ franchiseId: String(ev.payload.franchiseId), commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        case 'PLAYER_WITHDRAWN':
          this.auction.withdrawPlayer(String(ev.payload.playerId), ev.at);
          break;
        case 'RTM_EXERCISED':
          this.auction.rtmDecision({ franchiseId: String(ev.payload.formerFranchiseId), exercise: true, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        case 'RTM_PASSED':
          this.auction.rtmDecision({ franchiseId: String(ev.payload.formerFranchiseId), exercise: false, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        case 'RTM_RAISED':
          this.auction.rtmRaise({
            franchiseId: String(ev.payload.provisionalWinnerId),
            raiseTo: Number(ev.payload.raisedBid),
            commandId: `rehydrate-${ev.sequence}`,
            now: ev.at,
          });
          break;
        case 'RTM_MATCHED':
          if (this.auction.rtm?.stage === 'DECISION') {
            this.auction.rtmDecision({ franchiseId: String(ev.payload.franchiseId), exercise: true, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          } else {
            this.auction.rtmMatch({ franchiseId: String(ev.payload.franchiseId), match: true, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          }
          break;
        case 'RTM_DECLINED':
          this.auction.rtmMatch({ franchiseId: String(ev.payload.formerFranchiseId), match: false, commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        case 'PLAYER_RECALLED':
          this.auction.recallPlayer({ franchiseId: String(ev.payload.franchiseId), playerId: String(ev.payload.playerId), commandId: `rehydrate-${ev.sequence}`, now: ev.at });
          break;
        case 'ACCELERATED_STARTED':
          this.auction.startAccelerated(ev.at);
          break;
        case 'AUCTION_PAUSED':
          this.auction.pause(ev.at);
          break;
        case 'AUCTION_RESUMED':
          this.auction.resume(ev.at);
          break;
        case 'PLAYER_SOLD':
        case 'PLAYER_UNSOLD':
        case 'LOT_OPENED':
          // Drive tick forward to the stored deadline if needed
          if (this.auction.live && ev.at >= this.auction.live.deadline) this.auction.tick(ev.at);
          else if (this.auction.phase === 'BETWEEN' && ev.at >= this.auction.nextLotAt) this.auction.tick(ev.at);
          break;
      }
    }
    // Note: if server restarted mid-lot, pause cleanly so human players aren't unfairly timed out
    if (this.auction.phase === 'LIVE' || this.auction.phase === 'RTM') {
      this.auction.pause(Date.now());
    }
  }

  toPersistedRecord(): PersistedRoomRecord {
    return {
      roomId: this.roomId,
      code: this.code,
      inviteToken: this.inviteToken,
      title: this.title,
      visibility: this.visibility,
      seasonId: this.seasonId,
      aiFill: this.aiFill,
      aiDifficulty: this.aiDifficulty,
      spectatorsAllowed: this.spectatorsAllowed,
      ownerClientId: this.ownerClientId,
      participants: this.participants,
      joinRequests: this.joinRequests,
      chat: this.chat.slice(-80),
      init: this.init,
      events: this.auction.events,
      createdAt: this.createdAt,
    };
  }

  isKicked(clientId: string): boolean { return this.kickedClients.has(clientId); }
  kickClient(clientId: string): void {
    this.kickedClients.add(clientId);
    const p = this.participants.find((x) => x.clientId === clientId);
    if (p) {
      if (p.franchiseId) {
        const fr = this.auction.franchise(p.franchiseId);
        if (fr) fr.human = false;
      }
      p.franchiseId = null;
      p.connected = false;
      p.ready = false;
    }
    this.participants = this.participants.filter((x) => x.clientId !== clientId);
    this.joinRequests = this.joinRequests.filter((r) => r.clientId !== clientId);
    const pendingSock = this.pendingSocketByClient.get(clientId);
    if (pendingSock) {
      this.pendingSocketByClient.delete(clientId);
      this.pendingClientBySocket.delete(pendingSock);
    }
  }

  participant(clientId: string): RoomParticipant | undefined {
    return this.participants.find((p) => p.clientId === clientId);
  }

  bindSocket(socketId: string, clientId: string): void {
    this.everConnected = true;
    this.socketByClient.set(clientId, socketId);
    this.clientBySocket.set(socketId, clientId);
  }

  bindPendingSocket(socketId: string, clientId: string): void {
    this.pendingSocketByClient.set(clientId, socketId);
    this.pendingClientBySocket.set(socketId, clientId);
  }

  takePendingSocket(clientId: string): string | undefined {
    const sock = this.pendingSocketByClient.get(clientId);
    if (sock) {
      this.pendingSocketByClient.delete(clientId);
      this.pendingClientBySocket.delete(sock);
    }
    return sock;
  }

  unbindSocket(socketId: string): string | null {
    const pendingClient = this.pendingClientBySocket.get(socketId);
    if (pendingClient) {
      this.pendingClientBySocket.delete(socketId);
      if (this.pendingSocketByClient.get(pendingClient) === socketId) {
        this.pendingSocketByClient.delete(pendingClient);
      }
    }
    const clientId = this.clientBySocket.get(socketId) ?? null;
    if (clientId) {
      this.clientBySocket.delete(socketId);
      if (this.socketByClient.get(clientId) === socketId) {
        this.socketByClient.delete(clientId);
        const p = this.participant(clientId);
        if (p) p.connected = false;
      }
    }
    return clientId;
  }

  socketFor(clientId: string): string | undefined {
    return this.socketByClient.get(clientId);
  }

  hasAnySocket(): boolean {
    return this.socketByClient.size > 0;
  }

  onlineCount(): number {
    return this.participants.filter((p) => p.connected).length;
  }

  isLive(now = Date.now()): boolean {
    if (this.auction.phase === 'COMPLETE') return false;
    if (this.onlineCount() > 0) return true;
    return !this.fromStorage && !this.everConnected && (now - this.createdAt <= 10_000);
  }

  humanFranchiseIds(): Set<string> {
    const ids = new Set<string>();
    for (const p of this.participants) {
      if (p.franchiseId) ids.add(p.franchiseId);
    }
    return ids;
  }

  nextCmd(prefix: string): string {
    return `${prefix}-${++this.cmdCounter}`;
  }

  snapshotEnvelope(forClientId?: string): RoomSnapshotEnvelope {
    const isOwner = forClientId === this.ownerClientId;
    return {
      roomId: this.roomId,
      code: this.code,
      title: this.title,
      visibility: this.visibility,
      inviteToken: isOwner ? this.inviteToken : undefined,
      seasonId: this.seasonId,
      aiFill: this.aiFill,
      aiDifficulty: this.aiDifficulty,
      spectatorsAllowed: this.spectatorsAllowed,
      ownerClientId: this.ownerClientId,
      participants: this.participants.map((p) => ({ ...p })),
      joinRequests: isOwner ? this.joinRequests.map((r) => ({ ...r })) : [],
      chat: this.chat.slice(-50),
      auction: this.auction.snapshot(),
      events: this.auction.events.slice(-150),
      serverTimestamp: Date.now(),
    };
  }

  publicSummary(): PublicRoomSummary {
    const entry = findCatalogueEntry(this.seasonId);
    const occupied = new Set(this.participants.map((p) => p.franchiseId).filter(Boolean)).size;
    const onlineCount = this.onlineCount();
    const spectatorsCount = this.participants.filter((p) => p.role === 'SPECTATOR' || (p.role === 'OWNER' && !p.franchiseId)).length;
    return {
      roomId: this.roomId,
      code: this.code,
      title: this.title,
      visibility: this.visibility,
      seasonId: this.seasonId,
      seasonTitle: entry.title,
      format: this.auction.ruleset.format ?? 'MEGA',
      rulesMode: this.auction.ruleset.rulesMode,
      verification: this.auction.ruleset.verification,
      status: this.auction.phase,
      occupiedSeats: occupied,
      totalSeats: this.auction.franchises.length,
      onlineCount,
      spectatorsCount,
      spectatorsAllowed: this.spectatorsAllowed,
      aiFill: this.aiFill,
      aiDifficulty: this.aiDifficulty,
    };
  }
}

export class RoomManager {
  private rooms = new Map<string, ManagedRoom>();
  private byCode = new Map<string, ManagedRoom>();
  private limiter = new SlidingRateLimiter();
  private tickTimer: NodeJS.Timeout | null = null;
  private persistDirty = false;
  private persistTimer: NodeJS.Timeout | null = null;

  constructor(private store: RoomStore, private io: RoomBroadcaster) {
    for (const rec of this.store.loadAll()) {
      const room = new ManagedRoom(rec, true);
      this.rooms.set(room.roomId, room);
      this.byCode.set(room.code, room);
    }
  }

  startLoop(intervalMs = 200): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.tickAll(), intervalMs);
    this.persistTimer = setInterval(() => this.flushPersistence(), 1500);
  }

  stopLoop(): void {
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
    if (this.persistTimer) { clearInterval(this.persistTimer); this.persistTimer = null; }
    this.flushPersistence();
  }

  private markDirty(): void { this.persistDirty = true; }

  flushPersistence(): void {
    if (!this.persistDirty) return;
    this.persistDirty = false;
    this.store.saveAll([...this.rooms.values()].map((r) => r.toPersistedRecord()));
  }

  listPublicRooms(): PublicRoomSummary[] {
    return [...this.rooms.values()]
      .filter((r) => r.isLive())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => r.publicSummary());
  }

  notifyDirectory(): void {
    this.io.emitToRoom('lobby:browser', 'rooms:updated', this.listPublicRooms());
  }

  getRoom(roomIdOrCode: string): ManagedRoom | undefined {
    return this.rooms.get(roomIdOrCode) ?? this.byCode.get(roomIdOrCode.toUpperCase());
  }

  createRoom(cfg: RoomConfigPayload): { room: ManagedRoom; ownerToken: string } | { error: string } {
    if (!this.limiter.allow(`create:${cfg.clientId}`, 12, 60_000)) {
      return { error: 'Rate limit exceeded for room creation' };
    }
    const entry = findCatalogueEntry(cfg.seasonId);
    const seed = cfg.seed ?? Math.floor(Math.random() * 1e9);
    const ownerFranchise = cfg.ownerAsSpectator ? null : (cfg.preferredFranchiseId || null);
    const init = buildAuctionInit({
      seasonId: entry.id,
      seed,
      includeRetentions: cfg.includeRetentions,
      customOverrides: cfg.customOverrides,
      humanFranchiseIds: ownerFranchise ? [ownerFranchise] : [],
    });

    let code = makeCode(6);
    while (this.byCode.has(code)) code = makeCode(6);

    const roomId = crypto.randomUUID();
    const inviteToken = crypto.randomBytes(16).toString('hex');
    const resolvedFranchise = cfg.ownerAsSpectator
      ? null
      : (ownerFranchise && init.franchises.some((f) => f.id === ownerFranchise) ? ownerFranchise : init.franchises[0]!.id);
    if (resolvedFranchise) {
      const fObj = init.franchises.find((f) => f.id === resolvedFranchise);
      if (fObj) fObj.human = true;
    }
    const rec: PersistedRoomRecord = {
      roomId,
      code,
      inviteToken,
      title: sanitizeText(cfg.title || `${entry.title} Room`) || 'Auction Room',
      visibility: cfg.visibility,
      seasonId: entry.id,
      aiFill: cfg.aiFill,
      aiDifficulty: cfg.aiDifficulty,
      spectatorsAllowed: cfg.spectatorsAllowed,
      ownerClientId: cfg.clientId,
      participants: [{
        clientId: cfg.clientId,
        displayName: sanitizeText(cfg.displayName) || 'Host',
        role: 'OWNER',
        franchiseId: resolvedFranchise,
        ready: false,
        connected: true,
        muted: false,
      }],
      joinRequests: [],
      chat: [],
      init,
      events: [],
      createdAt: Date.now(),
    };

    const room = new ManagedRoom(rec);
    this.rooms.set(room.roomId, room);
    this.byCode.set(room.code, room);
    this.markDirty();
    this.flushPersistence();
    this.notifyDirectory();
    return { room, ownerToken: inviteToken };
  }

  private admitMember(room: ManagedRoom, opts: {
    clientId: string;
    displayName: string;
    asSpectator?: boolean;
    connected: boolean;
  }): { ok: true; member: RoomParticipant } | { ok: false; error: string } {
    const existing = room.participant(opts.clientId);
    if (existing) {
      existing.connected = opts.connected;
      if (opts.displayName) existing.displayName = sanitizeText(opts.displayName) || existing.displayName;
      return { ok: true, member: existing };
    }

    const role = opts.asSpectator ? 'SPECTATOR' : 'PLAYER';
    if (role === 'SPECTATOR' && !room.spectatorsAllowed) {
      return { ok: false, error: 'SPECTATORS_DISABLED' };
    }
    const member: RoomParticipant = {
      clientId: opts.clientId,
      displayName: sanitizeText(opts.displayName) || 'Manager',
      role,
      franchiseId: null,
      ready: false,
      connected: opts.connected,
      muted: false,
    };
    if (role === 'PLAYER' && room.auction.phase === 'LOBBY') {
      const taken = room.humanFranchiseIds();
      const open = room.auction.franchises.find((f) => !taken.has(f.id));
      if (open) {
        member.franchiseId = open.id;
        open.human = true;
      } else if (room.spectatorsAllowed) {
        member.role = 'SPECTATOR';
      } else {
        return { ok: false, error: 'ROOM_FULL' };
      }
    }
    room.participants.push(member);
    return { ok: true, member };
  }

  joinRoom(params: {
    roomIdOrCode: string;
    inviteToken?: string;
    clientId: string;
    displayName: string;
    asSpectator?: boolean;
    socketId: string;
  }): { ok: true; room: ManagedRoom; snapshot: RoomSnapshotEnvelope } | { ok: false; error: string; pending?: boolean; roomId?: string; roomTitle?: string; code?: string } {
    if (!this.limiter.allow(`join:${params.clientId}`, 30, 60_000)) {
      return { ok: false, error: 'RATE_LIMITED' };
    }
    const room = this.getRoom(params.roomIdOrCode);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.isKicked(params.clientId)) return { ok: false, error: 'BANNED_FROM_ROOM' };

    const isExisting = Boolean(room.participant(params.clientId));
    const hasValidInvite = Boolean(params.inviteToken && params.inviteToken === room.inviteToken);

    // Private room joins without the secret invite link require host approval
    if (room.visibility === 'PRIVATE' && !isExisting && !hasValidInvite) {
      if (params.asSpectator && !room.spectatorsAllowed) {
        return { ok: false, error: 'SPECTATORS_DISABLED' };
      }
      const cleanName = sanitizeText(params.displayName) || 'Manager';
      const existingReq = room.joinRequests.find((r) => r.clientId === params.clientId);
      if (existingReq) {
        existingReq.displayName = cleanName;
        existingReq.asSpectator = Boolean(params.asSpectator);
      } else {
        room.joinRequests.push({
          clientId: params.clientId,
          displayName: cleanName,
          asSpectator: Boolean(params.asSpectator),
          requestedAt: Date.now(),
        });
      }
      room.bindPendingSocket(params.socketId, params.clientId);
      this.markDirty();
      this.broadcastSnapshot(room);
      return { ok: false, pending: true, roomId: room.roomId, roomTitle: room.title, code: room.code, error: 'APPROVAL_REQUIRED' };
    }

    const admitted = this.admitMember(room, {
      clientId: params.clientId,
      displayName: params.displayName,
      asSpectator: params.asSpectator,
      connected: true,
    });
    if (!admitted.ok) return admitted;

    room.bindSocket(params.socketId, params.clientId);
    this.markDirty();

    this.io.emitToRoom(room.roomId, 'room:participant-joined', {
      roomId: room.roomId,
      participants: room.participants,
      serverTimestamp: Date.now(),
    });
    this.notifyDirectory();

    return { ok: true, room, snapshot: room.snapshotEnvelope(params.clientId) };
  }

  respondJoinRequest(roomId: string, ownerClientId: string, targetClientId: string, approve: boolean): {
    ok: boolean;
    error?: string;
    room?: ManagedRoom;
    approvedSocketId?: string;
    snapshot?: RoomSnapshotEnvelope;
  } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.ownerClientId !== ownerClientId) return { ok: false, error: 'OWNER_ONLY' };

    const reqIdx = room.joinRequests.findIndex((r) => r.clientId === targetClientId);
    if (reqIdx < 0) return { ok: false, error: 'REQUEST_NOT_FOUND' };
    const [req] = room.joinRequests.splice(reqIdx, 1);
    const pendingSock = room.takePendingSocket(targetClientId);

    if (!approve || !req) {
      if (pendingSock) {
        this.io.emitToClient(pendingSock, 'room:join-declined', { roomId: room.roomId, roomTitle: room.title });
      }
      this.broadcastSnapshot(room);
      this.markDirty();
      return { ok: true };
    }

    const admitted = this.admitMember(room, {
      clientId: req.clientId,
      displayName: req.displayName,
      asSpectator: req.asSpectator,
      connected: Boolean(pendingSock),
    });
    if (!admitted.ok) {
      if (pendingSock) {
        this.io.emitToClient(pendingSock, 'room:join-declined', {
          roomId: room.roomId,
          roomTitle: room.title,
          reason: admitted.error,
        });
      }
      this.broadcastSnapshot(room);
      this.markDirty();
      return { ok: false, error: admitted.error };
    }

    if (pendingSock) {
      room.bindSocket(pendingSock, req.clientId);
    }
    this.markDirty();
    this.broadcastSnapshot(room);
    return {
      ok: true,
      room,
      approvedSocketId: pendingSock,
      snapshot: room.snapshotEnvelope(req.clientId),
    };
  }

  selectFranchise(roomId: string, clientId: string, franchiseId: string | null, targetClientId?: string): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.auction.phase !== 'LOBBY') return { ok: false, error: 'AUCTION_LOCKED' };

    const actor = room.participant(clientId);
    if (!actor) return { ok: false, error: 'NOT_IN_ROOM' };

    const subject = targetClientId && actor.role === 'OWNER'
      ? room.participant(targetClientId)
      : actor;
    if (!subject) return { ok: false, error: 'NOT_ALLOWED' };

    // Switch to Spectate (no franchise)
    if (!franchiseId || franchiseId === '__SPECTATE__') {
      if (subject.role !== 'OWNER' && !room.spectatorsAllowed) {
        return { ok: false, error: 'SPECTATORS_DISABLED' };
      }
      if (subject.franchiseId) {
        const prev = room.auction.franchise(subject.franchiseId);
        if (prev) prev.human = false;
      }
      subject.franchiseId = null;
      subject.ready = false;
      if (subject.role !== 'OWNER') subject.role = 'SPECTATOR';
      this.markDirty();
      this.broadcastSnapshot(room);
      return { ok: true };
    }

    const takenBy = room.participants.find((p) => p.franchiseId === franchiseId && p.clientId !== subject.clientId);
    if (takenBy) return { ok: false, error: 'FRANCHISE_TAKEN' };

    const fr = room.auction.franchise(franchiseId);
    if (!fr) return { ok: false, error: 'UNKNOWN_FRANCHISE' };

    if (subject.franchiseId) {
      const prev = room.auction.franchise(subject.franchiseId);
      if (prev) prev.human = false;
    }
    subject.franchiseId = franchiseId;
    if (subject.role !== 'OWNER') subject.role = 'PLAYER';
    fr.human = true;
    this.markDirty();

    this.broadcastSnapshot(room);
    return { ok: true };
  }

  setReady(roomId: string, clientId: string, ready: boolean): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    const member = room.participant(clientId);
    if (!member || member.role === 'SPECTATOR' || !member.franchiseId) return { ok: false, error: 'NOT_ALLOWED' };
    member.ready = ready;
    this.markDirty();
    this.io.emitToRoom(room.roomId, 'room:participant-joined', {
      roomId: room.roomId,
      participants: room.participants,
      serverTimestamp: Date.now(),
    });
    return { ok: true };
  }

  startAuction(roomId: string, clientId: string, opts?: { aiFill?: boolean }): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.ownerClientId !== clientId) return { ok: false, error: 'OWNER_ONLY' };
    if (room.auction.phase !== 'LOBBY') return { ok: false, error: 'ALREADY_STARTED' };

    if (typeof opts?.aiFill === 'boolean') {
      room.aiFill = opts.aiFill;
    }
    if (!room.aiFill && room.humanFranchiseIds().size < 2) {
      return { ok: false, error: 'NEED_TWO_TEAMS_WITHOUT_AI' };
    }

    const before = room.auction.sequence;
    room.auction.start(Date.now());
    this.emitNewEvents(room, before);
    this.broadcastSnapshot(room);
    this.notifyDirectory();
    this.markDirty();
    return { ok: true };
  }

  leaveRoom(roomId: string, clientId: string): { ok: boolean } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false };

    const pendingIdx = room.joinRequests.findIndex((r) => r.clientId === clientId);
    if (pendingIdx >= 0) {
      room.joinRequests.splice(pendingIdx, 1);
      room.takePendingSocket(clientId);
      this.broadcastSnapshot(room);
      this.markDirty();
    }

    const member = room.participant(clientId);
    if (!member) return { ok: true };

    if (room.auction.phase === 'LOBBY') {
      if (member.role === 'OWNER') {
        this.io.emitToRoom(room.roomId, 'room:closed', { roomId: room.roomId, reason: 'The host closed the room.' });
        this.rooms.delete(room.roomId);
        this.byCode.delete(room.code);
        this.markDirty();
        this.flushPersistence();
        this.notifyDirectory();
        return { ok: true };
      }
      if (member.franchiseId) {
        const fr = room.auction.franchise(member.franchiseId);
        if (fr) fr.human = false;
      }
      room.participants = room.participants.filter((p) => p.clientId !== clientId);
      this.broadcastSnapshot(room);
      this.markDirty();
      this.notifyDirectory();
      return { ok: true };
    }

    member.connected = false;
    this.broadcastSnapshot(room);
    this.notifyDirectory();
    return { ok: true };
  }

  handleBid(params: {
    roomId: string;
    clientId: string;
    amount: number;
    commandId: string;
    expectedSequence?: number;
  }): BidResult | { ok: false; reason: string } {
    if (!this.limiter.allow(`bid:${params.clientId}`, 20, 5_000)) {
      return { ok: false, reason: 'RATE_LIMITED' };
    }
    const room = this.rooms.get(params.roomId);
    if (!room) return { ok: false, reason: 'ROOM_NOT_FOUND' };
    const member = room.participant(params.clientId);
    if (!member || member.role === 'SPECTATOR' || !member.franchiseId) {
      return { ok: false, reason: 'NOT_AUTHORIZED' };
    }

    const before = room.auction.sequence;
    const res = room.auction.bid({
      franchiseId: member.franchiseId,
      amount: params.amount,
      commandId: params.commandId,
      now: Date.now(),
      expectedSequence: params.expectedSequence,
    });
    this.emitNewEvents(room, before);
    if (res.ok && !res.duplicate) this.markDirty();
    return res;
  }

  handlePass(params: { roomId: string; clientId: string; commandId: string }): ActionResult | { ok: false; reason: string } {
    const room = this.rooms.get(params.roomId);
    if (!room) return { ok: false, reason: 'ROOM_NOT_FOUND' };
    const member = room.participant(params.clientId);
    if (!member || member.role === 'SPECTATOR' || !member.franchiseId) {
      return { ok: false, reason: 'NOT_AUTHORIZED' };
    }
    const before = room.auction.sequence;
    const res = room.auction.passLot({
      franchiseId: member.franchiseId,
      commandId: params.commandId,
      now: Date.now(),
    });
    this.emitNewEvents(room, before);
    if (res.ok && !res.duplicate) {
      this.broadcastSnapshot(room);
      this.markDirty();
    }
    return res;
  }

  handleRtm(params: {
    roomId: string;
    clientId: string;
    action: 'DECISION' | 'RAISE' | 'MATCH';
    exercise?: boolean;
    raiseTo?: number | null;
    match?: boolean;
    commandId: string;
  }): ActionResult | { ok: false; reason: string } {
    const room = this.rooms.get(params.roomId);
    if (!room) return { ok: false, reason: 'ROOM_NOT_FOUND' };
    const member = room.participant(params.clientId);
    if (!member || member.role === 'SPECTATOR' || !member.franchiseId) {
      return { ok: false, reason: 'NOT_AUTHORIZED' };
    }

    const now = Date.now();
    const before = room.auction.sequence;
    let res: ActionResult;
    if (params.action === 'DECISION') {
      res = room.auction.rtmDecision({ franchiseId: member.franchiseId, exercise: Boolean(params.exercise), commandId: params.commandId, now });
    } else if (params.action === 'RAISE') {
      res = room.auction.rtmRaise({ franchiseId: member.franchiseId, raiseTo: params.raiseTo ?? null, commandId: params.commandId, now });
    } else {
      res = room.auction.rtmMatch({ franchiseId: member.franchiseId, match: Boolean(params.match), commandId: params.commandId, now });
    }
    this.emitNewEvents(room, before);
    if (res.ok && !res.duplicate) {
      this.broadcastSnapshot(room);
      this.markDirty();
    }
    return res;
  }

  handleRecall(params: { roomId: string; clientId: string; playerId: string; commandId: string }): ActionResult | { ok: false; reason: string } {
    const room = this.rooms.get(params.roomId);
    if (!room) return { ok: false, reason: 'ROOM_NOT_FOUND' };
    const member = room.participant(params.clientId);
    if (!member || member.role === 'SPECTATOR' || !member.franchiseId) return { ok: false, reason: 'NOT_AUTHORIZED' };

    const before = room.auction.sequence;
    const res = room.auction.recallPlayer({ franchiseId: member.franchiseId, playerId: params.playerId, commandId: params.commandId, now: Date.now() });
    this.emitNewEvents(room, before);
    if (res.ok) {
      this.broadcastSnapshot(room);
      this.markDirty();
    }
    return res;
  }

  startAccelerated(roomId: string, clientId: string, includeAll = false): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.ownerClientId !== clientId) return { ok: false, error: 'OWNER_ONLY' };
    const before = room.auction.sequence;
    room.auction.startAccelerated(Date.now(), includeAll);
    this.emitNewEvents(room, before);
    this.broadcastSnapshot(room);
    this.notifyDirectory();
    this.markDirty();
    return { ok: true };
  }

  pauseOrResume(roomId: string, clientId: string, pause: boolean): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.ownerClientId !== clientId) return { ok: false, error: 'OWNER_ONLY' };
    const before = room.auction.sequence;
    const changed = pause ? room.auction.pause(Date.now()) : room.auction.resume(Date.now());
    if (!changed) return { ok: false, error: 'INVALID_STATE' };
    this.emitNewEvents(room, before);
    this.broadcastSnapshot(room);
    this.notifyDirectory();
    this.markDirty();
    return { ok: true };
  }

  sendChat(roomId: string, clientId: string, rawText: string): { ok: boolean; error?: string; msg?: ChatMessage } {
    if (!this.limiter.allow(`chat:${clientId}`, 8, 10_000)) return { ok: false, error: 'RATE_LIMITED' };
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    const member = room.participant(clientId);
    if (!member) return { ok: false, error: 'NOT_IN_ROOM' };
    if (member.muted) return { ok: false, error: 'MUTED' };
    const text = sanitizeText(rawText);
    if (!text) return { ok: false, error: 'EMPTY_MESSAGE' };
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      clientId,
      displayName: member.displayName,
      franchiseId: member.franchiseId,
      text,
      at: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.shift();
    this.io.emitToRoom(room.roomId, 'chat:message', msg);
    this.markDirty();
    return { ok: true, msg };
  }

  moderate(roomId: string, ownerClientId: string, targetClientId: string, action: 'MUTE' | 'UNMUTE' | 'KICK'): { ok: boolean; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'ROOM_NOT_FOUND' };
    if (room.ownerClientId !== ownerClientId) return { ok: false, error: 'OWNER_ONLY' };
    if (targetClientId === ownerClientId) return { ok: false, error: 'CANNOT_MODERATE_OWNER' };
    const target = room.participant(targetClientId);
    if (!target) return { ok: false, error: 'NOT_IN_ROOM' };

    if (action === 'MUTE') target.muted = true;
    else if (action === 'UNMUTE') target.muted = false;
    else if (action === 'KICK') {
      const sock = room.socketFor(targetClientId);
      room.kickClient(targetClientId);
      if (sock) this.io.emitToClient(sock, 'room:kicked', { roomId: room.roomId });
    }
    this.broadcastSnapshot(room);
    this.notifyDirectory();
    this.markDirty();
    return { ok: true };
  }

  requestSnapshot(roomId: string, clientId: string, lastSequence?: number): { snapshot?: RoomSnapshotEnvelope; missedEvents?: AuctionEvent[]; error?: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'ROOM_NOT_FOUND' };
    if (!room.participant(clientId)) return { error: 'NOT_IN_ROOM' };

    if (typeof lastSequence === 'number' && lastSequence >= 0) {
      const oldestRetained = room.auction.events[0]?.sequence ?? 0;
      if (lastSequence >= oldestRetained - 1 && lastSequence <= room.auction.sequence) {
        const missed = room.auction.events.filter((e) => e.sequence > lastSequence);
        return { missedEvents: missed, snapshot: room.snapshotEnvelope(clientId) };
      }
    }
    return { snapshot: room.snapshotEnvelope(clientId) };
  }

  handleDisconnect(socketId: string): void {
    let dirChanged = false;
    for (const room of this.rooms.values()) {
      const clientId = room.unbindSocket(socketId);
      if (clientId) {
        dirChanged = true;
        this.io.emitToRoom(room.roomId, 'room:connection-status', {
          roomId: room.roomId,
          clientId,
          connected: false,
          participants: room.participants,
          serverTimestamp: Date.now(),
        });
      }
    }
    if (dirChanged) this.notifyDirectory();
  }

  private tickAll(): void {
    const now = Date.now();
    let dirChanged = false;
    for (const room of this.rooms.values()) {
      if (room.auction.phase === 'LOBBY' && !room.hasAnySocket() && now - room.createdAt > 20_000) {
        let changed = false;
        for (const p of room.participants) {
          if (p.connected) { p.connected = false; changed = true; }
        }
        if (changed) dirChanged = true;
      }
      const a = room.auction;
      if (a.phase === 'LOBBY' || a.phase === 'COMPLETE' || a.phase === 'PAUSED') continue;

      const before = a.sequence;
      a.tick(now);

      if (room.aiFill) {
        const humanIds = room.humanFranchiseIds();
        if (a.sequence !== room.lastAiSeq) {
          room.lastAiSeq = a.sequence;
          if (a.phase === 'LIVE') {
            room.nextAiAt = now + nextAiBidDelayMs(a, humanIds, room.aiDifficulty);
          } else if (a.phase === 'RTM') {
            room.nextAiAt = now + 2200;
          }
        }
        if (now >= room.nextAiAt) {
          if (a.phase === 'LIVE') {
            const pick = pickRealisticAiBid(a, humanIds, now, room.aiDifficulty);
            if (pick) {
              a.bid({ franchiseId: pick.franchiseId, amount: pick.amount, commandId: room.nextCmd(`ai-${pick.franchiseId}`), now });
              room.lastAiSeq = a.sequence;
              room.nextAiAt = now + nextAiBidDelayMs(a, humanIds, room.aiDifficulty);
            } else {
              room.nextAiAt = now + 2000;
            }
          } else if (a.phase === 'RTM' && a.rtm) {
            const actorId = a.rtm.stage === 'RAISE' ? a.rtm.provisionalWinnerId : a.rtm.formerFranchiseId;
            if (!humanIds.has(actorId)) {
              const dec = decideRtm(a, actorId, room.aiDifficulty);
              if (dec) {
                if (dec.stage === 'DECISION') {
                  a.rtmDecision({ franchiseId: actorId, exercise: dec.exercise, commandId: room.nextCmd('ai-rtm'), now });
                } else if (dec.stage === 'RAISE') {
                  a.rtmRaise({ franchiseId: actorId, raiseTo: dec.raiseTo, commandId: room.nextCmd('ai-rtm'), now });
                } else if (dec.stage === 'MATCH') {
                  a.rtmMatch({ franchiseId: actorId, match: dec.match, commandId: room.nextCmd('ai-rtm'), now });
                }
                room.lastAiSeq = a.sequence;
                room.nextAiAt = now + 2200;
              }
            }
          }
        }
      }

      if (a.sequence !== before) {
        this.emitNewEvents(room, before);
        if ((a.phase as string) === 'COMPLETE') dirChanged = true;
        this.markDirty();
      }
    }
    if (dirChanged) this.notifyDirectory();
  }

  private broadcastSnapshot(room: ManagedRoom): void {
    for (const p of room.participants) {
      const sock = room.socketFor(p.clientId);
      if (sock) {
        this.io.emitToClient(sock, 'room:snapshot', room.snapshotEnvelope(p.clientId));
      }
    }
  }

  private emitNewEvents(room: ManagedRoom, prevSeq: number): void {
    const fresh = room.auction.events.filter((e) => e.sequence > prevSeq);
    if (fresh.length === 0) return;

    for (const ev of fresh) {
      const envelope = {
        eventId: `${room.roomId}:${ev.sequence}`,
        roomId: room.roomId,
        auctionId: room.roomId,
        sequence: ev.sequence,
        eventType: ev.type,
        serverTimestamp: ev.at,
        rulesetVersion: room.auction.ruleset.version,
        payload: ev.payload,
      };

      let channel = 'auction:event';
      switch (ev.type) {
        case 'LOT_OPENED': channel = 'auction:countdown-started'; break;
        case 'BID_ACCEPTED': channel = 'auction:bid-accepted'; break;
        case 'BID_REJECTED': channel = 'auction:bid-rejected'; break;
        case 'TIMER_EXTENDED': channel = 'auction:timer-extended'; break;
        case 'PLAYER_SOLD': channel = 'auction:player-sold'; break;
        case 'PLAYER_UNSOLD': channel = 'auction:player-unsold'; break;
        case 'RTM_OPENED':
        case 'RTM_EXERCISED':
        case 'RTM_RAISED':
        case 'RTM_MATCHED':
        case 'RTM_DECLINED':
        case 'RTM_PASSED':
          channel = 'auction:rtm-window';
          break;
        case 'AUCTION_PAUSED': channel = 'auction:paused'; break;
        case 'AUCTION_RESUMED': channel = 'auction:resumed'; break;
        case 'AUCTION_COMPLETED': channel = 'auction:completed'; break;
      }

      this.io.emitToRoom(room.roomId, channel, envelope);
      // Also emit unified event stream for state sync
      this.io.emitToRoom(room.roomId, 'auction:event', envelope);
    }

    // Send fresh snapshot whenever state transitions between major phases or lots
    if (fresh.some((e) =>
      e.type === 'LOT_OPENED'
      || e.type === 'PLAYER_SOLD'
      || e.type === 'PLAYER_UNSOLD'
      || e.type === 'RTM_OPENED'
      || e.type === 'RTM_EXERCISED'
      || e.type === 'RTM_RAISED'
      || e.type === 'RTM_MATCHED'
      || e.type === 'RTM_DECLINED'
      || e.type === 'RTM_PASSED'
      || e.type === 'ACCELERATED_PREP_OPENED'
      || e.type === 'ACCELERATED_STARTED'
      || e.type === 'AUCTION_COMPLETED'
    )) {
      this.broadcastSnapshot(room);
    }
  }
}
