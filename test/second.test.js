import { describe, expect, it } from 'vitest';
import { createRpc } from '../src/engine/rpc.ts';
import { drill } from '../src/engine/drill.ts';
import { encodeFunctionData } from 'viem';
import { plan, second } from '../src/engine/second.ts';
import { totals } from '../src/engine/totals.ts';
import {
  blockAt,
  eventsOf,
  feed,
  gap,
  lastKnown,
  latest,
  leaving,
  pack,
  repaired,
  secondLook,
  targetsOf,
  unpack,
} from '../history/format.mjs';
import { OWNER, at, chain, token, vaultV2 } from './fake.js';

const CASH = at(0xca);
const VAULT = at(0xf2);
const nodes = [
  { url: 'http://one', batch: 20 },
  { url: 'http://two', batch: 1 },
];
const M = 1_000000n;
async function leave(settings, lie = (fetch) => fetch) {
  const { vault, ...rest } = vaultV2({ asset: CASH, held: 1000n * M, idle: 0n, ...settings });
  const { fetch } = chain({ [CASH]: token({ balances: {} }), [VAULT]: vault, ...rest });
  const position = {
    kind: 'vault',
    token: VAULT,
    asset: CASH,
    balance: 1000n * M,
    value: 1000n * M,
    unit: { decimals: 6, symbol: 'USDC' },
    forced: true,
    known: true,
    price: 1,
  };
  return { position, r: await drill(createRpc(nodes, { fetch: lie(fetch), pause: 0 }), position, OWNER, 1000) };
}

describe('the second way out', () => {
  it('brings everything out through a market when the vault itself is empty', async () => {
    const { position, r } = await leave({ markets: [{ cash: 5000n * M }] });
    expect(r).toMatchObject({ verdict: 'shut', receive: 0n, forced: { markets: 1, cost: 0n, confirmed: true } });
    expect(r.forced.receive).toBe(1000n * M);
    expect(totals([{ p: position, r }])).toMatchObject({ free: 0, second: 1000, all: 1000 });
  });
  it('takes the penalty off what arrives', async () => {
    const { r } = await leave({ markets: [{ cash: 5000n * M }], penalty: 2n * 10n ** 16n });
    expect(r.forced.cost).toBeGreaterThan(19n * M);
    expect(r.forced.receive + r.forced.cost).toBeLessThanOrEqual(1000n * M);
    expect(r.forced.receive).toBeGreaterThan(979n * M);
  });
  it('adds several markets together, and stops at the cash they have', async () => {
    const { r } = await leave({ idle: 100n * M, markets: [{ cash: 200n * M }, { cash: 300n * M }] });
    expect(r.verdict).toBe('partial');
    expect(r.forced.markets).toBe(2);
    expect(Number(r.forced.receive) / 1e6).toBeCloseTo(600, 0);
  });
  it('works around a market that refuses', async () => {
    const { r } = await leave({ markets: [{ cash: 900n * M }, { cash: 400n * M }], broken: [0] });
    expect(Number(r.forced.receive) / 1e6).toBeCloseTo(400, 0);
  });
  it('says nothing when there is no cash anywhere', async () => {
    expect((await leave({ markets: [{ cash: 1n }] })).r.forced).toBeNull();
  });
  it('is dropped when a second node says it pays something else, or nothing', async () => {
    const pays = (much) => async (u, i) => {
      const { fetch } = chain({
        [CASH]: token({ balances: {} }),
        [VAULT]: {
          ...vaultV2({ asset: CASH, held: 1000n * M, idle: 0n, markets: [{ cash: 1n }] }).vault,
          pays: () => much,
        },
      });
      return fetch(u, i);
    };
    const selector = encodeFunctionData({ abi: second, functionName: 'multicall', args: [[]] }).slice(2, 10);
    for (const much of [0n, 7n]) {
      const lie = (fetch) => (u, i) =>
        u === 'http://two' && i.body.includes('"code"') && i.body.includes(selector) ? pays(much)(u, i) : fetch(u, i);
      const { r } = await leave({ markets: [{ cash: 5000n * M }] }, lie);
      expect(r).toMatchObject({ verdict: 'shut', forced: null });
    }
  });
  it('is not offered when withdrawals are paused', async () => {
    expect(
      (
        await leave({
          markets: [{ cash: 5000n * M }],
          more: {
            redeem: () => {
              throw Object.assign(new Error('x'), { data: '0x9e87fac8' });
            },
          },
        })
      ).r,
    ).toMatchObject({ refusal: { kind: 'paused' }, forced: null });
  });
  it('uses the cheapest market first', () => {
    const { legs } = plan(
      [
        { adapter: 'a', cash: 900n, penalty: 10n ** 16n },
        { adapter: 'b', cash: 500n, penalty: 0n },
      ],
      400n,
      0n,
    );
    expect(legs.map((l) => l.adapter)).toEqual(['b']);
  });
});

