// Compares Akhet's answers with the same exits, really executed on a local fork.
//
//   ANVIL=/path/to/anvil node audit/matrix.mjs <1|8453> <out.json> [new=src/engine] [old=base/src/engine]
//
// For each deposit: Akhet's own `drill` answers from the public nodes at a fixed block. Then Anvil forks that block,
// the same account sends the same transaction, and the tokens that arrive are counted from outside. The largest amount
// that leaves is searched for again on the fork, without Akhet's code. Nothing is signed, and mainnet is only read.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import http from 'node:http';
import { encodeFunctionData, numberToHex, parseAbi } from 'viem';

const [id = '1', out = 'matrix.json', ...folders] = process.argv.slice(2);
const engine = (folder, file) => import(pathToFileURL(resolve(folder, file)).href);
/** The versions of Akhet to compare, by name: new=src/engine old=base/src/engine */
const VERSIONS = (folders.length ? folders : ['new=src/engine']).map((x) => x.split('='));
const [, MAIN] = VERSIONS[0];
const { CHAINS } = await engine(MAIN, 'chains.ts');
const { createRpc } = await engine(MAIN, 'rpc.ts');
const { exitCall } = await engine(MAIN, 'drill.ts');
const { reservesOf, positionsOf, inGroups, isDust } = await engine(MAIN, 'discover.ts');
const { pricesOf } = await engine(MAIN, 'prices.ts');
const { NOBODY, place, sharesFor, slotOf } = await engine(MAIN, 'pretend.ts');
const { decode, encode } = await engine(MAIN, 'abi.ts');
const { hub, spoke } = await engine(MAIN, 'ledgers.ts');
const { listed, others } = await import('../history/measure.mjs');

const chain = CHAINS[id];
const TREASURY = {
  1: '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c',
  8453: '0xBA9424d650A4F5c80a0dA641254d1AcCE2A37057',
}[id];
const LIMIT = Number(process.env.LIMIT ?? 1000);
const SAMPLE = Number(process.env.SAMPLE ?? Infinity); // this many, spread over all the kinds
const GAS = 16_777_216n; // the most one transaction can use since Fusaka (EIP-7825)
const SIZES = [1_000, 10_000, 100_000, 1_000_000, 10_000_000];
const more = parseAbi([
  'function getProxyListLength() view returns (uint256)',
  'function getProxyListSlice(uint256,uint256) view returns (address[])',
  'function totalAssets() view returns (uint256)',
]);
const enc = (functionName, args = []) => encodeFunctionData({ abi: more, functionName, args });
const num = (hex) => (hex && hex.length >= 66 ? BigInt(hex.slice(0, 66)) : 0n);
const patient = { timeout: 25000, pause: 800, tries: 5, lanes: 2, loose: true };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const rpc = createRpc(chain.nodes, patient);
let block = await rpc.block();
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
// Fluid's vaults, the ones that Akhet recognises by address, Compound's markets and the reserves of Aave's version 4.
for (const { type, venue, ...t } of await others(chain, rpc, block))
  targets.push(
    type === 'vault'
      ? { ...t, group: venue === 'Fluid' ? 'Fluid' : 'Savings', kind: 'vault', forced: false }
      : {
          ...t,
          group: type === 'comet' ? 'Compound' : 'Aave V4',
          kind: 'market',
          style: type === 'comet' ? 'compound' : 'spoke',
          pool: t.at,
        },
  );
