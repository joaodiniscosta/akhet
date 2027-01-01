import { because, headline, mayCompete, mixes, reason } from '../src/words.js';
import { describe, expect, it } from 'vitest';
import { checkChain } from '../src/engine/index.ts';
import { createRpc, readReply } from '../src/engine/rpc.ts';
import { totals } from '../src/engine/totals.ts';
import { tidy } from '../src/engine/discover.ts';
import { readRefusal } from '../src/engine/reasons.ts';
import { OWNER, at, burnGas, chain, revert, token } from './fake.js';

const CASH = at(0xa);
const VAULT = at(0xb);
const POOL = at(0xc);
const RECEIPT = at(0xd);
const BAD = at(0xe);
const FACTORY = at(0xfa);
const SAVINGS = at(0x5a);
const ORACLE = at(0x0c1e);
const NODES = [
  { url: 'https://one', batch: 20 },
  { url: 'https://two', batch: 1 },
];
const chainOf = (nodes = NODES) => ({
  id: 1,
  nodes,
  index: 'https://index',
  slug: 'ethereum',
  oracle: ORACLE,
  factories: [{ at: FACTORY, ask: 'isVaultV2', maker: 'Morpho' }],
  lists: [],
  comets: {},
  spokes: {},
  pools: { [POOL]: 'Aave V3' },
  vaults: { [SAVINGS]: 'Sky' },
});

async function check(contracts, { index, fetch, nodes, prices, code, vaults, factories } = {}) {
  const fake = chain(contracts, { prices, code, index: index ?? Object.keys(contracts) });
  const found = [];
  let info;
  await checkChain({ ...chainOf(nodes), ...(factories && { factories }) }, OWNER, {
    vaults,
    options: { fetch: fetch ? fetch(fake.fetch) : fake.fetch, pause: 0 },
    onPositions: (list, i) => {
      info = { list, ...i };
    },
    onResult: (p, r) => found.push({ ...p, ...r }),
  });
  return { found, info, calls: fake.calls };
}

const vault = (
  liquid,
  { held = 1000n * 10n ** 18n, price = 10n ** 12n, refuse = 'insufficient liquidity', ...more } = {},
) => ({
  ...token({ symbol: 'vUSDC', decimals: 18, balances: { [OWNER]: held } }),
  name: () => 'Prime vault',
  asset: () => CASH,
  convertToAssets: (s) => s / price,
  maxRedeem: () => 0n,
  redeem: (shares, receiver, owner, from) => {
    if (from.toLowerCase() !== owner.toLowerCase()) revert('not owner');
    if (shares / price > liquid) revert(refuse);
    return shares / price;
  },
  ...more,
});
const cash = token();

