import { describe, expect, it } from 'vitest';
import {
  Auction, SAMPLE_FRANCHISES, SAMPLE_RULESET, decideBid, formatLakh, generateSamplePlayers,
  incrementAt, isOnLadder, nextPrice,
} from '../src';
import type { Player, Ruleset } from '../src';

const T = SAMPLE_RULESET.increments;
const mkPlayer = (o: Partial<Player> = {}): Player => ({
  id: 'x1', name: 'Test Player', role: 'BAT', overseas: false, capped: true, nation: 'Home', rating: 70, basePrice: 50, tag: '', ...o,
});
function make(players: Player[], rs: Partial<Ruleset> = {}) {
  const a = new Auction({ ruleset: { ...SAMPLE_RULESET, ...rs }, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
  a.start(0);
  return a;
}

describe('increment ladder', () => {
  it('uses the right step at every boundary', () => {
    expect(incrementAt(20, T)).toBe(5);
    expect(incrementAt(95, T)).toBe(5);
    expect(incrementAt(100, T)).toBe(10);
    expect(incrementAt(190, T)).toBe(10);
    expect(incrementAt(200, T)).toBe(20);
    expect(incrementAt(499, T)).toBe(20);
    expect(incrementAt(500, T)).toBe(25);
  });
  it('walks across boundaries without drifting off-ladder', () => {
    expect(nextPrice(95, T)).toBe(100);
    expect(nextPrice(100, T)).toBe(110);
    expect(isOnLadder(110, 50, T)).toBe(true);
    expect(isOnLadder(112, 50, T)).toBe(false);
  });
  it('formats lakh and crore', () => {
    expect(formatLakh(20)).toBe('₹20 L');
    expect(formatLakh(1250)).toBe('₹12.5 Cr');
    expect(formatLakh(2000)).toBe('₹20 Cr');
  });
});

describe('bid validation', () => {
  it('accepts the opening bid at base price and rejects below it', () => {
    const a = make([mkPlayer()]);
    expect(a.bid({ franchiseId: 'har', amount: 45, commandId: 'c0', now: 100 })).toMatchObject({ ok: false, reason: 'BELOW_MINIMUM' });
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 'c1', now: 200 })).toMatchObject({ ok: true });
  });
  it('rejects off-ladder amounts and self-outbidding', () => {
    const a = make([mkPlayer()]);
    a.bid({ franchiseId: 'har', amount: 50, commandId: 'a', now: 10 });
    expect(a.bid({ franchiseId: 'sol', amount: 57, commandId: 'b', now: 20 })).toMatchObject({ ok: false, reason: 'INVALID_INCREMENT' });
    expect(a.bid({ franchiseId: 'har', amount: 55, commandId: 'c', now: 30 })).toMatchObject({ ok: false, reason: 'ALREADY_LEADING' });
  });
  it('lets only one of two near-simultaneous equal bids win', () => {
    const a = make([mkPlayer()]);
    const r1 = a.bid({ franchiseId: 'har', amount: 50, commandId: 'k1', now: 10 });
    const r2 = a.bid({ franchiseId: 'sol', amount: 50, commandId: 'k2', now: 10 });
    expect(r1.ok).toBe(true);
    expect(r2).toMatchObject({ ok: false, reason: 'BELOW_MINIMUM' });
    expect(a.live!.leader).toBe('har');
  });
  it('is idempotent per command id', () => {
    const a = make([mkPlayer()]);
    const r1 = a.bid({ franchiseId: 'har', amount: 50, commandId: 'same', now: 10 });
    const seq = a.sequence;
    const r2 = a.bid({ franchiseId: 'har', amount: 50, commandId: 'same', now: 11 });
    expect(r1.ok && r2.ok && r2.duplicate).toBe(true);
    expect(a.sequence).toBe(seq);
  });
  it('rejects stale versions and late bids', () => {
    const a = make([mkPlayer()]);
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 's', now: 10, expectedSequence: 0 })).toMatchObject({ reason: 'STALE_VERSION' });
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 'late', now: 12000 })).toMatchObject({ reason: 'DEADLINE_PASSED' });
  });
  it('enforces purse', () => {
    const a = make([mkPlayer({ basePrice: 200 })], { purse: 150 });
    expect(a.bid({ franchiseId: 'har', amount: 200, commandId: 'p', now: 1 })).toMatchObject({ reason: 'INSUFFICIENT_PURSE' });
  });
  it('enforces overseas and squad limits', () => {
    const a = make([mkPlayer({ id: 'o1', overseas: true }), mkPlayer({ id: 'o2', overseas: true })], { overseasMax: 1, squadMax: 1 });
    a.bid({ franchiseId: 'har', amount: 50, commandId: '1', now: 1 });
    a.tick(20000);
    a.tick(20000 + 4000);
    expect(a.live?.playerId).toBe('o2');
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: '2', now: 25000 })).toMatchObject({ reason: 'SQUAD_FULL' });
  });
});

