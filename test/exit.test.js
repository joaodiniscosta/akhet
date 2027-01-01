// One vault or market, as somebody who only thinks about it, and the markets that write deposits down.
import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { describe, expect, it } from 'vitest';
import { CHAINS, checkChain, checkExit, exitKey, findExits, readKey, receiptOf } from '../src/engine/index.ts';
import { exitAt } from '../src/engine/exit.ts';
import { comet, hub as hubs, spoke, writtenDown } from '../src/engine/ledgers.ts';
import { NOBODY, place } from '../src/engine/pretend.ts';
import { createRpc } from '../src/engine/rpc.ts';
import { because, byHand, reason } from '../src/words.js';
import { OWNER, at, burnGas, chain, revert, token } from './fake.js';

const CASH = at(0xa);
const WETH = at(0x22);
const VAULT = at(0xb);
const COMET = at(0xc0);
const SPOKE = at(0xa4);
const HUB = at(0xa5);
const POOL = at(0xc);
const RECEIPT = at(0xd);
const ORACLE = at(0x0c1e);
const LIST = at(0xf1);
const USDC = 10n ** 6n;
const MAX = 2n ** 256n - 1n;
const near = (a, b) => a <= b && a > b - b / 1000n;
const CHAIN = {
  ...CHAINS[1],
  nodes: [
    { url: 'https://one', batch: 20 },
    { url: 'https://two', batch: 20 },
  ],
  index: 'https://index',
  oracle: ORACLE,
  older: undefined,
  main: POOL,
  factories: [],
  lists: [{ at: LIST, maker: 'Fluid' }],
  vaults: {},
  pools: { [POOL]: 'Aave V3' },
  comets: { [COMET]: 'Compound USDC' },
  spokes: { [SPOKE]: 'Aave V4 Main' },
};
const answers = (abi, table) => (data, from) => {
  let call;
  try {
    call = decodeFunctionData({ abi, data });
  } catch {
    return undefined;
  }
  const f = table[call.functionName];
  if (!f) return undefined;
  const result = f(...(call.args ?? []), from);
  return result === undefined ? '0x' : encodeFunctionResult({ abi, functionName: call.functionName, result });
};

/** What the address keeps in Compound: USDC lent out at interest, and ether left as cover. */
const compound = ({ lent = 0n, cover = 0n, cash = 500n * USDC, owes = false } = {}) => ({
  ...token({ symbol: 'cUSDCv3', balances: { [OWNER]: lent } }),
  totalSupply: () => 9_000_000n * USDC,
  pays: () => compound.paid,
  raw: answers(comet.abi, {
    baseToken: () => CASH,
    numAssets: () => 1,
    userBasic: () => [0n, 0n, 0n, cover ? 1 : 0, 0],
    getAssetInfo: () => ({
      offset: 0,
      asset: WETH,
      priceFeed: at(0),
      scale: 1n,
      borrowCollateralFactor: 0n,
      liquidateCollateralFactor: 0n,
      liquidationFactor: 0n,
      supplyCap: 0n,
    }),
    collateralBalanceOf: () => cover,
    withdraw: (asset, amount) => {
      const wanted = asset.toLowerCase() === WETH ? amount : amount === MAX ? lent : amount;
      if (asset.toLowerCase() === WETH && amount === MAX) revert('');
      if (asset.toLowerCase() === WETH && owes) revert('NotCollateralized()');
      if (asset.toLowerCase() === CASH && wanted > cash) burnGas(); // as USDT does
      compound.paid = wanted;
      return undefined;
    },
  }),
});
const spokeOf = ({ held = 0n, free = 300n * USDC } = {}) => ({
  name: () => 'Spoke',
  raw: answers(spoke.abi, {
    getReserveCount: () => 2n,
    getReserve: (id) => ({
      underlying: id === 0n ? WETH : CASH,
      hub: HUB,
      assetId: Number(id),
      decimals: 6,
      collateralRisk: 0,
      flags: 0,
      dynamicConfigKey: 0,
    }),
    getReserveSuppliedAssets: () => 2_000_000n * USDC,
    getReserveSuppliedShares: () => 1_000_000n * USDC,
    getUserSuppliedAssets: (id) => (id === 1n ? held : 0n),
    getUserSuppliedShares: () => 0n,
    withdraw: (id, amount, onBehalfOf, from) => {
      if (onBehalfOf.toLowerCase() !== from.toLowerCase()) revert('');
      const wanted = amount === MAX ? held : amount;
      if (wanted > free) revert('');
      spokeOf.paid = wanted;
      return [wanted, wanted];
    },
  }),
  pays: () => spokeOf.paid,
});
const hub = (free = 300n * USDC) => ({ raw: answers(hubs.abi, { getAssetLiquidity: () => free }) });
const world = (more = {}) => ({
  [CASH]: token({ balances: { [COMET]: 500n * USDC } }),
  [WETH]: token({ symbol: 'WETH', decimals: 18, balances: { [COMET]: 10n ** 21n } }),
  [ORACLE]: { getAssetPrice: (a) => (a.toLowerCase() === CASH ? 10n ** 8n : 3000n * 10n ** 8n) },
  [LIST]: { allTokens: () => [] },
  [POOL]: { getReservesList: () => [], getReserveData: () => Array(10).fill(0n) },
  ...more,
});
const fakeOf = (contracts, more) => chain(contracts, { index: [], ...more });
const optionsOf = (fake) => ({ fetch: fake.fetch, pause: 0 });

