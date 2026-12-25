import { CHAINS } from './chains.js';
import { createRpc } from './rpc.js';
import { isDust, positionsOf, tokensOf } from './discover.js';
import { drill } from './drill.js';

export { CHAINS };

/** Runs the whole check on one chain and reports each result as it arrives. */
export async function checkChain(chain, owner, { onPositions, onResult, options } = {}) {
  const rpc = createRpc(chain.nodes, options);
  const block = await rpc.block();
  const { tokens, complete } = await tokensOf(chain, owner, options);
  const all = await positionsOf(rpc, chain, owner, tokens, block);
  const positions = all.filter((p) => !isDust(p));
  onPositions?.(positions, { complete, dust: all.length - positions.length, tokens: tokens.length, block });
  let next = 0;
  const worker = async () => {
    while (next < positions.length) {
      const position = positions[next++];
      let result;
      try { result = await drill(rpc, position, owner, block); } catch { result = { verdict: 'unknown', why: 'node', block }; }
      onResult?.(position, result);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
