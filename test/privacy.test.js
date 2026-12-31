import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CHAINS } from '../src/engine/chains.ts';

const text = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const OPERATORS = {
  'publicnode.com': 'PublicNode',
  'drpc.org': 'dRPC',
  'tenderly.co': 'Tenderly',
  'base.org': 'Base',
  'blockscout.com': 'Blockscout',
};
const asked = Object.values(CHAINS).flatMap((c) => [...c.nodes.map((n) => n.url), c.index]);

it.each(asked)('the page may reach %s, and says who runs it', (url) => {
  const { origin, hostname } = new URL(url);
  expect(
    text('index.html')
      .match(/connect-src ([^;]+)/)[1]
      .split(' '),
  ).toContain(origin);
  const operator = OPERATORS[hostname.split('.').slice(-2).join('.')];
  expect(operator).toBeDefined(); // 1RPC passed the address on to companies that nobody named
  expect(text('src/Pages.jsx')).toContain(operator);
});
