// The measurements behind the article: how much of Fluid's USD vault could leave, at noon of each day and closer around
// the days when it closed. node fluid/measure.mjs <out.json>
// A pretend depositor tries to leave, as in the public record. It takes an hour, because free nodes that keep old blocks
// answer slowly.
import { writeFileSync } from 'node:fs';
import { CHAINS } from '../src/engine/index.ts';
import { drill } from '../src/engine/drill.ts';
import { exitAt } from '../src/engine/exit.ts';
import { NOBODY, pretending, sharesFor } from '../src/engine/pretend.ts';
import { createRpc } from '../src/engine/rpc.ts';
import { blockAt } from '../history/format.mjs';

const [out = 'exits.json'] = process.argv.slice(2);
const VAULT = '0x273da948aca9261043fbdb2a857bc255ecc29012';
const HOUR = 3600;
const USDC = 1_000_000n;
const spans = [
  ['2026-10-02T12:00Z', '2026-12-31T12:00Z', 24 * HOUR],
  ['2026-10-29T14:00Z', '2026-10-31T10:00Z', 2 * HOUR],
  ['2026-11-15T14:00Z', '2026-11-17T10:00Z', 2 * HOUR],
  ['2026-12-04T00:00Z', '2026-12-20T00:00Z', 6 * HOUR],
  ['2026-12-05T15:45Z', '2026-12-05T18:00Z', HOUR / 4],
  ['2026-12-10T12:00Z', '2026-12-10T18:00Z', HOUR / 4],
];
const times = new Set(
  spans.flatMap(([from, to, step]) => {
    const [first, last] = [from, to].map((t) => Date.parse(t) / 1000);
    return Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, i) => first + i * step);
  }),
);

const chain = CHAINS[1];
const nodes = chain.nodes.filter((n) => /drpc|tenderly/.test(n.url)); // they keep old blocks
const rpc = createRpc(nodes, { timeout: 25000, pause: 1200, tries: 6, lanes: 3, loose: true });
const rows = [];
let near = await rpc.block();
for (const time of [...times].sort((a, b) => b - a)) {
  const block = (near = await blockAt(time, near, rpc.time));
  const exit = await exitAt(rpc, chain, VAULT, block);
  let most = 0n;
  let agreed = true;
  // Everything first. When nearly nothing can leave, smaller amounts find out how little.
  for (const assets of [exit.held - exit.held / 10000n, 10_000n * USDC, USDC]) {
    const [held] = await sharesFor(rpc, [{ t: exit, assets }], block);
    const result = await drill(rpc, pretending({ ...exit, known: true }, 0, held, assets), NOBODY, block);
    if (result.verdict === 'unknown') throw new Error(`No answer at block ${block}: ${result.why}`);
    agreed &&= result.confirmed === true;
    if (result.receive > most) most = result.receive;
    if (most > 10_000n * USDC) break;
  }
  const row = { time, block, deposited: Number(exit.held / USDC), most: Number(most) / 1e6, agreed };
  rows.push(row);
  console.log(new Date(time * 1000).toISOString().slice(0, 16), JSON.stringify(row));
}
rows.reverse();
writeFileSync(out, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
