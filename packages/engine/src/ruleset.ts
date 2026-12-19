import type { RuleOverride, Ruleset, TimerProfile } from './types';

export const TIMER_PROFILES: Record<'standard' | 'fast' | 'blitz', TimerProfile> = {
  standard: { openMs: 12000, resetMs: 8000, betweenMs: 3500 },
  fast: { openMs: 7000, resetMs: 5000, betweenMs: 2200 },
  blitz: { openMs: 4000, resetMs: 3000, betweenMs: 1400 },
};

/**
 * SAMPLE ruleset for the prototype & V1 solo/custom baseline.
 * Purse, squad, overseas, retention and RTM shape follow the 2025 cycle summarised in the spec,
 * while the increment ladder and timers are PLACEHOLDERS.
 */
export const SAMPLE_RULESET: Ruleset = {
  id: 'sample-mega-v1',
  version: 1,
  leagueId: 'sample',
  seasonId: 'sample-2025-mega',
  year: 2025,
  format: 'MEGA',
  effectiveDate: '2025-01-01',
  currency: 'INR',
  label: 'Sample Mega Auction',
  verification: 'SAMPLE',
  rulesMode: 'SAMPLE',
  purse: 12000,
  overallSalaryCap: 14600,
  minSpendPct: 75,
  squadMin: 18,
  squadMax: 25,
  overseasMax: 8,
  overseasPlayingXiMax: 4,
  antiSniping: true,
  increments: [
    { upTo: 100, step: 5 },
    { upTo: 200, step: 10 },
    { upTo: 500, step: 20 },
    { upTo: null, step: 25 },
  ],
  timer: TIMER_PROFILES.standard,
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
    enabled: false,
    maxRecallsPerFranchise: 3,
  },
  notes: [
    'Increment ladder and timers are placeholders, not historical.',
    'Players and franchises are fictional.',
  ],
};

export interface CustomRulesetInput {
  purse?: number;
  squadMin?: number;
  squadMax?: number;
  overseasMax?: number;
  minSpendPct?: number;
  rtmEnabled?: boolean;
  rtmMode?: 'RAISE_AND_MATCH' | 'DIRECT_MATCH';
  acceleratedEnabled?: boolean;
  antiSniping?: boolean;
  specialFeeCap?: number;
  timer?: TimerProfile;
  timerLabel?: string;
}

/**
 * Create a CUSTOM ruleset from a base ruleset while recording every single override.
 * Custom rooms must never carry VERIFIED or Official IPL Simulation labels.
 */
export function createCustomRuleset(base: Ruleset, overrides: CustomRulesetInput): Ruleset {
  const recorded: RuleOverride[] = [...(base.customOverrides ?? [])];
  const next: Ruleset = {
    ...base,
    id: `${base.id}-custom`,
    version: base.version + 1,
    rulesMode: 'CUSTOM',
    verification: base.verification === 'SAMPLE' ? 'SAMPLE' : 'PARTIAL',
    label: base.label.endsWith('(Custom)') ? base.label : `${base.label} (Custom)`,
    notes: [...base.notes, 'Custom room overrides active; not an official historical ruleset.'],
  };

  const track = (field: string, label: string, defVal: unknown, curVal: unknown) => {
    if (curVal !== undefined && curVal !== defVal) {
      recorded.push({ field, label, defaultValue: defVal, customValue: curVal });
    }
  };

  if (overrides.purse !== undefined && overrides.purse !== base.purse) {
    track('purse', 'Auction Purse', base.purse, overrides.purse);
    next.purse = overrides.purse;
  }
  if (overrides.squadMin !== undefined && overrides.squadMin !== base.squadMin) {
    track('squadMin', 'Min Squad Size', base.squadMin, overrides.squadMin);
    next.squadMin = overrides.squadMin;
  }
  if (overrides.squadMax !== undefined && overrides.squadMax !== base.squadMax) {
    track('squadMax', 'Max Squad Size', base.squadMax, overrides.squadMax);
    next.squadMax = overrides.squadMax;
  }
  if (overrides.overseasMax !== undefined && overrides.overseasMax !== base.overseasMax) {
    track('overseasMax', 'Max Overseas Players', base.overseasMax, overrides.overseasMax);
    next.overseasMax = overrides.overseasMax;
  }
  if (overrides.minSpendPct !== undefined && overrides.minSpendPct !== base.minSpendPct) {
    track('minSpendPct', 'Min Spend %', base.minSpendPct ?? 0, overrides.minSpendPct);
    next.minSpendPct = overrides.minSpendPct;
  }
  if (overrides.antiSniping !== undefined && overrides.antiSniping !== (base.antiSniping ?? true)) {
    track('antiSniping', 'Anti-Sniping Extension', base.antiSniping ?? true, overrides.antiSniping);
    next.antiSniping = overrides.antiSniping;
  }
  if (overrides.specialFeeCap !== undefined && overrides.specialFeeCap !== base.specialFeeCap) {
    track('specialFeeCap', 'Overseas Fee Cap', base.specialFeeCap ?? 'None', overrides.specialFeeCap);
    next.specialFeeCap = overrides.specialFeeCap;
  }
  if (overrides.rtmEnabled !== undefined && base.rtm && overrides.rtmEnabled !== base.rtm.enabled) {
    track('rtm.enabled', 'RTM Enabled', base.rtm.enabled, overrides.rtmEnabled);
    next.rtm = { ...base.rtm, enabled: overrides.rtmEnabled };
  }
  if (overrides.rtmMode !== undefined && base.rtm && overrides.rtmMode !== base.rtm.mode) {
    track('rtm.mode', 'RTM Procedure', base.rtm.mode, overrides.rtmMode);
    next.rtm = { ...(next.rtm ?? base.rtm), mode: overrides.rtmMode };
  }
  if (overrides.acceleratedEnabled !== undefined && base.accelerated && overrides.acceleratedEnabled !== base.accelerated.enabled) {
    track('accelerated.enabled', 'Accelerated Rounds', base.accelerated.enabled, overrides.acceleratedEnabled);
    next.accelerated = { ...base.accelerated, enabled: overrides.acceleratedEnabled };
  }
  if (overrides.timer && (overrides.timer.openMs !== base.timer.openMs || overrides.timer.resetMs !== base.timer.resetMs)) {
    track('timer', 'Timer Profile', `${base.timer.openMs / 1000}s/${base.timer.resetMs / 1000}s`, overrides.timerLabel ?? `${overrides.timer.openMs / 1000}s/${overrides.timer.resetMs / 1000}s`);
    next.timer = overrides.timer;
  }

  next.customOverrides = recorded;
  return next;
}
