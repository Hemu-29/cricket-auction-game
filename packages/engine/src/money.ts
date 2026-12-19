import type { IncrementTier, Lakh } from './types';

export function incrementAt(current: Lakh, tiers: IncrementTier[]): Lakh {
  for (const t of tiers) if (t.upTo === null || current < t.upTo) return t.step;
  const last = tiers[tiers.length - 1];
  if (!last) throw new Error('ruleset has no increment tiers');
  return last.step;
}

/** The next valid price above `current`. */
export function nextPrice(current: Lakh, tiers: IncrementTier[]): Lakh {
  return current + incrementAt(current, tiers);
}

/** Is `amount` reachable from `base` by repeatedly applying the ladder? */
export function isOnLadder(amount: Lakh, base: Lakh, tiers: IncrementTier[]): boolean {
  let p = base;
  while (p < amount) p = nextPrice(p, tiers);
  return p === amount;
}

export function assertInteger(n: number, what: string): void {
  if (!Number.isSafeInteger(n)) throw new Error(`${what} must be an integer number of lakh, got ${n}`);
}

/** 1250 -> "₹12.5 Cr", 20 -> "₹20 L" */
export function formatLakh(v: Lakh): string {
  if (v >= 100) {
    const cr = v / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} Cr`;
  }
  return `₹${v} L`;
}
