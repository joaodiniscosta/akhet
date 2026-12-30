// Compares Akhet's answers with the same exits, really executed on a local fork.
//
//   ANVIL=/path/to/anvil node audit/matrix.mjs <1|8453> <out.json> [engine folder]
//
// For each deposit: Akhet's own `drill` answers from the public nodes at a fixed block. Then Anvil forks that block,
// the same account sends the same transaction, and the tokens that arrive are counted from outside. The largest amount
// that leaves is searched for again on the fork, without Akhet's code. Nothing is signed, and mainnet is only read.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encodeFunctionData, parseAbi } from 'viem';

const [id = '1', out = 'matrix.json', folder = 'src/engine'] = process.argv.slice(2);
const engine = (file) => import(pathToFileURL(resolve(folder, file)).href);
const { CHAINS } = await engine('chains.ts');
const { createRpc } = await engine('rpc.ts');
const { drill, exitCall } = await engine('drill.ts');
const { reservesOf, positionsOf, inGroups, isDust } = await engine('discover.ts');
const { pricesOf } = await engine('prices.ts');
const { NOBODY, slotOf } = await engine('pretend.ts');
const { decode, encode } = await engine('abi.ts');
const { encodeAbiParameters, keccak256, numberToHex } = await import('viem');
const { listed } = await import('../history/measure.mjs');

const chain = CHAINS[id];
const TREASURY = {
  1: '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c',
  8453: '0xBA9424d650A4F5c80a0dA641254d1AcCE2A37057',
}[id];
const LIMIT = Number(process.env.LIMIT ?? 1000);
const GAS = 16_777_216n; // the most one transaction can use since Fusaka (EIP-7825)
const SIZES = [1_000, 10_000, 100_000, 1_000_000, 10_000_000];
const more = parseAbi([
  'function getProxyListLength() view returns (uint256)',
  'function getProxyListSlice(uint256,uint256) view returns (address[])',
  'function totalAssets() view returns (uint256)',
  'function convertToShares(uint256) view returns (uint256)',
  'function getReserveNormalizedIncome(address) view returns (uint256)',
]);
const enc = (functionName, args = []) => encodeFunctionData({ abi: more, functionName, args });
const num = (hex) => (hex && hex.length >= 66 ? BigInt(hex.slice(0, 66)) : 0n);
const patient = { timeout: 25000, pause: 800, tries: 5, lanes: 2, loose: true };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const rpc = createRpc(chain.nodes, patient);
const block = await rpc.block();
const read = (reads) => inGroups(rpc, reads, block, 60);
log(chain.name, 'at block', block);

// 1. Deposits that exist: Aave's treasury, a public institution.
const reserves = await reservesOf(rpc, Object.keys(chain.pools), block);
const owned = (await positionsOf(rpc, chain, TREASURY, [...new Set(reserves.map((r) => r.receipt))], block, reserves))
  .filter((p) => !isDust(p))
  .map((p) => ({ owner: TREASURY, group: p.title, size: 'real', p, state: undefined }));
log('real deposits of the treasury:', owned.length);

// 2. Deposits that don't: an address nobody uses is given shares, on the node and on the fork alike.
const targets = [];
for (const v of await listed())
  if (v.chain === chain.id)
    targets.push({ group: `Morpho ${v.type}`, at: v.at, asset: v.asset, kind: 'vault', forced: v.type === 'v2' });
