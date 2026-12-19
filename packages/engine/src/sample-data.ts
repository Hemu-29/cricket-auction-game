import { mulberry32 } from './rng';
import type { FranchiseSetup, Player, RetentionInput, Role, Ruleset } from './types';

/** Original fictional franchises. No real team names, marks or colours are used. */
export const SAMPLE_FRANCHISES: FranchiseSetup[] = [
  { id: 'har', name: 'Harbour Kings', short: 'HRK', color: '#1d6fd1', accent: '#ffd45e', human: false },
  { id: 'sol', name: 'Solar Strikers', short: 'SLS', color: '#e8892b', accent: '#fff1c2', human: false },
  { id: 'crm', name: 'Crimson Royals', short: 'CRR', color: '#c8263b', accent: '#f6d6a8', human: false },
  { id: 'ver', name: 'Verdant Vipers', short: 'VRV', color: '#1f9d62', accent: '#d6f5a3', human: false },
  { id: 'ind', name: 'Indigo Titans', short: 'IGT', color: '#5b3fd0', accent: '#d9ccff', human: false },
  { id: 'obs', name: 'Obsidian Wolves', short: 'OBW', color: '#3b4558', accent: '#9fe0ff', human: false },
  { id: 'cor', name: 'Coral Cyclones', short: 'CCY', color: '#e0566f', accent: '#ffe0e6', human: false },
  { id: 'gld', name: 'Golden Rhinos', short: 'GLR', color: '#c9a227', accent: '#2a1f00', human: false },
  { id: 'tea', name: 'Teal Tempest', short: 'TLT', color: '#13a3a8', accent: '#d0fffb', human: false },
  { id: 'sap', name: 'Sapphire Falcons', short: 'SPF', color: '#2b4fb0', accent: '#ffffff', human: false },
];

const FIRST = ['Arun','Rohan','Kabir','Veer','Ishaan','Devansh','Neel','Tarun','Yash','Aarav','Ruhan','Samar','Kian','Dhruv','Zane','Leo','Mateo','Jonas','Tobias','Callum','Rhys','Hamish','Kaito','Nico','Aryan','Rudra','Manav','Pranav','Eshan','Vihaan'];
const LAST = ['Varma','Kulkarni','Bhatt','Reddy','Sethi','Menon','Chandra','Raut','Iyer','Naidu','Thorne','Hale','Wickham','Marlow','Pryce','Ashby','Calder','Fenwick','Okoye','Lindqvist','Mahlaba','Tanaka','Ferreira','Duarte','Kessler','Sandoval','Brandt','Voss','Akhtar','Pillai'];
const HOME_NATIONS = ['Home'];
const OVERSEAS_NATIONS = ['Northvale', 'Southmere', 'Eastport', 'Westmark', 'Isle of Ember'];
const TAGS: Record<Role, string[]> = {
  BAT: ['Opening batter', 'Anchor at three', 'Power-hitting finisher', 'Left-hand stylist'],
  BOWL: ['Strike pace bowler', 'Death-overs specialist', 'Wrist spinner', 'Swing bowler'],
  AR: ['Seam-bowling all-rounder', 'Finisher who bowls spin', 'Top-order all-rounder'],
  WK: ['Wicketkeeper-opener', 'Keeper-finisher', 'Gloveman and anchor'],
};

const SET_BY_ROLE: Record<Role, string> = {
  BAT: 'Batters',
  BOWL: 'Bowlers',
  AR: 'All-Rounders',
  WK: 'Wicketkeepers',
};

/** Deterministic fictional pool. Any resemblance to a real person is coincidental. */
export function generateSamplePlayers(count = 110, seed = 2027): Player[] {
  const rnd = mulberry32(seed);
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]!;
  const roles: Role[] = ['BAT', 'BAT', 'BOWL', 'BOWL', 'BOWL', 'AR', 'AR', 'WK'];
  const used = new Set<string>();
  const players: Player[] = [];
  while (players.length < count) {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    if (used.has(name)) continue;
    used.add(name);
    const role = pick(roles);
    const overseas = rnd() < 0.3;
    const star = rnd();
    const rating = Math.round(star > 0.92 ? 84 + rnd() * 10 : star > 0.65 ? 70 + rnd() * 14 : 48 + rnd() * 22);
    const capped = rating > 66 ? rnd() < 0.8 : rnd() < 0.25;
    const basePrice = rating >= 85 ? 200 : rating >= 75 ? 100 : rating >= 65 ? 50 : rating >= 55 ? 30 : 20;
    const formerFranchiseId = rnd() < 0.38 ? pick(SAMPLE_FRANCHISES).id : undefined;
    players.push({
      id: `p${String(players.length + 1).padStart(3, '0')}`,
      name,
      role,
      overseas,
      capped,
      rating,
      basePrice,
      nation: overseas ? pick(OVERSEAS_NATIONS) : pick(HOME_NATIONS),
      tag: pick(TAGS[role]),
      set: SET_BY_ROLE[role],
      formerFranchiseId,
    });
  }
  // Marquee first (highest rated), then role-grouped sets for a realistic auction order.
  players.sort((a, b) => b.rating - a.rating);
  const marquee = players.slice(0, 8).map((p) => ({ ...p, set: 'Marquee' }));
  const rest = players.slice(8);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [rest[i], rest[j]] = [rest[j]!, rest[i]!];
  }
  return [...marquee, ...rest];
}

/**
 * Generates realistic pre-auction retentions for a Mega/Mini sample setup
 * while keeping RTM slots open and respecting capped/uncapped & overseas caps.
 */
export function generateSampleRetentions(
  players: Player[],
  franchises: FranchiseSetup[],
  ruleset: Ruleset,
  seed = 2025,
  perFranchiseTarget = 3,
): RetentionInput[] {
  if (!ruleset.retention?.enabled || perFranchiseTarget <= 0) return [];
  const rnd = mulberry32(seed + 99);
  const retRules = ruleset.retention;
  const retentions: RetentionInput[] = [];
  const taken = new Set<string>();

  for (const f of franchises) {
    const count = Math.min(retRules.maxTotal, Math.max(1, Math.floor(rnd() * (perFranchiseTarget + 1)) + 1));
    let capped = 0;
    let uncapped = 0;
    let overseas = 0;

    // Prefer players whose formerFranchiseId matches, or high-rated available players
    const candidates = players
      .filter((p) => !taken.has(p.id) && p.rating >= 62)
      .sort((a, b) => {
        const aMatch = a.formerFranchiseId === f.id ? 1 : 0;
        const bMatch = b.formerFranchiseId === f.id ? 1 : 0;
        if (aMatch !== bMatch) return bMatch - aMatch;
        return b.rating - a.rating;
      });

    for (const p of candidates) {
      if (capped + uncapped >= count) break;
      if (p.overseas && overseas >= ruleset.overseasMax) continue;
      if (p.capped) {
        if (capped >= retRules.maxCapped) continue;
        capped++;
        taken.add(p.id);
        if (p.overseas) overseas++;
        retentions.push({ franchiseId: f.id, playerId: p.id, retentionType: 'CAPPED' });
      } else {
        if (uncapped >= retRules.maxUncapped) continue;
        uncapped++;
        taken.add(p.id);
        if (p.overseas) overseas++;
        retentions.push({ franchiseId: f.id, playerId: p.id, retentionType: 'UNCAPPED' });
      }
    }
  }
  return retentions;
}