describe('timer and results', () => {
  it('extends the deadline on a late bid but never shortens it', () => {
    const a = make([mkPlayer()]);
    a.bid({ franchiseId: 'har', amount: 50, commandId: '1', now: 1000 });
    expect(a.live!.deadline).toBe(12000);
    a.bid({ franchiseId: 'sol', amount: 55, commandId: '2', now: 8000 });
    expect(a.live!.deadline).toBe(16000);
  });
  it('sells to the leader and deducts the purse exactly once', () => {
    const a = make([mkPlayer(), mkPlayer({ id: 'x2' })]);
    a.bid({ franchiseId: 'har', amount: 50, commandId: '1', now: 1000 });
    a.bid({ franchiseId: 'sol', amount: 55, commandId: '2', now: 2000 });
    a.tick(11999);
    expect(a.results).toHaveLength(0);
    a.tick(12000);
    expect(a.results[0]).toMatchObject({ outcome: 'SOLD', franchiseId: 'sol', price: 55 });
    expect(a.franchise('sol')!.purse).toBe(SAMPLE_RULESET.purse - 55);
    expect(a.franchise('har')!.purse).toBe(SAMPLE_RULESET.purse);
    a.tick(12000);
    expect(a.results).toHaveLength(1);
  });
  it('marks a lot unsold when nobody bids, and completes the auction', () => {
    const a = make([mkPlayer()]);
    a.tick(12000);
    expect(a.results[0]).toMatchObject({ outcome: 'UNSOLD' });
    a.tick(12000 + 3500);
    expect(a.phase).toBe('COMPLETE');
  });
  it('emits strictly increasing sequence numbers', () => {
    const a = make([mkPlayer()]);
    a.bid({ franchiseId: 'har', amount: 50, commandId: '1', now: 1 });
    a.tick(99999);
    const seqs = a.events.map((e) => e.sequence);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
    expect(new Set(seqs).size).toBe(seqs.length);
  });
});

function runFullAuction(seed: number) {
  const players = generateSamplePlayers(100, 5);
  const a = new Auction({ ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, seed });
  let now = 0;
  a.start(now);
  let n = 0;
  while (a.phase !== 'COMPLETE' && n++ < 200000) {
    for (const f of a.franchises) {
      const amt = decideBid(a, f.id, now);
      if (amt !== null) a.bid({ franchiseId: f.id, amount: amt, commandId: `${f.id}-${n}-${amt}`, now });
    }
    now += 500;
    a.tick(now);
  }
  return a;
}

describe('AI auction simulation', () => {
  it('completes with legal squads and consistent money', () => {
    const a = runFullAuction(7);
    expect(a.phase).toBe('COMPLETE');
    expect(a.results).toHaveLength(100);
    expect(new Set(a.results.map((r) => r.playerId)).size).toBe(100);
    let soldTotal = 0;
    for (const f of a.franchises) {
      const r = a.squadReport(f.id);
      expect(f.purse).toBeGreaterThanOrEqual(0);
      expect(r.withinMaximum && r.overseasOk).toBe(true);
      expect(f.purse + r.spent).toBe(SAMPLE_RULESET.purse);
      soldTotal += r.spent;
    }
    expect(soldTotal).toBe(a.results.reduce((s, r) => s + (r.price ?? 0), 0));
  });
  it('is reproducible from the seed', () => {
    const a = runFullAuction(11);
    const b = runFullAuction(11);
    expect(b.results).toEqual(a.results);
    expect(runFullAuction(12).results).not.toEqual(a.results);
  });
});