const euler = chain.factories.find((f) => f.maker === 'Euler').at;
const [length] = await read([{ to: euler, data: enc('getProxyListLength') }]);
const { replies: slices } = await rpc.call(
  Array.from({ length: Math.ceil(Number(num(length)) / 100) }, (_, i) => ({
    to: euler,
    data: enc('getProxyListSlice', [BigInt(i * 100), BigInt(Math.min((i + 1) * 100, Number(num(length))))]),
  })),
  block,
);
const proxies = slices.flatMap((r) => (r.data?.slice(2 + 128).match(/.{64}/g) ?? []).map((w) => `0x${w.slice(24)}`));
const assets = await read(proxies.map((to) => ({ to, data: encode('asset') })));
proxies.forEach((at, i) => {
  const asset = decode('asset', assets[i])?.toLowerCase();
  if (asset) targets.push({ group: 'Euler', at, asset, kind: 'vault', forced: false });
});
for (const r of reserves)
  targets.push({
    group: chain.pools[r.pool],
    at: r.receipt,
    asset: r.asset.toLowerCase(),
    pool: r.pool,
    kind: 'market',
  });
const prices = await pricesOf(
  rpc,
  chain,
  targets.map((t) => t.asset),
  block,
);
const facts = await read(
  targets.flatMap((t) => [
    { to: t.asset, data: encode('decimals') },
    { to: t.asset, data: encode('symbol') },
    { to: t.at, data: t.kind === 'vault' ? enc('totalAssets') : encode('totalSupply') },
    t.kind === 'vault'
      ? { to: t.at, data: enc('convertToShares', [10n ** 30n]) }
      : { to: t.pool, data: enc('getReserveNormalizedIncome', [t.asset]) },
    { to: t.asset, data: encode('balanceOf', [t.at]) },
  ]),
);
targets.forEach((t, i) => {
  const [decimals, symbol, all, rate, cash] = facts.slice(i * 5, i * 5 + 5);
  Object.assign(t, {
    decimals: decode('decimals', decimals),
    symbol: decode('symbol', symbol) ?? '?',
    all: num(all),
    rate: num(rate),
    cash: num(cash),
  });
  t.price = prices.get(t.asset) ?? 0;
  t.dollars = t.decimals === undefined ? 0 : (Number(t.all) / 10 ** t.decimals) * t.price;
});
const place = (slot) =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [NOBODY, BigInt(slot)]));
const pretend = [];
const PER_GROUP = { 'Morpho v2': 45, 'Morpho v1': 30, Euler: 30 };
for (const group of new Set(targets.map((t) => t.group))) {
  const mine = targets
    .filter((t) => t.group === group && t.dollars >= 20_000 && t.rate)
    .sort((a, b) => b.dollars - a.dollars)
    .slice(0, PER_GROUP[group] ?? 20);
  for (const [i, t] of mine.entries()) {
    const slot = await slotOf(rpc, t.at, block, [12, 0, 52]).catch(() => null);
    if (slot === null) {
      log('no balance slot found', group, t.at);
      continue;
    }
    const fits = SIZES.filter((s) => s <= t.dollars * 0.98);
    // The whole pool, which seldom fits in its free cash, and one ordinary size that changes from vault to vault.
    const chosen = [
      ['all', t.dollars * 0.98],
      [fits[i % fits.length], fits[i % fits.length]],
    ];
    for (const [size, dollars] of chosen) {
      if (!dollars) continue;
      const value = (BigInt(Math.floor((dollars / t.price) * 1e6)) * 10n ** BigInt(t.decimals)) / 1000000n;
      const stored = t.kind === 'vault' ? (value * t.rate) / 10n ** 30n : (value * 10n ** 27n) / t.rate;
      const state = { [t.at]: { [place(slot)]: numberToHex(stored, { size: 32 }) } };
      pretend.push({ owner: NOBODY, group, size, state, t, slot: place(slot), stored });
    }
  }
}
// What the pretend depositor holds is read back from the contract, as Akhet would.
const held = await rpc.call(
  pretend.map((x) => ({ to: x.t.at, data: encode('balanceOf', [NOBODY]), state: x.state })),
  block,
);
pretend.forEach((x, i) => (x.balance = num(held.replies[i].data)));
const worth = await rpc.call(
  pretend.map((x) =>
    x.t.kind === 'vault'
      ? { to: x.t.at, data: encode('convertToAssets', [x.balance]) }
      : { to: x.t.at, data: encode('balanceOf', [NOBODY]), state: x.state },
  ),
  block,
);
pretend.forEach((x, i) => {
  const { t, balance } = x;
  x.p = {
    kind: t.kind,
    token: t.at,
    asset: t.asset,
    balance,
    value: num(worth.replies[i].data),
    pool: t.pool,
    cash: t.kind === 'market' ? t.cash : undefined,
    forced: t.forced,
    unit: { decimals: t.decimals, symbol: t.symbol },
    price: t.price,
  };
});
const cases = [...owned, ...pretend.filter((x) => x.balance > 0n && x.p.value > 0n)].slice(0, LIMIT);
log(
  'cases:',
  cases.length,
  Object.entries(Object.groupBy(cases, (c) => c.group))
    .map(([k, v]) => `${k} ${v.length}`)
    .join(', '),
);

