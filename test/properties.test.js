// Fuzzing: made-up vaults, nodes and markets, thousands of them, and what has to hold for every one.
import * as fc from 'fast-check';
import { createVM } from '@ethereumjs/vm';
import { createAccount, createAddressFromString as address, bytesToHex, hexToBytes } from '@ethereumjs/util';
import { readFileSync } from 'node:fs';
import { encodeFunctionData, parseAbi } from 'viem';
import { describe, expect, it } from 'vitest';
import { compile } from '../contracts/compile.mjs';
import { encode } from '../src/engine/abi.ts';
import { tidy } from '../src/engine/discover.ts';
import { drill } from '../src/engine/drill.ts';
import { PROBE } from '../src/engine/probe-code.ts';
import { readProbe } from '../src/engine/probe.ts';
import { readRefusal } from '../src/engine/reasons.ts';
import { createRpc, readReply } from '../src/engine/rpc.ts';
import { plan } from '../src/engine/second.ts';
import { feed } from '../history/format.mjs';
import { OWNER, at, chain, revert, token } from './fake.js';

const CASH = at(0xa);
const VAULT = at(0xb);
const nodes = ['one', 'two', 'three'].map((n) => ({ url: `https://${n}`, batch: 7 }));
const world = (accepts, max = 0n) =>
  chain({
    [CASH]: token(),
    [VAULT]: { ...token(), maxRedeem: () => max, redeem: (n) => (accepts(n) ? n : revert('no')) },
  }).fetch;
const ask = (fetch, balance) =>
  drill(
    createRpc(nodes, { fetch, pause: 0, tries: 1 }),
    { kind: 'vault', token: VAULT, asset: CASH, balance, value: balance, forced: false },
    OWNER,
    1000,
  );
const amounts = fc.bigInt(1n, 10n ** 30n);
const runs = (numRuns) => ({ numRuns });

describe('for any vault', () => {
  it('that pays up to a limit, the answer is never more than the limit, nor more than 1% less', () =>
    fc.assert(
      fc.asyncProperty(amounts, amounts, async (balance, limit) => {
        const r = await ask(
          world((n) => n <= limit),
          balance,
        );
        if (limit >= balance) {
          expect(r).toMatchObject({ verdict: 'open', receive: balance, confirmed: true });
          return;
        }
        expect(r.receive).toBeLessThanOrEqual(limit);
        if (r.verdict === 'partial') expect(r.receive * 100n).toBeGreaterThanOrEqual(limit * 99n - 1600n);
        else expect(limit * 5000n < balance || balance < 300_000n).toBe(true); // crumbs
      }),
      runs(300),
    ));
  it('however odd, an amount in the answer is one that leaves', () =>
    fc.assert(
      fc.asyncProperty(amounts, amounts, amounts, amounts, async (balance, a, b, max) => {
        const accepts = (n) => n >= a % balance && n % 3n !== b % 3n;
        const r = await ask(world(accepts, max), balance);
        if (r.verdict === 'open') expect(accepts(balance)).toBe(true);
        if (r.verdict === 'partial') expect(accepts(r.out)).toBe(true);
        if (r.verdict === 'shut') expect(accepts(balance)).toBe(false);
      }),
      runs(300),
    ));
});

describe('for any trouble with the nodes', () => {
  const faults = {
    fine: (real) => real(),
    offline: () => Promise.reject(new Error('offline')),
    busy: async () => new Response('busy', { status: 503 }),
    odd: async () => new Response('{"result":"0x"}'),
    slow: async (_, i) => say(i, { code: -32000, message: 'request timed out' }),
    limited: async (_, i) => say(i, { code: -32005, message: 'rate limited' }),
    behind: async (_, i) => say(i, { code: -32000, message: 'header not found' }),
  };
  const say = (i, error) => {
    const body = JSON.parse(i.body);
    const no = ({ id }) => ({ id, error });
    return new Response(JSON.stringify(Array.isArray(body) ? body.map(no) : no(body)));
  };
  it('the answer is the right one or none', () =>
    fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.array(fc.constantFrom(...Object.keys(faults)), { minLength: 1, maxLength: 30 }),
        async (works, plan) => {
          const real = world(() => works);
          let n = 0;
          const fetch = (u, i) => faults[plan[n++ % plan.length]](() => real(u, i), i);
          const r = await ask(fetch, 10n ** 24n).catch(() => ({ verdict: 'unknown' }));
          expect(['unknown', works ? 'open' : 'shut']).toContain(r.verdict);
        },
      ),
      runs(500),
    ));
  it('only a refusal is read as a refusal', () =>
    fc.assert(
      fc.property(fc.string(), fc.integer(), (message, code) => {
        fc.pre(!/revert/i.test(message) && code !== 3);
        expect(readReply({ error: { code, message } })?.status).not.toBe('revert');
      }),
    ));
});

