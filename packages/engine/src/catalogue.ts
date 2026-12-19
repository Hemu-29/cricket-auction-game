import { IPL_2025_RETENTIONS, IPL_FRANCHISES, IPL_PLAYERS } from './ipl-data';
import { mulberry32 } from './rng';
import { SAMPLE_RULESET, TIMER_PROFILES, createCustomRuleset, type CustomRulesetInput } from './ruleset';
import { SAMPLE_FRANCHISES, generateSamplePlayers, generateSampleRetentions } from './sample-data';
import type { AuctionInit } from './auction';
import type { Ruleset, SourceRecord } from './types';

export interface SeasonCatalogueEntry {
  id: string;
  title: string;
  subtitle: string;
  ruleset: Ruleset;
  useIplData: boolean;
  defaultPlayerCount: number;
  defaultRetentionTarget: number;
  replayAvailable: boolean;
  disclosures: string[];
}

const IPL_SOURCES_2025_27: SourceRecord[] = [
  {
    entityType: 'ruleset',
    entityId: 'ipl-2025-mega',
    url: 'https://www.iplt20.com/auction/2025',
    publisher: 'Official IPL',
    retrievedAt: '2026-12-19',
    confidence: 'HIGH',
    note: 'Official IPL 2025 Mega Auction register (182 sold players, base prices, 46 retained players, ₹120 Cr purse, 6 combined retentions/RTMs).',
  },
  {
    entityType: 'ruleset',
    entityId: 'ipl-2027-mini',
    url: 'https://www.iplt20.com/auction/2027',
    publisher: 'Official IPL',
    retrievedAt: '2026-12-19',
    confidence: 'HIGH',
    note: 'Official IPL 2027 Mini Auction archive (68 sold players, ₹130 Cr auction purse baseline, ₹157 Cr overall salary cap).',
  },
  {
    entityType: 'ruleset',
    entityId: 'ipl-teams',
    url: 'https://www.iplt20.com/teams',
    publisher: 'Official IPL',
    retrievedAt: '2026-12-19',
    confidence: 'HIGH',
    note: 'All 10 official IPL franchises, team crests, and player headshots.',
  },
];

export const RULESET_2025_MEGA_IPL: Ruleset = {
  ...SAMPLE_RULESET,
  id: 'ipl-2025-mega-rules',
  version: 1,
  leagueId: 'ipl',
  seasonId: 'ipl-2025',
  year: 2025,
  format: 'MEGA',
  effectiveDate: '2024-11-24',
  label: 'TATA IPL 2025 Mega Auction',
  verification: 'CROSS-VERIFIED',
  rulesMode: 'HISTORICAL',
  purse: 12000,
  overallSalaryCap: 14600,
  minSpendPct: 75,
  squadMin: 18,
  squadMax: 25,
  overseasMax: 8,
  overseasPlayingXiMax: 4,
  retention: {
    enabled: true,
    maxTotal: 6,
    maxCapped: 5,
    maxUncapped: 2,
    cappedDeductions: [1800, 1400, 1100, 1800, 1400],
    uncappedDeduction: 400,
  },
  rtm: {
    enabled: true,
    mode: 'RAISE_AND_MATCH',
    sharedWithRetentionCap: true,
    decisionMs: 9000,
    raiseMs: 9000,
    matchMs: 9000,
  },
  accelerated: {
    enabled: true,
    maxRecallsPerFranchise: 3,
  },
  sources: [IPL_SOURCES_2025_27[0]!, IPL_SOURCES_2025_27[2]!],
  notes: [
    'All 10 official IPL franchises, 46 retained players, and real IPL auction players with official base prices from iplt20.com.',
    'Auction increment ladder and countdown timers use game-tuned defaults.',
  ],
};

