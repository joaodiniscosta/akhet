import { CHAINS } from './chains.js';
import { createRpc } from './rpc.js';
import { isDust, positionsOf, reservesOf, tokensOf } from './discover.js';
import { pricesOf, usd } from './prices.js';
import { drill, openings } from './drill.js';

export { CHAINS };
export { totals } from './totals.js';
export { marketBoard } from './board.js';

/** Runs the whole check on one chain and reports each result as it arrives, largest deposit first. */
export async function checkChain(chain, owner, { onPositions, onResult, options } = {}) {
  const rpc = createRpc(chain.nodes, options);
  const block = await rpc.block();
  const [{ tokens: listed, list }, reserves] = await Promise.all([
    tokensOf(chain, owner, options),
    reservesOf(rpc, Object.keys(chain.pools), block),
  ]);
  const all = await positionsOf(
    rpc,
    chain,
    owner,
    [...new Set([...listed, ...reserves.map((r) => r.receipt)])],
    block,
    reserves,
  );
  const kept = all.filter((p) => !isDust(p));
  const prices = await pricesOf(
    rpc,
    chain,
    kept.map((p) => p.asset),
    block,
    options,
  );
  const positions = kept
    .map((p) => ({ ...p, price: prices.get(p.asset.toLowerCase()) ?? null }))
    .sort((a, b) => (usd(b, b.value) ?? -1) - (usd(a, a.value) ?? -1));
  onPositions?.(positions, { list, dust: all.length - kept.length, block });
  const first = await openings(rpc, positions, owner, block);
  let next = 0;
  const worker = async () => {
    while (next < positions.length) {
      const position = positions[next++];
      let result;
      try {
        result = await drill(rpc, position, owner, block, first.get(position));
      } catch {
        result = { verdict: 'unknown', why: 'node', block };
      }
      onResult?.(position, result);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
}
