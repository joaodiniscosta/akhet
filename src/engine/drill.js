import { encode } from './abi.js';
import { probedCall } from './probe.js';
import { readRefusal } from './reasons.js';
import { secondExit } from './second.js';

const ALL = 2n ** 256n - 1n;
const PARTS = 16n;

/** The exact call the person would send, with the person as sender. Simulated, never signed or sent. */
export function exitCall(position, owner, amount) {
  if (position.kind === 'vault')
    return { from: owner, to: position.token, data: encode('redeem', [amount, owner, owner]) };
  return {
    from: owner,
    to: position.pool,
    data: encode('withdraw', [position.asset, amount === position.balance ? ALL : amount, owner]),
  };
}

/** The same exit, run by the probe from the depositor's own address, so the money that arrives can be counted. */
export function probed(position, owner, amount) {
  const { to, data } = exitCall(position, owner, amount);
  return probedCall(to, data, position.asset, owner);
}

/** Tries every full exit in a few large requests. A batch that fails is left out, and its deposits are asked one by one. */
export async function openings(rpc, positions, owner, block, size = 20) {
  const found = new Map();
  const groups = [];
  for (let i = 0; i < positions.length; i += size) groups.push(positions.slice(i, i + size));
  await Promise.all(
    groups.map(async (group) => {
      try {
        const { replies, node } = await rpc.call(
          group.map((p) => probed(p, owner, p.balance)),
          block,
        );
        group.forEach((p, i) => found.set(p, { reply: replies[i], node }));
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
export async function drill(rpc, position, owner, block, opening) {
  const total = position.balance;
  const attempt = (amount) => probed(position, owner, amount);
  const first =
    opening ?? (await rpc.call([attempt(total)], block).then(({ replies, node }) => ({ reply: replies[0], node })));
  const full = first.reply;
  const result = { block, checked: 1, out: 0n, share: 0, receive: 0n, confirmed: null };

  if (full.status === 'unknown') return { ...result, verdict: 'unknown', why: 'node' };

  let best = 0n;
  let bestReply = null;
  if (full.status === 'ok') {
    best = total;
    bestReply = full;
  } else {
    let low = 0n;
    let high = total;
    for (let round = 0; round < 4 && high - low > PARTS; round++) {
      const step = (high - low) / PARTS;
      const amounts = Array.from({ length: Number(PARTS) - 1 }, (_, i) => low + step * BigInt(i + 1));
      const { replies } = await rpc.call(amounts.map(attempt), block);
      result.checked += replies.length;
      if (replies.some((r) => r.status === 'unknown')) return { ...result, verdict: 'unknown', why: 'node' };
      const last = replies.findLastIndex((r) => r.status === 'ok');
      if (last >= 0) {
        best = amounts[last];
        bestReply = replies[last];
      }
      const from = last >= 0 ? amounts[last] : low;
      high = last + 1 < amounts.length ? amounts[last + 1] : high;
      low = from;
    }
  }

  const receive = bestReply ? bestReply.received : 0n;
  // A contract that accepts the call but pays nothing has not let anyone out.
  if (best > 0n && receive === 0n) return { ...result, verdict: 'unknown', why: 'answer' };

  const share = Number((best * 1000000n) / total) / 1000000;
  const verdict = best === total ? 'open' : share >= 0.0001 ? 'partial' : 'shut';

  const questions = [attempt(total), ...(verdict === 'partial' ? [attempt(best)] : [])];
  const again = await rpc.second(questions, block, first.node);
  let confirmed = null;
  if (again) {
    const [everything, some] = again.replies;
    confirmed =
      (everything.status === 'ok') === (verdict === 'open') &&
      everything.status !== 'unknown' &&
      (!some || some.status === 'ok') &&
      (verdict === 'shut' || (some ?? everything).received === receive);
    result.checked += questions.length;
  }
  if (confirmed === false) return { ...result, verdict: 'unknown', why: 'disagree', confirmed };

  const refusal = full.status === 'revert' ? readRefusal(full.data) : null;
  if (
    refusal &&
    position.kind === 'market' &&
    refusal.kind !== 'debt' &&
    refusal.kind !== 'paused' &&
    position.cash !== undefined &&
    position.cash < total
  )
    refusal.kind = 'cash';
  if (refusal && verdict === 'partial' && ['silent', 'other', 'shortfall'].includes(refusal.kind))
    refusal.kind = 'cash';

  const got = verdict === 'shut' ? 0n : receive;
  let forced = null;
  if (position.forced && verdict !== 'open' && !['paused', 'gate'].includes(refusal?.kind)) {
    // A second way out is worth showing only if it adds something. If it can't be checked, the first answer still stands.
    forced = await secondExit(rpc, position, owner, block, got).catch(() => null);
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