describe('for any second way out', () => {
  const route = fc.record({
    adapter: fc.constant('a'),
    data: fc.constant('0x'),
    penalty: fc.bigInt(0n, 2n * 10n ** 16n),
    cash: fc.bigInt(1n, 10n ** 24n),
  });
  it('the plan never takes more than a market has, nor promises more than the deposit less the penalty', () =>
    fc.assert(
      fc.property(fc.array(route, { maxLength: 15 }), fc.bigInt(1n, 10n ** 24n), fc.nat(1000), (routes, value, k) => {
        const free = (value * BigInt(k)) / 1001n;
        const { legs, cost, out } = plan(routes, value, free);
        expect(legs.length).toBeLessThanOrEqual(10);
        for (const l of legs) {
          expect(l.amount).toBeLessThanOrEqual(l.cash);
          expect(l.fee).toBe((l.amount * l.penalty + 10n ** 18n - 1n) / 10n ** 18n);
        }
        expect(cost).toBe(legs.reduce((sum, l) => sum + l.fee, 0n));
        expect(out + cost).toBeLessThanOrEqual(value > cost ? value : cost);
        const pulled = legs.reduce((sum, l) => sum + l.amount, 0n);
        expect(out).toBeLessThanOrEqual(free + pulled); // the vault has to hold what leaves it
      }),
      runs(2000),
    ));
});

describe('for any text from a stranger', () => {
  const text = fc.string({ unit: 'binary', maxLength: 120 });
  it('names stay short, and without control characters or links', () =>
    fc.assert(
      fc.property(text, (s) => {
        const name = tidy(s);
        expect(name.length).toBeLessThanOrEqual(48);
        expect(name).not.toMatch(/[\p{C}]/u);
        expect(name).not.toMatch(/https?:|\w\.[a-z]{2,}/i);
      }),
      runs(2000),
    ));
  it('a feed keeps its shape', () =>
    fc.assert(
      fc.property(text, (s) => {
        const xml = feed('t', 'f', [{ key: 'k', time: 1, text: s }], 1);
        expect(xml.match(/</g).length).toBe(feed('t', 'f', [{ key: 'k', time: 1, text: '' }], 1).match(/</g).length);
      }),
    ));
  it('a refusal can be anything', () =>
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 300 }), (bytes) => {
        expect(readRefusal(bytesToHex(bytes)).said.length).toBeLessThanOrEqual(80);
      }),
      runs(1000),
    ));
});

it('the probe, on a real EVM, counts exactly what arrives, for any balance, payment and claim', async () => {
  const code = compile({ 'Actors.sol': readFileSync(new URL('./Actors.sol', import.meta.url), 'utf8') });
  const vm = await createVM();
  const [COIN, SOME] = [at(0xc01), at(0xa1)];
  const abi = parseAbi([
    'function mint(address,uint256)',
    'function set(address)',
    'function redeem(uint256,address,address) returns (uint256)',
  ]);
  for (const [where, c] of [
    [COIN, code.Coin],
    [SOME, code.Vague],
    [OWNER, PROBE],
  ]) {
    await vm.stateManager.putAccount(address(where), createAccount({ balance: 1n }));
    await vm.stateManager.putCode(address(where), hexToBytes(c));
  }
  const call = (to, data) =>
    vm.evm.runCall({
      to: address(to),
      caller: address(OWNER),
      origin: address(OWNER),
      data: hexToBytes(data),
      gasLimit: 16_777_216n,
    });
  const f = (functionName, args) => encodeFunctionData({ abi, functionName, args });
  await call(SOME, f('set', [COIN]));
  await call(COIN, f('mint', [SOME, 2n ** 200n]));
  await fc.assert(
    fc.asyncProperty(fc.bigInt(0n, 2n ** 128n), fc.bigInt(0n, 2n ** 128n), async (had, asked) => {
      await call(COIN, f('mint', [OWNER, had]));
      const { execResult } = await call(OWNER, encode('leave', [SOME, f('redeem', [asked, OWNER, OWNER]), COIN]));
      expect(readProbe({ status: 'ok', data: bytesToHex(execResult.returnValue) })).toMatchObject({
        status: 'ok',
        received: asked - asked / 7n,
      });
    }),
    runs(200),
  );
}, 60_000);
