import { keccak256, toBytes } from 'viem';
import { decode, encode } from './abi.ts';
import { PROBE } from './probe-code.ts';
import type { Address, Call, Hex, Reply, Rpc, State } from './types.ts';

const MARK = keccak256(toBytes('akhet.probe.v1'));
const OUTCOMES: Record<string, Reply['status']> = { 0: 'revert', 1: 'ok', 2: 'unknown' };

/** Turns the probe's report into a reply. Null means the node didn't run the probe, so its answer is worthless. */
export function readProbe(reply: Reply): Reply | null {
  if (reply.status === 'unknown') return reply;
  const report = reply.status === 'ok' ? decode('leave', reply.data) : undefined;
  if (!report || report[0] !== MARK) return null;
  const [, outcome, received, said] = report;
  const status = OUTCOMES[String(outcome)] ?? 'unknown';
  return status === 'unknown' ? { status, received, message: 'out of gas' } : { status, received, data: said };
}

/** The most gas that one transaction can have, on both networks: https://eips.ethereum.org/EIPS/eip-7825 */
export const GAS: Hex = '0x1000000';
/**
 * What a simulated exit says it pays for gas: 1,000 gwei, more than the network asks for. By default a simulation pays
 * nothing, and a trap that looks for that would pay only here.
 */
export const GAS_PRICE: Hex = '0xe8d4a51000';
/** Stands in for the person who signs for a smart contract wallet: an address that nobody uses. */
export const SIGNER: Address = '0x0000000000000000000000000000000051675167';

/**
 * Who would sign the transaction. A plain account signs for itself, also when it borrows a contract's code (EIP-7702).
 * A smart contract wallet can't, and some contracts refuse to pay anyone who didn't sign.
 */
export async function signerOf(rpc: Rpc, owner: Address, block: number): Promise<Address> {
  const code = await rpc.code(owner, block);
  return code === '0x' || code.toLowerCase().startsWith('0xef0100') ? owner : SIGNER;
}

/** Any call, run by the probe from the depositor's own address, so the money that arrives can be counted. */
export const probedCall = (
  to: Address,
  data: Hex,
  asset: Address,
  owner: Address,
  state?: State,
  signer: Address = owner,
): Call => ({
  from: signer,
  to: owner,
  data: encode('leave', [to, data, asset]),
  code: PROBE,
  state,
  gas: GAS,
  gasPrice: GAS_PRICE,
  read: readProbe,
});
