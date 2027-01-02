import { decode, encode, lower } from './abi.ts';
import { inGroups, reservesOf, tidy } from './discover.ts';
import { dollars, pricesOf } from './prices.ts';
import { createRpc, paired } from './rpc.ts';
import type { Address, Chain, Options } from './types.ts';

export interface BoardRow {
  asset: Address;
  /** The token that people get for depositing it, which names the exit. */
  receipt: Address;
  symbol: string;
  price: number;
  /** Dollars deposited, dollars that could leave now, and the second as a part of the first. */
  all: number;
  free: number;
  share: number;
}

export interface Board {
  block: number;
  rows: BoardRow[];
  all: number;
  free: number;
}

/** For each asset in a chain's main Aave market: how much is deposited, and how much cash is there to pay it back. */
export async function marketBoard(chain: Chain, options?: Options): Promise<Board> {
  const rpc = paired(createRpc(chain.nodes, options));
  const block = await rpc.block();
  const reserves = await reservesOf(rpc, [chain.main], block);
  const calls = reserves.flatMap(({ asset, receipt }) => [
    { to: asset, data: encode('symbol') },
    { to: asset, data: encode('decimals') },
    { to: receipt, data: encode('totalSupply') },
    { to: asset, data: encode('balanceOf', [receipt]) },
  ]);
  const assets = reserves.map((r) => r.asset);
  const [answers, prices] = await Promise.all([
    inGroups(rpc, calls, block),
    pricesOf(rpc, chain, assets, block, options),
  ]);
  const rows = reserves
    .flatMap(({ asset, receipt, paused }, i): BoardRow[] => {
      const symbol = decode('symbol', answers[i * 4]);
      const decimals = decode('decimals', answers[i * 4 + 1]);
      const deposited = decode('totalSupply', answers[i * 4 + 2]);
      const cash = decode('balanceOf', answers[i * 4 + 3]);
      const price = prices.get(lower(asset));
      if (decimals === undefined || !deposited || cash === undefined || !price) return [];
      const all = dollars(price, decimals, deposited);
      const free = paused ? 0 : Math.min(all, dollars(price, decimals, cash)); // cash that nobody can take isn't free
      return [{ asset, receipt, symbol: tidy(symbol, 16) || 'token', price, all, free, share: free / all }];
    })
    .sort((a, b) => b.all - a.all);
  if (!rows.length) throw new Error('No market data');
  return { block, rows, all: rows.reduce((s, r) => s + r.all, 0), free: rows.reduce((s, r) => s + r.free, 0) };
}
