import { usd } from './prices.js';

/**
 * Adds everything up in dollars. Money that left the simulation counts, whoever wrote the contract, because it was
 * measured. Money that is said to be stuck counts only in contracts Akhet recognises: anyone can write a token that
 * claims to hold a million dollars and never pays.
 */
export function totals(rows) {
  const sum = { free: 0, second: 0, all: 0, counted: 0, unpriced: 0, claims: 0, unanswered: 0, waiting: 0 };
  for (const { p, r } of rows) {
    if (r.verdict === 'waiting') sum.waiting += 1;
    else if (r.verdict === 'unknown') sum.unanswered += 1;
    else if (p.price === null || p.price === undefined) sum.unpriced += 1;
    else {
      const free = usd(p, r.receive);
      const whole = r.verdict === 'open' ? free : Math.max(free, usd(p, p.value));
      if (r.verdict !== 'open' && !p.known) sum.claims += 1;
      if (r.verdict === 'shut' && !p.known) continue;
      sum.free += free;
      if (p.known && r.forced) sum.second += Math.max(0, Math.min(whole, usd(p, r.forced.receive)) - free);
      sum.all += p.known ? whole : free;
      sum.counted += 1;
    }
  }
  return sum;
}
