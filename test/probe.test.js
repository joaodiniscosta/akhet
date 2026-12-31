import { readFileSync } from 'node:fs';
import { createVM } from '@ethereumjs/vm';
import { createAccount, createAddressFromString, hexToBytes, bytesToHex } from '@ethereumjs/util';
import { decodeErrorResult, encodeFunctionData, parseAbi } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, probe } from '../contracts/compile.mjs';
import { decode, encode } from '../src/engine/abi.ts';
import { readProbe } from '../src/engine/probe.ts';
import { PROBE } from '../src/engine/probe-code.ts';
import { OWNER, at } from './fake.js';

const COIN = at(0xc01);
const actors = parseAbi([
  'function mint(address,uint256)',
  'function set(address)',
  'function redeem(uint256,address,address) returns (uint256)',
]);
let code;
let vm;
const address = (a) => createAddressFromString(a);

async function put(where, bytecode) {
  await vm.stateManager.putAccount(address(where), createAccount({ balance: 10n ** 20n }));
  await vm.stateManager.putCode(address(where), hexToBytes(bytecode));
}
const call = (to, data, gasLimit = 30_000_000n) =>
  vm.evm.runCall({ to: address(to), caller: address(OWNER), origin: address(OWNER), data: hexToBytes(data), gasLimit });
/** Puts the probe at the depositor's address, as the node does, and tries to leave. */
async function leave(target, amount) {
  await put(OWNER, PROBE);
  const exit = encodeFunctionData({ abi: actors, functionName: 'redeem', args: [amount, OWNER, OWNER] });
  const { execResult } = await call(OWNER, encode('leave', [target, exit, COIN]));
  return readProbe({ status: 'ok', data: bytesToHex(execResult.returnValue) });
}

describe('the probe, on a real EVM', () => {
  beforeAll(async () => {
    code = compile({ 'Actors.sol': readFileSync(new URL('./Actors.sol', import.meta.url), 'utf8') });
    vm = await createVM();
    await put(COIN, code.Coin);
  });
  const VAULT = at(0xa1);

  it('is built from the source in this repository', () => expect(probe()).toBe(PROBE));
  it('counts the coins that arrive, as the depositor and not as a contract', async () => {
    await put(VAULT, code.Vault);
    await call(VAULT, encodeFunctionData({ abi: actors, functionName: 'set', args: [COIN] }));
    await call(COIN, encodeFunctionData({ abi: actors, functionName: 'mint', args: [VAULT, 900n] }));
    await call(COIN, encodeFunctionData({ abi: actors, functionName: 'mint', args: [OWNER, 50n] }));
    expect(await leave(VAULT, 600n)).toMatchObject({ status: 'ok', received: 600n });
  });
  it('passes on the reason for a refusal', async () => {
    const reply = await leave(VAULT, 5000n);
    expect(reply.status).toBe('revert');
    expect(decodeErrorResult({ abi: parseAbi(['error Error(string)']), data: reply.data }).args[0]).toBe(
      'insufficient liquidity',
    );
  });
  it('catches a contract that says it paid and paid nothing', async () => {
    await put(at(0xa2), code.Liar);
    expect(await leave(at(0xa2), 1n)).toMatchObject({ status: 'ok', received: 0n });
  });
  it('tells running out of gas from a refusal', async () => {
    await put(at(0xa3), code.Hog);
    expect((await leave(at(0xa3), 1n)).status).toBe('unknown');
  });
  it.each([0n, 1n, 2n, 4n, 8n, 15n])('tells it too when the gas runs out %i calls further down', async (depth) => {
    await put(at(0xa5), code.Deep);
    expect((await leave(at(0xa5), depth)).status).toBe('unknown');
  });
  it('is not worn down by a huge refusal', async () => {
    await put(at(0xa4), code.Shouter);
    const reply = await leave(at(0xa4), 1n);
    expect(reply.status).toBe('revert');
    expect(reply.data.length).toBe(2 + 260 * 2);
  });
  it('leaves a mark, so a node that ignored it is caught', () => {
    expect(readProbe({ status: 'ok', data: '0x' })).toBeNull();
    expect(readProbe({ status: 'revert', data: '0x' })).toBeNull();
    expect(decode('leave', '0x')).toBeUndefined();
  });
});