/** Akhet's client, which also pretends that the depositor holds the shares. */
const holding = (state) => ({
  block: () => rpc.block(),
  code: (...a) => rpc.code?.(...a),
  call: (calls, b) =>
    rpc.call(
      calls.map((c) => ({ ...c, state: { ...state, ...c.state } })),
      b,
    ),
  second: (calls, b, not) =>
    rpc.second(
      calls.map((c) => ({ ...c, state: { ...state, ...c.state } })),
      b,
      not,
    ),
});
let next = 0;
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (next < cases.length) {
      const c = cases[next++];
      const client = c.state ? holding(c.state) : rpc;
      const p = c.state ? { ...c.p, state: c.state } : c.p;
      c.akhet = await drill(client, p, c.owner, block).catch((e) => ({
        verdict: 'unknown',
        why: `threw: ${e.message}`,
      }));
    }
  }),
);
log(
  'Akhet answered:',
  Object.entries(Object.groupBy(cases, (c) => c.akhet.verdict))
    .map(([k, v]) => `${k} ${v.length}`)
    .join(', '),
);

// 3. The truth, on a fork.
let port = 8600 + (Number(id) % 100);
async function fork(at) {
  for (const node of chain.nodes) {
    port += 1;
    const child = spawn(
      process.env.ANVIL ?? 'anvil',
      [
        '--fork-url',
        node.url,
        '--fork-block-number',
        String(at),
        '--port',
        String(port),
        '--silent',
        '--auto-impersonate',
        '--retries',
        '12',
        '--fork-retry-backoff',
        '1500',
        '--timeout',
        '60000',
        '--no-storage-caching',
        '--gas-limit',
        '60000000',
      ],
      { stdio: 'inherit' },
    );
    const url = `http://127.0.0.1:${port}`;
    const ask = async (method, params = []) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(180000),
      });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { rpc: true });
      return j.result;
    };
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const b = await ask('eth_getBlockByNumber', ['latest', false]);
        log('fork of', Number(b.number), 'from', node.url);
        return { ask, time: Number(b.timestamp), stop: () => child.kill() };
      } catch {
        /* starting */
      }
    }
    child.kill();
  }
  throw new Error('No node could be forked');
}
const nodeFault = (e) => !/revert|out of gas|OutOfGas/i.test(e.message);
/** Sends a transaction from the depositor and counts, from outside, what arrived. */
async function send(f, c, to, data) {
  const snapshot = await f.ask('evm_snapshot');
  try {
    if (c.state) await f.ask('anvil_setStorageAt', [c.t.at, c.slot, numberToHex(c.stored, { size: 32 })]);
    await f.ask('anvil_setBalance', [c.owner, '0x56bc75e2d63100000']);
    const count = async () =>
      num(await f.ask('eth_call', [{ to: c.p.asset, data: encode('balanceOf', [c.owner]) }, 'latest']));
    const before = await count();
    await f.ask('evm_setNextBlockTimestamp', [f.time + 1]);
    const hash = await f.ask('eth_sendTransaction', [{ from: c.owner, to, data, gas: numberToHex(GAS) }]);
    const receipt = await f.ask('eth_getTransactionReceipt', [hash]);
    const after = await count();
    return { ok: receipt.status === '0x1', gas: Number(receipt.gasUsed), received: after - before };
  } catch (e) {
    if (nodeFault(e)) throw e;
    return { ok: false, received: 0n, error: e.message.slice(0, 120) };
  } finally {
    await f.ask('evm_revert', [snapshot]).catch(() => {});
  }
}
/** The largest amount that leaves, found on the fork with calls, without the probe. */
async function most(f, c) {
  const snapshot = await f.ask('evm_snapshot');
  try {
    if (c.state) await f.ask('anvil_setStorageAt', [c.t.at, c.slot, numberToHex(c.stored, { size: 32 })]);
    const works = async (n) => {
      const { to, data } = exitCall(c.p, c.owner, n);
      try {
        await f.ask('eth_call', [{ from: c.owner, to, data, gas: numberToHex(GAS) }, 'latest']);
        return true;
      } catch (e) {
        if (nodeFault(e)) throw e;
        return false;
      }
    };
    let low = 0n;
    let high = c.p.balance;
    // Halving down to a part in a million of what's found.
    for (let i = 0; i < 60 && high - low > 1n && (low === 0n || (high - low) * 1000000n > low); i++) {
      const mid = (low + high) / 2n;
      if (await works(mid)) low = mid;
      else high = mid;
    }
    return low;
  } finally {
    await f.ask('evm_revert', [snapshot]).catch(() => {});
  }
}
const f = await fork(block);
let done = 0;
for (const c of cases) {
  const { to, data } = exitCall(c.p, c.owner, c.p.balance);
  c.truth = {};
  try {
    c.truth.full = await send(f, c, to, data);
    if (!c.truth.full.ok) {
      c.truth.most = await most(f, c);
      if (c.truth.most > 0n) {
        const x = exitCall(c.p, c.owner, c.truth.most);
        c.truth.best = await send(f, c, x.to, x.data);
      }
    }
    const a = c.akhet;
    if (a.verdict === 'partial') {
      const x = exitCall(c.p, c.owner, a.out);
      c.truth.said = await send(f, c, x.to, x.data);
    }
    if (a.forced) {
      const m = encodeFunctionData({ abi: parseAbi(['function multicall(bytes[])']), args: [a.forced.calls] });
      c.truth.forced = await send(f, c, c.p.token, m);
    }
  } catch (e) {
    c.truth.fault = e.message.slice(0, 200);
  }
  if (++done % 25 === 0) log(`executed ${done} of ${cases.length}`);
}
f.stop();

