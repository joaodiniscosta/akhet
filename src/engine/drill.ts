import { decode, encode } from './abi.ts';
import { comet, spoke } from './ledgers.ts';
import { GAS, GAS_PRICE, probedCall } from './probe.ts';
import { readRefusal } from './reasons.ts';
import { secondExit } from './second.ts';
import type {
  Address,
  Call,
  ForcedExit,
  MarketPosition,
  Position,
  Refusal,
  RefusalKind,
  Reply,
  Result,
  Rpc,
  VaultPosition,
} from './types.ts';

/** What it takes to leave: the price and the names don't matter. */
type Extra = Partial<Pick<Position, 'known' | 'state'>>;
export type Leaving =
  | (Pick<VaultPosition, 'kind' | 'token' | 'asset' | 'balance' | 'value' | 'forced'> & Extra)
  | (Pick<MarketPosition, 'kind' | 'style' | 'part' | 'token' | 'asset' | 'balance' | 'value' | 'pool' | 'cash'> &
      Extra);

/** Whether an exit burnt all its gas. Some tokens do that instead of saying no, when there's too little cash to pay. */
const burnt = (r: Reply) => r.status === 'unknown' && /gas/i.test(r.message ?? '');
const silentNode = (r: Reply) => r.status === 'unknown' && !burnt(r);

/** The answer to a full exit, and the node that gave it. */
export interface Opening {
  reply: Reply;
  node: string;
}

const ALL = 2n ** 256n - 1n;
const PARTS = 16n;
/** Refusals that say nothing. If part of the money can leave, the rest is short of cash. */
const VAGUE: RefusalKind[] = ['silent', 'other', 'shortfall'];

/** What to ask a market for. Interest grows with each block, so all of it is asked for as the largest number there is. */
function withdrawal(position: Extract<Leaving, { kind: 'market' }>, owner: Address, amount: bigint) {
  const { asset, style = 'aave', part } = position;
  const some = amount === position.balance ? ALL : amount;
  if (style === 'spoke') return spoke.encode('withdraw', [BigInt(part ?? 0), some, owner]);
  // Cover earns nothing, and Compound takes only its exact amount.
  if (style === 'compound') return comet.encode('withdraw', [asset, part === undefined ? some : amount]);
  return encode('withdraw', [asset, some, owner]);
}

/** The exact call the person would send, with the person as sender. Simulated, never signed or sent. */
export function exitCall(position: Leaving, owner: Address, amount: bigint): Call {
  const vault = position.kind === 'vault';
  return {
    from: owner,
    to: vault ? position.token : position.pool,
    data: vault ? encode('redeem', [amount, owner, owner]) : withdrawal(position, owner, amount),
    ...(position.state ? { state: position.state } : {}),
    gas: GAS,
    gasPrice: GAS_PRICE,
  };
}

/** The same exit, run by the probe from the depositor's own address, so the money that arrives can be counted. */
export function probed(position: Leaving, owner: Address, amount: bigint, signer = owner): Call {
  const { to, data } = exitCall(position, owner, amount);
  return probedCall(to, data, position.asset, owner, position.state, signer);
}

/** The most that the contract, or the cash it holds, seems to allow, from the smallest. Only what's worth trying. */
async function limitsOf(rpc: Rpc, position: Leaving, owner: Address, block: number): Promise<bigint[]> {
  const { balance, value } = position;
  const worth = (n: bigint) => n > 0n && n < balance;
  if (position.kind === 'market') return [position.cash ?? 0n].filter(worth);
  const { replies } = await rpc.call(
    [
      { to: position.token, data: encode('maxRedeem', [owner]), state: position.state },
      { to: position.asset, data: encode('balanceOf', [position.token]) },
    ],
    block,
  );
  const [most, cash] = (['maxRedeem', 'balanceOf'] as const).map((name, i) => {
    const reply = replies[i];
    return reply.status === 'ok' ? (decode(name, reply.data) ?? 0n) : 0n;
  });
  // Many vaults say zero whatever they hold, so the cash is tried too, counted in shares.
  return [...new Set([most, value > 0n ? (cash * balance) / value : 0n])]
    .filter(worth)
    .sort((a, b) => (a < b ? -1 : 1));
}

/** Tries every full exit in a few large requests. A batch that fails is left out, and its deposits are asked one by one. */
export async function openings<P extends Position>(
  rpc: Rpc,
  positions: P[],
  owner: Address,
  block: number,
  signer = owner,
  size = 20,
): Promise<Map<P, Opening>> {
  const found = new Map<P, Opening>();
  const groups: P[][] = [];
  for (let i = 0; i < positions.length; i += size) groups.push(positions.slice(i, i + size));
  await Promise.all(
    groups.map(async (group) => {
      try {
        const { replies, nodes } = await rpc.call(
          group.map((p) => probed(p, owner, p.balance, signer)),
          block,
        );
        group.forEach((p, i) => found.set(p, { reply: replies[i], node: nodes[i] }));
      } catch {
        /* one by one, then */
      }
    }),
  );
  return found;
}

/**
 * Simulates leaving with everything. If the contract refuses, looks for the most it would let go,
 * then asks a second node to confirm the answer at the same block.
 */
