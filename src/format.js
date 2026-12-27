import { formatUnits } from 'viem';

/** Rounds down, so an amount shown is never more than the simulation allowed. */
export function amount(value, { decimals, symbol }) {
  const n = Number(formatUnits(value, decimals));
  const places = n >= 1000 ? 0 : n >= 1 ? 2 : 6;
  const f = 10 ** places;
  const down = Math.floor(n * f) / f;
  if (n > 0 && down === 0) return `under ${1 / f} ${symbol}`;
  return `${down.toLocaleString('en-GB', { maximumFractionDigits: places })} ${symbol}`;
}

/** Dollars, rounded down: $3.42M, $15,206, $4.18. */
export function dollars(n) {
  if (n === null || n === undefined) return 'No price';
  for (const [size, letter] of [
    [1e9, 'B'],
    [1e6, 'M'],
  ]) {
    if (n >= size) {
      const v = n / size;
      const f = v >= 100 ? 1 : v >= 10 ? 10 : 100;
      return `$${(Math.floor(v * f) / f).toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)}${letter}`;
    }
  }
  if (n >= 100) return `$${Math.floor(n).toLocaleString('en-GB')}`;
  if (n >= 0.01) return `$${(Math.floor(n * 100) / 100).toFixed(2)}`;
  return n > 0 ? 'Under $0.01' : '$0';
}

export function percent(share) {
  const p = share * 100;
  if (p >= 100) return '100%';
  if (p >= 99) return `${Math.min(99.9, Math.floor(p * 10) / 10)}%`;
  if (p >= 1) return `${Math.floor(p)}%`;
  if (p === 0) return '0%';
  return p < 0.1 ? 'Under 0.1%' : `${Math.floor(p * 10) / 10}%`;
}

export const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
