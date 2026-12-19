import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

  // Serve built web bundle on non-API routes so port 4000 never fails with "Cannot GET /"
  const webDistDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  const indexHtml = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(webDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  }

  // Socket.IO realtime protocol (Spec §9)
  io.on('connection', (socket) => {
    const data = socket.data as { activeRoomId?: string | null; activeClientId?: string | null; pendingRoomId?: string | null };
    const ctx = () => ({ activeRoomId: data.activeRoomId ?? null, activeClientId: data.activeClientId ?? null });

    socket.on('rooms:subscribe', () => {
      socket.join('lobby:browser');
      socket.emit('rooms:updated', rooms.listPublicRooms());
    });

    socket.on('rooms:unsubscribe', () => {
      socket.leave('lobby:browser');
    });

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
      if (data.activeRoomId && data.activeRoomId !== target) {
        socket.leave(data.activeRoomId);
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
        if (res.pending) {
          data.activeClientId = payload.clientId;
          data.pendingRoomId = res.roomId ?? null;
          socket.emit('room:join-pending', {
            roomTitle: res.roomTitle,
            code: res.code,
          });
        }
        ack?.(res);
        return;
      }
      data.activeRoomId = res.room.roomId;
      data.activeClientId = payload.clientId;
      data.pendingRoomId = null;
      socket.join(res.room.roomId);
      socket.emit('room:snapshot', res.snapshot);
      ack?.({ ok: true, snapshot: res.snapshot });
    });

    socket.on('room:join-response', (payload: { targetClientId: string; approve: boolean }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      const res = rooms.respondJoinRequest(activeRoomId, activeClientId, payload.targetClientId, Boolean(payload.approve));
      if (res.ok && res.approvedSocketId && res.room && res.snapshot) {
        const targetSock = io.sockets.sockets.get(res.approvedSocketId);
        if (targetSock) {
          const td = targetSock.data as { activeRoomId?: string | null; activeClientId?: string | null };
          td.activeRoomId = res.room.roomId;
          td.activeClientId = payload.targetClientId;
          targetSock.join(res.room.roomId);
          targetSock.emit('room:join-approved', res.snapshot);
          targetSock.emit('room:snapshot', res.snapshot);
        }
      }
      ack?.({ ok: res.ok, error: res.error });
    });

    socket.on('franchise:select', (payload: { franchiseId: string | null; targetClientId?: string; roomId?: string; clientId?: string }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      const targetRoomId = activeRoomId ?? payload?.roomId ?? null;
      const targetUserId = activeClientId ?? payload?.clientId ?? null;
      if (!targetRoomId || !targetUserId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      if (!activeRoomId && targetRoomId) {
        const rm = rooms.getRoom(targetRoomId);
        if (rm?.participant(targetUserId)) {
          data.activeRoomId = rm.roomId;
          data.activeClientId = targetUserId;
          rm.bindSocket(socket.id, targetUserId);
          socket.join(rm.roomId);
        }
      }
      ack?.(rooms.selectFranchise(targetRoomId, targetUserId, payload.franchiseId, payload.targetClientId));
    });

    socket.on('auction:ready', (payload: { ready: boolean; roomId?: string; clientId?: string }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      const targetRoomId = activeRoomId ?? payload?.roomId ?? null;
      const targetUserId = activeClientId ?? payload?.clientId ?? null;
      if (!targetRoomId || !targetUserId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      if (!activeRoomId && targetRoomId) {
        const rm = rooms.getRoom(targetRoomId);
        if (rm?.participant(targetUserId)) {
          data.activeRoomId = rm.roomId;
          data.activeClientId = targetUserId;
          rm.bindSocket(socket.id, targetUserId);
          socket.join(rm.roomId);
        }
      }
      ack?.(rooms.setReady(targetRoomId, targetUserId, Boolean(payload?.ready)));
    });

    socket.on('auction:start', (payload: { aiFill?: boolean } | undefined, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.startAuction(activeRoomId, activeClientId, { aiFill: payload?.aiFill }));
    });

    socket.on('player:bid', (payload: {
      roomId?: string;
      amount: number;
      idempotencyKey: string;
      expectedSequence?: number;
    }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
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

    socket.on('auction:pass', (payload: { idempotencyKey: string }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, reason: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.handlePass({
        roomId: activeRoomId,
        clientId: activeClientId,
        commandId: payload?.idempotencyKey ?? `${activeClientId}-pass-${Date.now()}`,
      }));
    });

    socket.on('auction:rtm', (payload: {
      action: 'DECISION' | 'RAISE' | 'MATCH';
      exercise?: boolean;
      raiseTo?: number | null;
      match?: boolean;
      idempotencyKey: string;
    }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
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
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, reason: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.handleRecall({
        roomId: activeRoomId,
        clientId: activeClientId,
        playerId: payload.playerId,
        commandId: payload.idempotencyKey,
      }));
    });

    socket.on('auction:start-accelerated', (payload: { includeAll?: boolean }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.startAccelerated(activeRoomId, activeClientId, Boolean(payload?.includeAll)));
    });

    socket.on('auction:pause', (_payload: unknown, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.pauseOrResume(activeRoomId, activeClientId, true));
    });

    socket.on('auction:resume', (_payload: unknown, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      ack?.(rooms.pauseOrResume(activeRoomId, activeClientId, false));
    });

    socket.on('auction:request-snapshot', (payload: { lastSequence?: number }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ error: 'NOT_IN_ROOM' }); return; }
      const res = rooms.requestSnapshot(activeRoomId, activeClientId, payload?.lastSequence);
      if (res.snapshot) socket.emit('room:snapshot', res.snapshot);
      ack?.(res);
    });

    socket.on('chat:send', (payload: { message: string; roomId?: string; clientId?: string }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      const targetRoomId = activeRoomId ?? payload?.roomId ?? null;
      const targetUserId = activeClientId ?? payload?.clientId ?? null;
      if (!targetRoomId || !targetUserId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      const rm = rooms.getRoom(targetRoomId);
      if (rm?.participant(targetUserId)) {
        data.activeRoomId = rm.roomId;
        data.activeClientId = targetUserId;
        rm.bindSocket(socket.id, targetUserId);
        socket.join(rm.roomId);
      }
      ack?.(rooms.sendChat(targetRoomId, targetUserId, String(payload?.message ?? '')));
    });

    socket.on('room:moderate', (payload: { targetClientId: string; action: 'MUTE' | 'UNMUTE' | 'KICK' }, ack?: (res: unknown) => void) => {
      const { activeRoomId, activeClientId } = ctx();
      if (!activeRoomId || !activeClientId) { ack?.({ ok: false, error: 'NOT_IN_ROOM' }); return; }
      const room = rooms.getRoom(activeRoomId);
      const targetSockId = payload.action === 'KICK' ? room?.socketFor(payload.targetClientId) : undefined;
      const res = rooms.moderate(activeRoomId, activeClientId, payload.targetClientId, payload.action);
      if (res.ok && targetSockId) {
        const ts = io.sockets.sockets.get(targetSockId);
        if (ts) {
          (ts.data as { activeRoomId?: string | null }).activeRoomId = null;
          ts.leave(activeRoomId);
        }
      }
      ack?.(res);
    });

    socket.on('room:leave', (_payload: unknown, ack?: (res: unknown) => void) => {
      const targetRoomId = data.activeRoomId ?? data.pendingRoomId ?? null;
      const clientId = data.activeClientId ?? null;
      if (targetRoomId && clientId) {
        rooms.leaveRoom(targetRoomId, clientId);
        socket.leave(targetRoomId);
      }
      data.activeRoomId = null;
      data.pendingRoomId = null;
      ack?.({ ok: true });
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
