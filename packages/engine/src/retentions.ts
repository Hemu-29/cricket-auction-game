import type { Franchise, FranchiseSetup, Player, RetentionInput, Ruleset } from './types';

export interface RetentionValidationError {
  franchiseId: string;
  playerId: string;
  message: string;
}

export interface AppliedRetentions {
  franchises: Franchise[];
  retainedPlayerIds: Set<string>;
  errors: RetentionValidationError[];
}

export function applyRetentions(
  ruleset: Ruleset,
  setups: FranchiseSetup[],
  retentions: RetentionInput[],
  players: ReadonlyMap<string, Player>,
): AppliedRetentions {
  const errors: RetentionValidationError[] = [];
  const retainedPlayerIds = new Set<string>();
  const retRules = ruleset.retention;
  const rtmRules = ruleset.rtm;

  const franchises: Franchise[] = setups.map((f) => ({
    ...f,
    purse: ruleset.purse,
    startingPurse: ruleset.purse,
    retentionSpent: 0,
    squad: [],
    overseasCount: 0,
    rtmRemaining: rtmRules?.enabled
      ? (rtmRules.sharedWithRetentionCap ? (retRules?.maxTotal ?? 0) : (rtmRules.maxRtm ?? 0))
      : 0,
    retentionsCount: 0,
    cappedRetentions: 0,
    uncappedRetentions: 0,
    welfareExcessTotal: 0,
  }));

  const byId = new Map(franchises.map((f) => [f.id, f]));

  for (const r of retentions) {
    const f = byId.get(r.franchiseId);
    if (!f) {
      errors.push({ franchiseId: r.franchiseId, playerId: r.playerId, message: 'Unknown franchise' });
      continue;
    }
    const p = players.get(r.playerId);
    if (!p) {
      errors.push({ franchiseId: r.franchiseId, playerId: r.playerId, message: 'Unknown player' });
      continue;
    }
    if (retainedPlayerIds.has(r.playerId)) {
      errors.push({ franchiseId: r.franchiseId, playerId: r.playerId, message: 'Player retained by multiple franchises' });
      continue;
    }

    if (retRules?.enabled) {
      if (f.retentionsCount >= retRules.maxTotal) {
        errors.push({ franchiseId: f.id, playerId: p.id, message: `Exceeds max retentions (${retRules.maxTotal})` });
        continue;
      }
      if (r.retentionType === 'CAPPED' && f.cappedRetentions >= retRules.maxCapped) {
        errors.push({ franchiseId: f.id, playerId: p.id, message: `Exceeds max capped retentions (${retRules.maxCapped})` });
        continue;
      }
      if (r.retentionType === 'UNCAPPED' && f.uncappedRetentions >= retRules.maxUncapped) {
        errors.push({ franchiseId: f.id, playerId: p.id, message: `Exceeds max uncapped retentions (${retRules.maxUncapped})` });
        continue;
      }
    }

    if (f.squad.length >= ruleset.squadMax) {
      errors.push({ franchiseId: f.id, playerId: p.id, message: 'Exceeds max squad size' });
      continue;
    }
    if (p.overseas && f.overseasCount >= ruleset.overseasMax) {
      errors.push({ franchiseId: f.id, playerId: p.id, message: 'Exceeds max overseas players' });
      continue;
    }

    let deduction: number;
    if (r.deduction !== undefined) {
      deduction = r.deduction;
    } else if (retRules?.enabled) {
      if (r.retentionType === 'CAPPED') {
        const slotIdx = f.cappedRetentions;
        deduction = retRules.cappedDeductions[slotIdx] ?? retRules.cappedDeductions[retRules.cappedDeductions.length - 1] ?? 0;
      } else {
        deduction = retRules.uncappedDeduction;
      }
    } else {
      deduction = 0;
    }

    if (deduction > f.purse) {
      errors.push({ franchiseId: f.id, playerId: p.id, message: 'Insufficient purse for retention deduction' });
      continue;
    }

    retainedPlayerIds.add(p.id);
    f.purse -= deduction;
    f.startingPurse -= deduction;
    f.retentionSpent += deduction;
    f.retentionsCount += 1;
    if (r.retentionType === 'CAPPED') f.cappedRetentions += 1;
    else f.uncappedRetentions += 1;

    if (p.overseas) f.overseasCount += 1;
    f.squad.push({
      playerId: p.id,
      price: deduction,
      contractedFee: r.contractValue ?? deduction,
      acquisitionType: 'RETENTION',
    });

    if (rtmRules?.enabled && rtmRules.sharedWithRetentionCap && retRules) {
      f.rtmRemaining = Math.max(0, retRules.maxTotal - f.retentionsCount);
    }
  }

  return { franchises, retainedPlayerIds, errors };
}