const tokenized = Object.keys(chain.vaults).filter((at) => chain.vaults[at] === 'Aave');
const inside = await read(tokenized.map((to) => ({ to, data: encode('asset') })));
tokenized.forEach((at, i) => {
  const asset = decode('asset', inside[i])?.toLowerCase();
  if (asset) targets.push({ group: 'Aave V4 vaults', at, asset, kind: 'vault', forced: false });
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
    t.style === 'spoke'
      ? { to: t.at, data: spoke.encode('getReserveSuppliedAssets', [BigInt(t.part)]) }
      : { to: t.at, data: t.kind === 'vault' ? enc('totalAssets') : encode('totalSupply') },
  ]),
);
targets.forEach((t, i) => {
  const [decimals, symbol, all] = facts.slice(i * 3, i * 3 + 3);
  Object.assign(t, {
    decimals: decode('decimals', decimals),
    symbol: decode('symbol', symbol) ?? '?',
    all: num(all),
  });
  t.price = prices.get(t.asset) ?? 0;
  t.dollars = t.decimals === undefined ? 0 : (Number(t.all) / 10 ** t.decimals) * t.price;
});
const pretend = [];
const PER_GROUP = { 'Morpho v2': 35, 'Morpho v1': 20, Euler: 20 };
for (const group of new Set(targets.map((t) => t.group))) {
  const mine = targets
    .filter((t) => t.group === group && t.dollars >= 20_000)
    .sort((a, b) => b.dollars - a.dollars)
    .slice(0, PER_GROUP[group] ?? 12);
  for (const [i, t] of mine.entries()) {
    const first = { compound: [5, 6], spoke: [6] }[t.style] ?? [12, 0, 52];
    const slot = await slotOf(rpc, t.at, block, first, t.part).catch(() => null);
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
      const [stored] = await sharesFor(rpc, [{ t, assets: value }], block);
      if (!stored) continue;
      const where = place(slot, t.part);
      const state = { [t.at]: { [where]: numberToHex(stored, { size: 32 }) } };
      pretend.push({ owner: NOBODY, group, size, state, t, slot: where, stored });
    }
  }
}
/** What a deposit is worth and what its market holds at this block, read from the contracts as Akhet would. */
async function refresh(cases) {
  const { replies: held } = await rpc.call(
    cases.map((c) => ({
      to: c.at,
      data:
        c.style === 'spoke'
          ? spoke.encode('getUserSuppliedAssets', [BigInt(c.part), c.owner])
          : encode('balanceOf', [c.owner]),
      state: c.state,
    })),
    block,
  );
  cases.forEach((c, i) => (c.balance = num(held[i].data)));
  const more = await read(
    cases.flatMap((c) => [
      c.kind === 'vault'
        ? { to: c.at, data: encode('convertToAssets', [c.balance]) }
        : { to: c.asset, data: encode('decimals') },
      c.style === 'spoke'
        ? { to: c.hub, data: hub.encode('getAssetLiquidity', [c.assetId]) }
        : { to: c.asset, data: encode('balanceOf', [c.at]) },
    ]),
  );
  cases.forEach((c, i) => {
    const value = c.kind === 'vault' ? num(more[i * 2]) : c.balance;
    const cash = c.kind === 'market' ? num(more[i * 2 + 1]) : undefined;
    const { kind, at: token, asset, balance, pool, forced, style, part } = c;
    c.p = {
      kind,
      token,
      asset,
      balance,
      value,
      pool,
      cash,
      style,
      part,
      forced: Boolean(forced),
      unit: c.unit,
      price: c.price,
      known: i % 2 === 0, // the others are asked again as a plain account, as for a contract nobody vouches for
    };
  });
}
const every = [
  ...owned.map(({ owner, group, size, p }) => ({
    owner,
    group,
    size,
    at: p.token,
    asset: p.asset,
    pool: p.pool,
    kind: p.kind,
    unit: p.unit,
    price: prices.get(p.asset.toLowerCase()) ?? 0,
  })),
  ...pretend.map(({ t, ...x }) => ({
    ...x,
    at: t.at,
    asset: t.asset,
    pool: t.pool,
    kind: t.kind,
    style: t.style,
    part: t.part,
    hub: t.hub,
    assetId: t.assetId,
    forced: t.forced,
    price: t.price,
    unit: { decimals: t.decimals, symbol: t.symbol },
  })),
].slice(0, LIMIT);
const step = Math.max(1, every.length / SAMPLE);
const cases = every.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step));
log(
  'cases:',
  cases.length,
  Object.entries(Object.groupBy(cases, (c) => c.group))
    .map(([k, v]) => `${k} ${v.length}`)
    .join(', '),
);

