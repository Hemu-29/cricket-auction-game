/** All money is an integer number of LAKH (1 lakh = 100,000 INR; 100 lakh = 1 crore). Never floats. */
export type Lakh = number;

export type Role = 'BAT' | 'BOWL' | 'AR' | 'WK';
export type Verification = 'VERIFIED' | 'CROSS-VERIFIED' | 'PARTIAL' | 'UNVERIFIED' | 'SAMPLE';
export type RulesMode = 'HISTORICAL' | 'CUSTOM' | 'SAMPLE';
export type AuctionFormat = 'MEGA' | 'MINI';
export type AiDifficulty = 'casual' | 'competitive' | 'ruthless';

export interface IncrementTier {
  /** inclusive upper bound of the current bid for this step; null = no bound */
  upTo: Lakh | null;
  step: Lakh;
}

export interface TimerProfile {
  /** time a lot stays open with no bids */
  openMs: number;
  /** after an accepted bid, the deadline is at least now + resetMs */
  resetMs: number;
  /** pause between a result and the next lot */
  betweenMs: number;
}

export interface RetentionRules {
  enabled: boolean;
  maxTotal: number;
  maxCapped: number;
  maxUncapped: number;
  /** slot-ordered deduction schedule for capped retentions (e.g. [1800, 1400, 1100, 1800, 1400]) */
  cappedDeductions: Lakh[];
  /** deduction per uncapped retention (e.g. 400) */
  uncappedDeduction: Lakh;
}

export interface RtmRules {
  enabled: boolean;
  /** 2025 uses RAISE_AND_MATCH; 2014/2018 use DIRECT_MATCH */
  mode: 'RAISE_AND_MATCH' | 'DIRECT_MATCH';
  /** When true, max RTMs = retention.maxTotal - franchise.retentionsCount */
  sharedWithRetentionCap: boolean;
  /** Used when sharedWithRetentionCap is false */
  maxRtm?: number;
  decisionMs: number;
  raiseMs: number;
  matchMs: number;
}

export interface AcceleratedRules {
  enabled: boolean;
  maxRecallsPerFranchise?: number;
}

export interface SourceRecord {
  entityType: string;
  entityId: string;
  url: string;
  publisher: string;
  retrievedAt: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  note?: string;
}

export interface RuleOverride {
  field: string;
  label: string;
  defaultValue: unknown;
  customValue: unknown;
}

export interface Ruleset {
  id: string;
  version: number;
  leagueId?: string;
  seasonId?: string;
  year?: number;
  format?: AuctionFormat;
  effectiveDate?: string;
  currency?: string;
  label: string;
  verification: Verification;
  /** shown in UI; custom rooms must never claim to be official */
  rulesMode: RulesMode;
  purse: Lakh;
  overallSalaryCap?: Lakh;
  minSpendPct?: number;
  squadMin: number;
  squadMax: number;
  overseasMax: number;
  overseasPlayingXiMax?: number;
  /** If set for overseas players, winning bid above this caps contracted fee and logs welfare excess */
  specialFeeCap?: Lakh;
  antiSniping?: boolean;
  increments: IncrementTier[];
  timer: TimerProfile;
  retention?: RetentionRules;
  rtm?: RtmRules;
  accelerated?: AcceleratedRules;
  sources?: SourceRecord[];
  customOverrides?: RuleOverride[];
  notes: string[];
}

export interface Player {
  id: string;
  name: string;
  role: Role;
  overseas: boolean;
  capped: boolean;
  nation: string;
  /** 40-95 sample rating used only by AI valuation and UI */
  rating: number;
  basePrice: Lakh;
  /** short bio line for the reveal card */
  tag: string;
  /** Auction set label (e.g. Marquee, Batters 1, Bowlers 1) */
  set?: string;
  /** Previous franchise ID for RTM eligibility */
  formerFranchiseId?: string;
  /** Local or remote portrait image URL */
  image?: string;
  /** Real IPL career and latest season statistics */
  stats?: PlayerStats;
  /** If true, player is unavailable/withdrawn before auction */
  withdrawn?: boolean;
}