// 4. The same positive answers, some time later.
const positive = cases.filter((c) => ['open', 'partial'].includes(c.akhet.verdict) && !c.truth.fault);
const later = [];
for (const minutes of (process.env.LATER ?? '0,10').split(',').map(Number)) {
  await new Promise((r) => setTimeout(r, minutes * 60000));
  const tip = await rpc.block();
  let g;
  try {
    g = await fork(tip);
  } catch (e) {
    log(e.message);
    continue;
  }
  const round = { block: tip, after: tip - block, tried: 0, failed: [], forcedTried: 0, forcedFailed: [], faults: 0 };
  for (const [i, c] of cases.entries()) {
    try {
      if (positive.includes(c)) {
        const x = exitCall(c.p, c.owner, c.akhet.verdict === 'open' ? c.p.balance : c.akhet.out);
        const r = await send(g, c, x.to, x.data);
        round.tried += 1;
        if (!r.ok || r.received * 1000n < c.akhet.receive * 999n) round.failed.push({ i, received: r.received });
      }
      if (c.akhet.forced) {
        const m = encodeFunctionData({ abi: parseAbi(['function multicall(bytes[])']), args: [c.akhet.forced.calls] });
        const r = await send(g, c, c.p.token, m);
        round.forcedTried += 1;
        if (!r.ok || r.received < c.akhet.forced.receive) round.forcedFailed.push({ i, received: r.received });
      }
    } catch {
      round.faults += 1;
    }
  }
  g.stop();
  log(
    `${round.after} blocks later: ${round.failed.length} of ${round.tried} usual exits and ${round.forcedFailed.length} of ${round.forcedTried} second ways no longer work, ${round.faults} faults`,
  );
  later.push(round);
}