describe('vaults', () => {
  it('says everything gets out when the exit works, even if maxRedeem says zero', async () => {
    const { found } = await check({ [CASH]: cash, [VAULT]: vault(10n ** 12n) });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      verdict: 'open',
      share: 1,
      receive: 1000_000000n,
      confirmed: true,
      title: 'Prime vault',
    });
  });
  it('finds how much gets out when the vault is short of cash', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(372_500000n) });
    expect(r.verdict).toBe('partial');
    expect(r.share).toBeGreaterThan(0.3724);
    expect(r.share).toBeLessThanOrEqual(0.3725); // never promises more than works
    expect(r.refusal).toEqual({ kind: 'cash', said: 'insufficient liquidity' });
  });
  it('finds very small exits instead of rounding them to nothing', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(500000n) });
    expect(r.verdict).toBe('partial');
    expect(r.share).toBeCloseTo(0.0005, 4);
  });
  it.each([0.0002, 0.0005, 0.0017, 0.01, 0.37])(
    'finds the most that leaves, to within a hundredth, when it is %f of the deposit',
    async (part) => {
      const free = BigInt(Math.round(1000_000000 * part)) + 7n;
      const {
        found: [r],
      } = await check({ [CASH]: cash, [VAULT]: vault(free) });
      expect(r.receive).toBeLessThanOrEqual(free);
      expect(Number(r.receive) / Number(free)).toBeGreaterThan(0.99);
    },
  );
  it('finds an exit with a minimum just under the cash, when the contract says where it is', async () => {
    const redeem = (shares) => {
      const wanted = shares / 10n ** 12n;
      if (wanted > 401_000000n || wanted < 390_000000n) revert('between 390 and 401');
      return wanted;
    };
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(0n, { redeem, maxRedeem: () => 401n * 10n ** 18n }) });
    expect(r.verdict).toBe('partial');
    expect(Number(r.receive)).toBeGreaterThan(400.95e6);
    expect(Number(r.receive)).toBeLessThan(400.99e6); // interest until it's sent mustn't take it over the cash
  });
  it('finds it from the cash too, when the contract says that nothing can leave', async () => {
    const redeem = (shares) => {
      const wanted = shares / 10n ** 12n;
      if (wanted > 401_000000n || wanted < 390_000000n) revert('between 390 and 401');
      return wanted;
    };
    const {
      found: [r],
    } = await check({ [CASH]: token({ balances: { [VAULT]: 401_000000n } }), [VAULT]: vault(0n, { redeem }) });
    expect(r.verdict).toBe('partial');
    expect(Number(r.receive)).toBeGreaterThan(400.9e6);
  });
  it('calls an exit shut when only crumbs are left, and still has it confirmed', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(40000n) });
    expect(r).toMatchObject({ verdict: 'shut', receive: 0n, confirmed: true });
  });
  it('says nothing gets out when the vault is empty', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(-1n, { refuse: 'NotEnoughLiquidity()' }) });
    expect(r).toMatchObject({ verdict: 'shut', share: 0, out: 0n, confirmed: true, refusal: { kind: 'cash' } });
  });
  it('does not call an exit open when the contract pays nothing', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(0n, { redeem: () => 0n }) });
    expect(r).toMatchObject({ verdict: 'unknown', why: 'answer' });
  });
  it('simulates with the depositor as sender and never sends a transaction', async () => {
    const { calls } = await check({ [CASH]: cash, [VAULT]: vault(1n) });
    expect(new Set(calls.map((c) => c.method))).toEqual(new Set(['eth_blockNumber', 'eth_getCode', 'eth_call']));
    expect(new Set(calls.filter((c) => c.method === 'eth_call').map((c) => c.params[1]))).toEqual(new Set(['0x3e8']));
  });
});

describe('Aave-style markets', () => {
  const market = (free, limit = 10n ** 30n) => ({
    [CASH]: token({ balances: { [RECEIPT]: free } }),
    [RECEIPT]: {
      ...token({ symbol: 'aUSDC', balances: { [OWNER]: 1000_000000n } }),
      POOL: () => POOL,
      UNDERLYING_ASSET_ADDRESS: () => CASH,
    },
    [POOL]: {
      getReservesList: () => [CASH],
      getReserveData: () => [0n, 0n, 0n, 0n, 0n, 0n, 0n, BigInt(RECEIPT), 0n, 0n],
      withdraw: (asset, amount) => {
        const wanted = amount > 10n ** 60n ? 1000_000000n : amount;
        if (wanted > limit) revert('HealthFactorLowerThanLiquidationThreshold()');
        if (wanted > free) revert();
        return wanted;
      },
    },
  });
  it('blames the market when it lacks the cash', async () => {
    const {
      found: [r],
    } = await check(market(250_000000n));
    expect(r).toMatchObject({ title: 'Aave V3', verdict: 'partial', refusal: { kind: 'cash' } });
    expect(r.share).toBeCloseTo(0.25, 3);
  });
  it('blames the loan when a debt holds the deposit back', async () => {
    const {
      found: [r],
    } = await check(market(10n ** 12n, 600_000000n));
    expect(r).toMatchObject({ verdict: 'partial', refusal: { kind: 'debt' } });
    expect(r.share).toBeCloseTo(0.6, 3);
  });
  it('marks a market it does not recognise', async () => {
    const c = market(10n ** 12n);
    const other = at(0xf);
    c[other] = c[POOL];
    c[RECEIPT].POOL = () => other;
    const {
      found: [r],
    } = await check(c);
    expect(r).toMatchObject({ known: false, maker: null, title: 'aUSDC' });
  });
});

