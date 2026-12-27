import { encodeAbiParameters, keccak256, numberToHex, parseAbi } from 'viem';
import { coder, encode } from './abi.ts';
import { inGroups } from './discover.ts';
import { probedCall } from './probe.ts';
import type { Address, Call, Reply, Rpc, State } from './types.ts';

// A depositor who doesn't exist. For one simulated call, a node is told that this address holds shares, so an exit
// of any size can be tried without looking at what real people own.
export const NOBODY: Address = '0x00000000000000000000000000000000a4e7a4e7';
export const SIZES = [10_000, 100_000, 1_000_000, 10_000_000];
const more = coder(
  parseAbi([
    'function convertToShares(uint256) view returns (uint256)',
    'function getReserveNormalizedIncome(address) view returns (uint256)',
  ]),
);
const RAY = 10n ** 27n;
const ALL = 2n ** 256n - 1n;

const place = (slot: number) =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [NOBODY, BigInt(slot)]));
const holding = (token: Address, slot: number, amount: bigint): State => ({
  [token]: { [place(slot)]: numberToHex(amount, { size: 32 }) },
});
const word = (reply: Reply) =>
  reply.status === 'ok' && reply.data.length >= 66 ? BigInt(reply.data.slice(0, 66)) : 0n;

/** A vault or a market to measure, with what it holds in dollars. */
export type Target = { at: Address; asset: Address; decimals: number; price: number; all: number } & (
  { kind: 'vault' } | { kind: 'market'; pool: Address }
);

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

/** Finds where a token keeps its balances, by pretending in each place until the token agrees. */
export async function slotOf(rpc: Rpc, token: Address, block: number, first: number[] = []): Promise<number | null> {
  const amount = 10n ** 9n;
  const rest = Array.from({ length: 80 }, (_, i) => i).filter((i) => !first.includes(i));
  for (const part of [first, ...[0, 20, 40, 60].map((i) => rest.slice(i, i + 20))]) {
    if (!part.length) continue;
    const { replies } = await rpc.call(
      part.map((slot) => ({ to: token, data: encode('balanceOf', [NOBODY]), state: holding(token, slot, amount) })),
      block,
    );
    const k = replies.findIndex((r) => word(r) >= amount && word(r) < amount * 1000n);
    if (k >= 0) return part[k];
  }
  return null;
}

/** For each vault or market, the exits of each size to try. Sizes above what's deposited make no sense. */
export async function ladder<T extends Target>(
  rpc: Rpc,
  targets: T[],
  slots: Map<Address, number | null>,
  block: number,
): Promise<Rung<T>[]> {
  const rungs = targets.flatMap((t) =>
    SIZES.filter((size) => size <= t.all).map((size) => ({
      t,
      size,
      assets: (BigInt(Math.floor((size / t.price) * 1e6)) * 10n ** BigInt(t.decimals)) / 1000000n,
    })),
  );
  const reads = rungs.map(({ t, assets }) =>
    t.kind === 'vault'
      ? { to: t.at, data: more.encode('convertToShares', [assets]) }
      : { to: t.pool, data: more.encode('getReserveNormalizedIncome', [t.asset]) },
  );
  const answers = await inGroups(rpc, reads, block);
  return rungs.flatMap((rung, i) => {
    const { t, assets } = rung;
    const n = more.decode(t.kind === 'vault' ? 'convertToShares' : 'getReserveNormalizedIncome', answers[i]);
    const slot = slots.get(t.at);
    if (slot === null || slot === undefined || !n) return [];
    const held = t.kind === 'vault' ? n : (assets * RAY) / n;
    const state = holding(t.at, slot, held);
    const exit =
      t.kind === 'vault' ? encode('redeem', [held, NOBODY, NOBODY]) : encode('withdraw', [t.asset, ALL, NOBODY]);
    return [
      { ...rung, held, state, call: probedCall(t.kind === 'vault' ? t.at : t.pool, exit, t.asset, NOBODY, state) },
    ];
  });
}
