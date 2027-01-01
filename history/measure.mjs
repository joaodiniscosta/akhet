// One round of measurements: could a pretend depositor leave each vault and market with $10,000, $100,000, $1M and $10M?
import { CHAINS } from '../src/engine/chains.ts';
import { decode, encode } from '../src/engine/abi.ts';
import { inGroups, listedBy, reservesOf, tidy } from '../src/engine/discover.ts';
import { comet, spoke, spokeReserves } from '../src/engine/ledgers.ts';
import { pricesOf } from '../src/engine/prices.ts';
import { NOBODY, SIZES, ladder, slotOf } from '../src/engine/pretend.ts';
import { createRpc } from '../src/engine/rpc.ts';
import { secondExit } from '../src/engine/second.ts';

export const LEAST = 1_000_000; // smaller vaults say more about one depositor than about the vault
export const KEEP = 100_000; // but one that's already in the record stays, because a run on it is when it matters
const SLOTS = { v2: [12], v1: [0], market: [52], vault: [0], comet: [5, 6], spoke: [6] };
const STYLES = { market: 'aave', comet: 'compound', spoke: 'spoke' };
/** What names an exit in the record. A spoke has many reserves, so those need their number too. */
export const id = (chain, { at, part }) => `${chain.slug}:${at.toLowerCase()}${part === undefined ? '' : `-${part}`}`;

/** The vaults Morpho lists. If its API is down, the caller keeps the list it had. */
export async function listed() {
  const query =
    '{ v2: vaultV2s(first: 500, where: { chainId_in: [1, 8453], listed: true }) { items { address name chain { id } asset { address } totalAssetsUsd } } v1: vaults(first: 500, where: { chainId_in: [1, 8453], listed: true }) { items { address name chain { id } asset { address } state { totalAssetsUsd } } } }';
  const response = await fetch('https://api.morpho.org/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30000),
  });
  const { data } = await response.json();
  const take = (items, type) =>
    items.map((v) => ({
      chain: v.chain.id,
      at: v.address.toLowerCase(),
      asset: v.asset.address.toLowerCase(),
      name: tidy(v.name) || 'Unnamed vault',
      type,
      worth: v.totalAssetsUsd ?? v.state?.totalAssetsUsd ?? 0,
    }));
  const all = [...take(data.v2.items, 'v2'), ...take(data.v1.items, 'v1')].filter((v) => v.worth >= LEAST);
  if (all.length < 20) throw new Error('The list looks wrong');
  return all.map(({ worth, ...v }) => v);
}

/** The assets in each chain's main Aave market. */
export async function markets(chain, rpc, block) {
  const reserves = await reservesOf(rpc, [chain.main], block);
  const names = await inGroups(
    rpc,
    reserves.map((r) => ({ to: r.asset, data: encode('symbol') })),
    block,
  );
  return reserves.map((r, i) => ({
    chain: chain.id,
    at: r.receipt,
    asset: r.asset.toLowerCase(),
    pool: chain.main,
    name: tidy(decode('symbol', names[i]), 24) || 'token',
    type: 'market',
  }));
}

/** Fluid's lending vaults, the savings vaults on the list, Compound's markets, and what Aave's version 4 lends. */
export async function others(chain, rpc, block) {
  const [made, reserves] = await Promise.all([listedBy(rpc, chain, block), spokeReserves(rpc, chain, block)]);
  // Aave's own vaults take their cash from the same hubs as the spokes, and hold little.
  const vaults = new Map([...made, ...Object.entries(chain.vaults).filter(([, maker]) => maker !== 'Aave')]);
  const comets = Object.keys(chain.comets);
  const supplied = await inGroups(
    rpc,
    reserves.map((r) => ({ to: r.spoke, data: spoke.encode('getReserveSuppliedAssets', [BigInt(r.part)]) })),
    block,
  );
  // Several spokes share the cash of one hub. The one with the most deposits stands for all of them.
  const largest = new Map();
  reserves.forEach((r, i) => {
    const all = spoke.decode('getReserveSuppliedAssets', supplied[i]) ?? 0n;
    const key = `${r.hub}${r.assetId}`;
    if (all > (largest.get(key)?.all ?? 0n)) largest.set(key, { ...r, all });
  });
  const found = [
    ...[...vaults].map(([at, maker]) => ({ at, type: 'vault', venue: maker })),
    ...comets.map((at) => ({ at, type: 'comet', venue: 'Compound' })),
    ...[...largest.values()].map((r) => ({
      at: r.spoke,
      type: 'spoke',
      venue: chain.spokes[r.spoke],
      part: r.part,
      asset: r.asset,
      hub: r.hub,
      assetId: Number(r.assetId),
    })),
  ];
  const named = await inGroups(
    rpc,
    found.flatMap((f) => [
      { to: f.at, data: encode('name') },
      { to: f.at, data: f.type === 'comet' ? comet.encode('baseToken') : encode('asset') },
    ]),
    block,
  );
  const assets = found.map((f, i) => f.asset ?? decode('asset', named[i * 2 + 1])?.toLowerCase());
  const symbols = await inGroups(
    rpc,
    assets.map((to) => ({ to: to ?? NOBODY, data: encode('symbol') })),
    block,
  );
  return found.flatMap((f, i) => {
    if (!assets[i]) return [];
    const name = f.type === 'vault' ? tidy(decode('name', named[i * 2])) : tidy(decode('symbol', symbols[i]), 24);
    return [
      { ...f, chain: chain.id, asset: assets[i], name: name || (f.type === 'vault' ? 'Unnamed vault' : 'token') },
    ];
  });
}