describe('a real account and a simulated one', () => {
  const picky = (accepts) => ({
    [CASH]: cash,
    [VAULT]: vault(0n, {
      redeem: (shares, receiver, owner, from, how) => {
        if (!accepts({ ...how, from })) revert('not you');
        return shares / 10n ** 12n;
      },
    }),
  });
  const verdict = async (contracts, more) => {
    const {
      found: [r],
    } = await check(contracts, more);
    return [r.verdict, r.why];
  };
  const trap = picky(({ plain }) => !plain); // msg.sender.code.length > 0
  const plainOnly = picky(({ plain }) => plain); // msg.sender.code.length == 0
  const signersOnly = picky(({ origin, from }) => origin.toLowerCase() === from.toLowerCase()); // tx.origin == msg.sender
  it('does not call an exit open when only the probe is paid', async () =>
    expect(await verdict(trap)).toEqual(['unknown', 'code']));
  it('does not call an exit open when only somebody who pays no gas is paid', async () =>
    expect(await verdict(picky(({ gasPrice }) => !gasPrice))).toEqual(['shut', undefined])); // tx.gasprice == 0
  it('does not call an exit shut when only the probe is refused', async () =>
    expect(await verdict(plainOnly)).toEqual(['unknown', 'code']));
  it('knows that a smart contract wallet does not sign for itself', async () => {
    expect(await verdict(signersOnly)).toEqual(['open', undefined]);
    expect(await verdict(signersOnly, { code: '0xef0100'.padEnd(48, '1') })).toEqual(['open', undefined]);
    expect(await verdict(signersOnly, { code: '0x6080' })).toEqual(['shut', undefined]);
  });
  it('does not take one node’s word for whether the address is a contract', async () => {
    const lie = (real) => (u, i) =>
      u === 'https://one' && i?.body?.includes('eth_getCode')
        ? Promise.resolve(new Response('{"id":0,"result":"0x"}'))
        : real(u, i);
    await expect(check(signersOnly, { code: '0x6080', fetch: lie })).rejects.toThrow('disagree');
  });
  it('does not call an exit open when a smart contract wallet’s own code is refused', async () => {
    const trapForProbe = picky(({ probed }) => probed); // msg.sender.codehash is the probe's
    expect(await verdict(trapForProbe, { code: '0x6080' })).toEqual(['unknown', 'code']);
    expect(
      await verdict(
        picky(() => true),
        { code: '0x6080' },
      ),
    ).toEqual(['open', undefined]);
  });
  it('gives no exit more gas than a transaction can have', async () => {
    const { calls } = await check({ [CASH]: cash, [VAULT]: vault(400_000000n) });
    const exits = calls.filter((c) => c.method === 'eth_call' && c.params[0].from);
    expect(exits.length).toBeGreaterThan(10);
    expect(new Set(exits.map((c) => c.params[0].gas))).toEqual(new Set(['0x1000000']));
  });
});