describe('the record', () => {
  const items = { a: { name: 'Vault <A>', chain: 1, type: 'v2' } };
  it('packs a measurement into one character and back', () => {
    for (let usual = 0; usual < 5; usual++)
      for (let either = usual; either < 5; either++) expect(unpack(pack({ usual, either }))).toEqual({ usual, either });
    expect(unpack('.')).toBeNull();
  });
  it('reports an exit that closes or opens, and nothing else', () => {
    const now = (usual, either = usual) => new Map([['a', { usual, either }]]);
    const kinds = (was, found) => eventsOf({ a: was }, found, items, 1).map((e) => e.kind);
    expect(kinds({ usual: 3 }, now(1, 2))).toEqual(['closed']);
    expect(kinds({ usual: 1 }, now(2))).toEqual(['opened']);
    expect(kinds({ usual: 4 }, now(2))).toEqual([]);
    expect(kinds(null, now(0))).toEqual([]);
    expect(eventsOf({ a: { usual: 3 } }, now(0, 3), items, 1)[0].text).toContain('forced exit still works');
  });
  it('writes a feed that a stranger’s vault name can’t break', () => {
    const text = feed(
      't',
      'feed.xml',
      eventsOf({ a: { usual: 3 } }, new Map([['a', { usual: 0, either: 0 }]]), items, 1),
      1,
    );
    expect(text).toContain('Vault &lt;A&gt; on Ethereum');
    expect(text).not.toContain('<A>');
  });
});

it('finds the block of a day in a few questions, even when a network changes how fast it makes them', async () => {
  // Two seconds a block for the first 40 million, then a fifth of a second, as on Base.
  const change = 40_000_000;
  const tip = 77_000_000;
  let asked = 0;
  const timeOf = async (n) => {
    asked += 1;
    return Math.floor(n <= change ? n * 2 : change * 2 + (n - change) / 5);
  };
  const now = await timeOf(tip);
  for (const back of [1, 30, 85.6, 86, 90, 400]) {
    asked = 0;
    const time = now - back * 86400;
    const n = await blockAt(time, tip, timeOf);
    expect(asked).toBeLessThan(25);
    expect(Math.abs((await timeOf(n)) - time)).toBeLessThan(60);
  }
  expect(await blockAt(now + 5, tip, timeOf)).toBe(tip);
  // A network that stopped for an hour has no block near some times. The last one before is used.
  const halted = async (n) => (n <= 500 ? n * 12 : n * 12 + 3600);
  expect(await blockAt(7000, 1000, halted)).toBe(500);
});
describe('the past of the record', () => {
  const [early, live] = [Date.UTC(2026, 11, 20, 12) / 1000, Date.UTC(2026, 11, 26, 12) / 1000];
  const old = { times: [early, live], items: { e: { chain: 1, log: 'xy' }, b: { chain: 8453, log: 'xy' } } };
  const chains = [{ id: 1 }, { id: 8453 }];
  it('empties the days of Base that were measured on the wrong dates, once', () => {
    const fixed = repaired(old);
    expect([fixed.items.e.log, fixed.items.b.log]).toEqual(['xy', '.y']);
    const filled = { ...fixed, items: { ...fixed.items, b: { chain: 8453, log: 'zy' } } };
    expect(repaired(filled)).toBe(filled);
  });
  it('fills in only the chain that is missing, at the time the day already has', () => {
    expect(gap(repaired(old), early + 3600, chains)).toEqual({ time: early, missing: [chains[1]] });
    expect(gap(old, live, chains).missing).toEqual([]);
    expect(gap(old, early - 86400, chains)).toEqual({ time: early - 86400, missing: chains });
  });
});
it('keeps measuring a vault that shrinks or is taken off the list, until it holds too little', () => {
  const vault = (at, more) => ({
    chain: 1,
    at,
    asset: '0xa',
    name: at,
    type: 'v2',
    log: 'x',
    all: 5,
    of: 3,
    slot: 1,
    ...more,
  });
  const items = {
    'ethereum:0x1': vault('0x1'),
    'ethereum:0x2': vault('0x2'),
    'ethereum:0x3': vault('0x3', { left: 9 }),
  };
  const listed = ['0x1', '0x4'].map((at) => ({ chain: 1, at, asset: '0xa', name: at, type: 'v2' }));
  const targets = targetsOf(listed, items);
  expect(targets.map((t) => [t.at, Boolean(t.kept)])).toEqual([
    ['0x1', true],
    ['0x4', false],
    ['0x2', true], // gone from the list, and still measured
  ]);
  expect(targets[2]).toEqual({ chain: 1, at: '0x2', asset: '0xa', name: '0x2', type: 'v2', kept: true });
  const [event, ...more] = leaving(['ethereum:0x2', 'ethereum:0x3', 'ethereum:0x9'], items, 7);
  expect(more).toEqual([]); // said once
  expect(event).toMatchObject({ key: 'ethereum:0x2', kind: 'left', time: 7 });
  expect(event.text).toContain('under $100,000');
});
it('has another node make the second measurement before an alert', () =>
  expect(secondLook(['one', 'two', 'three'])).toEqual(['two', 'three', 'one']));
it('reports an exit that closed while no node answered for days', () => {
  const items = {
    a: { name: 'A', chain: 1, type: 'v2', log: `${pack({ usual: 3, either: 3 })}.....` },
    b: { log: '..' },
  };
  const before = lastKnown(items);
  expect(before.b).toBeNull();
  expect(eventsOf(before, new Map([['a', { usual: 0, either: 0 }]]), items, 1).map((e) => e.kind)).toEqual(['closed']);
});

describe('the latest answer of an exit', () => {
  const hour = 3600;
  const good = pack({ usual: 3, either: 3 });
  it('is the last one, or the one before if a node didn’t answer', () => {
    const times = [0, 5, 11, 16].map((h) => h * hour);
    expect(latest(`..${good}.`, times)).toEqual({ usual: 3, either: 3 });
  });
  it('is nothing after a day without one, however few the measurements', () => {
    const times = [0, 7, 14, 21, 28].map((h) => h * hour);
    expect(latest(`${good}....`, times)).toBeNull();
  });
});
