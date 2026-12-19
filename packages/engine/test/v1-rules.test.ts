import { describe, expect, it } from 'vitest';
import {
  Auction,
  IPL_2025_RETENTIONS,
  IPL_FRANCHISES,
  IPL_PLAYERS,
  RULESET_2018_MEGA_PARTIAL,
  RULESET_2025_MEGA_PARTIAL,
  SAMPLE_FRANCHISES,
  SAMPLE_RULESET,
  SEASON_CATALOGUE,
  buildAuctionInit,
  buildReplayTimeline,
  createCustomRuleset,
  generateSamplePlayers,
  generateSampleRetentions,
  nextAiBidDelayMs,
  pickRealisticAiBid,
  runDeterministicSimulation,
} from '../src';
import type { Player, RetentionInput, Ruleset } from '../src';

const mkPlayer = (o: Partial<Player> = {}): Player => ({
  id: 'p1',
  name: 'Test Player',
  role: 'BAT',
  overseas: false,
  capped: true,
  nation: 'Home',
  rating: 75,
  basePrice: 100,
  tag: 'Top-order batter',
  ...o,
});

describe('retentions and purse deductions', () => {
  it('applies 2025 retention deduction schedule and reduces RTM allowance', () => {
    const players = [
      mkPlayer({ id: 'r1', capped: true }),
      mkPlayer({ id: 'r2', capped: true }),
      mkPlayer({ id: 'r3', capped: true }),
      mkPlayer({ id: 'r4', capped: false }),
      mkPlayer({ id: 'p5', capped: true }),
    ];
    const retentions: RetentionInput[] = [
      { franchiseId: 'har', playerId: 'r1', retentionType: 'CAPPED' },
      { franchiseId: 'har', playerId: 'r2', retentionType: 'CAPPED' },
      { franchiseId: 'har', playerId: 'r3', retentionType: 'CAPPED' },
      { franchiseId: 'har', playerId: 'r4', retentionType: 'UNCAPPED' },
    ];
    const a = new Auction({ ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, retentions, seed: 1 });
    const har = a.franchise('har')!;
    // 1800 + 1400 + 1100 + 400 = 4700 L deducted from 12000 L -> 7300 L left
    expect(har.retentionSpent).toBe(4700);
    expect(har.purse).toBe(7300);
    expect(har.rtmRemaining).toBe(2); // 6 maxTotal - 4 retentions
    expect(a.order).toEqual(['p5']);
  });

  it('rejects exceeding capped/uncapped or total retention limits', () => {
    const players = [
      mkPlayer({ id: 'u1', capped: false }),
      mkPlayer({ id: 'u2', capped: false }),
      mkPlayer({ id: 'u3', capped: false }),
    ];
    const retentions: RetentionInput[] = [
      { franchiseId: 'har', playerId: 'u1', retentionType: 'UNCAPPED' },
      { franchiseId: 'har', playerId: 'u2', retentionType: 'UNCAPPED' },
      { franchiseId: 'har', playerId: 'u3', retentionType: 'UNCAPPED' },
    ];
    expect(() => new Auction({
      ruleset: RULESET_2025_MEGA_PARTIAL,
      franchises: SAMPLE_FRANCHISES,
      players,
      retentions,
      seed: 1,
    })).toThrow(/max uncapped/);
  });
});

