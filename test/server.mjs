// A stand-in for the public nodes, the index and the record. The browser tests ask it directly. To look at the
// interface without a network: node test/server.mjs, which answers on port 8999 for the address in the x-url header.
// MORE=100 adds small vaults, and SLOW=400 delays every answer by up to that many milliseconds.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { OWNER as o, at, chain, revert, token, vaultV2 } from './fake.js';
import { pack } from '../history/format.mjs';
import { CHAINS } from '../src/engine/chains.ts';

const E18 = 10n ** 18n;
const { main, oracle, factories } = CHAINS[1];
const ASSETS = [
  ['USDC', 6, 5900, 13, 1],
  ['WETH', 18, 7200, 16, 3400],
  ['USDT', 6, 4700, 21, 1],
  ['weETH', 18, 3900, 96, 3650],
  ['WBTC', 8, 2600, 88, 91000],
  ['wstETH', 18, 2100, 71, 4100],
  ['cbBTC', 8, 1500, 90, 91000],
  ['USDe', 18, 700, 34, 1],
  ['LINK', 18, 260, 97, 14],
  ['DAI', 18, 190, 24, 1],
  ['AAVE', 18, 160, 100, 170],
  ['GHO', 18, 90, 11, 1],
  ['FRAX', 18, 14, 4, 1],
  ['sUSD', 18, 0.09, 60, 1],
  ['BAL', 18, 0.04, 100, 1],
  ['STG', 18, 0.002, 80, 0.2],
];
const C = {
  [main]: {},
  [oracle.toLowerCase()]: {},
  [factories[0].at.toLowerCase()]: {},
  [factories[3].at.toLowerCase()]: {},
};
const info = ASSETS.map(([symbol, decimals, millions, free, price], i) => {
  const all = BigInt(Math.round((millions * 1e6) / price)) * 10n ** BigInt(decimals);
  const asset = at(0x1000000 + i);
  const receipt = at(0x2000000 + i);
  C[asset] = token({ symbol, decimals, balances: { [receipt]: (all * BigInt(free)) / 100n } });
  C[receipt] = {
    ...token({
      symbol: `a${symbol}`,
      decimals,
      balances: { [o]: i < 2 ? BigInt([48200, 6][i]) * 10n ** BigInt(decimals) : 0n },
    }),
    totalSupply: () => all,
    POOL: () => main,
    UNDERLYING_ASSET_ADDRESS: () => asset,
  };
  return { asset, receipt, price, decimals };
});
const by = (a) => info.find((x) => x.asset === a.toLowerCase());
C[main] = {
  getReservesList: () => info.map((x) => x.asset),
  getReserveData: (a) => [1n << 56n, 0n, 0n, 0n, 0n, 0n, 0n, 1n, BigInt(by(a).receipt), 0n],
  withdraw: (a, n) => {
    const all = C[by(a).receipt].balanceOf(o);
    const w = n > 10n ** 60n ? all : n;
    if (by(a).decimals === 18 && w > 4n * E18) revert('HealthFactorLowerThanLiquidationThreshold()');
    return w;
  },
};
C[oracle.toLowerCase()] = { getAssetPrice: (a) => BigInt(Math.round((by(a)?.price ?? 0) * 1e8)) };
const usdc = info[0].asset;
const weth = info[1].asset;
const vault = (name, held, liquid, refuse = 'insufficient liquidity', asset = usdc, price = 10n ** 12n) => ({
  ...token({ symbol: 'v', decimals: 18, balances: { [o]: held } }),
  name: () => name,
  asset: () => asset,
  convertToAssets: (s) => s / price,
  convertToShares: (a) => a * price,
  totalAssets: () => (asset === usdc ? 4000000_000000n : 1200n * E18),
  redeem: (s) => {
    if (s / price > liquid) revert(refuse);
    return s / price;
  },
});
const odd = at(0x1ff0000);
C[odd] = token({ symbol: 'IAU_wstETH_LONG', decimals: 18, balances: {} });
const V = [
  vault('Treehouse ETH with a very long vault name indeed', 40345n * 10n ** 12n, -1n, 'NotEnoughLiquidity()', odd, 1n),
  vault('Steakhouse Prime USDC', 125000n * E18, 50123_340000n),
  vault('Hyperithm USDC Apex', 28550n * E18, -1n, 'NotEnoughLiquidity()'),
  vault('Gauntlet WETH Prime', 14n * E18, 10n ** 30n, '', weth, 1n),
  { ...vault('A vault with a queue', 900n * E18, 0n), redeem: () => 0n },
  vault('Free money vault', 9000000n * E18, -1n, 'soon'),
  vault('EVK Vault eUSDC-64', 3570n * E18, -1n, 'E_OperationDisabled()'),
  ...Array.from({ length: Number(process.env.MORE ?? 0) }, (_, i) =>
    vault(`Small vault ${i + 1}`, BigInt(40 + i * 37) * E18, 10n ** 30n),
  ),
];
V.forEach((v, i) => {
  C[at(0x3000 + i)] = v;
});
C[factories[0].at.toLowerCase()] = { isVaultV2: (v) => ![0x3005, 0x3006].includes(Number(BigInt(v))) };
C[factories[3].at.toLowerCase()] = { isProxy: (v) => Number(BigInt(v)) === 0x3006 };
// One vault with nothing free, and a second way out through its markets.
const { vault: forced, ...parts } = vaultV2({
  asset: usdc,
  held: 40000_000000n,
  idle: 0n,
  penalty: 5n * 10n ** 15n,
  markets: [{ cash: 21000_000000n }, { cash: 9000_000000n }],
});
Object.assign(C, parts, { [at(0x4000)]: { ...forced, name: () => 'Api3 dCOMP USDC' } });