export interface PlayerStats {
  season?: string | null;
  matches: number;
  runs: number;
  avg: string;
  sr: string;
  hs: string;
  wickets: number;
  econ: string;
  best: string;
  careerMatches: number;
  careerRuns: number;
  careerAvg: string;
  careerSr: string;
  careerWickets: number;
  careerEcon: string;
}

export interface FranchiseSetup {
  id: string;
  name: string;
  short: string;
  color: string;
  accent: string;
  logo?: string;
  human: boolean;
}

export interface RetentionInput {
  franchiseId: string;
  playerId: string;
  retentionType: 'CAPPED' | 'UNCAPPED';
  /** Optional explicit deduction override for historical datasets */
  deduction?: Lakh;
  contractValue?: Lakh;
}

export interface SquadEntry {
  playerId: string;
  price: Lakh;
  contractedFee?: Lakh;
  welfareExcess?: Lakh;
  acquisitionType?: 'AUCTION' | 'RETENTION' | 'RTM';
}

export interface Franchise extends FranchiseSetup {
  purse: Lakh;
  startingPurse: Lakh;
  retentionSpent: Lakh;
  squad: SquadEntry[];
  overseasCount: number;
  rtmRemaining: number;
  retentionsCount: number;
  cappedRetentions: number;
  uncappedRetentions: number;
  welfareExcessTotal: Lakh;
}

export type RejectReason =
  | 'NOT_LIVE' | 'UNKNOWN_FRANCHISE' | 'ALREADY_LEADING' | 'BELOW_MINIMUM'
  | 'INVALID_INCREMENT' | 'INSUFFICIENT_PURSE' | 'SQUAD_FULL' | 'OVERSEAS_FULL'
  | 'DEADLINE_PASSED' | 'STALE_VERSION'
  | 'PAUSED' | 'NOT_RTM_PHASE' | 'NOT_ELIGIBLE_RTM' | 'INVALID_RAISE'
  | 'WITHDRAWN' | 'NOT_AUTHORIZED' | 'INVALID_RECALL' | 'CANNOT_RECALL_DUP'
  | 'PASSED';

export type AuctionEventType =
  | 'AUCTION_STARTED' | 'LOT_OPENED' | 'BID_ACCEPTED' | 'BID_REJECTED' | 'TIMER_EXTENDED'
  | 'LOT_PASSED'
  | 'PLAYER_SOLD' | 'PLAYER_UNSOLD' | 'PLAYER_WITHDRAWN'
  | 'RTM_OPENED' | 'RTM_EXERCISED' | 'RTM_PASSED' | 'RTM_RAISED' | 'RTM_MATCHED' | 'RTM_DECLINED'
  | 'ACCELERATED_PREP_OPENED' | 'PLAYER_RECALLED' | 'ACCELERATED_STARTED'
  | 'AUCTION_PAUSED' | 'AUCTION_RESUMED'
  | 'AUCTION_COMPLETED';

export interface AuctionEvent {
  sequence: number;
  type: AuctionEventType;
  at: number;
  payload: Record<string, unknown>;
}

export type Phase = 'LOBBY' | 'LIVE' | 'RTM' | 'BETWEEN' | 'ACCELERATED_PREP' | 'PAUSED' | 'COMPLETE';

export interface LiveLot {
  playerId: string;
  basePrice: Lakh;
  bid: Lakh | null;
  leader: string | null;
  deadline: number;
  passedIds?: string[];
}

export interface RtmState {
  stage: 'DECISION' | 'RAISE' | 'MATCH';
  playerId: string;
  formerFranchiseId: string;
  provisionalWinnerId: string;
  provisionalBid: Lakh;
  raisedBid: Lakh | null;
  deadline: number;
}

export type LotOutcome = {
  playerId: string;
  outcome: 'SOLD' | 'UNSOLD' | 'WITHDRAWN';
  franchiseId?: string;
  price?: Lakh;
  contractedFee?: Lakh;
  welfareExcess?: Lakh;
  acquisitionType?: 'AUCTION' | 'RTM';
};

export type BidResult =
  | { ok: true; sequence: number; amount: Lakh; deadline: number; duplicate?: boolean }
  | { ok: false; reason: RejectReason };

export type ActionResult =
  | { ok: true; sequence: number; duplicate?: boolean }
  | { ok: false; reason: RejectReason };