describe('RTM state machine', () => {
  it('runs full 2025 RAISE_AND_MATCH sequence and updates RTM count and purse', () => {
    const players = [mkPlayer({ id: 'x1', formerFranchiseId: 'sol', basePrice: 100 })];
    const a = new Auction({ ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0);
    expect(a.bid({ franchiseId: 'har', amount: 100, commandId: 'b1', now: 100 }).ok).toBe(true);
    a.tick(15000);
    expect(a.phase).toBe('RTM');
    expect(a.rtm).toMatchObject({ stage: 'DECISION', formerFranchiseId: 'sol', provisionalWinnerId: 'har', provisionalBid: 100 });

    // Former franchise exercises RTM
    expect(a.rtmDecision({ franchiseId: 'sol', exercise: true, commandId: 'd1', now: 16000 }).ok).toBe(true);
    expect(a.rtm?.stage).toBe('RAISE');

    // Provisional winner raises to 200 L
    expect(a.rtmRaise({ franchiseId: 'har', raiseTo: 200, commandId: 'r1', now: 17000 }).ok).toBe(true);
    expect(a.rtm?.stage).toBe('MATCH');
    expect(a.rtm?.raisedBid).toBe(200);

    // Former franchise matches 200 L
    expect(a.rtmMatch({ franchiseId: 'sol', match: true, commandId: 'm1', now: 18000 }).ok).toBe(true);
    expect(a.results[0]).toMatchObject({ outcome: 'SOLD', franchiseId: 'sol', price: 200, acquisitionType: 'RTM' });
    expect(a.franchise('sol')!.purse).toBe(SAMPLE_RULESET.purse - 200);
    expect(a.franchise('sol')!.rtmRemaining).toBe(5);
    expect(a.franchise('har')!.purse).toBe(SAMPLE_RULESET.purse);
  });

  it('awards player to provisional winner when RTM is declined after raise', () => {
    const players = [mkPlayer({ id: 'x1', formerFranchiseId: 'sol', basePrice: 100 })];
    const a = new Auction({ ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0);
    a.bid({ franchiseId: 'har', amount: 100, commandId: 'b1', now: 100 });
    a.tick(15000);
    a.rtmDecision({ franchiseId: 'sol', exercise: true, commandId: 'd1', now: 16000 });
    a.rtmRaise({ franchiseId: 'har', raiseTo: 250, commandId: 'r1', now: 17000 });
    a.rtmMatch({ franchiseId: 'sol', match: false, commandId: 'm1', now: 18000 });
    expect(a.results[0]).toMatchObject({ outcome: 'SOLD', franchiseId: 'har', price: 250, acquisitionType: 'AUCTION' });
    expect(a.franchise('har')!.purse).toBe(SAMPLE_RULESET.purse - 250);
    expect(a.franchise('sol')!.rtmRemaining).toBe(6);
  });

  it('supports 2018 DIRECT_MATCH RTM without raise window', () => {
    const players = [mkPlayer({ id: 'x1', formerFranchiseId: 'sol', basePrice: 100 })];
    const a = new Auction({ ruleset: RULESET_2018_MEGA_PARTIAL, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0);
    a.bid({ franchiseId: 'har', amount: 100, commandId: 'b1', now: 100 });
    a.tick(15000);
    expect(a.rtm?.stage).toBe('DECISION');
    a.rtmDecision({ franchiseId: 'sol', exercise: true, commandId: 'd1', now: 16000 });
    expect(a.results[0]).toMatchObject({ outcome: 'SOLD', franchiseId: 'sol', price: 100, acquisitionType: 'RTM' });
    expect(a.franchise('sol')!.rtmRemaining).toBe(4);
  });
});

describe('special fee cap, pause/resume, withdrawn and accelerated recall', () => {
  it('separates winning bid, purse deduction, contracted fee and welfare excess for overseas players', () => {
    const rs: Ruleset = { ...SAMPLE_RULESET, specialFeeCap: 1800, rtm: { ...SAMPLE_RULESET.rtm!, enabled: false } };
    const players = [mkPlayer({ id: 'os1', overseas: true, basePrice: 2000 })];
    const a = new Auction({ ruleset: rs, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0);
    a.bid({ franchiseId: 'har', amount: 2000, commandId: 'b1', now: 100 });
    a.tick(15000);
    expect(a.results[0]).toMatchObject({
      outcome: 'SOLD',
      franchiseId: 'har',
      price: 2000,
      contractedFee: 1800,
      welfareExcess: 200,
    });
    expect(a.franchise('har')!.purse).toBe(rs.purse - 2000);
    expect(a.franchise('har')!.welfareExcessTotal).toBe(200);
  });

  it('preserves remaining timer across pause and resume', () => {
    const players = [mkPlayer({ id: 'p1', basePrice: 50 })];
    const a = new Auction({ ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0); // deadline = 12000
    expect(a.pause(5000)).toBe(true);
    expect(a.phase).toBe('PAUSED');
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 'b1', now: 6000 })).toMatchObject({ ok: false, reason: 'PAUSED' });
    expect(a.resume(15000)).toBe(true); // paused for 10000 ms -> deadline becomes 22000
    expect(a.phase).toBe('LIVE');
    expect(a.live!.deadline).toBe(22000);
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 'b2', now: 16000 }).ok).toBe(true);
  });

  it('recalls unsold players in accelerated round without allowing sold or duplicate recalls', () => {
    const players = [
      mkPlayer({ id: 'sold1', basePrice: 50 }),
      mkPlayer({ id: 'unsold1', basePrice: 50 }),
      mkPlayer({ id: 'with1', basePrice: 50 }),
    ];
    const rs: Ruleset = {
      ...SAMPLE_RULESET,
      rtm: { ...SAMPLE_RULESET.rtm!, enabled: false },
      accelerated: { enabled: true, maxRecallsPerFranchise: 3 },
    };
    const a = new Auction({ ruleset: rs, franchises: SAMPLE_FRANCHISES, players, seed: 1 });
    a.start(0);
    a.bid({ franchiseId: 'har', amount: 50, commandId: 'b1', now: 100 });
    a.tick(15000); // sold1 sold
    a.tick(20000); // unsold1 live
    a.tick(35000); // unsold1 unsold
    a.tick(40000); // with1 live
    expect(a.withdrawPlayer('with1', 41000)).toBe(true);
    a.tick(50000); // enters ACCELERATED_PREP
    expect(a.phase).toBe('ACCELERATED_PREP');

    expect(a.recallPlayer({ franchiseId: 'har', playerId: 'sold1', commandId: 'r1', now: 51000 })).toMatchObject({ ok: false, reason: 'CANNOT_RECALL_DUP' });
    expect(a.recallPlayer({ franchiseId: 'har', playerId: 'with1', commandId: 'r2', now: 51000 })).toMatchObject({ ok: false, reason: 'WITHDRAWN' });
    expect(a.recallPlayer({ franchiseId: 'har', playerId: 'unsold1', commandId: 'r3', now: 51000 }).ok).toBe(true);
    expect(a.recallPlayer({ franchiseId: 'sol', playerId: 'unsold1', commandId: 'r4', now: 51000 })).toMatchObject({ ok: false, reason: 'CANNOT_RECALL_DUP' });

    a.startAccelerated(52000);
    expect(a.phase).toBe('LIVE');
    expect(a.live?.playerId).toBe('unsold1');
    a.bid({ franchiseId: 'sol', amount: 50, commandId: 'b2', now: 52500 });
    a.tick(70000);
    a.tick(75000);
    expect(a.phase).toBe('COMPLETE');
    expect(a.results.find((r) => r.playerId === 'unsold1')).toMatchObject({ outcome: 'SOLD', franchiseId: 'sol', price: 50 });
  });
});

