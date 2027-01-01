import { concat, encodeAbiParameters, keccak256, numberToHex, parseAbi } from 'viem';
import { coder, decode, encode } from './abi.ts';
import { inGroups } from './discover.ts';
import { probed } from './drill.ts';
import type { Leaving } from './drill.ts';
import { spoke } from './ledgers.ts';
import type { Address, Call, Hex, Reply, Rpc, State, Style } from './types.ts';

// A depositor who doesn't exist. For one simulated call, a node is told that this address holds shares, so an exit
// of any size can be tried without looking at what real people own.
export const NOBODY: Address = '0x00000000000000000000000000000000a4e7a4e7';
export const SIZES = [10_000, 100_000, 1_000_000, 10_000_000];
const rates = coder(
  parseAbi([
    'function getReserveNormalizedIncome(address) view returns (uint256)',
    'struct Totals { uint64 supplyIndex; uint64 borrowIndex; uint64 trackingSupplyIndex; uint64 trackingBorrowIndex; uint104 supply; uint104 borrow; uint40 time; uint8 pauseFlags; }',
    'function totalsBasic() view returns (Totals)',
  ]),
);
const RAY = 10n ** 27n;
const COMET = 10n ** 15n; // the scale of Compound's interest index

/**
 * Where a contract keeps balances. A number is the place of a plain Solidity list. The names are libraries that have
 * places of their own, and `vyper` is another language, which mixes the two parts of a key the other way round.
 */
export type Slot = number | 'openzeppelin' | 'solady' | `vyper${number}`;
const NAMED: Slot[] = ['openzeppelin', 'solady', ...Array.from({ length: 30 }, (_, i) => `vyper${i}` as const)];
// keccak256(abi.encode(uint256(keccak256("openzeppelin.storage.ERC20")) - 1)) & ~0xff
const OPENZEPPELIN = '0x52c63247e1f47db19d5ce0460030c497f067ca4cebf71ba98eeadabe20bace00';
const two = (first: bigint, second: bigint) =>
  keccak256(encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [first, second]));

/** The place of the pretend depositor's balance. A spoke has one for each reserve, two words after the start. */
export function place(slot: Slot, part?: string): Hex {
  const who = BigInt(NOBODY);
  if (part !== undefined) {
    const inner = two(BigInt(part), BigInt(two(who, BigInt(slot))));
    return numberToHex(BigInt(inner) + 2n, { size: 32 });
  }
  if (slot === 'openzeppelin') return two(who, BigInt(OPENZEPPELIN));
  if (slot === 'solady') return keccak256(concat([NOBODY, '0x0000000000000000', '0x87a211a2']));
  if (typeof slot === 'string') return two(BigInt(slot.slice(5)), who);
  return two(who, BigInt(slot));
}
const holding = (token: Address, slot: Slot, amount: bigint, part?: string): State => ({
  [token]: { [place(slot, part)]: numberToHex(amount, { size: 32 }) },
});
const word = (reply: Reply) =>
  reply.status === 'ok' && reply.data.length >= 66 ? BigInt(reply.data.slice(0, 66)) : 0n;

/** Something to leave, with what it holds in dollars. */
export interface Target {
  at: Address;
  asset: Address;
  decimals: number;
  price: number;
  all: number;
  kind: 'vault' | 'market';
  style?: Style;
  /** The number of the reserve, in a spoke. */
  part?: string;
  pool?: Address;
  forced?: boolean;
  known?: boolean;
  cash?: bigint;
}

/** One exit to try: this many dollars out of this target. */
export interface Rung<T extends Target> {
  t: T;
  size: number;
  assets: bigint;
  /** The shares or receipts that it takes, and where to pretend that they are. */
  held: bigint;
  state: State;
  call: Call;
}

