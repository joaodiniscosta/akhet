import {
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  keccak256,
  parseAbi,
  parseAbiParameters,
} from 'viem';
import { inGroups } from './discover.js';
import { probedCall } from './probe.js';

// Morpho's newer vaults let anyone pull cash back from the markets it was lent to, for a penalty of up to 2%:
// https://docs.morpho.org/developers/earn/tutorials/force-deallocate/
export const MORPHO = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
const WAD = 10n ** 18n;
const LEGS = 10; // more markets than this in one transaction would cost too much gas
export const second = parseAbi([
  'function adaptersLength() view returns (uint256)',
  'function adapters(uint256) view returns (address)',
  'function liquidityAdapter() view returns (address)',
  'function liquidityData() view returns (bytes)',
  'function forceDeallocatePenalty(address) view returns (uint256)',
  'function marketIdsLength() view returns (uint256)',
  'function marketIds(uint256) view returns (bytes32)',
  'function marketParamsListLength() view returns (uint256)',
  'function marketParamsList(uint256) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)',
  'function morphoVaultV1() view returns (address)',
  'function maxWithdraw(address) view returns (uint256)',
  'function idToMarketParams(bytes32) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)',
  'function position(bytes32, address) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32) view returns (uint128 supplyAssets, uint128 supplyShares, uint128 borrowAssets, uint128 borrowShares, uint128 lastUpdate, uint128 fee)',
  'function forceDeallocate(address adapter, bytes data, uint256 assets, address onBehalf) returns (uint256)',
  'function withdraw(uint256 assets, address receiver, address owner) returns (uint256)',
  'function multicall(bytes[] data)',
]);
const enc = (functionName, args = []) => encodeFunctionData({ abi: second, functionName, args });
const dec = (functionName, data) => {
  if (!data || data === '0x') return undefined;
  try {
    return decodeFunctionResult({ abi: second, functionName, data });
  } catch {
    return undefined;
  }
};
const PARAMS = parseAbiParameters('address, address, address, address, uint256');
const up = (a, b, c) => (a * b + c - 1n) / c;
const least = (a, b) => (a < b ? a : b);
const range = (n) => Array.from({ length: Math.min(Number(n ?? 0n), 60) }, (_, i) => BigInt(i));

/** Every market the vault's cash is lent to, with how much could be pulled back from it now. */
export async function routesOf(rpc, vault, block) {
  const ask = async (reads) => {
    const answers = await inGroups(
      rpc,
      reads.map(([to, f, args]) => ({ to, data: enc(f, args) })),
      block,
    );
    return answers.map((a, i) => dec(reads[i][1], a));
  };
  const [count, usual, usualData] = await ask([
    [vault, 'adaptersLength'],
    [vault, 'liquidityAdapter'],
    [vault, 'liquidityData'],
  ]);
  const adapters = (await ask(range(count).map((i) => [vault, 'adapters', [i]]))).filter(Boolean);
  const facts = await ask(
    adapters.flatMap((a) => [
      [vault, 'forceDeallocatePenalty', [a]],
      [a, 'marketIdsLength'],
      [a, 'marketParamsListLength'],
      [a, 'morphoVaultV1'],
    ]),
  );

  const routes = [];
  for (let k = 0; k < adapters.length; k++) {
    const adapter = adapters[k];
    const [penalty, ids, params, inner] = facts.slice(k * 4, k * 4 + 4);
    if (penalty === undefined) continue;
    if (inner) {
      const [cash] = await ask([[inner, 'maxWithdraw', [adapter]]]);
      if (cash) routes.push({ adapter, data: '0x', penalty, cash });
      continue;
    }
    const named = ids ? (await ask(range(ids).map((i) => [adapter, 'marketIds', [i]]))).filter(Boolean) : [];
    const markets = [
      ...(await ask(named.map((id) => [MORPHO, 'idToMarketParams', [id]]))),
      ...(params ? await ask(range(params).map((i) => [adapter, 'marketParamsList', [i]])) : []),
    ]
      .filter(Boolean)
      .map((p) => encodeAbiParameters(PARAMS, p));
    const state = await ask(
      markets.flatMap((data) => [
        [MORPHO, 'position', [keccak256(data), adapter]],
        [MORPHO, 'market', [keccak256(data)]],
      ]),
    );
    markets.forEach((data, i) => {
      const [position, market] = [state[i * 2], state[i * 2 + 1]];
      if (!position || !market || market[1] === 0n) return;
      const lent = (position[0] * (market[0] + 1n)) / (market[1] + 1000000n);
      const cash = least(lent, market[0] - market[2]) - 1n;
      if (cash > 0n) routes.push({ adapter, data, penalty, cash });
    });
  }
  // The usual route is already part of the standard withdrawal, for free.
  return routes.filter((r) => !(r.adapter === usual && r.data === usualData));
}