describe('custom rulesets and deterministic simulation + replay', () => {
  it('tracks overrides and enforces CUSTOM mode', () => {
    const custom = createCustomRuleset(SAMPLE_RULESET, { purse: 15000, rtmEnabled: false, squadMin: 16 });
    expect(custom.rulesMode).toBe('CUSTOM');
    expect(custom.purse).toBe(15000);
    expect(custom.rtm?.enabled).toBe(false);
    expect(custom.customOverrides?.map((o) => o.field)).toEqual(['purse', 'squadMin', 'rtm.enabled']);
  });

  it('runs a full simulation with retentions, RTM, accelerated round, and builds a replay timeline', () => {
    const players = generateSamplePlayers(90, 2025);
    const retentions = generateSampleRetentions(players, SAMPLE_FRANCHISES, SAMPLE_RULESET, 2025, 3);
    const sim1 = runDeterministicSimulation(
      { ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, retentions, seed: 42 },
      'ruthless',
    );
    const sim2 = runDeterministicSimulation(
      { ruleset: SAMPLE_RULESET, franchises: SAMPLE_FRANCHISES, players, retentions, seed: 42 },
      'ruthless',
    );
    expect(sim1.auction.phase).toBe('COMPLETE');
    expect(sim1.auction.results).toEqual(sim2.auction.results);
    const timeline = buildReplayTimeline(sim1.auction);
    expect(timeline.length).toBe(sim1.events.length);
    expect(timeline[timeline.length - 1]!.type).toBe('AUCTION_COMPLETED');
  });
});