// A made-up record: mostly open, some closed now and then, one shut for good.
const names = [
  'Steakhouse Prime USDC',
  'Hyperithm USDC Apex',
  'Gauntlet WETH Prime',
  'Api3 dCOMP USDC',
  'RockawayX f(x) Protocol Ecosystem USDC',
  'USDC',
  'WETH',
  'Clearstar USDC Core',
];
const times = Array.from(
  { length: 96 },
  (_, i) => Math.floor(Date.now() / 1000) - (i < 90 ? (90 - i) * 86400 : (95 - i) * 3600),
).sort((a, b) => a - b);
const items = Object.fromEntries(
  names.flatMap((name, i) =>
    [1, 8453].map((id, k) => {
      const key = `${id === 1 ? 'ethereum' : 'base'}:${i < 4 && !k ? at([0x3001, 0x3002, 0x3003, 0x4000][i]) : at(0x9000 + i * 2 + k)}`;
      const log = times
        .map((_, t) => {
          const bad = (t * 7 + i * 13 + k * 5) % 23 < i - 1 || (i === 1 && t > 60);
          const usual = bad ? i % 2 : 3 - (i % 2 && t % 9 === 0);
          return i === 7 && t < 40 ? '.' : pack({ usual, either: bad && i !== 4 ? 3 : usual });
        })
        .join('');
      return [
        key,
        {
          chain: id,
          at: key.split(':')[1],
          name,
          type: i === 5 || i === 6 ? 'market' : 'v2',
          all: 4e6 * (i + 1) ** 2,
          of: 3,
          log,
        },
      ];
    }),
  ),
);
const events = [
  {
    time: times.at(-2),
    key: Object.keys(items)[2],
    kind: 'closed',
    text: 'Hyperithm USDC Apex on Ethereum: a $100,000 withdrawal no longer works. Not even $10,000 can leave the usual way. Morpho’s forced exit still works, for a penalty.',
  },
];
const full = chain(C, { index: [...V.map((_, i) => at(0x3000 + i)), at(0x4000)], block: 26709000 });
const empty = chain({}, { block: 40000000 });
/** What the network would answer to one request. */
export async function answer(url, body) {
  if (process.env.SLOW) await new Promise((done) => setTimeout(done, Number(process.env.SLOW) * Math.random()));
  if (url.endsWith('history.json')) return JSON.stringify({ times, items });
  if (url.endsWith('events.json')) return JSON.stringify(events);
  const network = url.includes('base') ? empty : full;
  return (await network.fetch(url, { body })).text();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  http
    .createServer(async (request, response) => {
      let body = '';
      for await (const part of request) body += part;
      response.end(await answer(request.headers['x-url'], body));
    })
    .listen(8999);
}
