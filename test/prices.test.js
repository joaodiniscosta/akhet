import { expect, it } from 'vitest';
import { pricesOf } from '../src/engine/prices.ts';
import { createRpc } from '../src/engine/rpc.ts';
import { at, chain } from './fake.js';

const [ORACLE, OLD, ETHER, LISTED, SURE, UNSURE, UNKNOWN] = Array.from({ length: 7 }, (_, i) => at(0xb000 + i));
const world = chain({
  [ORACLE]: { getAssetPrice: (a) => ({ [ETHER]: 2000n * 10n ** 8n, [LISTED]: 3n * 10n ** 8n })[a.toLowerCase()] ?? 0n },
  // Half an ether for everything but one, whatever the others say.
  [OLD]: { getAssetPrice: (a) => (a.toLowerCase() === UNKNOWN ? 0n : 5n * 10n ** 17n) },
});
const coins = {
  [`ethereum:${SURE}`]: { price: 7, confidence: 0.99 },
  [`ethereum:${UNSURE}`]: { price: 8, confidence: 0.82 }, // AMPL's, on the day $2.4M of it left the total
};
const ask = (url, init) =>
  url.includes('llama') ? Promise.resolve(new Response(JSON.stringify({ coins }))) : world.fetch(url, init);
const network = { slug: 'ethereum', oracle: ORACLE };
const rpc = createRpc([{ url: 'https://one', batch: 20 }], { fetch: ask, pause: 0 });
const wanted = [LISTED, SURE, UNSURE, UNKNOWN];

it('asks Aave first, DefiLlama next, and the old oracle only for what neither is sure of', async () => {
  const older = { oracle: OLD, ether: ETHER };
  const prices = await pricesOf(rpc, { ...network, older }, wanted, 1000, { fetch: ask });
  expect(wanted.map((a) => prices.get(a))).toEqual([3, 7, 1000, undefined]);
  const without = await pricesOf(rpc, network, wanted, 1000, { fetch: ask });
  expect(wanted.map((a) => without.get(a))).toEqual([3, 7, undefined, undefined]);
});
