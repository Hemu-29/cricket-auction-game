import http from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { SEASON_CATALOGUE } from '@cricket/engine';
import type { RoomConfigPayload } from './protocol';
import { RoomManager } from './room';
import { RoomStore } from './store';

export interface ServerBundle {
  app: express.Express;
  httpServer: http.Server;
  io: Server;
  rooms: RoomManager;
  close(): Promise<void>;
}

export function createAuctionServer(opts: { storePath?: string | null; tickMs?: number } = {}): ServerBundle {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '64kb' }));

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  const store = new RoomStore(opts.storePath === undefined ? undefined : opts.storePath);
  const rooms = new RoomManager(store, {
    emitToRoom: (roomId, event, data) => { io.to(roomId).emit(event, data); },
    emitToClient: (socketId, event, data) => { io.to(socketId).emit(event, data); },
  });

  // REST endpoints: catalogue, public rooms, quick-join, create room
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  app.get('/api/catalogue', (_req, res) => {
    res.json({ seasons: SEASON_CATALOGUE });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: rooms.listPublicRooms() });
  });

  app.post('/api/rooms', (req, res) => {
    const body = req.body as RoomConfigPayload;
    if (!body || !body.clientId || !body.seasonId) {
      res.status(400).json({ error: 'Missing required room fields' });
      return;
    }
    const created = rooms.createRoom(body);
    if ('error' in created) {
      res.status(429).json({ error: created.error });
      return;
    }
    res.status(201).json({
      roomId: created.room.roomId,
      code: created.room.code,
      inviteToken: created.ownerToken,
      summary: created.room.publicSummary(),
    });
  });

  app.get('/api/rooms/:codeOrId', (req, res) => {
    const room = rooms.getRoom(req.params.codeOrId);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({ summary: room.publicSummary() });
  });

  // Socket.IO realtime protocol (Spec §9)
  io.on('connection', (socket) => {
    let activeRoomId: string | null = null;
    let activeClientId: string | null = null;

    socket.on('room:join', (payload: {
      roomId?: string;
      code?: string;
      inviteToken?: string;
      clientId: string;
      displayName: string;
      asSpectator?: boolean;
    }, ack?: (res: unknown) => void) => {
      const target = payload?.roomId || payload?.code;
      if (!target || !payload?.clientId) {
        ack?.({ ok: false, error: 'INVALID_PAYLOAD' });
        return;
      }
      if (activeRoomId && activeRoomId !== target) {
        socket.leave(activeRoomId);
      }
      const res = rooms.joinRoom({
        roomIdOrCode: target,
        inviteToken: payload.inviteToken,
        clientId: payload.clientId,
        displayName: payload.displayName,
        asSpectator: payload.asSpectator,
        socketId: socket.id,
      });
      if (!res.ok) {
        ack?.(res);
        return;
      }
      activeRoomId = res.room.roomId;
      activeClientId = payload.clientId;
      socket.join(res.room.roomId);
      socket.emit('room:snapshot', res.snapshot);
      ack?.({ ok: true, snapshot: res.snapshot });
    });

    socket.on('franchise:select', (payload: { franchiseId: string; targetClientId?: string }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.selectFranchise(activeRoomId, activeClientId, payload.franchiseId, payload.targetClientId));
    });

    socket.on('auction:ready', (payload: { ready: boolean }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.setReady(activeRoomId, activeClientId, Boolean(payload?.ready)));
    });

    socket.on('auction:start', (_payload: unknown, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.startAuction(activeRoomId, activeClientId));
    });

    socket.on('player:bid', (payload: {
      roomId?: string;
      amount: number;
      idempotencyKey: string;
      expectedSequence?: number;
    }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, reason: 'NOT_IN_ROOM' }); return; }
      if (payload.roomId && payload.roomId !== activeRoomId) {
        ack?.({ ok: false, reason: 'ROOM_MISMATCH' });
        return;
      }
      const res = rooms.handleBid({
        roomId: activeRoomId,
        clientId: activeClientId,
        amount: payload.amount,
        commandId: payload.idempotencyKey,
        expectedSequence: payload.expectedSequence,
      });
      ack?.(res);
    });

    socket.on('auction:rtm', (payload: {
      action: 'DECISION' | 'RAISE' | 'MATCH';
      exercise?: boolean;
      raiseTo?: number | null;
      match?: boolean;
      idempotencyKey: string;
    }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, reason: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.handleRtm({
        roomId: activeRoomId,
        clientId: activeClientId,
        action: payload.action,
        exercise: payload.exercise,
        raiseTo: payload.raiseTo,
        match: payload.match,
        commandId: payload.idempotencyKey,
      }));
    });

    socket.on('auction:recall', (payload: { playerId: string; idempotencyKey: string }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, reason: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.handleRecall({
        roomId: activeRoomId,
        clientId: activeClientId,
        playerId: payload.playerId,
        commandId: payload.idempotencyKey,
      }));
    });

    socket.on('auction:start-accelerated', (payload: { includeAll?: boolean }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.startAccelerated(activeRoomId, activeClientId, Boolean(payload?.includeAll)));
    });

    socket.on('auction:pause', (_payload: unknown, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.pauseOrResume(activeRoomId, activeClientId, true));
    });

    socket.on('auction:resume', (_payload: unknown, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.pauseOrResume(activeRoomId, activeClientId, false));
    });

    socket.on('auction:request-snapshot', (payload: { lastSequence?: number }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ error: 'NOT_IN_ROOM' }); return; }
      const res = rooms.requestSnapshot(activeRoomId, activeClientId, payload?.lastSequence);
      if (res.snapshot) socket.emit('room:snapshot', res.snapshot);
      ack?.(res);
    });

    socket.on('chat:send', (payload: { message: string }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.sendChat(activeRoomId, activeClientId, String(payload?.message ?? '')));
    });

    socket.on('room:moderate', (payload: { targetClientId: string; action: 'MUTE' | 'UNMUTE' | 'KICK' }, ack?: (res: unknown) => void) => {
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.moderate(activeRoomId, activeClientId, payload.targetClientId, payload.action));
    });

    socket.on('disconnect', () => {
      rooms.handleDisconnect(socket.id);
    });
  });

  rooms.startLoop(opts.tickMs ?? 200);

  return {
    app,
    httpServer,
    io,
    rooms,
    async close() {
      rooms.stopLoop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    },
  };
}