describe('deposits that are only written down', () => {
  const check = async (contracts) => {
    const fake = fakeOf(contracts);
    const found = [];
    await checkChain(CHAIN, OWNER, { options: optionsOf(fake), onResult: (p, r) => found.push({ p, r }) });
    return found;
  };

  it('finds what’s lent and what’s left as cover in Compound, and how each one leaves', async () => {
    const found = await check(world({ [COMET]: compound({ lent: 400n * USDC, cover: 10n ** 18n }) }));
    expect(found.map(({ p }) => [p.title, p.unit.symbol, p.value])).toEqual([
      ['Compound USDC, as cover', 'WETH', 10n ** 18n],
      ['Compound USDC', 'USDC', 400n * USDC],
    ]);
    expect(found.map(({ r }) => r.verdict)).toEqual(['open', 'open']);
    const [cover, lent] = found.map(({ p, r }) => byHand(p, OWNER, r));
    // Compound refuses the largest number for cover, and takes it for the asset that it lends
    expect(cover).toEqual({
      contract: COMET,
      fn: 'withdraw',
      args: [
        ['asset', WETH],
        ['amount', String(10n ** 18n)],
      ],
    });
    expect(lent.args[1]).toEqual(['amount', String(MAX)]);
  });

  it('still finds the most that can leave when a token burns all the gas instead of saying no', async () => {
    const [{ p, r }] = await check(world({ [COMET]: compound({ lent: 2000n * USDC }) }));
    expect(r.verdict).toBe('partial');
    // a hair under what's there, because interest moves between two blocks
    expect(near(r.receive, 500n * USDC)).toBe(true);
    expect(reason(r, p)).toBe('No free cash');
    expect(byHand(p, OWNER, r).args[1]).toEqual(['amount', String(r.out)]);
  });

  it('says that cover is held back by the loan', async () => {
    const [{ p, r }] = await check(world({ [COMET]: compound({ cover: 10n ** 18n, owes: true }) }));
    expect([r.verdict, reason(r, p)]).toEqual(['shut', 'Covers a loan']);
  });

  it('finds deposits in Aave V4, and takes the cash from the hub', async () => {
    const contracts = world({ [SPOKE]: spokeOf({ held: 1000n * USDC }), [HUB]: hub() });
    const [{ p, r }] = await check(contracts);
    expect([p.title, p.part, p.known, p.cash]).toEqual(['Aave V4 Main', '1', true, 300n * USDC]);
    expect([r.verdict, near(r.out, 300n * USDC), reason(r, p)]).toEqual(['partial', true, 'No free cash']);
    expect(byHand(p, OWNER, r)).toEqual({
      contract: SPOKE,
      fn: 'withdraw',
      args: [
        ['reserveId', '1'],
        ['amount', String(r.out)],
        ['onBehalfOf', OWNER],
      ],
    });
  });

  it('finds nothing for somebody who has nothing there', async () => {
    const fake = fakeOf(world({ [COMET]: compound(), [SPOKE]: spokeOf(), [HUB]: hub() }));
    expect(await writtenDown(createRpc(CHAIN.nodes, optionsOf(fake)), CHAIN, OWNER, 1000)).toEqual([]);
  });
});

const vault = (liquid, more = {}) => ({
  ...token({ symbol: 'vUSDC', decimals: 18 }),
  name: () => 'Prime vault',
  asset: () => CASH,
  totalAssets: () => 50_000n * USDC,
  convertToAssets: (s) => s / 10n ** 12n,
  convertToShares: (a) => a * 10n ** 12n,
  maxRedeem: () => 0n,
  redeem: (shares) => {
    const assets = shares / 10n ** 12n;
    if (assets > liquid) revert('insufficient liquidity');
    return assets;
  },
  ...more,
});

