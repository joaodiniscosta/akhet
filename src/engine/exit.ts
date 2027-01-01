// One vault or market, before anybody puts money in it: could a deposit of this size leave today?
import { decode, encode, lower } from './abi.ts';
import { CHAINS } from './chains.ts';
import { inGroups, isAddress, listedBy, reservesOf, tidy } from './discover.ts';
import { drill } from './drill.ts';
import { comet, hub, spoke } from './ledgers.ts';
import { NOBODY, pretending, sharesFor, slotOf } from './pretend.ts';
import type { Slot, Target } from './pretend.ts';
import { pricesOf } from './prices.ts';
import { createRpc, paired } from './rpc.ts';
import type { Address, Chain, Options, Read, Result, Rpc, Unit } from './types.ts';

/** A vault or market that somebody could leave. */
export interface Exit extends Omit<Target, 'price' | 'decimals' | 'all' | 'known' | 'forced'> {
  chain: number;
  title: string;
  maker: string | null;
  known: boolean;
  forced: boolean;
  unit: Unit;
  price: number | null;
  /** How much of the asset has been deposited. */
  held: bigint;
}

/** What names an exit in a link and in the public record: `ethereum-0x…`, with the number of the reserve in a spoke. */
export const exitKey = ({ chain, at, part }: { chain: number; at: string; part?: string }) =>
  `${CHAINS[chain as 1].slug}-${at.toLowerCase()}${part === undefined ? '' : `-${part}`}`;

/** Reads a key, or null if it isn't one. */
export function readKey(text: string): { chain: Chain; at: Address; part?: string } | null {
  const [, slug, at, part] = /^([a-z]+)-(0x[0-9a-fA-F]{40})(?:-(\d{1,3}))?$/.exec(text) ?? [];
  const chain = Object.values(CHAINS).find((c) => c.slug === slug);
  return chain && isAddress(at) ? { chain, at: lower(at), ...(part === undefined ? {} : { part }) } : null;
}

const SLOTS: Record<string, Slot[]> = { aave: [52], compound: [5, 6], spoke: [6], vault: [0, 12] };

/** What's at an address: a standard vault, a market's receipt token, one of Compound's markets, or a spoke's reserve. */
export async function exitAt(
  rpc: Rpc,
  chain: Chain,
  at: Address,
  block: number,
  part?: string,
): Promise<Omit<Exit, 'price'> | null> {
  const compound = chain.comets[at];
  const inSpoke = part !== undefined && chain.spokes[at];
  const ask = (reads: Read[]) => inGroups(rpc, reads, block);
  const reserve = BigInt(part ?? 0);
  const [[name, asset, total, underlying, pool, supply, ...rest], lists] = await Promise.all([
    ask([
      { to: at, data: encode('name') },
      { to: at, data: compound ? comet.encode('baseToken') : encode('asset') },
      { to: at, data: encode('totalAssets') },
      { to: at, data: encode('UNDERLYING_ASSET_ADDRESS') },
      { to: at, data: encode('POOL') },
      { to: at, data: encode('totalSupply') },
      { to: at, data: spoke.encode('getReserve', [reserve]) },
      { to: at, data: spoke.encode('getReserveSuppliedAssets', [reserve]) },
      ...chain.factories.map((f) => ({ to: f.at, data: encode(f.ask, [at]) })),
    ]),
    listedBy(rpc, chain, block),
  ]);
  const [inside, supplied, ...asked] = rest;
  const named = tidy(decode('name', name));

  let found: Pick<Exit, 'kind' | 'style' | 'part' | 'pool' | 'asset' | 'title' | 'maker' | 'known' | 'forced' | 'held'>;
  let cash: Read | null = null;
  const plain = { part: undefined, forced: false };
  const base = decode('asset', asset);
  const receipt = decode('UNDERLYING_ASSET_ADDRESS', underlying);
  const market = decode('POOL', pool);
  const held = decode('totalSupply', supply) ?? 0n;
  if (inSpoke) {
    const r = spoke.decode('getReserve', inside);
    if (!r) return null;
    cash = { to: r.hub, data: hub.encode('getAssetLiquidity', [BigInt(r.assetId)]) };
    found = {
      ...plain,
      kind: 'market',
      style: 'spoke',
      part,
      pool: at,
      asset: r.underlying,
      title: inSpoke,
      maker: 'Aave',
      known: true,
      held: spoke.decode('getReserveSuppliedAssets', supplied) ?? 0n,
    };
  } else if (compound && base) {
    found = {
      ...plain,
      kind: 'market',
      style: 'compound',
      pool: at,
      asset: base,
      title: compound,
      maker: 'Compound',
      known: true,
      held,
    };
  } else if (market && receipt) {
    // Anyone can write a token that says it belongs to Aave. The market itself says which one is its receipt.
    const [data] = await ask([{ to: market, data: encode('getReserveData', [receipt]) }]);
    const words = decode('getReserveData', data);
    const real = words !== undefined && (words[7] < 65536n ? words[8] : words[7]) === BigInt(at); // see `reservesOf`
    const title = real ? chain.pools[lower(market)] : undefined;
    found = {
      ...plain,
      kind: 'market',
      style: 'aave',
      pool: market,
      asset: receipt,
      title: title ?? (named || 'Unnamed market'),
      maker: title ?? null,
      known: title !== undefined,
      held,
    };
  } else if (base && !/^0x0{40}$/.test(base) && decode('totalAssets', total) !== undefined) {
    const factory = chain.factories.find((f, i) => decode(f.ask, asked[i]) === true);
    const maker = factory?.maker ?? lists.get(at) ?? chain.vaults[at] ?? null;
    found = {
      ...plain,
      kind: 'vault',
      asset: base,
      title: named || 'Unnamed vault',
      maker,
      known: maker !== null,
      forced: factory?.ask === 'isVaultV2',
      held: decode('totalAssets', total) ?? 0n,
    };
  } else return null;

  const [decimals, symbol, free] = await ask([
    { to: found.asset, data: encode('decimals') },
    { to: found.asset, data: encode('symbol') },
    cash ?? { to: found.asset, data: encode('balanceOf', [at]) },
  ]);
  const unit = { decimals: decode('decimals', decimals) ?? 99, symbol: tidy(decode('symbol', symbol), 16) || 'tokens' };
  if (unit.decimals > 36) return null;
  return { ...found, chain: chain.id, at, asset: lower(found.asset), unit, cash: decode('balanceOf', free) };
}

