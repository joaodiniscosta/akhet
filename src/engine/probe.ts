import { keccak256, toBytes } from 'viem';
import { decode, encode } from './abi.ts';
import { PROBE } from './probe-code.ts';
import type { Address, Call, Hex, Reply, State } from './types.ts';

const MARK = keccak256(toBytes('akhet.probe.v1'));
const OUTCOMES: Record<string, Reply['status']> = { 0: 'revert', 1: 'ok', 2: 'unknown' };

/** Turns the probe's report into a reply. Null means the node didn't run the probe, so its answer is worthless. */
export function readProbe(reply: Reply): Reply | null {
  if (reply.status === 'unknown') return reply;
  const report = reply.status === 'ok' ? decode('leave', reply.data) : undefined;
  if (!report || report[0] !== MARK) return null;
  const [, outcome, received, said] = report;
  return { status: OUTCOMES[String(outcome)] ?? 'unknown', received, data: said };
}

/** Any call, run by the probe from the depositor's own address, so the money that arrives can be counted. */
export const probedCall = (to: Address, data: Hex, asset: Address, owner: Address, state?: State): Call => ({
  from: owner,
  to: owner,
  data: encode('leave', [to, data, asset]),
  code: PROBE,
  state,
  read: readProbe,
});
