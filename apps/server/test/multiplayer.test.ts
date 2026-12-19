import { afterEach, describe, expect, it } from 'vitest';
import { io as ioc, type Socket } from 'socket.io-client';
import { createAuctionServer, type ServerBundle } from '../src/app';

const bundles: ServerBundle[] = [];
const sockets: Socket[] = [];

afterEach(async () => {
  for (const s of sockets) s.disconnect();
  sockets.length = 0;
  for (const b of bundles) await b.close();
  bundles.length = 0;
});

async function startTestServer() {
  const b = createAuctionServer({ storePath: null, tickMs: 100 });
  bundles.push(b);
  await new Promise<void>((resolve) => b.httpServer.listen(0, resolve));
  const addr = b.httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { bundle: b, url: `http://127.0.0.1:${port}` };
}

function connectClient(url: string): Promise<Socket> {
  return new Promise((resolve) => {
    const s = ioc(url, { transports: ['websocket'] });
    sockets.push(s);
    s.on('connect', () => resolve(s));
  });
}

function emitAck<T = any>(s: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => s.emit(event, payload, (res: T) => resolve(res)));
}

describe('multiplayer authoritative server', () => {
  it('supports two human franchises bidding, idempotency, and snapshot recovery', async () => {
    const { url } = await startTestServer();
    const createRes = await fetch(`${url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Test Mega Room',
        visibility: 'PUBLIC',
        seasonId: 'sample-mega-v1',
        aiFill: false,
        aiDifficulty: 'competitive',
        spectatorsAllowed: true,
        seed: 101,
        clientId: 'u-host',
        displayName: 'Host',
        preferredFranchiseId: 'har',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();

    // Public room browser exposes safe summary without private inviteToken
    const listRes = await fetch(`${url}/api/rooms`);
    const listJson = await listRes.json();
    expect(listJson.rooms).toHaveLength(1);
    expect(listJson.rooms[0].inviteToken).toBeUndefined();

    const s1 = await connectClient(url);
    const s2 = await connectClient(url);

    const j1 = await emitAck(s1, 'room:join', {
      roomId: created.roomId,
      clientId: 'u-host',
      displayName: 'Host',
    });
    expect(j1.ok).toBe(true);

    const j2 = await emitAck(s2, 'room:join', {
      code: created.code,
      clientId: 'u-p2',
      displayName: 'Player 2',
    });
    expect(j2.ok).toBe(true);

    await emitAck(s2, 'franchise:select', { franchiseId: 'sol' });
    const startRes = await emitAck(s1, 'auction:start', {});
    expect(startRes.ok).toBe(true);

    // Wait for snapshot with live lot
    await new Promise((r) => setTimeout(r, 60));
    const snap = await emitAck(s1, 'auction:request-snapshot', {});
    const minBid = snap.snapshot.auction.live.basePrice;

    // Simultaneous bid from both clients at same opening amount -> only 1 succeeds
    const [b1, b2] = await Promise.all([
      emitAck(s1, 'player:bid', { roomId: created.roomId, amount: minBid, idempotencyKey: 'cmd-1' }),
      emitAck(s2, 'player:bid', { roomId: created.roomId, amount: minBid, idempotencyKey: 'cmd-2' }),
    ]);
    expect(Number(b1.ok) + Number(b2.ok)).toBe(1);

    // Replayed idempotency key returns duplicate without mutating sequence
    const winnerSock = b1.ok ? s1 : s2;
    const dup = await emitAck(winnerSock, 'player:bid', {
      roomId: created.roomId,
      amount: minBid,
      idempotencyKey: b1.ok ? 'cmd-1' : 'cmd-2',
    });
    expect(dup.ok).toBe(true);
    expect(dup.duplicate).toBe(true);

    // Sequence-gap recovery
    const rec = await emitAck(s2, 'auction:request-snapshot', { lastSequence: 0 });
    expect(rec.missedEvents.length).toBeGreaterThanOrEqual(2);
    expect(rec.snapshot.auction.live.bid).toBe(minBid);
  });

  it('isolates rooms and blocks spectators from bidding', async () => {
    const { url } = await startTestServer();
    const mk = async (title: string, clientId: string) => {
      const r = await fetch(`${url}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          visibility: 'PRIVATE',
          seasonId: 'sample-mega-v1',
          aiFill: false,
          aiDifficulty: 'competitive',
          spectatorsAllowed: true,
          seed: 7,
          clientId,
          displayName: clientId,
        }),
      });
      return r.json();
    };

    const roomA = await mk('Room A', 'host-a');
    const roomB = await mk('Room B', 'host-b');

    const sockA = await connectClient(url);
    const sockB = await connectClient(url);
    const specA = await connectClient(url);

    await emitAck(sockA, 'room:join', { roomId: roomA.roomId, clientId: 'host-a', displayName: 'A' });
    await emitAck(sockB, 'room:join', { roomId: roomB.roomId, clientId: 'host-b', displayName: 'B' });
    await emitAck(specA, 'room:join', { roomId: roomA.roomId, clientId: 'spec-1', displayName: 'Spec', asSpectator: true });

    const roomBEvents: unknown[] = [];
    sockB.on('auction:bid-accepted', (e) => roomBEvents.push(e));

    await emitAck(sockA, 'auction:start', {});
    const snapA = await emitAck(sockA, 'auction:request-snapshot', {});
    const minBid = snapA.snapshot.auction.live.basePrice;

    // Spectator cannot bid
    const specBid = await emitAck(specA, 'player:bid', { roomId: roomA.roomId, amount: minBid, idempotencyKey: 's1' });
    expect(specBid.ok).toBe(false);
    expect(specBid.reason).toBe('NOT_AUTHORIZED');

    // Host A bids -> Room B must never receive Room A's bid event
    const hostBid = await emitAck(sockA, 'player:bid', { roomId: roomA.roomId, amount: minBid, idempotencyKey: 'h1' });
    expect(hostBid.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    expect(roomBEvents).toHaveLength(0);
  });
});
