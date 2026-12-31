import { usd } from './prices.ts';
import type { Position, Result } from './types.ts';

/** A deposit, with what came of testing it, if that has finished. */
export interface Row {
  p: Pick<Position, 'price' | 'unit' | 'value' | 'known'>;
  r: Result | { verdict: 'waiting' };
}

/**
 * Adds everything up in dollars, for the contracts that Akhet recognises. Anyone can write a token that claims to hold
 * a million dollars and never pays, or one that pays only when it sees that it's in a simulation, and there will always
 * be some way to tell. What arrived from those is in `unsure`, and what didn't is counted in `claims`. Money that a full
 * exit should have paid and didn't is `lost`. A deposit that's stuck and has no price can't be added, so it's counted
 * in `stuck`.
 */
export function totals(rows: Row[]) {
  const sum = {
    free: 0,
    unsure: 0,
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
      if (!p.known) {
        if (r.verdict !== 'open') sum.claims += 1;
        sum.unsure += free;
        continue;
      }
      // A fee or a loss: under a thousandth is rounding.
      const lost = r.verdict === 'open' && r.receive < p.value - p.value / 1000n;
      const whole = r.verdict === 'open' && !lost ? free : Math.max(free, worth(p.value));
      sum.free += free;
      if (lost) sum.lost += whole - free;
      if (r.forced) sum.second += Math.max(0, Math.min(whole, worth(r.forced.receive)) - free);
      sum.all += whole;
      sum.counted += 1;
    }
  }
  return sum;
}
