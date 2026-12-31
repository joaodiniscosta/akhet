import { usd } from './prices.ts';
import type { Position, Result } from './types.ts';

/** A deposit, with what came of testing it, if that has finished. */
export interface Row {
  p: Pick<Position, 'price' | 'unit' | 'value' | 'known'>;
  r: Result | { verdict: 'waiting' };
}

/**
 * Adds everything up in dollars. Money that left the simulation counts, whoever wrote the contract, because it was
 * measured. Money that is said to be stuck counts only in contracts Akhet recognises: anyone can write a token that
 * claims to hold a million dollars and never pays. Money that a full exit should have paid and didn't is `lost`.
 * A deposit that's stuck and has no price can't be added, so it's counted in `stuck`.
 */
export function totals(rows: Row[]) {
  const sum = {
    free: 0,
    second: 0,
    all: 0,
    lost: 0,
    counted: 0,
    unpriced: 0,
    stuck: 0,
    claims: 0,
    unanswered: 0,
    waiting: 0,
  };
  for (const { p, r } of rows) {
    if (r.verdict === 'waiting') sum.waiting += 1;
    else if (r.verdict === 'unknown') sum.unanswered += 1;
    else if (p.price === null || p.price === undefined) {
      sum.unpriced += 1;
      if (r.verdict !== 'open' && p.known) sum.stuck += 1; // nobody knows how much, so it has to be said in words
    } else {
      const worth = (value: bigint) => usd(p, value) ?? 0;
      const free = worth(r.receive);
      // A fee or a loss: under a thousandth is rounding.
      const lost = r.verdict === 'open' && p.known && r.receive < p.value - p.value / 1000n;
      const whole = r.verdict === 'open' && !lost ? free : Math.max(free, worth(p.value));
      if (r.verdict !== 'open' && !p.known) sum.claims += 1;
      if (r.verdict === 'shut' && !p.known) continue;
      sum.free += free;
      if (lost) sum.lost += whole - free;
      if (p.known && r.forced) sum.second += Math.max(0, Math.min(whole, worth(r.forced.receive)) - free);
      sum.all += p.known ? whole : free;
      sum.counted += 1;
    }
  }
  return sum;
}
