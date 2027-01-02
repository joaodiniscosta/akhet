// Runs the real check against the real nodes, with an address that belongs to an institution: npm run live
import { CHAINS, checkChain, checkExit, marketBoard, totals } from '../src/engine/index.ts';
import { createRpc } from '../src/engine/rpc.ts';
import { probed } from '../src/engine/drill.ts';
import { encode, decode } from '../src/engine/abi.ts';
import { NOBODY, ladder, place, sharesFor, slotOf } from '../src/engine/pretend.ts';
import { spokeReserves, writtenDown } from '../src/engine/ledgers.ts';
import { listedBy } from '../src/engine/discover.ts';
import { secondExit } from '../src/engine/second.ts';
import { isMarket } from '../history/format.mjs';
import { listed } from '../history/measure.mjs';
import { dollars, percent } from '../src/format.js';

const TREASURY = {
  1: '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c',
  8453: '0xBA9424d650A4F5c80a0dA641254d1AcCE2A37057',
}; // Aave's own
const VAULT = '0x093272C07700d3cA5301C3Bf9B3A392624179E2F'; // a listed Morpho vault on Ethereum
const USDC = { 1: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', 8453: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' };
/** The vaults in the public record, as the page asks for them. */
const recorded = (chain) => async () => {
  const response = await fetch('https://raw.githubusercontent.com/joaodiniscosta/akhet/data/history.json');
  const { items } = await response.json();
  return Object.values(items)
    .filter((v) => v.chain === chain.id && !isMarket(v))
    .map((v) => v.at);
};
const problems = [];
const must = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) problems.push(what);
};

for (const chain of Object.values(CHAINS)) {
  // A node that doesn't run the probe is skipped by the app, but a second opinion needs two that do.
  let answers = 0;
  for (const node of chain.nodes) {
    try {
      const rpc = createRpc([node]);
      const {
        replies: [reply],
      } = await rpc.call(
        [probed({ kind: 'market', pool: chain.main, asset: USDC[chain.id], balance: 2n }, TREASURY[chain.id], 1n)],
        await rpc.block(),
      );
      answers += 1;
      console.log(`     ${node.url} runs the probe: ${reply.status}`);
    } catch (e) {
      console.log(`     ${node.url} doesn't run the probe: ${e.message}`);
    }
  }
  must(answers >= 2, `${chain.name}: ${answers} of ${chain.nodes.length} nodes run the probe`);

  // A wrong factory address would quietly mark every vault as unrecognised.
  const rpc = createRpc(chain.nodes);
  const block = await rpc.block();
  const says = async (f, vault) =>
    decode(f.ask, (await rpc.call([{ to: f.at, data: encode(f.ask, [vault]) }], block)).replies[0].data);
  for (const f of chain.factories)
    must(
      (await says(f, TREASURY[chain.id]).catch(() => null)) === false,
      `${chain.name}: ${f.maker} factory ${f.at} answers ${f.ask}`,
    );
  if (chain.id === 1)
    must(
      (await Promise.all(chain.factories.map((f) => says(f, VAULT)))).includes(true),
      'a real Morpho vault is recognised',
    );
}

// The markets that write deposits down. A deposit that's pretended in each of them has to be found, and for what it is.
for (const chain of Object.values(CHAINS)) {
  const rpc = createRpc(chain.nodes);
  const block = await rpc.block();
  must((await listedBy(rpc, chain, block)).size > 4, `${chain.name}: Fluid's factory lists its vaults`);
  const reserves = await spokeReserves(rpc, chain, block);
  const empty = Object.keys(chain.spokes).filter((at) => !reserves.some((r) => r.spoke === at));
  must(!empty.length, `${chain.name}: ${reserves.length} reserves in Aave V4, and no spoke without any ${empty}`);
  const comet = Object.keys(chain.comets)[0];
  const r = reserves[0];
  const wanted = [
    { t: { kind: 'market', style: 'compound', at: comet }, first: [5] },
    { t: { kind: 'market', style: 'spoke', at: r.spoke, part: r.part }, first: [6] },
  ];
  const amount = 12_345_678n;
  const shares = await sharesFor(
    rpc,
    wanted.map(({ t }) => ({ t, assets: amount })),
    block,
  );
  const state = {};
  for (const [i, { t, first }] of wanted.entries()) {
    const slot = await slotOf(rpc, t.at, block, first, t.part);
    state[t.at] = { [place(slot, t.part)]: `0x${shares[i].toString(16).padStart(64, '0')}` };
  }
  const pretending = {
    ...rpc,
    call: (calls, b) =>
      rpc.call(
        calls.map((c) => ({ ...c, state })),
        b,
      ),
  };
  const found = await writtenDown(pretending, chain, NOBODY, block);
  must(
    // Compound's stored index leaves out the interest since somebody last used it, so the balance can be a little higher.
    found.length === 2 &&
      found.every((p) => p.value <= amount + amount / 1000n && p.value > amount - 10n && p.cash > 0n),
    `${chain.name}: finds ${found.map((p) => `${p.value} ${p.symbol} in ${p.title}`).join(' and ')}`,
  );
  let answer;
  await checkExit(chain, comet, 1000, { onAmount: (a) => (answer = a.result) });
  must(
    ['open', 'partial', 'shut'].includes(answer?.verdict),
    `${chain.name}: ${chain.comets[comet]} is ${answer?.verdict} for $1,000`,
  );
}

