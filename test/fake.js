// A tiny chain in memory: enough of the EVM's behaviour to test the drill without a network.
import { keccak256, toBytes, encodeAbiParameters, encodeErrorResult, encodeFunctionResult, parseAbi, toFunctionSelector, decodeFunctionData } from 'viem';
import { abi } from '../src/engine/abi.js';
import { MULTICALL } from '../src/engine/chains.js';

const MARK = keccak256(toBytes('akhet.probe.v1'));
export const OWNER = '0x1111111111111111111111111111111111111111';
export const at = (n) => `0x${n.toString(16).padStart(40, '0')}`;
const err = parseAbi(['error Error(string)']);
export const revert = (reason) => { const e = new Error('execution reverted'); e.data = reason === undefined ? '0x' : reason.endsWith(')') ? toFunctionSelector(reason) : encodeErrorResult({ abi: err, args: [reason] }); throw e; };
export const burnGas = () => { const e = new Error('out of gas'); e.gas = true; throw e; };

export function token({ symbol = 'USDC', decimals = 6, balances = {}, ...more } = {}) {
  return { symbol: () => symbol, name: () => symbol, decimals: () => decimals, balanceOf: (a) => balances[a.toLowerCase()] ?? 0n, ...more };
}

export function chain(contracts, { index = [], block = 1000, prices = {} } = {}) {
  const run = ({ to, data, from }) => {
    const c = contracts[to.toLowerCase()];
    const { functionName, args = [] } = decodeFunctionData({ abi, data });
    if (to.toLowerCase() === MULTICALL.toLowerCase()) {
      const results = args[0].map((q) => {
        try { return { success: true, returnData: run({ to: q.target, data: q.callData }) }; } catch (e) { if (e.gas) throw e; return { success: false, returnData: '0x' }; }
      });
      return encodeFunctionResult({ abi, functionName, result: results });
    }
    if (!c) return '0x';
    if (!c[functionName]) revert();
    const result = c[functionName](...args, from);
    return typeof result === 'string' && result.startsWith('raw:') ? result.slice(4) : encodeFunctionResult({ abi, functionName, result });
  };
  // Stands in for Probe.sol, which test/probe.test.js runs on a real EVM. `pays` lets a contract lie about what it paid.
  const probe = ({ to: owner, data }) => {
    const { args: [target, exit] } = decodeFunctionData({ abi, data });
    const report = (outcome, received = 0n, said = '0x') => encodeFunctionResult({ abi, functionName: 'leave', result: [MARK, outcome, received, said] });
    try {
      const answer = run({ to: target, data: exit, from: owner });
      return report(1n, contracts[target.toLowerCase()].pays?.() ?? (answer === '0x' ? 0n : BigInt(answer)));
    } catch (e) { if (e.gas) return report(2n); if (e.data === undefined) throw e; return report(0n, 0n, e.data); }
  };
  const calls = [];
  const fetch = async (url, init) => {
    if (url.includes('llama.fi')) return new Response(JSON.stringify({ coins: Object.fromEntries(Object.entries(prices).map(([a, price]) => [`ethereum:${a}`, { price, confidence: 0.99 }])) }));
    if (url.includes('/api/v2/')) return new Response(JSON.stringify({ items: index.map((a) => ({ token: { address_hash: a, reputation: 'ok' } })), next_page_params: null }));
    const body = JSON.parse(init.body);
    const answer = (r) => {
      calls.push({ url, ...r });
      if (r.method === 'eth_blockNumber') return { id: r.id, result: `0x${(block + 2).toString(16)}` };
      try { return { id: r.id, result: r.params[2] ? probe(r.params[0]) : run(r.params[0]) }; } catch (e) {
        if (e.gas) return { id: r.id, error: { code: -32000, message: 'out of gas' } };
        if (e.data === undefined) throw e;
        return { id: r.id, error: { code: 3, message: 'execution reverted', data: e.data } };
      }
    };
    return new Response(JSON.stringify(Array.isArray(body) ? body.map(answer) : answer(body)));
  };
  return { fetch, calls };
}

export const str = (s) => `raw:${encodeAbiParameters([{ type: 'string' }], [s])}`;