/** What each target holds in dollars at this block, with what the simulation needs to know about its asset. */
async function sized(chain, rpc, targets, block, small) {
  const prices = await pricesOf(
    rpc,
    chain,
    targets.map((t) => t.asset),
    block,
  );
  const answers = await inGroups(
    rpc,
    targets.flatMap((t) => [
      { to: t.asset, data: encode('decimals') },
      {
        to: t.at,
        data:
          t.type === 'spoke'
            ? spoke.encode('getReserveSuppliedAssets', [BigInt(t.part)])
            : encode(STYLES[t.type] ? 'totalSupply' : 'totalAssets'),
      },
    ]),
    block,
  );
  return targets.flatMap((t, i) => {
    const decimals = decode('decimals', answers[i * 2]);
    const price = prices.get(t.asset);
    const held = decode('totalAssets', answers[i * 2 + 1]); // one number, whatever was asked
    if (held === undefined || decimals === undefined || !price) return [];
    const all = (Number(held) / 10 ** decimals) * price;
    if (t.kept && all < KEEP) small.push(id(chain, t));
    return all >= (t.kept ? KEEP : LEAST)
      ? [{ ...t, kind: STYLES[t.type] ? 'market' : 'vault', style: STYLES[t.type], decimals, price, all }]
      : [];
  });
}

const worked = (r) => r.status === 'ok' && r.received > 0n;

/**
 * Finds the largest size that can leave each target, from the top down: if $10 million can leave, so can $10,000,
 * and free nodes are spared the question. Each answer has the largest size that leaves the usual way (0 to 4),
 * and the largest that leaves by either way. The targets that were kept and now hold too little are added to `small`.
 */
export async function measure(chain, rpc, targets, block, slots, small = []) {
  const ready = await sized(chain, rpc, targets, block, small);
  for (const t of ready)
    if (!slots.has(t.at)) slots.set(t.at, await slotOf(rpc, t.at, block, SLOTS[t.type], t.part).catch(() => null));
  const rungs = await ladder(rpc, ready, slots, block);
  const waiting = new Map(ready.map((t) => [t, rungs.filter((r) => r.t === t)]).filter(([, mine]) => mine.length));
  const levels = new Map();
  for (let step = 1; step <= SIZES.length; step++) {
    const asked = [...waiting].filter(([t, mine]) => !levels.has(t) && mine.length >= step);
    const { replies } = asked.length
      ? await rpc.call(
          asked.map(([, mine]) => mine.at(-step).call),
          block,
        )
      : { replies: [] };
    asked.forEach(([t, mine], i) => {
      if (replies[i].status === 'unknown') levels.set(t, null);
      else if (worked(replies[i])) levels.set(t, mine.length - step + 1);
      else if (step === mine.length) levels.set(t, 0);
    });
  }
  const out = new Map();
  for (const [t, mine] of waiting) {
    const usual = levels.get(t);
    if (usual === null) continue;
    let either = usual;
    if (t.type === 'v2') {
      // Only the sizes that failed need the second way out, and one that fails settles the larger ones too.
      for (const r of mine.slice(usual)) {
        const exit = await secondExit(
          rpc,
          { token: t.at, asset: t.asset, value: r.assets, state: r.state },
          NOBODY,
          block,
          0n,
        ).catch(() => null);
        if (!exit || exit.receive + exit.cost < (r.assets * 995n) / 1000n) break;
        either += 1;
      }
    }
    out.set(id(chain, t), { usual, either, of: mine.length, all: Math.round(t.all) });
  }
  return out;
}

export { CHAINS, SIZES, createRpc };