/** Looks for a vault or market at an address, on every network, and gives the key of each one it finds. */
export async function findExits(at: Address, options?: Options): Promise<string[]> {
  const found = await Promise.all(
    Object.values(CHAINS).map(async (chain) => {
      try {
        const rpc = createRpc(chain.nodes, options);
        return (await exitAt(rpc, chain, lower(at), await rpc.block())) && exitKey({ chain: chain.id, at });
      } catch {
        return null;
      }
    }),
  );
  return found.filter((key) => key !== null);
}

/** The receipt that the main Aave market gives for an asset, because Aave's own links name the asset. */
export async function receiptOf(chain: Chain, asset: Address, options?: Options): Promise<Address | null> {
  const rpc = createRpc(chain.nodes, options);
  const reserves = await reservesOf(rpc, [chain.main], await rpc.block());
  const found = reserves.find((r) => lower(r.asset) === lower(asset));
  return found ? lower(found.receipt) : null;
}

/** What came of trying to leave with one amount. */
export interface Attempt {
  /** How much was tried, in the asset. */
  assets: bigint;
  /** `pretend` means that nobody could be made to hold the shares, so nothing was tried. */
  result: Result | { verdict: 'unknown'; why: 'pretend'; block: number };
}

export interface ExitWatcher {
  /** Called once, before anything is tried. */
  onExit?: (exit: Exit, block: number) => void;
  /** Called when the amount that was asked about has been tried. */
  onAmount?: (attempt: Attempt) => void;
  /** Called when everything in the vault has been tried at once, which says the most that could leave. */
  onMost?: (attempt: Attempt) => void;
  /** Where the contract keeps balances, if the public record already knows. */
  slot?: Slot;
  options?: Options;
}

/** Tries to leave one vault or market as somebody who already had this many dollars in it. Null if there's nothing there. */
export async function checkExit(
  chain: Chain,
  at: Address,
  dollars: number,
  { part, onExit, onAmount, onMost, slot, options }: ExitWatcher & { part?: string } = {},
): Promise<Exit | null> {
  const rpc = createRpc(chain.nodes, options);
  const sure = paired(rpc);
  const block = await rpc.block();
  const found = await exitAt(sure, chain, at, block, part);
  if (!found) return null;
  const prices = await pricesOf(sure, chain, [found.asset], block, options);
  const exit: Exit = { ...found, price: prices.get(found.asset) ?? null };
  onExit?.(exit, block);

  const first = slot === undefined ? SLOTS[exit.style ?? 'vault'] : [slot];
  const where = await slotOf(rpc, at, block, first, part);
  const one = 10n ** BigInt(exit.unit.decimals);
  // Without a price, the amount is taken as a number of tokens.
  const wanted = (BigInt(Math.round((dollars / (exit.price ?? 1)) * 1e6)) * one) / 1000000n;
  const most = exit.held - exit.held / 10000n; // rounding could ask for a hair more than there is
  const amounts = [
    { assets: wanted, tell: onAmount },
    { assets: most, tell: onMost },
  ];
  const shares = await sharesFor(
    sure,
    amounts.map(({ assets }) => ({ t: exit, assets })),
    block,
  );
  await Promise.all(
    amounts.map(async ({ assets, tell }, i) => {
      const held = shares[i];
      if (where === null || !held || !assets)
        return tell?.({ assets, result: { verdict: 'unknown', why: 'pretend', block } });
      let result: Result;
      try {
        result = await drill(rpc, pretending(exit, where, held, assets), NOBODY, block);
      } catch {
        result = { verdict: 'unknown', why: 'node', block };
      }
      return tell?.({ assets, result });
    }),
  );
  return exit;
}