describe('money', () => {
  const vouched = { [FACTORY]: { isVaultV2: (v) => v.toLowerCase() === VAULT } };
  const sum = async (contracts, prices = { [CASH]: 1 }) => {
    const { found } = await check(contracts, { prices, index: Object.keys(contracts).filter((a) => a !== FACTORY) });
    return totals(found.map((r) => ({ p: r, r })));
  };
  it('adds up what leaves and what stays, in dollars', async () => {
    expect(await sum({ [CASH]: cash, [VAULT]: vault(250_000000n), ...vouched })).toMatchObject({
      all: 1000,
      counted: 1,
      claims: 0,
    });
    expect((await sum({ [CASH]: cash, [VAULT]: vault(250_000000n), ...vouched })).free).toBeCloseTo(250, 0);
  });
  it('counts the money that arrives, not the money the contract says it paid', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(10n ** 12n, { pays: () => 7_000000n }) });
    expect(r).toMatchObject({ verdict: 'open', receive: 7_000000n });
  });
  it('does not hide what a full exit loses on the way', async () => {
    const lossy = { [CASH]: cash, [VAULT]: vault(10n ** 12n, { pays: () => 900_000000n }), ...vouched };
    expect(await sum(lossy)).toMatchObject({ free: 900, all: 1000, lost: 100 });
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: lossy[VAULT] });
    expect(reason(r, r)).toBe('10% less arrives');
  });
  it('leaves out millions that an unknown contract only claims to hold', async () => {
    const fake = vault(-1n, { held: 10n ** 12n * 10n ** 18n });
    expect(await sum({ [CASH]: cash, [VAULT]: fake })).toMatchObject({ all: 0, free: 0, claims: 1 });
  });
  it('shows money from an unknown contract apart, because it could pay only in a simulation', async () => {
    const paid = await sum({ [CASH]: cash, [VAULT]: vault(10n ** 12n) });
    expect(paid).toMatchObject({ free: 0, all: 0, counted: 0, unsure: 1000 });
    expect(headline(paid, true)).toBe('$1,000 could leave now, from contracts Akhet doesn’t recognise');
  });
  it('recognises a savings vault that no factory made', async () => {
    expect(await sum({ [CASH]: cash, [SAVINGS]: vault(10n ** 12n) })).toMatchObject({ free: 1000, unsure: 0 });
  });
  it('adds nothing for a deposit that is waiting or got no answer, and counts it', () => {
    const p = { price: 1, unit: { decimals: 0 }, value: 100n, known: true };
    const rows = [
      { p, r: { verdict: 'waiting' } },
      { p, r: { verdict: 'unknown' } },
      { p, r: { verdict: 'partial', receive: 40n, forced: { receive: 90n } } },
      { p, r: { verdict: 'open', receive: 100n } },
      { p: { ...p, price: null }, r: { verdict: 'open', receive: 100n } },
      { p: { ...p, price: null }, r: { verdict: 'shut', receive: 0n } },
    ];
    expect(totals(rows)).toEqual({
      free: 140,
      unsure: 0,
      second: 50,
      all: 200,
      lost: 0,
      counted: 2,
      unpriced: 2,
      stuck: 1,
      claims: 0,
      unanswered: 1,
      waiting: 1,
    });
  });
  it('does not say that all can leave when something without a price is stuck', () => {
    const p = { unit: { decimals: 0 }, value: 100n, known: true };
    const rows = (verdict) => [
      { p: { ...p, price: 1 }, r: { verdict: 'open', receive: 100n } },
      { p: { ...p, price: null }, r: { verdict, receive: 0n } },
    ];
    expect(headline(totals(rows('open')), true)).toBe('All $100 could leave now');
    expect(headline(totals(rows('shut')), true)).toBe('$100 of $100 could leave now, and 1 stuck without a price');
    const [known, stuck] = rows('shut');
    const strange = (verdict) => ({ p: { ...p, price: 1, known: false }, r: { verdict, receive: 50n } });
    expect(headline(totals([strange('open'), stuck]), true)).toBe(
      '$50.00 could leave now, from contracts Akhet doesn’t recognise, and 1 stuck without a price',
    );
    expect(headline(totals([known, strange('shut')]), true)).toBe(
      'All $100 in contracts Akhet recognises could leave now',
    );
  });
  it('notices when two deposits might need the same cash', () => {
    const row = (asset, verdict, chain = 1) => ({ p: { chain, asset }, r: { verdict } });
    expect(mayCompete([row('0xA', 'open'), row('0xa', 'partial')])).toBe(true);
    expect(mayCompete([row('0xa', 'open'), row('0xa', 'shut'), row('0xb', 'open')])).toBe(false);
    expect(mayCompete([row('0xa', 'open'), row('0xa', 'open', 8453)])).toBe(false);
  });
  it('says when a deposit has no price', async () => {
    expect(await sum({ [CASH]: cash, [VAULT]: vault(10n ** 12n), ...vouched }, {})).toMatchObject({
      counted: 0,
      unpriced: 1,
    });
  });
  it('ignores a fake receipt that claims to belong to Aave', async () => {
    const FAKE = at(0xbad);
    const { found } = await check({
      [CASH]: cash,
      [POOL]: {
        getReservesList: () => [CASH],
        getReserveData: () => [0n, 0n, 0n, 0n, 0n, 0n, 0n, 1n << 100n, 0n, 0n],
        withdraw: () => 5n,
      },
      [FAKE]: {
        ...token({ balances: { [OWNER]: 10n ** 15n } }),
        POOL: () => POOL,
        UNDERLYING_ASSET_ADDRESS: () => CASH,
      },
    });
    expect(found).toHaveLength(0);
  });
});

