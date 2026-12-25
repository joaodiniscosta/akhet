import http from 'node:http';
import { OWNER, at, chain, revert, token } from './fake.js';
const E18 = 10n ** 18n; const o = OWNER;
const CASH = at(0xa); const WETH = at(0x1a);
const v = (name, held, liquid, refuse = 'insufficient liquidity', asset = CASH, price = 10n ** 12n) => ({ ...token({ symbol: 'v', decimals: 18, balances: { [o]: held } }), name: () => name, asset: () => asset, convertToAssets: (s) => s / price, redeem: (s) => { if (s / price > liquid) revert(refuse); return s / price; } });
const POOL = '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2'; const A = at(0xd);
const usdc = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'; const rec = '0x98c23e9d8f34fefb1b7bd6a91b7ff122f4e16f5c';
const C = {
  [CASH]: token(), [WETH]: token({ symbol: 'WETH', decimals: 18 }),
  [at(1)]: v('Steakhouse Prime USDC', 12500n * E18, 5012_340000n),
  [at(2)]: v('Hyperithm USDC Apex', 2855n * E18, -1n, 'NotEnoughLiquidity()'),
  [at(3)]: v('Gauntlet WETH Prime', 4n * E18, 10n ** 30n, '', WETH, 1n),
  [at(4)]: { ...v('A vault with a queue', 900n * E18, 0n), redeem: () => 0n },
  [A]: { ...token({ symbol: 'aUSDC', balances: { [o]: 4800_000000n } }), POOL: () => POOL, UNDERLYING_ASSET_ADDRESS: () => CASH },
  [POOL]: { withdraw: (a, n) => { const w = n > 10n ** 60n ? 4800_000000n : n; if (w > 3600_000000n) revert('HealthFactorLowerThanLiquidationThreshold()'); return w; } },
  [usdc]: token({ balances: { [rec]: 1325n } }), [rec]: { ...token() },
};
const f = chain(C, { index: Object.keys(C).filter((k) => k !== POOL && k !== usdc), block: 26709000 });
const empty = chain({}, { index: [], block: 40000000 });
http.createServer(async (q, r) => { let b = ''; for await (const p of q) b += p; const u = q.headers['x-url'];
  if (b.includes('0x18160ddd')) { const l = JSON.parse(b); r.end(JSON.stringify(l.map((c, i) => ({ id: c.id, result: `0x${(i ? 10000n : 1325n).toString(16).padStart(64, '0')}` })))); return; }
  const x = await (u.includes('base') ? empty : f).fetch(u, { body: b }); r.end(await x.text()); }).listen(8999);