export async function drill(
  rpc: Rpc,
  position: Leaving,
  owner: Address,
  block: number,
  opening?: Opening,
  signer = owner,
): Promise<Result> {
  const total = position.balance;
  const attempt = (amount: bigint) => probed(position, owner, amount, signer);
  const ask = async (): Promise<Opening> => {
    const { replies, nodes } = await rpc.call([attempt(total)], block);
    return { reply: replies[0], node: nodes[0] };
  };
  const first = opening ?? (await ask());
  const full = first.reply;
  const result = { block, checked: 1, out: 0n, share: 0, receive: 0n, confirmed: null };

  if (silentNode(full)) return { ...result, verdict: 'unknown', why: 'node' };

  let best = 0n;
  let bestReply: Reply | null = null;
  let bestNode = first.node;
  if (full.status === 'ok') {
    best = total;
    bestReply = full;
  } else {
    let low = 0n;
    let high = total;
    /** Tries some amounts, from the smallest to the largest, and narrows the search to just above the largest that works. */
    const tryAll = async (amounts: bigint[]) => {
      const { replies, nodes } = await rpc.call(amounts.map(attempt), block);
      result.checked += replies.length;
      if (replies.some(silentNode)) return false;
      const last = replies.findLastIndex((r) => r.status === 'ok');
      if (last >= 0) {
        low = best = amounts[last];
        bestReply = replies[last];
        bestNode = nodes[last];
      }
      high = amounts[last + 1] ?? high;
      return true;
    };
    // What the contract says about itself is only a hint: it's tried like any other amount, and so is a little more.
    // It's tried from just under, because interest makes the same shares worth more by the time somebody sends them.
    const hints = (await limitsOf(rpc, position, owner, block)).flatMap((hint) => [
      hint > 20000n ? hint - hint / 20000n : hint,
      hint + hint / 20000n + 1n,
    ]);
    const amounts = [...new Set(hints)].filter((n) => n < total).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (amounts.length && !(await tryAll(amounts))) return { ...result, verdict: 'unknown', why: 'node' };
    // Four rounds find any amount worth showing. When it's a small part of the deposit, more make it exact.
    const close = () => high - low <= PARTS || (low > 0n && (high - low) * 5000n <= low);
    for (let round = 0; !close() && round < (low > 0n ? 8 : 4); round++) {
      const step = (high - low) / PARTS;
      const amounts = Array.from({ length: Number(PARTS) - 1 }, (_, i) => low + step * BigInt(i + 1));
      if (!(await tryAll(amounts))) return { ...result, verdict: 'unknown', why: 'node' };
    }
  }

  // Burning all the gas could also mean that the exit needs more of it, so alone it isn't a closed exit.
  if (best === 0n && burnt(full)) return { ...result, verdict: 'unknown', why: 'gas' };
  const receive = bestReply?.received ?? 0n;
  // A contract that accepts the call but pays nothing has not let anyone out.
  if (best > 0n && receive === 0n) return { ...result, verdict: 'unknown', why: 'answer' };

  const share = Number((best * 1000000n) / total) / 1000000;
  const verdict = best === total ? 'open' : share >= 0.0001 ? 'partial' : 'shut';

  // The probe is code at the depositor's address, and a contract can tell. A plain account has none, so what it would
  // hear is asked too, without counting: a trap pays only the probe, and some exits are only for plain accounts.
  // A smart contract wallet has its own code, and a trap can tell that from the probe's. It can't sign for itself, so
  // there only a refusal counts: being paid could be thanks to this simulation making it the signer.
  const plain = signer === owner;
  if (plain ? verdict !== 'open' || !position.known : verdict !== 'shut' && !position.known) {
    const { replies } = await rpc.call(
      [total, ...(verdict === 'partial' ? [best] : [])].map((n) => exitCall(position, owner, n)),
      block,
    );
    result.checked += replies.length;
    if (replies.some(silentNode)) return { ...result, verdict: 'unknown', why: 'node' };
    const differs = (r: Reply, i: number) => {
      const paid = verdict === 'open' || i === 1;
      return paid ? r.status !== 'ok' : plain && r.status === 'ok';
    };
    if (replies.some(differs)) return { ...result, verdict: 'unknown', why: 'code' };
  }

  const questions = [attempt(total), ...(verdict === 'partial' ? [attempt(best)] : [])];
  const again = await rpc.second(questions, block, [first.node, bestNode]);
  let confirmed: boolean | null = null;
  // A node that couldn't answer hasn't disagreed: it's as if nobody had been asked.
  if (again && !again.replies.some(silentNode)) {
    const [everything, some] = again.replies;
    confirmed =
      (everything.status === 'ok') === (verdict === 'open') &&
      (!some || some.status === 'ok') &&
      (verdict === 'shut' || (some ?? everything).received === receive);
    result.checked += questions.length;
  }
  if (confirmed === false) return { ...result, verdict: 'unknown', why: 'disagree', confirmed };

  const refusal: Refusal | null = burnt(full)
    ? { kind: 'shortfall', said: '' }
    : full.status === 'revert'
      ? readRefusal(full.data)
      : null;
  if (
    refusal &&
    position.kind === 'market' &&
    refusal.kind !== 'debt' &&
    refusal.kind !== 'paused' &&
    position.cash !== undefined &&
    position.cash < total
  )
    refusal.kind = 'cash';
  if (refusal && verdict === 'partial' && VAGUE.includes(refusal.kind) && !burnt(full)) refusal.kind = 'cash';

  const got = verdict === 'shut' ? 0n : receive;
  let forced: ForcedExit | null = null;
  const closed = refusal?.kind === 'paused' || refusal?.kind === 'gate'; // no way out goes round these
  if (position.kind === 'vault' && position.forced && verdict !== 'open' && !closed) {
    // A second way out is worth showing only if it adds something. If it can't be checked, the first answer still stands.
    forced = await secondExit(rpc, position, owner, block, got, signer).catch(() => null);
    if (forced && forced.receive - got < position.value / 1000n) forced = null;
    result.checked += forced?.checked ?? 0;
  }
  return {
    ...result,
    verdict,
    share: verdict === 'shut' ? 0 : share,
    out: best,
    receive: got,
    confirmed,
    refusal,
    forced,
  };
}