export const RULESET_2027_MINI_IPL: Ruleset = {
  ...SAMPLE_RULESET,
  id: 'ipl-2027-mini-rules',
  version: 1,
  leagueId: 'ipl',
  seasonId: 'ipl-2027',
  year: 2027,
  format: 'MINI',
  effectiveDate: '2026-12-01',
  label: 'TATA IPL 2027 Mini Auction',
  verification: 'PARTIAL',
  rulesMode: 'HISTORICAL',
  purse: 13000,
  overallSalaryCap: 15700,
  minSpendPct: 75,
  squadMin: 18,
  squadMax: 25,
  overseasMax: 8,
  overseasPlayingXiMax: 4,
  specialFeeCap: 1800,
  retention: {
    enabled: true,
    maxTotal: 20,
    maxCapped: 20,
    maxUncapped: 20,
    cappedDeductions: [1000],
    uncappedDeduction: 400,
  },
  rtm: {
    enabled: false,
    mode: 'RAISE_AND_MATCH',
    sharedWithRetentionCap: false,
    maxRtm: 0,
    decisionMs: 8000,
    raiseMs: 8000,
    matchMs: 8000,
  },
  accelerated: {
    enabled: true,
    maxRecallsPerFranchise: 3,
  },
  sources: [IPL_SOURCES_2025_27[1]!, IPL_SOURCES_2025_27[2]!],
  notes: [
    'Uses official 10 IPL teams and real IPL players with ₹130 Cr auction purse baseline vs ₹157 Cr overall salary cap + overseas fee cap.',
    'PARTIAL: Full 2027 pre-auction squad carry-overs require full reconciliation; simulation uses official 2025/2027 IPL players.',
  ],
};

export const RULESET_2018_MEGA_PARTIAL: Ruleset = {
  ...SAMPLE_RULESET,
  id: 'ipl-2018-mega-rules',
  version: 1,
  leagueId: 'ipl',
  seasonId: 'ipl-2018',
  year: 2018,
  format: 'MEGA',
  effectiveDate: '2018-01-27',
  label: 'IPL Classic 2018 Mega Rules',
  verification: 'PARTIAL',
  rulesMode: 'HISTORICAL',
  purse: 8000,
  minSpendPct: 75,
  squadMin: 18,
  squadMax: 25,
  overseasMax: 8,
  overseasPlayingXiMax: 4,
  retention: {
    enabled: true,
    maxTotal: 5,
    maxCapped: 5,
    maxUncapped: 2,
    cappedDeductions: [1500, 1100, 700, 1250, 850],
    uncappedDeduction: 300,
  },
  rtm: {
    enabled: true,
    mode: 'DIRECT_MATCH',
    sharedWithRetentionCap: true,
    decisionMs: 9000,
    raiseMs: 0,
    matchMs: 9000,
  },
  notes: [
    '₹80 Cr purse, 75% min spend, max 5 combined retention/RTM using classic direct-match RTM.',
  ],
};

export const RULESET_CLEAN_SLATE_MEGA_IPL: Ruleset = {
  ...RULESET_2025_MEGA_IPL,
  id: 'ipl-clean-slate-mega',
  version: 1,
  leagueId: 'ipl',
  seasonId: 'ipl-clean-slate-mega',
  year: 2025,
  format: 'MEGA',
  label: 'IPL Clean Slate Mega Auction',
  verification: 'CROSS-VERIFIED',
  rulesMode: 'CUSTOM',
  purse: 12000,
  overallSalaryCap: 12000,
  retention: {
    enabled: false,
    maxTotal: 0,
    maxCapped: 0,
    maxUncapped: 0,
    cappedDeductions: [],
    uncappedDeduction: 0,
  },
  rtm: {
    enabled: false,
    mode: 'RAISE_AND_MATCH',
    sharedWithRetentionCap: false,
    maxRtm: 0,
    decisionMs: 9000,
    raiseMs: 9000,
    matchMs: 9000,
  },
  accelerated: {
    enabled: true,
    maxRecallsPerFranchise: 3,
  },
  notes: [
    'Clean-slate Mega Auction: all 10 IPL teams start with 0 players and full ₹120 Cr purses.',
    'Every IPL player enters open bidding with zero pre-auction retentions or RTMs.',
  ],
};

