// Markets that don't give out a token for a deposit, but write it down: Compound's, and Aave's since version 4. No list
// of tokens has these, so each market is asked about the address.
import { parseAbi } from 'viem';
import { coder, decode, encode, lower } from './abi.ts';
import { inGroups, tidy } from './discover.ts';
import type { Unpriced } from './discover.ts';
import type { Paired } from './rpc.ts';
import type { Address, Chain, Hex, MarketPosition, Rpc } from './types.ts';

// https://github.com/compound-finance/comet
export const comet = coder(
  parseAbi([
    'function baseToken() view returns (address)',
    'function userBasic(address) view returns (int104 principal, uint64 index, uint64 accrued, uint16 assetsIn, uint8 more)',
    'function numAssets() view returns (uint8)',
    'struct AssetInfo { uint8 offset; address asset; address priceFeed; uint64 scale; uint64 borrowCollateralFactor; uint64 liquidateCollateralFactor; uint64 liquidationFactor; uint128 supplyCap; }',
    'function getAssetInfo(uint8) view returns (AssetInfo)',
    'function collateralBalanceOf(address, address) view returns (uint128)',
    'function withdraw(address asset, uint256 amount)',
  ]),
);
// https://github.com/aave/aave-v4
export const spoke = coder(
  parseAbi([
    'function getReserveCount() view returns (uint256)',
    'struct Reserve { address underlying; address hub; uint16 assetId; uint8 decimals; uint24 collateralRisk; uint8 flags; uint32 dynamicConfigKey; }',
    'function getReserve(uint256) view returns (Reserve)',
    'function getReserveSuppliedAssets(uint256) view returns (uint256)',
    'function getReserveSuppliedShares(uint256) view returns (uint256)',
    'function getUserSuppliedAssets(uint256, address) view returns (uint256)',
    'function getUserSuppliedShares(uint256, address) view returns (uint256)',
    'function withdraw(uint256 reserveId, uint256 amount, address onBehalfOf) returns (uint256, uint256)',
  ]),
);
export const hub = coder(parseAbi(['function getAssetLiquidity(uint256) view returns (uint256)']));

const range = (n: number | bigint | undefined, most: number) =>
  Array.from({ length: Math.min(Number(n ?? 0), most) }, (_, i) => i);

/** One reserve of a spoke: which asset it takes, and which hub holds the cash. */
export interface SpokeReserve {
  spoke: Address;
  part: string;
  asset: Address;
  hub: Address;
  assetId: bigint;
}

/** Every reserve of the spokes on the list. */
export async function spokeReserves(rpc: Rpc, chain: Chain, block: number): Promise<SpokeReserve[]> {
  const spokes = Object.keys(chain.spokes) as Address[];
  const counts = await inGroups(
    rpc,
    spokes.map((to) => ({ to, data: spoke.encode('getReserveCount') })),
    block,
  );
  const places = spokes.flatMap((at, i) =>
    range(spoke.decode('getReserveCount', counts[i]), 60).map((n) => ({ spoke: at, part: String(n) })),
  );
  const answers = await inGroups(
    rpc,
    places.map(({ spoke: to, part }) => ({ to, data: spoke.encode('getReserve', [BigInt(part)]) })),
    block,
  );
  return places.flatMap((place, i): SpokeReserve[] => {
    const r = spoke.decode('getReserve', answers[i]);
    return r ? [{ ...place, asset: lower(r.underlying), hub: r.hub, assetId: BigInt(r.assetId) }] : [];
  });
}

type Found = Pick<MarketPosition, 'style' | 'part' | 'token' | 'asset' | 'value' | 'title' | 'maker'> & {
  /** How to ask how much of the asset there is to pay people with. */
  cash: { to: Address; data: Hex };
};

