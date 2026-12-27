import { decode, encode, lower } from './abi.ts';
import { inGroups } from './discover.ts';
import type { Address, Chain, Options, Rpc, Unit } from './types.ts';

export const dollars = (price: number, decimals: number, value: bigint) => (Number(value) / 10 ** decimals) * price;

/** What an amount is worth in dollars, or null when the asset has no price. */
export const usd = ({ price, unit }: { price?: number | null; unit: Unit }, value: bigint) =>
  price === null || price === undefined ? null : dollars(price, unit.decimals, value);

/** Prices from Aave's on-chain oracle. DefiLlama fills in assets that Aave doesn't list. */
export async function pricesOf(
  rpc: Rpc,
  chain: Chain,
  assets: Address[],
  block: number,
  { fetch: fetcher = (...a) => fetch(...a) }: Options = {},
): Promise<Map<Address, number>> {
  const wanted = [...new Set(assets.map(lower))];
  const answers = await inGroups(
    rpc,
    wanted.map((a) => ({ to: chain.oracle, data: encode('getAssetPrice', [a]) })),
    block,
  );
  const prices = new Map<Address, number>();
  wanted.forEach((a, i) => {
    const price = decode('getAssetPrice', answers[i]);
    if (price) prices.set(a, Number(price) / 1e8);
  });

  const missing = wanted.filter((a) => !prices.has(a));
  for (let i = 0; i < missing.length; i += 60) {
    try {
      const ids = missing.slice(i, i + 60).map((a) => `${chain.slug}:${a}`);
      const response = await fetcher(`https://coins.llama.fi/prices/current/${ids.join(',')}`, {
        signal: AbortSignal.timeout(10000),
      });
      const { coins } = (await response.json()) as { coins: Record<string, { price: number; confidence: number }> };
      for (const [id, { price, confidence }] of Object.entries(coins)) {
        const asset = id.split(':')[1] as Address;
        if (Number.isFinite(price) && price > 0 && confidence >= 0.9) prices.set(lower(asset), price);
      }
    } catch {
      /* these deposits are shown without a dollar value */
    }
  }
  return prices;
}