const clients = [];
for (const [name, folder] of VERSIONS) {
  const [{ createRpc: create }, { drill }, probe] = await Promise.all([
    engine(folder, 'rpc.ts'),
    engine(folder, 'drill.ts'),
    engine(folder, 'probe.ts'),
  ]);
  const real = create(chain.nodes, { ...patient, loose: false });
  /** Akhet's client, which also pretends that the depositor holds the shares. */
  const holding = (state) => {
    const put = (calls) => calls.map((c) => ({ ...c, state: { ...state, ...c.state } }));
    return {
      ...real,
      call: (calls, b) => real.call(put(calls), b),
      second: (calls, b, not) => real.second(put(calls), b, not),
    };
  };
  clients.push({
    name,
    answer: async (c) => {
      const signer = probe.signerOf ? await probe.signerOf(real, c.owner, block) : undefined;
      return drill(c.state ? holding(c.state) : real, { ...c.p, state: c.state }, c.owner, block, undefined, signer);
    },
  });
}

// Anvil asks for one value at a time and gives up easily. This stands between it and the nodes: it remembers, waits its
// turn, and goes to the next node when one refuses, for example because the block is a few minutes old.
const memory = new Map();
const tally = {};
let busy = 0;
const PLAIN =
  /^eth_(chainId|blockNumber|gasPrice|get(BlockBy(Number|Hash)|TransactionCount|Code|Balance|StorageAt|Proof))$/;
async function ask(body) {
  const { method, params = [] } = body;
  // The fork's own transactions are nobody else's business, and Anvil has another way when a method isn't there.
  if (/^eth_getTransaction(Receipt|ByHash)$/.test(method)) return { jsonrpc: '2.0', id: body.id, result: null };
  if (!PLAIN.test(method)) return { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } };
  const key = JSON.stringify([method, params]);
  if (!memory.has(key)) {
    const work = (async () => {
      while (busy >= 10) await new Promise((r) => setTimeout(r, 20));
      busy += 1;
      try {
        let last;
        for (let round = 0; round < 5; round++) {
          let nothing = 0;
          for (const node of chain.nodes) {
            try {
              const r = await fetch(node.url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
                signal: AbortSignal.timeout(10000),
              });
              const j = await r.json();
              if (j.result !== undefined && j.result !== null) return { result: j.result };
              if (j.result === null) nothing += 1;
              last = j.error ?? { code: -1, message: 'nothing' };
            } catch (e) {
              last = { code: -1, message: e.message };
            }
            tally[`${method} ${new URL(node.url).host} ${String(last.message).slice(0, 60)}`] ??= 0;
            tally[`${method} ${new URL(node.url).host} ${String(last.message).slice(0, 60)}`] += 1;
          }
          if (nothing) return { result: null }; // such as a transaction that only the fork knows
          await new Promise((r) => setTimeout(r, 300 * 2 ** round));
        }
        memory.delete(key);
        return { error: last };
      } finally {
        busy -= 1;
      }
    })();
    memory.set(key, work);
  }
  return { jsonrpc: '2.0', id: body.id, ...(await memory.get(key)) };
}
const middle = http.createServer(async (request, response) => {
  let text = '';
  for await (const part of request) text += part;
  const body = JSON.parse(text);
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify(Array.isArray(body) ? await Promise.all(body.map(ask)) : await ask(body)));
});
await new Promise((r) => middle.listen(8590, '127.0.0.1', r));

