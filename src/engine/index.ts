import { lower } from './abi.ts';
import { CHAINS } from './chains.ts';
import { isAddress, isDust, listedBy, madeBy, positionsOf, reservesOf, tokensOf } from './discover.ts';
import type { ListState } from './discover.ts';
import { drill, openings } from './drill.ts';
import { writtenDown } from './ledgers.ts';
import { pricesOf, usd } from './prices.ts';
import { signerOf } from './probe.ts';
import { createRpc, paired } from './rpc.ts';
import type { Address, Chain, Options, Position, Result } from './types.ts';

export { CHAINS };
export { totals } from './totals.ts';
export { marketBoard } from './board.ts';
export { checkExit, exitKey, findExits, readKey, receiptOf } from './exit.ts';

export interface Watcher {
  /** Called once, with every deposit found, before any of them is tested. */
  onPositions?: (
    positions: Position[],
    about: { list: ListState; disputed: number; alone: boolean; dust: number; block: number },
  ) => void;
  /** Called as each test ends. */
  onResult?: (position: Position, result: Result) => void;
  /** Vaults to look into whatever the index says, such as those in the public record. The address isn't sent for this. */
  vaults?: () => Promise<Address[]>;
  options?: Options;
}

/** Runs the whole check on one chain and reports each result as it arrives, largest deposit first. */
export async function checkChain(
  chain: Chain,
  owner: Address,
  { onPositions, onResult, vaults, options }: Watcher = {},
): Promise<void> {
  const rpc = createRpc(chain.nodes, options);
  const sure = paired(rpc);
  const block = await rpc.block();
  const [{ tokens: listed, list }, reserves, signer, recorded, lists, written] = await Promise.all([
    tokensOf(chain, owner, options),
    reservesOf(sure, Object.keys(chain.pools) as Address[], block),
    signerOf(rpc, owner, block),
    vaults?.().catch(() => []) ?? [],
    listedBy(sure, chain, block),
    writtenDown(sure, chain, owner, block),
  ]);
  const made = list === 'whole' ? [] : await madeBy(sure, chain, block).catch(() => []);
  const tokens = new Set([
    ...listed,
    ...recorded.filter(isAddress).map(lower),
    ...made,
    ...lists.keys(),
    ...(Object.keys(chain.vaults) as Address[]),
    ...reserves.map((r) => r.receipt),
  ]);
  const all = [...(await positionsOf(sure, chain, owner, [...tokens], block, reserves, lists)), ...written];
  const kept = all.filter((p) => !isDust(p));
  const prices = await pricesOf(
    sure,
    chain,
    kept.map((p) => p.asset),
    block,
    options,
  );
  const positions = kept
    .map((p): Position => ({ ...p, price: prices.get(lower(p.asset)) ?? null }))
    .sort((a, b) => (usd(b, b.value) ?? -1) - (usd(a, a.value) ?? -1));
  onPositions?.(positions, { list, disputed: sure.disputed, alone: sure.alone, dust: all.length - kept.length, block });
  const first = await openings(rpc, positions, owner, block, signer);
  let next = 0;
  const worker = async () => {
    while (next < positions.length) {
      const position = positions[next++];
      let result: Result;
      try {
        result = await drill(rpc, position, owner, block, first.get(position), signer);
      } catch {
        result = { verdict: 'unknown', why: 'node', block };
      }
      onResult?.(position, result);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
}
