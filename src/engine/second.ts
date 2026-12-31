import { encodeAbiParameters, keccak256, parseAbi, parseAbiParameters } from 'viem';
import type { ContractFunctionName } from 'viem';
import { coder } from './abi.ts';
import type { Args, Returned } from './abi.ts';
import { inGroups } from './discover.ts';
import { probedCall } from './probe.ts';
import type { Address, ForcedExit, Hex, Position, Rpc, State } from './types.ts';

// Morpho's newer vaults let anyone pull cash back from the markets it was lent to, for a penalty of up to 2%:
// https://docs.morpho.org/developers/earn/tutorials/force-deallocate/
export const MORPHO: Address = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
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
const { encode: enc, decode: dec } = coder(second);
const PARAMS = parseAbiParameters('address, address, address, address, uint256');
/** a × b ÷ c, rounded up. */
const up = (a: bigint, b: bigint, c: bigint) => (a * b + c - 1n) / c;
const least = (a: bigint, b: bigint) => (a < b ? a : b);
/** 0, 1, 2… up to n, and never more than 60: the number comes from a stranger's contract. */
const range = (n: bigint | undefined) => Array.from({ length: Math.min(Number(n ?? 0n), 60) }, (_, i) => BigInt(i));

type Name = ContractFunctionName<typeof second>;
/** A question for a contract, and the list of answers that a list of questions gets, each with its own type. */
type Question = { [N in Name]: readonly [to: Address, ask: N, args?: Args<typeof second, N>] }[Name];
type AnswersTo<Q extends readonly Question[]> = { [I in keyof Q]: Returned<typeof second, Q[I][1]> | undefined };

/** A market that the vault lends to, through one of its adapters. */
export interface Route {
  adapter: Address;
  /** What the adapter needs to know to find the market. */
  data: Hex;
  /** The part that is lost by pulling cash back, with 18 decimals. */
  penalty: bigint;
  /** How much could be pulled back now. */
  cash: bigint;
}

export interface Leg extends Route {
  amount: bigint;
  fee: bigint;
}

const isThere = <T>(value: T | undefined): value is T => value !== undefined;

/** Every market the vault's cash is lent to, with how much could be pulled back from it now. */
export async function routesOf(rpc: Rpc, vault: Address, block: number): Promise<Route[]> {
  const ask = async <const Q extends readonly Question[]>(questions: Q): Promise<AnswersTo<Q>> => {
    const answers = await inGroups(
      rpc,
      questions.map(([to, name, args]) => ({ to, data: enc(name, args) })),
      block,
    );
    return answers.map((answer, i) => dec(questions[i][1], answer)) as unknown as AnswersTo<Q>;
  };
  const [count, usual, usualData] = await ask([
    [vault, 'adaptersLength'],
    [vault, 'liquidityAdapter'],
    [vault, 'liquidityData'],
  ]);
  const adapters = (await ask(range(count).map((i) => [vault, 'adapters', [i]] as const))).filter(isThere);
  const facts = await ask(
    adapters.flatMap(
      (a) =>
        [
          [vault, 'forceDeallocatePenalty', [a]],
          [a, 'marketIdsLength'],
          [a, 'marketParamsListLength'],
          [a, 'morphoVaultV1'],
        ] as const,
    ),
  );

  const routes: Route[] = [];
  for (let k = 0; k < adapters.length; k++) {
    const adapter = adapters[k];
    const [penalty, ids, params, inner] = facts.slice(k * 4, k * 4 + 4) as [bigint?, bigint?, bigint?, Address?];
    if (penalty === undefined) continue;
    if (inner) {
      const [cash] = await ask([[inner, 'maxWithdraw', [adapter]]]);
      if (cash) routes.push({ adapter, data: '0x', penalty, cash });
      continue;
    }
    const named = (await ask(range(ids).map((i) => [adapter, 'marketIds', [i]] as const))).filter(isThere);
    const markets = [
      ...(await ask(named.map((id) => [MORPHO, 'idToMarketParams', [id]] as const))),
      ...(await ask(range(params).map((i) => [adapter, 'marketParamsList', [i]] as const))),
    ]
      .filter(isThere)
      .map((p) => encodeAbiParameters(PARAMS, p));
    const state = await ask(
      markets.flatMap(
        (data) =>
          [
            [MORPHO, 'position', [keccak256(data), adapter]],
            [MORPHO, 'market', [keccak256(data)]],
          ] as const,
      ),
    );
    markets.forEach((data, i) => {
      const position = state[i * 2] as Returned<typeof second, 'position'> | undefined;
      const market = state[i * 2 + 1] as Returned<typeof second, 'market'> | undefined;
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
export function plan(routes: Route[], value: bigint, free: bigint): { legs: Leg[]; cost: bigint; out: bigint } {
  const order = [...routes]
    .sort((a, b) => (a.penalty < b.penalty ? -1 : a.penalty > b.penalty ? 1 : a.cash > b.cash ? -1 : 1))
    .slice(0, LEGS);
  const legs: Leg[] = [];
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

const callsFor = (legs: Leg[], out: bigint, owner: Address) => [
  ...legs.map((l) => enc('forceDeallocate', [l.adapter, l.data, l.amount, owner])),
  enc('withdraw', [out, owner, owner]),
];

/** Simulates the forced exit from the depositor's address and counts the money, as for the standard one. */
export async function secondExit(
  rpc: Rpc,
  position: Pick<Position, 'token' | 'asset' | 'value'> & { state?: State },
  owner: Address,
  block: number,
  free: bigint,
  signer = owner,
): Promise<ForcedExit | null> {
  let routes = await routesOf(rpc, position.token, block);
  for (let round = 0; round < 2 && routes.length; round++) {
    const { legs, cost, out } = plan(routes, position.value, free);
    if (!legs.length || out <= free) return null;
    // Rounding and interest can leave the plan a hair short, so slightly smaller withdrawals are tried too.
    const outs = [
      out,
      ...[99999n, 99990n, 99900n, 99000n, 95000n, 90000n, 75000n, 50000n].map((n) => (out * n) / 100000n),
    ].filter((n) => n > free);
    const build = (amount: bigint) => {
      const calls = callsFor(legs, amount, owner);
      return {
        calls,
        probe: probedCall(position.token, enc('multicall', [calls]), position.asset, owner, position.state, signer),
      };
    };
    const { replies, nodes } = await rpc.call(
      outs.map((n) => build(n).probe),
      block,
    );
    const arrives = (k: number) => (replies[k].status === 'ok' ? (replies[k].received ?? 0n) : 0n);
    const k = replies.findIndex((_, i) => arrives(i) > free);
    if (k >= 0) {
      const receive = arrives(k);
      const chosen = build(outs[k]);
      const again = await rpc.second([chosen.probe], block, [nodes[k]]);
      const said = again?.replies[0];
      const checked = Boolean(said && said.status !== 'unknown');
      if (checked && !(said?.status === 'ok' && said.received === receive)) return null;
      return {
        receive,
        cost,
        markets: legs.length,
        calls: chosen.calls,
        confirmed: checked ? true : null,
        checked: replies.length + (checked ? 1 : 0),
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
          signer,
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