// 5. The matrix.
const flat = cases.map((c, i) => {
  const { akhet: a, truth: t } = c;
  const money = t.full?.ok ? t.full.received : (t.best?.received ?? 0n);
  const share = Number((money * 1000000n) / (c.p.value || 1n)) / 1e6;
  const truth = t.fault
    ? 'fault'
    : t.full.ok && t.full.received > 0n
      ? 'open'
      : t.full.ok
        ? 'pays nothing'
        : share >= 0.0001
          ? 'partial'
          : 'shut';
  const error =
    ['open', 'partial'].includes(a.verdict) && money > 0n
      ? Number(((a.receive - money) * 1000000n) / money) / 1e6
      : null;
  return {
    i,
    group: c.group,
    size: c.size,
    token: c.p.token,
    symbol: c.p.unit.symbol,
    price: c.p.price,
    value: c.p.value,
    akhet: a.verdict,
    why: a.why,
    refusal: a.refusal?.kind,
    said: a.refusal?.said,
    confirmed: a.confirmed,
    truth,
    share,
    receive: a.receive,
    money,
    error,
    gas: t.full?.gas,
    saidWorks: t.said?.ok,
    saidPaid: t.said?.received,
    forced: a.forced && {
      receive: a.forced.receive,
      cost: a.forced.cost,
      ok: t.forced?.ok,
      received: t.forced?.received,
      gas: t.forced?.gas,
    },
    fault: t.fault,
    revert: t.full?.error,
  };
});
const text = (o, n) => JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v), n);
writeFileSync(out, text({ chain: chain.name, block, cases: flat, later }, 1));
const table = {};
for (const x of flat)
  (table[`Akhet ${x.akhet}`] ??= {})[`fork ${x.truth}`] = (table[`Akhet ${x.akhet}`][`fork ${x.truth}`] ?? 0) + 1;
console.table(table);
const odd = flat.filter((x) => x.truth !== 'fault' && x.akhet !== x.truth);
console.log('DIFFERENT', odd.length);
for (const x of odd) console.log('ODD', text(x));
const off = flat.filter((x) => x.error !== null && Math.abs(x.error) > 0.01);
console.log('OFF BY MORE THAN 1%', off.length);
for (const x of off) console.log('OFF', text(x));
console.log('PARTIAL ANSWERS THAT FAIL', flat.filter((x) => x.saidWorks === false).length);
console.log(
  'SECOND WAYS',
  flat.filter((x) => x.forced).length,
  'THAT FAIL',
  flat.filter((x) => x.forced && !x.forced.ok).length,
);
for (const x of flat.filter((x) => x.forced && (!x.forced.ok || x.forced.received !== x.forced.receive)))
  console.log('FORCED', text(x));
console.log(
  'FAULTS',
  flat.filter((x) => x.fault).length,
  [...new Set(flat.map((x) => x.fault).filter(Boolean))].slice(0, 5),
);
for (const x of flat.filter((x) => x.akhet === 'unknown')) console.log('UNKNOWN', text(x));
console.log(
  'GROUPS',
  text(Object.fromEntries(Object.entries(Object.groupBy(flat, (x) => x.group)).map(([k, v]) => [k, v.length]))),
);
console.log('MAX GAS', Math.max(...flat.map((x) => x.gas ?? 0)), Math.max(0, ...flat.map((x) => x.forced?.gas ?? 0)));
for (const r of later) console.log('LATER', text(r));
process.exit(0);
