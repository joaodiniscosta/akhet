// What people paste: addresses, names, and links from the sites that they were looking at.
import { describe, expect, it } from 'vitest';
import { CHAINS } from '../src/engine/chains.ts';
import { readInput } from '../src/ask.js';
import { sizeIn } from '../src/words.js';

const V = '0xBEEF01735c132Ada46AA9aA4c54623cAA92A64CB';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';

describe('what was pasted', () => {
  it('reads an address and a name, with spaces around them', () => {
    expect(readInput(` ${V}\n`)).toEqual({ address: V, near: null });
    expect(readInput('name.eth')).toEqual({ name: 'name.eth' });
  });
  it('takes the address out of a link, and the network if the link says it', () => {
    for (const [link, near] of [
      [`https://app.morpho.org/ethereum/vault/${V}/steakhouse-usdc`, CHAINS[1]],
      [`https://app.morpho.org/base/vault/${V}/steakhouse-usdc`, CHAINS[8453]],
      [`app.morpho.org/base/vault/${V}`, CHAINS[8453]],
      [`https://app.euler.finance/vault/${V}?network=base`, CHAINS[8453]],
      [`https://etherscan.io/token/${V}#code`, CHAINS[1]],
      [`https://basescan.org/address/${V}`, CHAINS[8453]],
      [`https://example.com/${V}`, null],
    ])
      expect(readInput(link), link).toEqual({ address: V, near });
  });
  it('reads Aave’s links, which name the asset', () => {
    const link = (market) => `https://app.aave.com/reserve-overview/?underlyingAsset=${USDC}&marketName=${market}`;
    expect(readInput(link('proto_mainnet_v3'))).toEqual({ asset: USDC, chain: CHAINS[1] });
    expect(readInput(link('proto_base_v3'))).toEqual({ asset: USDC, chain: CHAINS[8453] });
    // USDC's own address isn't a market, so the wrong one is worse than none
    expect(readInput(link('proto_arbitrum_v3'))).toBeNull();
  });
  it('reads our own links and keys', () => {
    const key = `ethereum-${V.toLowerCase()}`;
    for (const text of [
      key,
      `ethereum-${V}`,
      `https://joaodiniscosta.github.io/akhet/v/${key}/`,
      `https://a.b/#${key}`,
    ])
      expect(readInput(text), text).toEqual({ key });
    expect(readInput(`base-${V.toLowerCase()}-7`)).toEqual({ key: `base-${V.toLowerCase()}-7` });
    expect(readInput(`address-${V}`)).toEqual({ owner: V });
  });
  it('doesn’t take part of something longer for an address', () => {
    for (const text of ['', 'hello', '0x1234', `${V}00`, `https://etherscan.io/tx/0x${'ab'.repeat(32)}`, `solana-${V}`])
      expect(readInput(text), text).toBeNull();
  });
});

describe('an amount', () => {
  it('reads what people write', () => {
    for (const [text, n] of [
      ['25000', 25000],
      ['$25,000', 25000],
      ['25k', 25000],
      ['1.5M', 1_500_000],
      [' 300 ', 300],
    ])
      expect(sizeIn(text), text).toBe(n);
  });
  it('refuses the rest', () => {
    for (const text of ['', '0', '-5', 'ten', '1e9', '0.2', '99999m', 'k']) expect(sizeIn(text), text).toBeNull();
  });
});