let port = 8600;
async function fork(number) {
  port += 1;
  const flags = [
    '--fork-url',
    'http://127.0.0.1:8590',
    '--fork-block-number',
    String(number),
    '--port',
    String(port),
    '--silent',
    '--auto-impersonate',
    '--timeout',
    '120000',
    '--no-rate-limit',
    '--no-storage-caching',
    '--gas-limit',
    '60000000',
  ];
  const child = spawn(process.env.ANVIL ?? 'anvil', flags, { stdio: 'inherit' });
  const call = async (method, params = []) => {
    const r = await fetch(`http://127.0.0.1:${port}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(180000),
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error.message);
    return j.result;
  };
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      const b = await call('eth_getBlockByNumber', ['latest', false]);
      return { ask: call, time: Number(b.timestamp), stop: () => child.kill() };
    } catch {
      /* starting */
    }
  }
  child.kill();
  throw new Error(`Block ${number} couldn't be forked`);
}
const nodeFault = (e) => !/revert|out of gas|OutOfGas/i.test(e.message);
const give = async (f, c) => {
  if (c.state) await f.ask('anvil_setStorageAt', [c.at, c.slot, numberToHex(c.stored, { size: 32 })]);
  await f.ask('anvil_setBalance', [c.owner, '0x56bc75e2d63100000']);
};
/** Sends a transaction from the depositor and counts, from outside, what arrived. */
async function send(f, c, to, data, payee = c.owner) {
  const snapshot = await f.ask('evm_snapshot');
  try {
    await give(f, c);
    const count = async () =>
      num(await f.ask('eth_call', [{ to: c.asset, data: encode('balanceOf', [payee]) }, 'latest']));
    const before = await count();
    await f.ask('evm_setNextBlockTimestamp', [f.time + 1]);
    const hash = await f.ask('eth_sendTransaction', [{ from: c.owner, to, data, gas: numberToHex(GAS) }]);
    let receipt = null;
    for (let i = 0; !receipt && i < 1200; i++) {
      receipt = await f.ask('eth_getTransactionReceipt', [hash]); // it's mined a moment after it's sent
      if (!receipt) await new Promise((r) => setTimeout(r, 50));
    }
    if (!receipt) throw new Error('the transaction was not mined');
    return { ok: receipt.status === '0x1', gas: Number(receipt.gasUsed), received: (await count()) - before };
  } catch (e) {
    if (nodeFault(e)) throw e;
    return { ok: false, received: 0n, error: e.message.slice(0, 120) };
  } finally {
    await f.ask('evm_revert', [snapshot]).catch(() => {});
  }
}
/** The largest amount that leaves, found on the fork by halving, without the probe. */
async function most(f, c) {
  const snapshot = await f.ask('evm_snapshot');
  try {
    await give(f, c);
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
    let high = c.balance;
    for (let i = 0; i < 60 && high - low > 1n && (low === 0n || (high - low) * 100000n > low); i++) {
      const mid = (low + high) / 2n;
      if (await works(mid)) low = mid;
      else high = mid;
    }
    return low;
  } finally {
    await f.ask('evm_revert', [snapshot]).catch(() => {});
  }
}
const multicall = (calls) => encodeFunctionData({ abi: parseAbi(['function multicall(bytes[])']), args: [calls] });
const amountOf = (c, a) => (a.verdict === 'open' ? c.balance : a.out);
const isYes = (a) => a.verdict === 'open' || a.verdict === 'partial';

/** Sends again what an answer said would work, on a later block. */
async function again(f, c, a) {
  const r = {};
  if (isYes(a)) {
    const x = exitCall(c.p, c.owner, amountOf(c, a));
    const s = await send(f, c, x.to, x.data);
    r.usual = s.ok && s.received * 1000n >= a.receive * 999n;
  }
  if (a.forced) {
    const s = await send(f, c, c.at, multicall(a.forced.calls));
    r.second = s.ok && s.received >= a.forced.receive;
  }
  return r;
}
const newest = VERSIONS[0][0];
const SIZE = Number(process.env.CHUNK ?? 15);
for (let k = 0; k < cases.length; k += SIZE) {
  const chunk = cases.slice(k, k + SIZE);
  try {
    block = await rpc.block();
    memory.clear();
    await refresh(chunk);
    chunk.forEach((c) => Object.assign(c, { block, answers: {}, truth: {} }));
    for (const { name, answer } of clients)
      await Promise.all(
        chunk.map(async (c) => {
          c.answers[name] = await answer(c).catch((e) => ({ verdict: 'unknown', why: `threw: ${e.message}` }));
        }),
      );
    const f = await fork(block);
    for (const c of chunk) {
      try {
        const x = exitCall(c.p, c.owner, c.balance);
        c.truth.full = await send(f, c, x.to, x.data);
        if (!c.truth.full.ok) {
          const n = await most(f, c);
          const y = exitCall(c.p, c.owner, n);
          c.truth.best = n > 0n ? await send(f, c, y.to, y.data) : { ok: false, received: 0n };
        }
        c.truth.said = {};
        c.truth.second = {};
        for (const [name, a] of Object.entries(c.answers)) {
          if (a.verdict === 'partial') {
            const y = exitCall(c.p, c.owner, a.out);
            c.truth.said[name] = await send(f, c, y.to, y.data);
          }
          if (a.forced) c.truth.second[name] = await send(f, c, c.at, multicall(a.forced.calls));
        }
      } catch (e) {
        c.truth.fault = e.message.slice(0, 200);
      }
    }
    f.stop();
    const tip = await rpc.block();
    const g = await fork(tip);
    for (const c of chunk)
      if (!c.truth.fault)
        c.soon = { after: tip - block, ...(await again(g, c, c.answers[newest]).catch(() => ({ fault: true }))) };
    g.stop();
    const done = chunk.filter((c) => !c.truth.fault).length;
    log(
      `${done} of ${chunk.length} executed, ${k + chunk.length} of ${cases.length}, block ${block}, then ${tip - block} blocks later`,
    );
  } catch (e) {
    log('chunk failed:', e.message);
    for (const c of chunk) c.truth = { ...c.truth, fault: c.truth?.fault ?? e.message.slice(0, 200) };
  }
}
// Every deposit of the treasury that could leave, one after another on the same fork: does the total really come out?
try {
  const real = cases.filter((c) => c.owner === TREASURY && c.p && isYes(c.answers?.[newest] ?? {}));
  block = await rpc.block();
  memory.clear();
  await refresh(real);
  const f = await fork(block);
  await f.ask('anvil_setBalance', [TREASURY, '0x56bc75e2d63100000']);
  let [said, got, worked] = [0, 0, 0];
  for (const c of real) {
    const a = c.answers[newest];
    const usd = (n) => (Number(n) / 10 ** c.unit.decimals) * c.price;
    const holds = async () =>
      num(await f.ask('eth_call', [{ to: c.asset, data: encode('balanceOf', [TREASURY]) }, 'latest']));
    const before = await holds();
    const { to, data } = exitCall(c.p, TREASURY, a.verdict === 'open' ? c.balance : a.out);
    const hash = await f
      .ask('eth_sendTransaction', [{ from: TREASURY, to, data, gas: numberToHex(GAS) }])
      .catch(() => null);
    let receipt = null;
    for (let i = 0; hash && !receipt && i < 600; i++) {
      receipt = await f.ask('eth_getTransactionReceipt', [hash]);
      if (!receipt) await new Promise((r) => setTimeout(r, 50));
    }
    const arrived = receipt?.status === '0x1' ? (await holds()) - before : 0n;
    said += usd(a.receive);
    got += usd(arrived);
    if (arrived * 1000n >= a.receive * 999n) worked += 1;
    else log(`together: ${c.unit.symbol} in ${c.group} paid ${arrived} of ${a.receive}`);
  }
  f.stop();
  console.log(
    `TOGETHER ${worked} of ${real.length} exits still paid after the ones before, $${Math.round(got)} of $${Math.round(said)}`,
  );
} catch (e) {
  log('together failed:', e.message);
}
const waits = process.env.LATER === 'none' ? [] : (process.env.LATER ?? '5').split(',').map(Number);
for (const minutes of waits) {
  await new Promise((r) => setTimeout(r, minutes * 60000));
  try {
    const tip = await rpc.block();
    memory.clear();
    const g = await fork(tip);
    for (const c of cases)
      if (c.p && !c.truth.fault)
        (c.later ??= []).push({
          after: tip - c.block,
          ...(await again(g, c, c.answers[newest]).catch(() => ({ fault: true }))),
        });
    // What the steps in the app do when they were made for somebody else's address.
    const mine = cases.find(
      (c) => c.kind === 'market' && c.owner === TREASURY && c.answers?.[newest]?.verdict === 'open',
    );
    if (mine) {
      const other = '0x000000000000000000000000000000000a77ac4e';
      const { to, data } = exitCall(mine.p, other, mine.balance);
      const r = await send(g, mine, to, data, other);
      log(
        `steps made for ${other}, sent by the depositor: ${r.ok ? `${r.received} ${mine.unit.symbol} went to the other address` : 'refused'}`,
      );
    }
    g.stop();
  } catch (e) {
    log('later round failed:', e.message);
  }
}

const text = (o, n) => JSON.stringify(o, (_, v) => (typeof v === 'bigint' ? v.toString() : v), n);
writeFileSync(out, text({ chain: chain.name, cases: cases.map(({ state, ...c }) => c) }, 1));
const flat = cases.map((c, i) => {
  const t = c.truth ?? { fault: 'never ran' };
  const money = t.full?.ok ? t.full.received : (t.best?.received ?? 0n);
  const share = c.p?.value ? Number((money * 1000000n) / c.p.value) / 1e6 : 0;
  const truth =
    t.fault || !t.full
      ? 'fault'
      : t.full.ok
        ? money > 0n
          ? 'open'
          : 'pays nothing'
        : share >= 0.0001
          ? 'partial'
          : 'shut';
  return { i, c, t, money, share, truth };
});
const good = flat.filter((x) => x.truth !== 'fault');
console.log(
  'EXECUTED',
  good.length,
  'FAULTS',
  flat.length - good.length,
  [...new Set(flat.map((x) => x.t.fault).filter(Boolean))].slice(0, 6),
);
console.log(
  'GROUPS',
  text(Object.fromEntries(Object.entries(Object.groupBy(good, (x) => x.c.group)).map(([k, v]) => [k, v.length]))),
);
console.log(
  'SIZES',
  text(Object.fromEntries(Object.entries(Object.groupBy(good, (x) => x.c.size)).map(([k, v]) => [k, v.length]))),
);
const problems = []; // of the newest version, which decide whether this passes
if (good.length < flat.length * 0.8) problems.push(`only ${good.length} of ${flat.length} exits could be executed`);
for (const [name] of VERSIONS) {
  const table = {};
  const brief = (x) => {
    const a = x.c.answers[name];
    return text({
      i: x.i,
      group: x.c.group,
      size: x.c.size,
      at: x.c.at,
      symbol: x.c.unit.symbol,
      block: x.c.block,
      value: x.c.p.value,
      akhet: a.verdict,
      why: a.why,
      refusal: a.refusal,
      confirmed: a.confirmed,
      receive: a.receive,
      truth: x.truth,
      money: x.money,
      share: x.share,
      revert: x.t.full.error,
      forced: a.forced && { receive: a.forced.receive, cost: a.forced.cost },
      sent: x.t.second?.[name],
    });
  };
  for (const x of good) {
    const row = (table[`${name}: ${x.c.answers[name].verdict}`] ??= {});
    row[`fork ${x.truth}`] = (row[`fork ${x.truth}`] ?? 0) + 1;
  }
  console.table(table);
  const show = (title, list, wrong = list) => {
    if (name === newest && wrong.length) problems.push(`${title.toLowerCase()}: ${wrong.length}`);
    console.log(`${name.toUpperCase()} ${title}: ${list.length}`);
    for (const x of list.slice(0, 40)) console.log(`${name.toUpperCase()}>`, brief(x));
  };
  const a = (x) => x.c.answers[name];
  show(
    'DIFFERENT',
    good.filter((x) => a(x).verdict !== x.truth),
    good.filter((x) => a(x).verdict !== x.truth && a(x).verdict !== 'unknown'),
  );
  const silent = good.filter((x) => a(x).verdict === 'unknown').length; // allowed, but not often
  if (name === newest && silent > good.length * 0.1) problems.push(`no answer: ${silent} of ${good.length}`);
  const off = (x) => (isYes(a(x)) && x.money > 0n ? Number(((a(x).receive - x.money) * 1000000n) / x.money) / 1e4 : 0);
  show(
    'OFF BY MORE THAN 1%',
    good.filter((x) => a(x).verdict === x.truth && Math.abs(off(x)) > 1),
  );
  const errors = good
    .filter((x) => isYes(a(x)) && x.money > 0n)
    .map((x) => Math.abs(off(x)))
    .sort((p, q) => p - q);
  console.log(
    name,
    'error in %: median',
    errors[errors.length >> 1],
    '95th',
    errors[Math.floor(errors.length * 0.95)],
    'max',
    errors.at(-1),
    'of',
    errors.length,
  );
  show(
    'PARTIAL AMOUNTS THAT FAIL',
    good.filter((x) => x.t.said?.[name] && !x.t.said[name].ok),
  );
  const seconds = good.filter((x) => a(x).forced && x.t.second?.[name]);
  console.log(name, 'SECOND WAYS', seconds.length, 'confirmed', seconds.filter((x) => a(x).forced.confirmed).length);
  show(
    'SECOND WAYS THAT PAY SOMETHING ELSE',
    seconds.filter((x) => !x.t.second[name].ok || x.t.second[name].received !== a(x).forced.receive),
  );
  console.log(name, 'confirmed by a second node', good.filter((x) => a(x).confirmed).length, 'of', good.length);
}
console.log(
  'MOST GAS',
  Math.max(...good.map((x) => x.t.full.gas ?? 0)),
  'second way',
  Math.max(0, ...good.flatMap((x) => Object.values(x.t.second ?? {}).map((r) => r.gas ?? 0))),
);
const rounds = { soon: good.map((x) => [x, x.c.soon]), later: good.map((x) => [x, x.c.later?.at(-1)]) };
for (const [name, list] of Object.entries(rounds)) {
  const done = list.filter(([, r]) => r && !r.fault);
  for (const way of ['usual', 'second']) {
    const tried = done.filter(([, r]) => r[way] !== undefined);
    const failed = tried.filter(([, r]) => !r[way]);
    const blocks = tried.map(([, r]) => r.after).sort((p, q) => p - q);
    console.log(
      `AGAIN ${name} ${way}: ${failed.length} of ${tried.length} no longer pay it, ${blocks[0]} to ${blocks.at(-1)} blocks later, median ${blocks[blocks.length >> 1]}`,
    );
    for (const partial of [true, false]) {
      const part = tried.filter(([x]) => (x.c.answers[newest].verdict === 'partial') === partial);
      console.log(
        `  ${partial ? 'partial' : 'full'} answers: ${part.filter(([, r]) => !r[way]).length} of ${part.length}`,
      );
    }
  }
}
console.log(problems.length ? `PROBLEMS\n${problems.join('\n')}` : 'NO PROBLEMS');
process.exit(problems.length ? 1 : 0);
