import { describe, expect, it } from 'vitest';
import { encodeErrorResult, encodeFunctionData, parseAbi } from 'viem';
import { abi } from '../src/engine/abi.ts';
import { tokensOf } from '../src/engine/discover.ts';
import { dollars, usd } from '../src/engine/prices.ts';
import { readRefusal } from '../src/engine/reasons.ts';
import { because, byHand, headline, reason, status } from '../src/words.js';
import { OWNER, at } from './fake.js';

const VAULT = { kind: 'vault', token: at(1), asset: at(2), balance: 70n, value: 1000n };
const MARKET = { kind: 'market', token: at(1), asset: at(2), pool: at(3), balance: 70n, value: 1000n };
const MAX = String(2n ** 256n - 1n);

describe('the steps to leave by hand', () => {
  const steps = (p, r) => {
    const { contract, fn, args } = byHand(p, OWNER, r);
    // As the person's wallet would encode them: the order matters, because two of them are addresses.
    encodeFunctionData({ abi, functionName: fn, args: args.map(([, v]) => (/^\d+$/.test(v) ? BigInt(v) : v)) });
    return [contract, fn, ...args.flat()];
  };
  it('send the money from a vault to the depositor', () => {
    const people = ['receiver', OWNER, 'owner', OWNER];
    expect(steps(VAULT, { verdict: 'open' })).toEqual([at(1), 'redeem', 'shares', '70', ...people]);
    expect(steps(VAULT, { verdict: 'partial', out: 9n })).toEqual([at(1), 'redeem', 'shares', '9', ...people]);
  });
  it('send the money from a market to the depositor', () => {
    const [asset, to] = [
      ['asset', at(2)],
      ['to', OWNER],
    ];
    expect(steps(MARKET, { verdict: 'open' })).toEqual([at(3), 'withdraw', ...asset, 'amount', MAX, ...to]);
    expect(steps(MARKET, { verdict: 'partial', out: 9n })).toEqual([at(3), 'withdraw', ...asset, 'amount', '9', ...to]);
  });
});

describe('the words for each answer', () => {
  const shut = (kind, said) => ({ verdict: 'shut', receive: 0n, refusal: kind && { kind, said } });
  it.each([
    [{ verdict: 'waiting' }, 'Testing', '', 'Simulating a full'],
    [{ verdict: 'open', receive: 1000n }, 'All', '', 'The full withdrawal works at this block'],
    [{ verdict: 'open', receive: 999n }, 'All', '0.1% less arrives', 'but 0.1% less arrives than the vault says'],
    [{ verdict: 'unknown', why: 'disagree' }, 'No answer', 'Nodes disagree', 'neither is shown'],
    [{ verdict: 'unknown', why: 'code' }, 'No answer', 'Wallets differ', 'answers a plain account differently'],
    [{ verdict: 'unknown', why: 'gas' }, 'No answer', 'Too much gas', 'more gas than one transaction can have'],
    [{ verdict: 'unknown', why: 'answer' }, 'No answer', 'No money arrives', 'no money arrives'],
    [{ verdict: 'unknown', why: 'node' }, 'No answer', 'Nodes busy', 'says nothing about your deposit'],
    [shut('cash'), 'None', 'No free cash', 'The vault doesn’t hold enough free cash'],
    [shut('shortfall'), 'None', 'Contract fails', 'fails while gathering the cash'],
    [shut('debt'), 'None', 'Covers a loan', 'a loan against this deposit'],
    [shut('paused'), 'None', 'Paused', 'from this vault are paused'],
    [shut('gate'), 'None', 'Not allowed', 'don’t let this address withdraw'],
    [shut('wait'), 'None', 'Waiting period', 'a waiting period or a queue'],
    [shut('silent'), 'None', 'Refused', 'gives no reason'],
    [shut(), 'None', 'Refused', 'gives no reason'],
    [shut('other', 'no'), 'None', 'Refused', 'Its answer was “no”'],
  ])('%o', (r, one, two, sentence) => {
    expect([status(r), reason(r, VAULT)]).toEqual([one, two]);
    expect(because(VAULT, r)).toContain(sentence);
  });
  it('names a market as a market', () => expect(because(MARKET, shut('paused'))).toContain('from this market'));
  it('does not call a cent short of a big sum “all”', () => {
    const sum = { counted: 1, free: 900, all: 1000, claims: 0, unanswered: 0, stuck: 0, unsure: 0 };
    expect(headline(sum, true)).toBe('$900 of $1,000 could leave now');
    expect(headline({ ...sum, free: 1000 }, true)).toBe('All $1,000 could leave now');
    expect(headline({ ...sum, free: 1000 }, false)).toContain('found so far');
    expect(headline({ ...sum, free: 1000, unanswered: 1 }, true)).toContain('found so far');
  });
});

it('turns an amount into dollars with its price and decimals', () => {
  expect(dollars(2000, 18, 15n * 10n ** 17n)).toBe(3000);
  expect(usd({ price: 0.5, unit: { decimals: 6 } }, 10_000000n)).toBe(5);
  expect(usd({ price: null, unit: { decimals: 6 } }, 1n)).toBeNull();
  expect(usd({ unit: { decimals: 6 } }, 1n)).toBeNull();
});

it.each([
  ['insufficient liquidity', 'cash'],
  ['Pausable: paused', 'paused'],
  ['cooldown not over', 'wait'],
  ['35', 'debt'],
  ['nope', 'other'],
])('reads “%s” as %s', (said, kind) => {
  const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: [said] });
  expect(readRefusal(data).kind).toBe(kind);
});
it.each([
  [0x11n, 'shortfall'],
  [0x01n, 'silent'],
])('reads panic %i as %s', (code, kind) => {
  const data = encodeErrorResult({ abi: parseAbi(['error Panic(uint256)']), errorName: 'Panic', args: [code] });
  expect(readRefusal(data).kind).toBe(kind);
});

it('says when the token list is cut short, and leaves out what the index calls a scam', async () => {
  const page = (n, more) => ({
    items: [{ token: { address_hash: at(n) } }, { token: { address: at(n + 100), reputation: 'scam' } }, null, {}],
    next_page_params: more ? { n } : null,
  });
  const index = (pages) => {
    let n = 0;
    return { fetch: async () => new Response(JSON.stringify(page(++n, n < pages))) };
  };
  const ask = (pages) => tokensOf({ index: 'https://index' }, OWNER, { ...index(pages), pages: 3 });
  expect(await ask(2)).toEqual({ tokens: [at(1), at(2)], list: 'whole' });
  expect(await ask(3)).toEqual({ tokens: [at(1), at(2), at(3)], list: 'whole' });
  expect(await ask(9)).toEqual({ tokens: [at(1), at(2), at(3)], list: 'cut' });
  const never = { fetch: async () => new Response('{}', { status: 404 }) };
  expect(await tokensOf({ index: 'https://index' }, OWNER, never)).toEqual({ tokens: [], list: 'whole' });
});