describe('real IPL dataset and realistic bot pacing', () => {
  it('loads all 10 IPL franchises and 46 official 2025 retentions with exact remaining purses', () => {
    const init = buildAuctionInit({ seasonId: 'ipl-2025-mega-rules', seed: 2025, includeRetentions: true });
    expect(init.franchises).toHaveLength(10);
    expect(IPL_FRANCHISES.map((f) => f.short)).toEqual(['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH']);
    expect(IPL_PLAYERS.length).toBeGreaterThan(250);
    expect(IPL_2025_RETENTIONS).toHaveLength(46);

    const a = new Auction(init);
    expect(a.franchise('csk')!.purse).toBe(5500);   // ₹55 Cr
    expect(a.franchise('pbks')!.purse).toBe(11050); // ₹110.5 Cr
    expect(a.franchise('mi')!.purse).toBe(4500);    // ₹45 Cr
    expect(a.franchise('rcb')!.purse).toBe(8300);   // ₹83 Cr
    expect(a.franchise('kkr')!.rtmRemaining).toBe(0);
    expect(a.franchise('pbks')!.rtmRemaining).toBe(4);
  });

  it('enforces >= 2000ms variable realistic delay between AI bids', () => {
    const init = buildAuctionInit({ seasonId: 'ipl-2025-mega-rules', seed: 77, includeRetentions: true, humanFranchiseIds: ['csk'] });
    const a = new Auction(init);
    a.start(0);
    const exclude = new Set(['csk']);
    const delays = new Set<number>();
    for (let i = 0; i < 6; i++) {
      const d = nextAiBidDelayMs(a, exclude, 'competitive');
      expect(d).toBeGreaterThanOrEqual(2000);
      delays.add(d);
      const pick = pickRealisticAiBid(a, exclude, 3000 + i * 2500, 'competitive');
      if (pick) {
        a.bid({ franchiseId: pick.franchiseId, amount: pick.amount, commandId: `t-${i}`, now: 3000 + i * 2500 });
      }
    }
    expect(delays.size).toBeGreaterThan(1);
  });

  it('locks a franchise out of bidding after passing on the current lot', () => {
    const a = new Auction({
      ruleset: SAMPLE_RULESET,
      franchises: SAMPLE_FRANCHISES,
      players: [mkPlayer({ id: 'p1', basePrice: 50 }), mkPlayer({ id: 'p2', basePrice: 50 })],
      seed: 1,
    });
    a.start(0);
    expect(a.passLot({ franchiseId: 'har', commandId: 'pass-1', now: 100 }).ok).toBe(true);
    expect(a.bid({ franchiseId: 'har', amount: 50, commandId: 'b-har', now: 200 })).toMatchObject({ ok: false, reason: 'PASSED' });
    // Another franchise can still bid and win
    expect(a.bid({ franchiseId: 'sol', amount: 50, commandId: 'b-sol', now: 300 }).ok).toBe(true);
    a.tick(15000);
    expect(a.results[0]).toMatchObject({ outcome: 'SOLD', franchiseId: 'sol', price: 50 });
  });

  it('provides IPL Clean Slate Mega Auction with 0 players and full 120 Cr purses for all 10 teams', () => {
    expect(SEASON_CATALOGUE.some((c) => c.id === 'sample-mega-v1')).toBe(false);
    const cleanEntry = SEASON_CATALOGUE.find((c) => c.id === 'ipl-clean-slate-mega');
    expect(cleanEntry?.title).toBe('IPL Clean Slate Mega Auction');

    const init = buildAuctionInit({ seasonId: 'ipl-clean-slate-mega', seed: 42, includeRetentions: true });
    expect(init.retentions).toHaveLength(0);
    expect(init.franchises).toHaveLength(10);
    expect(init.players).toHaveLength(IPL_PLAYERS.length);

    const a = new Auction(init);
    for (const f of a.franchises) {
      expect(f.squad).toHaveLength(0);
      expect(f.purse).toBe(12000);
    }
  });
});