const board = await marketBoard(CHAINS[1]);
console.log(
  `     Aave V3 at block ${board.block}: ${dollars(board.free)} of ${dollars(board.all)} free, ${board.rows.length} assets`,
);
for (const r of board.rows.slice(0, 5))
  console.log(`       ${r.symbol.padEnd(8)} ${dollars(r.all).padStart(8)} ${percent(r.share)}`);
must(
  board.rows.length > 20 && board.all > 1e9 && board.free > 0 && board.free < board.all,
  'the market reading makes sense',
);

for (const chain of Object.values(CHAINS)) {
  const rows = new Map();
  const start = Date.now();
  let list;
  await checkChain(chain, TREASURY[chain.id], {
    onPositions: (found, info) => {
      list = info.list;
      found.forEach((p) => rows.set(p, { verdict: 'waiting' }));
    },
    onResult: (p, r) => rows.set(p, r),
    vaults: recorded(chain),
  });
  const all = [...rows].map(([p, r]) => ({ p, r }));
  const sum = totals(all);
  const by = (v) => all.filter(({ r }) => r.verdict === v).length;
  console.log(
    `     ${chain.name}: ${all.length} deposits in ${Math.round((Date.now() - start) / 1000)} s, token list ${list}, ${dollars(sum.free)} of ${dollars(sum.all)}`,
  );
  console.log(
    `       open ${by('open')}, partial ${by('partial')}, shut ${by('shut')}, no answer ${by('unknown')}, confirmed by a second node ${all.filter(({ r }) => r.confirmed).length}`,
  );
  for (const { p, r } of all.filter(({ r: { verdict } }) => verdict !== 'open').slice(0, 14))
    console.log(
      `       ${r.verdict} ${dollars(sum && p.price ? (Number(p.value) / 10 ** p.unit.decimals) * p.price : null)} ${p.unit.symbol} in ${p.title} (${p.maker ?? 'unrecognised'}) ${r.refusal?.kind ?? r.why ?? ''}`,
    );
  must(all.length > 0 && by('open') > 0, `${chain.name}: finds deposits and at least one open exit`);
  must(by('unknown') <= all.length * 0.1, `${chain.name}: gets an answer for nine in ten`);
}
// The second way out, tried with a pretend depositor on the first vaults of the list, as if they had no cash at all.
{
  const chain = CHAINS[8453];
  const rpc = createRpc(chain.nodes);
  const block = await rpc.block();
  let worked = 0;
  let tried = 0;
  for (const v of (await listed()).filter((x) => x.chain === chain.id && x.type === 'v2').slice(0, 12)) {
    const slots = new Map([[v.at, await slotOf(rpc, v.at, block, [12])]]);
    const [rung] = await ladder(rpc, [{ ...v, kind: 'vault', decimals: 6, price: 1000, all: 10_000 }], slots, block); // ten whole tokens, or dust
    if (!rung) continue;
    tried += 1;
    if (
      await secondExit(rpc, { token: v.at, asset: v.asset, value: rung.assets, state: rung.state }, NOBODY, block, 0n)
    )
      worked += 1;
  }
  must(worked > 0, `the second way out works in ${worked} of ${tried} vaults`);
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exit(1);
}
