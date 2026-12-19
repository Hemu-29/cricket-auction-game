import type { Auction } from './auction';
import { nextPrice } from './money';
import { hash01 } from './rng';
import type { AiDifficulty, Franchise, Lakh, Player, Role } from './types';

export interface BotProfile {
  id: 'conservative' | 'aggressive' | 'balanced' | 'specialist' | 'opportunistic';
  /** multiplies fair value */
  valueFactor: number;
  /** 0..1 chance per decision window to engage when a bid is affordable */
  eagerness: number;
  favouredRole?: Role;
}

export const PROFILES: BotProfile[] = [
  { id: 'conservative', valueFactor: 0.8, eagerness: 0.35 },
  { id: 'aggressive', valueFactor: 1.35, eagerness: 0.7 },
  { id: 'balanced', valueFactor: 1.0, eagerness: 0.5 },
  { id: 'specialist', valueFactor: 1.0, eagerness: 0.5, favouredRole: 'BOWL' },
  { id: 'opportunistic', valueFactor: 1.05, eagerness: 0.55 },
];

export function profileFor(franchiseId: string): BotProfile {
  return PROFILES[Math.floor(hash01('profile', franchiseId) * PROFILES.length)]!;
}

const DIFFICULTY_TUNING: Record<AiDifficulty, { valMult: number; eagerMult: number; discipline: number }> = {
  casual: { valMult: 0.9, eagerMult: 0.75, discipline: 0.78 },
  competitive: { valMult: 1.0, eagerMult: 1.0, discipline: 1.0 },
  ruthless: { valMult: 1.08, eagerMult: 1.2, discipline: 1.15 },
};

/** Sample fair-value curve: rating 40 -> 20 L, rating 90 -> about 20 Cr. Not a historical valuation. */
export function fairValue(rating: number): number {
  return 20 * Math.exp(((rating - 40) / 50) * Math.log(100));
}

function roleNeed(f: Franchise, role: Role, auction: Auction): { mult: number; reason: string } {
  const have = f.squad.filter((s) => auction.player(s.playerId).role === role).length;
  const want: Record<Role, number> = { BAT: 6, BOWL: 7, AR: 4, WK: 2 };
  if (have >= want[role]) return { mult: 0.7, reason: `${role} quota covered (${have}/${want[role]})` };
  if (have === 0) return { mult: 1.2, reason: `urgent ${role} vacancy (0/${want[role]})` };
  return { mult: 1.1, reason: `building ${role} depth (${have}/${want[role]})` };
}

export function valuation(
  auction: Auction,
  f: Franchise,
  p: Player,
  profile = profileFor(f.id),
  difficulty: AiDifficulty = 'competitive',
): number {
  const tune = DIFFICULTY_TUNING[difficulty];
  const noise = 0.85 + hash01('val', auction.seed, f.id, p.id) * 0.3;
  const roleBoost = profile.favouredRole === p.role ? 1.25 : 1;
  const slotsLeft = Math.max(1, auction.ruleset.squadMin - f.squad.length);
  // Reserve at least 20 L per remaining mandatory slot so AI doesn't strand itself before squadMin
  const minReserve = Math.max(0, (slotsLeft - 1) * 20);
  const spendable = Math.max(0, f.purse - minReserve);
  const budgetCap = (spendable / Math.max(1, Math.min(slotsLeft, 6))) * 2.2 * tune.discipline;
  const need = roleNeed(f, p.role, auction);
  const v = fairValue(p.rating) * profile.valueFactor * tune.valMult * noise * roleBoost * need.mult;
  return Math.min(v, budgetCap);
}

export function explainValuation(
  auction: Auction,
  f: Franchise,
  p: Player,
  difficulty: AiDifficulty = 'competitive',
): { maxValuation: Lakh; profile: BotProfile; explanation: string } {
  const profile = profileFor(f.id);
  const maxVal = Math.max(0, Math.round(valuation(auction, f, p, profile, difficulty)));
  const need = roleNeed(f, p.role, auction);
  const spec = profile.favouredRole === p.role ? ' + specialist role boost' : '';
  return {
    maxValuation: maxVal,
    profile,
    explanation: `${profile.id} (${difficulty}): ${need.reason}${spec}`,
  };
}

/**
 * What would this AI franchise bid right now, if anything? Deterministic from the
 * auction seed, lot, current bid and franchise. The result is submitted through
 * Auction.bid(), so it faces the same validation as a human.
 */
export function decideBid(
  auction: Auction,
  franchiseId: string,
  now: number,
  difficulty: AiDifficulty = 'competitive',
): number | null {
  const live = auction.live;
  const f = auction.franchise(franchiseId);
  if (!live || !f || auction.phase !== 'LIVE') return null;
  const amount = auction.minimumBid()!;
  if (auction.checkBid(franchiseId, amount, now) !== null) return null;
  const profile = profileFor(franchiseId);
  const p = auction.player(live.playerId);
  if (amount > valuation(auction, f, p, profile, difficulty)) return null;
  const window = Math.floor(now / 500);
  const eager = Math.min(0.95, profile.eagerness * DIFFICULTY_TUNING[difficulty].eagerMult);
  if (hash01('eager', auction.seed, franchiseId, live.playerId, amount, window) > eager) return null;
  return amount;
}

/**
 * Compute a realistic, non-fixed delay (>= 2000 ms) before the next AI bid.
 * Opening bids take a short beat; mid-war bids are brisker; bids near ceiling hesitate longer.
 */