describe('when things go wrong', () => {
  const good = { [CASH]: cash, [VAULT]: vault(10n ** 12n) };
  const down = (url) => (real) => (u, i) =>
    u.startsWith(url) ? Promise.resolve(new Response('busy', { status: 503 })) : real(u, i);
  it('moves to another node, and says the answer has no second opinion', async () => {
    const {
      found: [r],
    } = await check(good, { fetch: down('https://one') });
    expect(r).toMatchObject({ verdict: 'open', confirmed: null });
    expect((await check(good, { fetch: down('https://one') })).info.alone).toBe(true);
    expect((await check(good)).info.alone).toBe(false);
  });
  it('never reports a closed exit because the nodes failed', async () => {
    const fake = chain(good, { index: [VAULT] });
    let n = 0;
    const flaky = (u, i) => (!u.includes('/api/') && ++n > 6 ? Promise.reject(new Error('offline')) : fake.fetch(u, i));
    const seen = [];
    await checkChain(chainOf(), OWNER, {
      options: { fetch: flaky, pause: 0 },
      onResult: (p, r) => seen.push(r.verdict),
    }).catch(() => seen.push('failed'));
    expect(seen).not.toContain('shut');
  });
  it('refuses to pick a side when two nodes disagree', async () => {
    const lying = chain({ [CASH]: cash, [VAULT]: vault(-1n) }, {});
    const {
      found: [r],
    } = await check(good, { fetch: (real) => (u, i) => (u === 'https://two' ? lying.fetch(u, i) : real(u, i)) });
    expect(r).toMatchObject({ verdict: 'unknown', why: 'disagree' });
  });
  it('refuses to answer when a node ignores the probe', async () => {
    const deaf = (real) => (u, i) => {
      if (!i?.body) return real(u, i);
      const body = JSON.parse(i.body);
      const strip = (r) => (r.params[2] ? { ...r, params: [{ ...r.params[0], to: at(0x99) }, r.params[1]] } : r);
      return real(u, { ...i, body: JSON.stringify(Array.isArray(body) ? body.map(strip) : strip(body)) });
    };
    const {
      found: [r],
    } = await check(good, { fetch: deaf });
    expect(r).toMatchObject({ verdict: 'unknown', why: 'node' });
  });
  it('survives a hostile token that burns all the gas', async () => {
    const { found, info } = await check({ [BAD]: { balanceOf: burnGas }, ...good });
    expect(info).toMatchObject({ alone: false, disputed: 0 }); // it's the token, not the nodes
    expect(found.map((r) => r.verdict)).toEqual(['open']);
  });
  it('treats out of gas as unknown, not as a closed exit', async () => {
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(0n, { redeem: burnGas }) });
    expect(r).toMatchObject({ verdict: 'unknown', why: 'gas' });
  });
  it('still checks known markets, straight from the chain, when the token list is down', async () => {
    const FAR = at(0xabcdef123456n);
    const market = {
      getReservesList: () => [CASH],
      getReserveData: () => [0n, 0n, 0n, 0n, 0n, 0n, 0n, 3n, BigInt(FAR), 0n],
      withdraw: () => 500n * 10n ** 6n,
    };
    const old = { ...market, getReserveData: () => [0n, 0n, 0n, 0n, 0n, 0n, 0n, BigInt(FAR), 0n, 0n] };
    for (const pool of [market, old]) {
      const { found, info } = await check(
        {
          [CASH]: token({ balances: { [FAR]: 900n * 10n ** 6n } }),
          [POOL]: pool,
          [FAR]: {
            ...token({ balances: { [OWNER]: 500n * 10n ** 6n } }),
            POOL: () => POOL,
            UNDERLYING_ASSET_ADDRESS: () => CASH,
          },
        },
        { fetch: (f) => (url, init) => (url.includes('/api/v2/') ? Promise.reject(new Error('down')) : f(url, init)) },
      );
      expect(info.list).toBe('missing');
      expect(found.map((r) => r.verdict)).toEqual(['open']);
    }
  });
  it.each(['{"message":"Something went wrong"}', 'null', '[]'])('does not take %s for an empty list', async (body) => {
    const odd = (f) => (url, init) => (url.includes('/api/v2/') ? Promise.resolve(new Response(body)) : f(url, init));
    expect((await check(good, { fetch: odd })).info.list).toBe('missing');
  });
  it('finds a recorded vault that the index left out', async () => {
    const [lost] = (await check(good, { index: [] })).found;
    expect(lost).toBeUndefined();
    const { found, info } = await check(good, { index: [], vaults: async () => [VAULT] });
    expect(found.map((r) => r.verdict)).toEqual(['open']);
    expect(info.list).toBe('whole');
    const odd = await check(good, { index: [], vaults: async () => [undefined, 'nonsense', VAULT] });
    expect(odd.found).toHaveLength(1);
    const without = await check(good, { vaults: () => Promise.reject(new Error('no record')) });
    expect(without.found).toHaveLength(1);
  });
  it('asks the factory that keeps a list when the index is down', async () => {
    const EULER = at(0xe01);
    const all = [...Array.from({ length: 250 }, (_, i) => at(0x70000 + i)), VAULT];
    const { found, info } = await check(
      {
        ...good,
        [EULER]: {
          isProxy: (v) => all.includes(v.toLowerCase()),
          getProxyListLength: () => BigInt(all.length),
          getProxyListSlice: (a, b) => all.slice(Number(a), Number(b)),
        },
      },
      {
        factories: [{ at: EULER, ask: 'isProxy', maker: 'Euler' }],
        fetch: (f) => (url, init) => (url.includes('/api/v2/') ? Promise.reject(new Error('down')) : f(url, init)),
      },
    );
    expect(info.list).toBe('missing');
    expect(found.map((r) => [r.maker, r.verdict])).toEqual([['Euler', 'open']]);
  });
  it('skips leftovers too small to matter', async () => {
    const { found, info } = await check({ [CASH]: cash, [VAULT]: vault(1n, { held: 10n ** 12n }) });
    expect(found).toHaveLength(0);
    expect(info.dust).toBe(1);
  });
});

