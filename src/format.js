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

export function percent(share) {
  const p = share * 100;
  if (p >= 99) return `${Math.min(99.9, Math.floor(p * 10) / 10)}%`;
  if (p >= 1) return `${Math.floor(p)}%`;
  return p < 0.1 ? 'Under 0.1%' : `${Math.floor(p * 10) / 10}%`;
}

export const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