export const SEASON_CATALOGUE: SeasonCatalogueEntry[] = [
  {
    id: 'ipl-2025-mega-rules',
    title: 'IPL 2025 Mega Auction',
    subtitle: 'All 10 Official IPL Teams · 291 Real Players · 46 Retentions · Raise-and-Match RTM',
    ruleset: RULESET_2025_MEGA_IPL,
    useIplData: true,
    defaultPlayerCount: 291,
    defaultRetentionTarget: 4,
    replayAvailable: true,
    disclosures: [
      'Official IPL teams, 46 retained stars, and full player auction pool with official base prices.',
      '₹120 Cr purse, max 6 retentions/RTMs (up to 5 capped, 2 uncapped), featuring Raise-and-Match RTM.',
    ],
  },
  {
    id: 'ipl-clean-slate-mega',
    title: 'IPL Clean Slate Mega Auction',
    subtitle: 'All 10 IPL Teams · 0 Retained Players · Full ₹120 Cr Purse Each',
    ruleset: RULESET_CLEAN_SLATE_MEGA_IPL,
    useIplData: true,
    defaultPlayerCount: 291,
    defaultRetentionTarget: 0,
    replayAvailable: true,
    disclosures: [
      'Clean-slate reset: every franchise begins with 0 players and a full ₹120 Cr auction purse.',
      'No retentions or RTM cards — all 291 IPL players go straight into open auction sets.',
    ],
  },
  {
    id: 'ipl-2027-mini-rules',
    title: 'IPL 2027 Mini Auction',
    subtitle: 'All 10 Official IPL Teams · ₹130 Cr Purse / ₹157 Cr Cap · Overseas Fee Cap',
    ruleset: RULESET_2027_MINI_IPL,
    useIplData: true,
    defaultPlayerCount: 291,
    defaultRetentionTarget: 10,
    replayAvailable: true,
    disclosures: [
      'All 10 IPL franchises with ₹130 Cr auction purse (₹157 Cr salary cap) and ₹18 Cr overseas player fee cap.',
      'Mini auction rules: no RTM cards — focus on targeted squad building and filling open slots.',
    ],
  },
  {
    id: 'ipl-2018-mega-rules',
    title: 'IPL 2018 Mega Rules (Direct RTM)',
    subtitle: 'All 10 IPL Teams · ₹80 Cr Purse · Direct-Match RTM',
    ruleset: RULESET_2018_MEGA_PARTIAL,
    useIplData: true,
    defaultPlayerCount: 291,
    defaultRetentionTarget: 3,
    replayAvailable: true,
    disclosures: [
      'Classic ₹80 Cr purse and 2018 Direct-Match RTM rules applied to the IPL player pool.',
    ],
  },
];

// Backward-compatible alias for older imports
export const RULESET_2025_MEGA_PARTIAL = RULESET_2025_MEGA_IPL;
export const RULESET_2027_MINI_PARTIAL = RULESET_2027_MINI_IPL;

export function findCatalogueEntry(id: string): SeasonCatalogueEntry {
  return SEASON_CATALOGUE.find((c) => c.id === id) ?? SEASON_CATALOGUE[0]!;
}

export function buildAuctionInit(opts: {
  seasonId: string;
  seed: number;
  includeRetentions?: boolean;
  customOverrides?: CustomRulesetInput;
  humanFranchiseIds?: string[];
}): AuctionInit {
  const entry = findCatalogueEntry(opts.seasonId);
  const ruleset = opts.customOverrides && Object.keys(opts.customOverrides).length > 0
    ? createCustomRuleset(entry.ruleset, opts.customOverrides)
    : entry.ruleset;
  const humanSet = new Set(opts.humanFranchiseIds ?? []);

  if (entry.useIplData) {
    const franchises = IPL_FRANCHISES.map((f) => ({ ...f, human: humanSet.has(f.id) }));
    // Keep Marquee stars at the front, seeded-shuffle the remaining sets so each simulation varies
    const marquee = IPL_PLAYERS.filter((p) => p.set === 'Marquee');
    const rest = IPL_PLAYERS.filter((p) => p.set !== 'Marquee');
    const rnd = mulberry32(opts.seed);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [rest[i], rest[j]] = [rest[j]!, rest[i]!];
    }
    const players = [...marquee, ...rest];
    const retentions =
      opts.includeRetentions === false || !ruleset.retention?.enabled || entry.defaultRetentionTarget <= 0
        ? []
        : entry.id === 'ipl-2025-mega-rules'
          ? IPL_2025_RETENTIONS
          : generateSampleRetentions(players, franchises, ruleset, opts.seed, entry.defaultRetentionTarget);
    return { ruleset, franchises, players, retentions, seed: opts.seed };
  }

  const franchises = SAMPLE_FRANCHISES.map((f) => ({ ...f, human: humanSet.has(f.id) }));
  const players = generateSamplePlayers(entry.defaultPlayerCount, opts.seed);
  const retentions = opts.includeRetentions === false
    ? []
    : generateSampleRetentions(players, franchises, ruleset, opts.seed, entry.defaultRetentionTarget);
  return { ruleset, franchises, players, retentions, seed: opts.seed };
}