/** Finds where a contract keeps its balances, by pretending in each place until the contract agrees. */
export async function slotOf(
  rpc: Rpc,
  token: Address,
  block: number,
  first: Slot[] = [],
  part?: string,
): Promise<Slot | null> {
  const amount = 10n ** 9n;
  const data =
    part === undefined ? encode('balanceOf', [NOBODY]) : spoke.encode('getUserSuppliedShares', [BigInt(part), NOBODY]);
  const numbers: Slot[] = Array.from({ length: part === undefined ? 80 : 20 }, (_, i) => i);
  const rest = numbers.filter((i) => !first.includes(i));
  const groups = [first, rest.slice(0, 20)];
  if (part === undefined) groups.push(NAMED, rest.slice(20, 40), rest.slice(40, 60), rest.slice(60));
  for (const group of groups) {
    if (!group.length) continue;
    const { replies } = await rpc.call(
      group.map((slot) => ({ to: token, data, state: holding(token, slot, amount, part) })),
      block,
    );
    const k = replies.findIndex((r) => word(r) >= amount && word(r) < amount * 1000n);
    if (k >= 0) return group[k];
  }
  return null;
}

/** How many shares or receipts make up these amounts of the asset. Undefined where the contract doesn't say. */
export async function sharesFor(
  rpc: Rpc,
  wanted: { t: Pick<Target, 'at' | 'asset' | 'kind' | 'style' | 'part' | 'pool'>; assets: bigint }[],
  block: number,
): Promise<(bigint | undefined)[]> {
  const answers = await inGroups(
    rpc,
    wanted.flatMap(({ t, assets }) => {
      if (t.kind === 'vault') return [{ to: t.at, data: encode('convertToShares', [assets]) }];
      if (t.style === 'compound') return [{ to: t.at, data: rates.encode('totalsBasic') }];
      if (t.style === 'spoke')
        return [
          { to: t.at, data: spoke.encode('getReserveSuppliedShares', [BigInt(t.part ?? 0)]) },
          { to: t.at, data: spoke.encode('getReserveSuppliedAssets', [BigInt(t.part ?? 0)]) },
        ];
      return [{ to: t.pool ?? t.at, data: rates.encode('getReserveNormalizedIncome', [t.asset]) }];
    }),
    block,
  );
  let next = 0;
  return wanted.map(({ t, assets }) => {
    const answer = answers[next++];
    if (t.kind === 'vault') return decode('convertToShares', answer);
    if (t.style === 'compound') {
      const index = rates.decode('totalsBasic', answer)?.supplyIndex;
      return index ? (assets * COMET) / index : undefined;
    }
    if (t.style === 'spoke') {
      const shares = spoke.decode('getReserveSuppliedShares', answer);
      const all = spoke.decode('getReserveSuppliedAssets', answers[next++]);
      return shares !== undefined && all ? (assets * shares) / all : undefined;
    }
    const income = rates.decode('getReserveNormalizedIncome', answer);
    return income ? (assets * RAY) / income : undefined;
  });
}

/** A deposit that doesn't exist, as if the pretend depositor had it. */
export function pretending(
  t: Pick<Target, 'at' | 'asset' | 'kind' | 'style' | 'part' | 'pool' | 'forced' | 'known' | 'cash'>,
  slot: Slot,
  held: bigint,
  assets: bigint,
): Leaving {
  const state = holding(t.at, slot, held, t.part);
  const base = { token: t.at, asset: t.asset, value: assets, state, known: t.known };
  return t.kind === 'vault'
    ? { ...base, kind: 'vault', balance: held, forced: t.forced ?? false }
    : { ...base, kind: 'market', style: t.style, part: t.part, pool: t.pool ?? t.at, balance: assets, cash: t.cash };
}

/** For each target, the exits of each size to try. Sizes above what's deposited make no sense. */
export async function ladder<T extends Target>(
  rpc: Rpc,
  targets: T[],
  slots: Map<Address, Slot | null>,
  block: number,
): Promise<Rung<T>[]> {
  const rungs = targets.flatMap((t) =>
    SIZES.filter((size) => size <= t.all).map((size) => ({
      t,
      size,
      assets: (BigInt(Math.floor((size / t.price) * 1e6)) * 10n ** BigInt(t.decimals)) / 1000000n,
    })),
  );
  const shares = await sharesFor(rpc, rungs, block);
  return rungs.flatMap((rung, i) => {
    const slot = slots.get(rung.t.at);
    const held = shares[i];
    if (slot === null || slot === undefined || !held) return [];
    const exit = pretending(rung.t, slot, held, rung.assets);
    return [{ ...rung, held, state: exit.state ?? {}, call: probed(exit, NOBODY, exit.balance) }];
  });
}