describe('an exit that nobody has to hold', () => {
  const look = async (contracts, dollars, more) => {
    const fake = fakeOf(contracts);
    const seen = {};
    const exit = await checkExit(CHAIN, VAULT, dollars, {
      options: optionsOf(fake),
      onExit: (e, block) => Object.assign(seen, { e, block }),
      onAmount: (a) => Object.assign(seen, { amount: a }),
      onMost: (a) => Object.assign(seen, { most: a }),
      ...more,
    });
    return { exit, ...seen, calls: fake.calls };
  };

  it('tries the amount, and everything at once', async () => {
    const { exit, amount, most, calls } = await look(world({ [VAULT]: vault(20_000n * USDC) }), 10_000);
    expect([exit.title, exit.known, exit.price, exit.held]).toEqual(['Prime vault', false, 1, 50_000n * USDC]);
    expect([amount.result.verdict, amount.result.receive]).toEqual(['open', 10_000n * USDC]);
    expect([most.result.verdict, near(most.result.receive, 20_000n * USDC)]).toEqual(['partial', true]);
    expect(calls.every((c) => ['eth_call', 'eth_blockNumber', 'eth_getCode'].includes(c.method))).toBe(true);
  });
  it('says how much of the amount could leave, and why no more', async () => {
    const { exit, amount } = await look(world({ [VAULT]: vault(20_000n * USDC) }), 40_000);
    expect([amount.result.verdict, near(amount.result.receive, 20_000n * USDC)]).toEqual(['partial', true]);
    expect(because({ ...exit, value: amount.assets }, amount.result, true)).toContain('enough free cash');
  });
  it('takes the word of a list about who made it', async () => {
    const { exit } = await look(world({ [VAULT]: vault(1n), [LIST]: { allTokens: () => [VAULT] } }), 10);
    expect([exit.maker, exit.known]).toEqual(['Fluid', true]);
  });
  it('doesn’t guess when the balances can’t be pretended', async () => {
    const real = vault(10n ** 30n);
    const odd = { ...real, balanceOf: undefined, raw: (data) => (data.startsWith('0x70a08231') ? '0x' : undefined) };
    const { amount, most } = await look(world({ [VAULT]: odd }), 10_000);
    for (const { result } of [amount, most]) expect([result.verdict, result.why]).toEqual(['unknown', 'pretend']);
  });
  it('doesn’t take a wallet, or a plain token, for a vault', async () => {
    expect((await look(world(), 10)).exit).toBeNull();
    expect((await look(world({ [VAULT]: token() }), 10)).exit).toBeNull();
    expect(await findExits(CASH, optionsOf(fakeOf(world())))).toEqual([]);
  });
  it('finds a vault on the networks that have one', async () => {
    const fake = fakeOf(world({ [VAULT]: vault(1n) }));
    // the real networks, answered by the fake one
    expect(await findExits(VAULT, optionsOf(fake))).toEqual([`ethereum-${VAULT}`, `base-${VAULT}`]);
  });
});

describe('markets, as an exit', () => {
  const see = (contracts, address, part) => {
    const fake = fakeOf(contracts);
    return exitAt(createRpc(CHAIN.nodes, optionsOf(fake)), CHAIN, address, 1000, part);
  };
  const receipt = {
    ...token({ symbol: 'aUSDC' }),
    totalSupply: () => 7_000_000n * USDC,
    POOL: () => POOL,
    UNDERLYING_ASSET_ADDRESS: () => CASH,
  };
  const pool = (real) => ({
    getReservesList: () => [CASH],
    getReserveData: () => [1n << 56n, 0n, 0n, 0n, 0n, 0n, 0n, 1n, BigInt(real), 0n],
  });

  it('knows Aave’s receipt, and not a token that says it is one', async () => {
    const real = await see(world({ [RECEIPT]: receipt, [POOL]: pool(RECEIPT) }), RECEIPT);
    expect([real.title, real.known, real.held]).toEqual(['Aave V3', true, 7_000_000n * USDC]);
    const fake = await see(world({ [RECEIPT]: receipt, [POOL]: pool(at(0xbad)) }), RECEIPT);
    expect(fake.known).toBe(false);
  });
  it('finds the receipt from the asset in Aave’s own links', async () => {
    const options = optionsOf(fakeOf(world({ [RECEIPT]: receipt, [POOL]: pool(RECEIPT) })));
    expect(await receiptOf(CHAIN, CASH, options)).toBe(RECEIPT);
    expect(await receiptOf(CHAIN, WETH, options)).toBeNull();
  });
  it('knows Compound’s markets and the reserves of a spoke, but not one that doesn’t exist', async () => {
    const contracts = world({ [COMET]: compound(), [SPOKE]: spokeOf(), [HUB]: hub() });
    const c = await see(contracts, COMET);
    expect([c.style, c.title, c.cash]).toEqual(['compound', 'Compound USDC', 500n * USDC]);
    const s = await see(contracts, SPOKE, '1');
    expect([s.style, s.title, s.part, s.cash]).toEqual(['spoke', 'Aave V4 Main', '1', 300n * USDC]);
    expect(await see(contracts, SPOKE)).toBeNull(); // which reserve?
    expect(await see(world(), SPOKE, '1')).toBeNull();
  });
});

describe('keys', () => {
  it('name an exit in a link, and come back the same', () => {
    for (const exit of [
      { chain: 1, at: VAULT },
      { chain: 8453, at: SPOKE, part: '12' },
    ]) {
      const back = readKey(exitKey(exit));
      expect({ ...back, chain: back.chain.id }).toEqual(exit);
    }
    for (const text of ['', VAULT, `solana-${VAULT}`, `ethereum-${VAULT}-1234`, `ethereum-${VAULT}00`, 'history'])
      expect(readKey(text), text).toBeNull();
  });
  it('puts the balances of different reserves and layouts in different places', () => {
    const slots = [0, 1, 52, 'openzeppelin', 'solady', 'vyper1'];
    const places = [...slots.map((s) => place(s)), place(6, '0'), place(6, '1'), place(7, '1')];
    expect(new Set(places).size).toBe(places.length);
    expect(NOBODY).toMatch(/^0x0{24}/);
  });
});