/** Which markets to pull from, cheapest and then largest first, to bring out `value` when `free` leaves by itself. */
export function plan(routes, value, free) {
  const order = [...routes]
    .sort((a, b) => (a.penalty < b.penalty ? -1 : a.penalty > b.penalty ? 1 : a.cash > b.cash ? -1 : 1))
    .slice(0, LEGS);
  const legs = [];
  let gap = value - free;
  let cost = 0n;
  const spare = value / 10000n + 1n; // interest accrues while the transaction waits
  for (const route of order) {
    if (gap <= 0n) break;
    const needed = up(gap, WAD, WAD + route.penalty);
    const amount = needed >= route.cash ? route.cash : least(needed + spare, route.cash);
    const fee = up(amount, route.penalty, WAD);
    legs.push({ ...route, amount, fee });
    cost += fee;
    gap -= amount + fee;
  }
  const covered = value - (gap > 0n ? gap : 0n);
  return { legs, cost, out: covered > cost ? covered - cost : 0n };
}

const callsFor = (legs, out, owner) => [
  ...legs.map((l) => enc('forceDeallocate', [l.adapter, l.data, l.amount, owner])),
  enc('withdraw', [out, owner, owner]),
];

/** Simulates the forced exit from the depositor's address and counts the money, as for the standard one. */
export async function secondExit(rpc, position, owner, block, free) {
  let routes = await routesOf(rpc, position.token, block);
  for (let round = 0; round < 2 && routes.length; round++) {
    const { legs, cost, out } = plan(routes, position.value, free);
    if (!legs.length || out <= free) return null;
    // Rounding and interest can leave the plan a hair short, so slightly smaller withdrawals are tried too.
    const outs = [
      out,
      ...[99999n, 99990n, 99900n, 99000n, 95000n, 90000n, 75000n, 50000n].map((n) => (out * n) / 100000n),
    ].filter((n) => n > free);
    const build = (amount) => {
      const calls = callsFor(legs, amount, owner);
      return {
        calls,
        probe: probedCall(position.token, enc('multicall', [calls]), position.asset, owner, position.state),
      };
    };
    const { replies, node } = await rpc.call(
      outs.map((n) => build(n).probe),
      block,
    );
    const k = replies.findIndex((r) => r.status === 'ok' && r.received > free);
    if (k >= 0) {
      const chosen = build(outs[k]);
      const again = await rpc.second([chosen.probe], block, node);
      if (again && !(again.replies[0].status === 'ok' && again.replies[0].received === replies[k].received))
        return null;
      return {
        receive: replies[k].received,
        cost,
        markets: legs.length,
        calls: chosen.calls,
        confirmed: again ? true : null,
        checked: replies.length + (again ? 1 : 0),
      };
    }
    // One broken market sinks the whole plan. Find the ones that work alone, and plan again with those.
    const alone = await rpc.call(
      legs.map((l) =>
        probedCall(
          position.token,
          enc('multicall', [[enc('forceDeallocate', [l.adapter, l.data, l.amount, owner])]]),
          position.asset,
          owner,
          position.state,
        ),
      ),
      block,
    );
    const broken = legs.filter((_, i) => alone.replies[i].status !== 'ok');
    if (!broken.length) return null;
    routes = routes.filter((r) => !broken.some((b) => b.adapter === r.adapter && b.data === r.data));
  }
  return null;
}