export function nextAiBidDelayMs(
  auction: Auction,
  excludeFranchiseIds: ReadonlySet<string>,
  difficulty: AiDifficulty = 'competitive',
): number {
  const live = auction.live;
  if (!live) return 2400;

  const p = auction.player(live.playerId);
  const amount = auction.minimumBid() ?? live.basePrice;
  let bestRatio = 1.0;

  for (const f of auction.franchises) {
    if (excludeFranchiseIds.has(f.id)) continue;
    const val = valuation(auction, f, p, profileFor(f.id), difficulty);
    if (val >= amount) {
      bestRatio = Math.min(bestRatio, amount / Math.max(1, val));
    }
  }

  const r1 = hash01('ai-delay-a', auction.seed, live.playerId, auction.sequence);
  const r2 = hash01('ai-delay-b', auction.seed, live.playerId, auction.sequence, amount);
  // Triangular-ish distribution for natural human variance
  const jitter = (r1 + r2) / 2;

  let baseMin = 2050;
  let span = 1750;
  if (live.bid === null) {
    baseMin = 2150;
    span = 1650;
  } else if (bestRatio < 0.55) {
    baseMin = 2020;
    span = 1150;
  } else if (bestRatio >= 0.8) {
    baseMin = 2550;
    span = 1750;
  }

  const windowBudget = live.bid === null ? auction.ruleset.timer.openMs : auction.ruleset.timer.resetMs;
  const maxSafe = Math.max(baseMin + 250, windowBudget - 450);
  return Math.min(maxSafe, Math.round(baseMin + jitter * span));
}

/**
 * Pick at most one realistic AI bidder to act at `now`, preferring franchises with
 * genuine valuation headroom and rotating naturally during bidding duels.
 */
export function pickRealisticAiBid(
  auction: Auction,
  excludeFranchiseIds: ReadonlySet<string>,
  now: number,
  difficulty: AiDifficulty = 'competitive',
): { franchiseId: string; amount: number } | null {
  const live = auction.live;
  if (!live || auction.phase !== 'LIVE') return null;
  const amount = auction.minimumBid();
  if (amount === null) return null;

  const p = auction.player(live.playerId);
  const contenders: { franchiseId: string; score: number }[] = [];

  for (const f of auction.franchises) {
    if (excludeFranchiseIds.has(f.id)) continue;
    if (auction.checkBid(f.id, amount, now) !== null) continue;
    const profile = profileFor(f.id);
    const maxVal = valuation(auction, f, p, profile, difficulty);
    if (amount > maxVal) continue;
    const headroom = (maxVal - amount) / Math.max(1, maxVal);
    const rng = hash01('ai-pick', auction.seed, live.playerId, auction.sequence, f.id);
    // Score combines valuation margin, profile eagerness, and seeded tie-break
    const score = headroom * 0.6 + profile.eagerness * 0.25 + rng * 0.45;
    contenders.push({ franchiseId: f.id, score });
  }

  if (contenders.length === 0) return null;
  contenders.sort((a, b) => b.score - a.score);
  return { franchiseId: contenders[0]!.franchiseId, amount };
}

export type AiRtmDecision =
  | { stage: 'DECISION'; exercise: boolean; reason: string }
  | { stage: 'RAISE'; raiseTo: number | null; reason: string }
  | { stage: 'MATCH'; match: boolean; reason: string };

/**
 * Deterministic AI decision for whichever RTM stage involves `franchiseId`.
 */
export function decideRtm(
  auction: Auction,
  franchiseId: string,
  difficulty: AiDifficulty = 'competitive',
): AiRtmDecision | null {
  if (auction.phase !== 'RTM' || !auction.rtm) return null;
  const rtm = auction.rtm;
  const f = auction.franchise(franchiseId);
  if (!f) return null;
  const p = auction.player(rtm.playerId);
  const profile = profileFor(franchiseId);
  const maxVal = valuation(auction, f, p, profile, difficulty);

  if (rtm.stage === 'DECISION' && franchiseId === rtm.formerFranchiseId) {
    const canAfford = f.purse >= rtm.provisionalBid && f.rtmRemaining > 0 && f.squad.length < auction.ruleset.squadMax;
    const exercise = canAfford && rtm.provisionalBid <= maxVal * 1.15;
    return {
      stage: 'DECISION',
      exercise,
      reason: exercise ? `Valued up to ${Math.round(maxVal)} L; exercising RTM` : 'Exceeds target valuation',
    };
  }

  if (rtm.stage === 'RAISE' && franchiseId === rtm.provisionalWinnerId) {
    const stepUp = nextPrice(rtm.provisionalBid, auction.ruleset.increments);
    const twoSteps = nextPrice(stepUp, auction.ruleset.increments);
    let raiseTo: number | null = null;
    if (twoSteps <= maxVal * 1.1 && twoSteps <= f.purse && difficulty !== 'casual') {
      raiseTo = twoSteps;
    } else if (stepUp <= maxVal && stepUp <= f.purse) {
      raiseTo = stepUp;
    }
    return {
      stage: 'RAISE',
      raiseTo,
      reason: raiseTo ? `Pushing RTM price to ${raiseTo} L` : 'Holding provisional bid',
    };
  }

  if (rtm.stage === 'MATCH' && franchiseId === rtm.formerFranchiseId) {
    const finalBid = rtm.raisedBid ?? rtm.provisionalBid;
    const match = f.purse >= finalBid && finalBid <= maxVal * 1.1;
    return {
      stage: 'MATCH',
      match,
      reason: match ? `Matching ${finalBid} L to retain player` : `Passing at ${finalBid} L`,
    };
  }

  return null;
}
