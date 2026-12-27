import { decode, encode } from './abi.js';
import { inGroups } from './discover.js';

/** What an amount is worth in dollars, or null when the asset has no price. */
export const usd = ({ price, unit }, value) =>
  price === null || price === undefined ? null : (Number(value) / 10 ** unit.decimals) * price;

/** Prices from Aave's on-chain oracle. DefiLlama fills in assets that Aave doesn't list. */
export async function pricesOf(rpc, chain, assets, block, { fetch: fetcher = (...a) => fetch(...a) } = {}) {
  const wanted = [...new Set(assets.map((a) => a.toLowerCase()))];
  const answers = await inGroups(
    rpc,
    wanted.map((a) => ({ to: chain.oracle, data: encode('getAssetPrice', [a]) })),
    block,
  );
  const prices = new Map();
  wanted.forEach((a, i) => {
    const p = decode('getAssetPrice', answers[i]);
    if (p) prices.set(a, Number(p) / 1e8);
  });

  const missing = wanted.filter((a) => !prices.has(a));
  for (let i = 0; i < missing.length; i += 60) {
    try {
      const ids = missing
        .slice(i, i + 60)
        .map((a) => `${chain.slug}:${a}`)
        .join(',');
      const response = await fetcher(`https://coins.llama.fi/prices/current/${ids}`, {
        signal: AbortSignal.timeout(10000),
      });
      const { coins } = await response.json();
      for (const [id, { price, confidence }] of Object.entries(coins)) {
        if (Number.isFinite(price) && price > 0 && confidence >= 0.9) prices.set(id.split(':')[1].toLowerCase(), price);
      }
    } catch {
      /* these deposits are shown without a dollar value */
    }
  }
  return prices;
}