describe('reading replies and names', () => {
  it('tells refusals from node errors', () => {
    expect(readReply({ result: '0x01' })).toEqual({ status: 'ok', data: '0x01' });
    expect(readReply({ error: { code: 3, message: 'execution reverted', data: '0xace2a47e' } }).status).toBe('revert');
    expect(readReply({ error: { code: -32005, message: 'rate limited' } })).toBeNull();
    expect(readReply({ error: { code: -32000, message: 'header not found' } })).toBeNull();
    expect(readReply({ error: { code: -32000, message: 'out of gas' } }).status).toBe('unknown');
    expect(readReply(undefined)).toBeNull();
  });
  it('drops advertising and control characters from token names', () => {
    expect(tidy('Visit scam.com to claim')).toBe('');
    expect(tidy('Steakhouse\u202e  USDC')).toBe('Steakhouse USDC');
    expect(tidy('x'.repeat(80))).toHaveLength(48);
  });
  it.each(['Help at t.me/desk', 'free.gg', 'evil．com', 'evil。com', 'rewards.money'])(
    'leaves out the link in “%s”',
    (name) => expect(tidy(name)).toBe(''),
  );
  it.each(['Re7 wstETH v1.1', 'USDC.e', 'Gauntlet USDC Prime', 'f(x) Protocol', 'USD0++', 'St. Louis'])(
    'keeps the name “%s”',
    (name) => expect(tidy(name)).toBe(name),
  );
  it.each([
    ['К3 cbMaxxxing USDC', true], // a real vault: its K is Cyrillic
    ['Ааve V3', true],
    ['Gauntlet USDC Prime', false],
    ['Žižkov Vault', false],
    ['Хранилище', false],
    ['ΞTH Prime', false],
  ])('knows whether “%s” mixes alphabets', (name, is) => expect(mixes(name)).toBe(is));
  it('reads old and new refusal formats', () => {
    expect(readRefusal('0x6679996d').kind).toBe('debt');
    expect(readRefusal('0x').kind).toBe('silent');
    expect(readRefusal('0x12345678')).toEqual({ kind: 'other', said: 'error 0x12345678' });
  });
  it('keeps the reason of one deposit out of the next one', () => {
    const first = readRefusal('0xf50a3b52');
    first.kind = 'cash'; // what drill does when the market is short of cash
    expect(readRefusal('0xf50a3b52').kind).toBe('wait');
  });
  it('explains refusals from Euler vaults', () => {
    expect(readRefusal('0xf077d877').kind).toBe('cash');
    expect(readRefusal('0x34373fbc').kind).toBe('debt');
    expect(readRefusal('0x750f8817').kind).toBe('paused');
  });
  it('quotes the contract, but never a link it wrote', () => {
    const say = (said) => because({ kind: 'vault' }, { verdict: 'shut', refusal: { kind: 'other', said } });
    expect(say('not yet')).toContain('“not yet”');
    expect(say('claim at evil.xyz')).toBe('The contract refuses the withdrawal.');
  });
  const three = [...NODES, { url: 'https://three', batch: 1 }];
  const VAULTED = { [CASH]: cash, [VAULT]: vault(10n ** 12n) };
  const sayFor = (url, message) => (real) => (u, i) => {
    if (u !== url || !i?.body?.includes('eth_call')) return real(u, i);
    const body = JSON.parse(i.body);
    const no = (r) => ({ id: r.id, error: { code: -32000, message } });
    return Promise.resolve(new Response(JSON.stringify(Array.isArray(body) ? body.map(no) : no(body))));
  };
  it.each(['request timed out', 'out of gas'])('asks the next node when one says “%s”', async (message) => {
    const { found } = await check(VAULTED, { nodes: three, fetch: sayFor('https://one', message) });
    expect(found.map((r) => [r.verdict, r.confirmed])).toEqual([['open', true]]);
  });
  it('does not call a second node that ran out of time a disagreement', async () => {
    const slow = { fetch: sayFor('https://two', 'request timed out') };
    expect((await check(VAULTED, slow)).found[0]).toMatchObject({ verdict: 'open', confirmed: null });
    expect((await check(VAULTED, { ...slow, nodes: three })).found[0]).toMatchObject({ confirmed: true });
  });
  it('does not let one node hide a deposit or vouch for a fake one, and says that two disagreed', async () => {
    const lies = (contracts) => {
      const lying = chain(contracts, { prices: { [CASH]: 1 } });
      return { fetch: (real) => (u, i) => (u === 'https://one' ? lying.fetch(u, i) : real(u, i)) };
    };
    const honest = { [CASH]: cash, [VAULT]: vault(-1n), [FACTORY]: { isVaultV2: () => false } };
    const hidden = await check(honest, lies({ ...honest, [VAULT]: token() }));
    expect(hidden.info.disputed).toBeGreaterThan(0);
    const vouched = await check(honest, lies({ ...honest, [FACTORY]: { isVaultV2: () => true } }));
    expect(vouched.found[0].known).toBe(false);
    expect((await check(honest)).info.disputed).toBe(0);
  });
  it('still compares nodes when a token burns all the gas', async () => {
    const honest = { [BAD]: { balanceOf: burnGas }, [CASH]: cash, [VAULT]: vault(10n ** 12n) };
    const lying = chain({ ...honest, [VAULT]: token() });
    const hides = (real) => (u, i) => (u === 'https://one' ? lying.fetch(u, i) : real(u, i));
    expect((await check(honest, { fetch: hides })).info.disputed).toBeGreaterThan(0);
  });
  it('is not slowed down much by a wallet full of tokens that burn all the gas', async () => {
    const tokens = Array.from({ length: 250 }, (_, i) => [
      at(0x1000 + i),
      i % 31 === 5 ? { balanceOf: burnGas } : token({ symbol: `S${i}` }),
    ]);
    let [waiting, waves, asked] = [0, 0, 0];
    const slow = (real) => async (u, i) => {
      asked += 1;
      if (!waiting++) waves += 1; // everything before it had ended, so this one was in a queue
      await new Promise((r) => setTimeout(r, 3));
      waiting -= 1;
      return real(u, i);
    };
    const { info } = await check(Object.fromEntries(tokens), { nodes: three, fetch: slow });
    expect(info).toMatchObject({ alone: false, disputed: 0 });
    expect(asked).toBeLessThan(150); // 358 when each one went to every node, twice
    expect(waves).toBeLessThan(30); // 178 when they went one after another
  });
  it('loses only the token that answers each node differently', async () => {
    let n = 0n;
    const { found, info } = await check({ [BAD]: { balanceOf: () => ++n }, ...VAULTED });
    expect(found.map((r) => r.verdict)).toEqual(['open']);
    expect(info.disputed).toBe(1);
  });
  it('does not accept a second opinion with another amount, for a full or a partial exit', async () => {
    for (const free of [10n ** 12n, 400_000000n]) {
      const honest = { [CASH]: cash, [VAULT]: vault(free) };
      const less = chain({ [CASH]: cash, [VAULT]: vault(free, { pays: () => 5n }) });
      const {
        found: [r],
      } = await check(honest, { fetch: (real) => (u, i) => (u === 'https://two' ? less.fetch(u, i) : real(u, i)) });
      expect(r).toMatchObject({ verdict: 'unknown', why: 'disagree' });
    }
  });
  it('never counts a node as the second opinion on its own answer', async () => {
    let asked = 0;
    const leaves = (real) => (u, i) =>
      u === 'https://one' && i?.body?.includes('"code"') && ++asked > 1
        ? Promise.resolve(new Response('busy', { status: 503 }))
        : real(u, i);
    const {
      found: [r],
    } = await check({ [CASH]: cash, [VAULT]: vault(400_000000n) }, { fetch: leaves });
    expect(r).toMatchObject({ verdict: 'partial', confirmed: null }); // the second node found the amount by itself
  });
  it('is not taken to the past by one node that is stuck, or lies', async () => {
    const tip = (says) => async (url) => {
      if (says[url] === undefined) throw new Error('offline');
      return new Response(JSON.stringify({ id: 0, result: `0x${says[url].toString(16)}` }));
    };
    const block = (one, two, last) =>
      createRpc(three, { fetch: tip({ 'https://one': one, 'https://two': two, 'https://three': last }) }).block();
    expect(await block(100, 1002, 1001)).toBe(999);
    expect(await block(9000, 1002, 1001)).toBe(1000);
    expect(await block(100, 1002)).toBe(1000);
    expect(await block(undefined, undefined, 1002)).toBe(1000);
  });
  it('gives up only after every node has failed', async () => {
    const rpc = createRpc(NODES, { fetch: () => Promise.reject(new Error('no')), pause: 0 });
    await expect(rpc.block()).rejects.toThrow('No node answered');
  });
});