/** What an address keeps in Compound's markets: the asset that it lends, and what it left there as cover for a loan. */
async function inComets(rpc: Rpc | Paired, chain: Chain, owner: Address, block: number): Promise<Found[]> {
  const comets = Object.keys(chain.comets) as Address[];
  const basics = await inGroups(
    rpc,
    comets.flatMap((to) => [
      { to, data: encode('balanceOf', [owner]) },
      { to, data: comet.encode('baseToken') },
      { to, data: comet.encode('userBasic', [owner]) },
      { to, data: comet.encode('numAssets') },
    ]),
    block,
  );
  const lent = comets.flatMap((at, i): Found[] => {
    const value = decode('balanceOf', basics[i * 4]) ?? 0n;
    const asset = comet.decode('baseToken', basics[i * 4 + 1]);
    if (!value || !asset) return [];
    const cash = { to: asset, data: encode('balanceOf', [at]) };
    return [{ style: 'compound', token: at, asset, value, title: chain.comets[at], maker: 'Compound', cash }];
  });
  // Whether an address has left any cover is in one number, so most don't need the list of assets.
  const covers = comets.flatMap((at, i) => {
    const basic = comet.decode('userBasic', basics[i * 4 + 2]);
    if (!basic || (basic[3] === 0 && basic[4] === 0)) return [];
    return range(comet.decode('numAssets', basics[i * 4 + 3]), 40).map((n) => ({ at, n }));
  });
  const infos = await inGroups(
    rpc,
    covers.map(({ at, n }) => ({ to: at, data: comet.encode('getAssetInfo', [n]) })),
    block,
  );
  const assets = covers.flatMap(({ at }, i) => {
    const info = comet.decode('getAssetInfo', infos[i]);
    return info ? [{ at, asset: info.asset }] : [];
  });
  const left = await inGroups(
    rpc,
    assets.map(({ at, asset }) => ({ to: at, data: comet.encode('collateralBalanceOf', [owner, asset]) })),
    block,
  );
  return [
    ...lent,
    ...assets.flatMap(({ at, asset }, i): Found[] => {
      const value = comet.decode('collateralBalanceOf', left[i]) ?? 0n;
      const cash = { to: asset, data: encode('balanceOf', [at]) };
      const title = `${chain.comets[at]}, as cover`;
      return value
        ? [{ style: 'compound', part: lower(asset), token: at, asset, value, title, maker: 'Compound', cash }]
        : [];
    }),
  ];
}

/** What an address keeps in Aave's version 4. */
async function inSpokes(rpc: Rpc | Paired, chain: Chain, owner: Address, block: number): Promise<Found[]> {
  const reserves = await spokeReserves(rpc, chain, block);
  const answers = await inGroups(
    rpc,
    reserves.map((r) => ({ to: r.spoke, data: spoke.encode('getUserSuppliedAssets', [BigInt(r.part), owner]) })),
    block,
  );
  return reserves.flatMap((r, i): Found[] => {
    const value = spoke.decode('getUserSuppliedAssets', answers[i]) ?? 0n;
    const cash = { to: r.hub, data: hub.encode('getAssetLiquidity', [r.assetId]) };
    const { asset, part } = r;
    return value
      ? [{ style: 'spoke', part, token: r.spoke, asset, value, title: chain.spokes[r.spoke], maker: 'Aave', cash }]
      : [];
  });
}

/** The deposits that are only written down. The contracts are on the list, so all of them are recognised. */
export async function writtenDown(
  rpc: Rpc | Paired,
  chain: Chain,
  owner: Address,
  block: number,
): Promise<Unpriced<MarketPosition>[]> {
  const found = (await Promise.all([inComets(rpc, chain, owner, block), inSpokes(rpc, chain, owner, block)])).flat();
  const details = await inGroups(
    rpc,
    found.flatMap((f) => [{ to: f.asset, data: encode('decimals') }, { to: f.asset, data: encode('symbol') }, f.cash]),
    block,
  );
  return found.flatMap((f, i): Unpriced<MarketPosition>[] => {
    const decimals = decode('decimals', details[i * 3]);
    if (decimals === undefined || decimals > 36) return [];
    const symbol = tidy(decode('symbol', details[i * 3 + 1]), 16) || 'tokens';
    return [
      {
        ...f,
        kind: 'market',
        chain: chain.id,
        pool: f.token,
        balance: f.value,
        decimals,
        name: f.title,
        symbol,
        unit: { decimals, symbol },
        known: true,
        cash: decode('balanceOf', details[i * 3 + 2]), // one number, whichever contract was asked
      },
    ];
  });
}
