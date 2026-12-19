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
        seasonId: 'ipl-clean-slate-mega',
        aiFill: false,
        aiDifficulty: 'competitive',
        spectatorsAllowed: true,
        seed: 101,
        clientId: 'u-host',
        displayName: 'Host',
        preferredFranchiseId: 'csk',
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

    await emitAck(s2, 'franchise:select', { franchiseId: 'mi' });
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

    // Passing locks only the passer out of bidding on this lot; lot remains live for the other player
    const loserSock = b1.ok ? s2 : s1;
    const passRes = await emitAck(loserSock, 'auction:pass', { idempotencyKey: 'pass-loser' });
    expect(passRes.ok).toBe(true);
    const snapAfterPass = await emitAck(loserSock, 'auction:request-snapshot', {});
    expect(snapAfterPass.snapshot.auction.phase).toBe('LIVE');
    const bidAfterPass = await emitAck(loserSock, 'player:bid', {
      roomId: created.roomId,
      amount: minBid + 50,
      idempotencyKey: 'bid-after-pass',
    });
    expect(bidAfterPass.ok).toBe(false);
    expect(bidAfterPass.reason).toBe('PASSED');

    // Live chat broadcasts across connected room members and respects host mute
    const chatReceived = new Promise<any>((resolve) => s1.once('chat:message', resolve));
    const chatAck = await emitAck(s2, 'chat:send', { roomId: created.roomId, clientId: 'u-p2', message: 'Good luck!' });
    expect(chatAck.ok).toBe(true);
    const chatMsg = await chatReceived;
    expect(chatMsg).toMatchObject({ displayName: 'Player 2', franchiseId: 'mi', text: 'Good luck!' });

    await emitAck(s1, 'room:moderate', { targetClientId: 'u-p2', action: 'MUTE' });
    const mutedChat = await emitAck(s2, 'chat:send', { message: 'Blocked?' });
    expect(mutedChat.ok).toBe(false);
    expect(mutedChat.error).toBe('MUTED');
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
          seasonId: 'ipl-clean-slate-mega',
          aiFill: true,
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
    await emitAck(specA, 'room:join', { roomId: roomA.roomId, inviteToken: roomA.inviteToken, clientId: 'spec-1', displayName: 'Spec', asSpectator: true });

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

  it('supports owner spectating, private room join approvals, pre-start removal, and start-time AI choice', async () => {
    const { url } = await startTestServer();
    const createRes = await fetch(`${url}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Private Host Spectate Room',
        visibility: 'PRIVATE',
        seasonId: 'ipl-clean-slate-mega',
        aiFill: true,
        aiDifficulty: 'competitive',
        spectatorsAllowed: true,
        seed: 55,
        clientId: 'host-spec',
        displayName: 'HostSpectator',
        ownerAsSpectator: true,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();

    // Directory exposes both PUBLIC and PRIVATE rooms with visibility badge and no inviteToken
    const listRes = await fetch(`${url}/api/rooms`);
    const listJson = await listRes.json();
    expect(listJson.rooms).toHaveLength(1);
    expect(listJson.rooms[0].visibility).toBe('PRIVATE');
    expect(listJson.rooms[0].inviteToken).toBeUndefined();

    const sHost = await connectClient(url);
    const sReq1 = await connectClient(url);
    const sReq2 = await connectClient(url);
    const sReq3 = await connectClient(url);

    const hostJoin = await emitAck(sHost, 'room:join', {
      roomId: created.roomId,
      clientId: 'host-spec',
      displayName: 'HostSpectator',
    });
    expect(hostJoin.ok).toBe(true);
    expect(hostJoin.snapshot.participants[0]).toMatchObject({ role: 'OWNER', franchiseId: null });

    // Random player joining PRIVATE room without inviteToken gets held pending host approval
    const declinedPromise = new Promise<any>((resolve) => sReq1.once('room:join-declined', resolve));
    const r1Join = await emitAck(sReq1, 'room:join', { code: created.code, clientId: 'u-r1', displayName: 'DeclinedUser' });
    expect(r1Join.ok).toBe(false);
    expect(r1Join.pending).toBe(true);

    const r2Approved = new Promise<any>((resolve) => sReq2.once('room:join-approved', resolve));
    const r2Join = await emitAck(sReq2, 'room:join', { code: created.code, clientId: 'u-r2', displayName: 'AcceptedUser' });
    expect(r2Join.pending).toBe(true);

    const r3Approved = new Promise<any>((resolve) => sReq3.once('room:join-approved', resolve));
    await emitAck(sReq3, 'room:join', { code: created.code, clientId: 'u-r3', displayName: 'SecondUser' });

    const hostSnap = await emitAck(sHost, 'auction:request-snapshot', {});
    expect(hostSnap.snapshot.joinRequests).toHaveLength(3);

    // Owner declines u-r1 and accepts u-r2 and u-r3
    const decAck = await emitAck(sHost, 'room:join-response', { targetClientId: 'u-r1', approve: false });
    expect(decAck.ok).toBe(true);
    await declinedPromise;

    await emitAck(sHost, 'room:join-response', { targetClientId: 'u-r2', approve: true });
    await emitAck(sHost, 'room:join-response', { targetClientId: 'u-r3', approve: true });
    await r2Approved;
    await r3Approved;

    // Owner removes u-r3 before starting -> frees u-r3's seat
    const kickedPromise = new Promise<void>((resolve) => sReq3.once('room:kicked', () => resolve()));
    const kickAck = await emitAck(sHost, 'room:moderate', { targetClientId: 'u-r3', action: 'KICK' });
    expect(kickAck.ok).toBe(true);
    await kickedPromise;

    // Starting without AI bots fails when only 1 human team (u-r2) has a team (host is spectating)
    const badStart = await emitAck(sHost, 'auction:start', { aiFill: false });
    expect(badStart.ok).toBe(false);
    expect(badStart.error).toBe('NEED_TWO_TEAMS_WITHOUT_AI');

    // Host switches from spectate into a team -> now 2 human teams -> start without AI bots succeeds!
    const pickAck = await emitAck(sHost, 'franchise:select', { franchiseId: 'rcb' });
    expect(pickAck.ok).toBe(true);
    const goodStart = await emitAck(sHost, 'auction:start', { aiFill: false });
    expect(goodStart.ok).toBe(true);
    const afterStart = await emitAck(sHost, 'auction:request-snapshot', {});
    expect(afterStart.snapshot.aiFill).toBe(false);
    expect(afterStart.snapshot.auction.phase).toBe('LIVE');

    // Disconnecting all connected members removes dead/offline room from live directory
    sHost.disconnect();
    sReq2.disconnect();
    await new Promise((r) => setTimeout(r, 60));
    const afterDisconnect = await fetch(`${url}/api/rooms`).then((r) => r.json());
    expect(afterDisconnect.rooms).toHaveLength(0);
  });
});
