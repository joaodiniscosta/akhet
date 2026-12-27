import { decode, encode } from './abi.js';
import { createRpc } from './rpc.js';
import { inGroups, reservesOf, tidy } from './discover.js';
import { pricesOf, usd } from './prices.js';

/** For each asset in a chain's main Aave market: how much is deposited, and how much cash is there to pay it back. */
export async function marketBoard(chain, options) {
  const rpc = createRpc(chain.nodes, options);
  const block = await rpc.block();
  const reserves = await reservesOf(rpc, [chain.main], block);
  const answers = await inGroups(
    rpc,
    reserves.flatMap(({ asset, receipt }) => [
      { to: asset, data: encode('symbol') },
      { to: asset, data: encode('decimals') },
      { to: receipt, data: encode('totalSupply') },
      { to: asset, data: encode('balanceOf', [receipt]) },
    ]),
    block,
  );
  const prices = await pricesOf(
    rpc,
    chain,
    reserves.map((r) => r.asset),
    block,
    options,
  );
  const rows = reserves
    .flatMap(({ asset }, i) => {
      const [symbol, decimals, deposited, cash] = ['symbol', 'decimals', 'totalSupply', 'balanceOf'].map((f, k) =>
        decode(f, answers[i * 4 + k]),
      );
      const price = prices.get(asset.toLowerCase());
      if (decimals === undefined || !deposited || cash === undefined || !price) return [];
      const unit = { decimals, symbol: tidy(symbol, 16) || 'token' };
      const all = usd({ price, unit }, deposited);
      const free = Math.min(all, usd({ price, unit }, cash));
      return [{ asset, symbol: unit.symbol, price, all, free, share: free / all }];
    })
    .sort((a, b) => b.all - a.all);
  if (!rows.length) throw new Error('No market data');
  return { block, rows, all: rows.reduce((s, r) => s + r.all, 0), free: rows.reduce((s, r) => s + r.free, 0) };
}
