// A tiny chain in memory: enough of the EVM's behaviour to test the drill without a network.
import {
  keccak256,
  toBytes,
  encodeAbiParameters,
  parseAbiParameters,
  encodeErrorResult,
  encodeFunctionResult,
  parseAbi,
  toFunctionSelector,
  decodeFunctionData,
} from 'viem';
import { abi } from '../src/engine/abi.ts';
import { MULTICALL } from '../src/engine/chains.ts';
import { NOBODY, place } from '../src/engine/pretend.ts';
import { MORPHO, second } from '../src/engine/second.ts';

const MARK = keccak256(toBytes('akhet.probe.v1'));
export const OWNER = '0x1111111111111111111111111111111111111111';
export const at = (n) => `0x${n.toString(16).padStart(40, '0')}`;
const err = parseAbi(['error Error(string)']);
export const revert = (reason) => {
  const e = new Error('execution reverted');
  e.data =
    reason === undefined
      ? '0x'
      : reason.endsWith(')')
        ? toFunctionSelector(reason)
        : encodeErrorResult({ abi: err, args: [reason] });
  throw e;
};
export const burnGas = () => {
  const e = new Error('out of gas');
  e.gas = true;
  throw e;
};

export function token({ symbol = 'USDC', decimals = 6, balances = {}, ...more } = {}) {
  return {
    symbol: () => symbol,
    name: () => symbol,
    decimals: () => decimals,
    balanceOf: (a) => balances[a.toLowerCase()] ?? 0n,
    ...more,
  };
}

/** Balances are in the first place, and the pretend depositor's are only there for the call that pretends them. */
export function chain(contracts, { index = [], block = 1000, prices = {}, code = '0x' } = {}) {
  let pretended = {};
  const run = ({ to, data, from, origin = from, probed = false, gasPrice }) => {
    const c = contracts[to.toLowerCase()];
    const special = c?.raw?.(data, from);
    if (special !== undefined) return special;
    const { functionName, args = [] } = decodeFunctionData({ abi, data });
    if (to.toLowerCase() === MULTICALL.toLowerCase()) {
      const results = args[0].map((q) => {
        try {
          return { success: true, returnData: run({ to: q.target, data: q.callData }) };
        } catch (e) {
          if (e.gas) throw e;
          return { success: false, returnData: '0x' };
        }
      });
      return encodeFunctionResult({ abi, functionName, result: results });
    }
    if (!c) return '0x';
    const held = pretended[to.toLowerCase()]?.stateDiff?.[place(0)];
    if (held && functionName === 'balanceOf' && args[0].toLowerCase() === NOBODY) return held;
    if (!c[functionName]) revert();
    const result = c[functionName](...args, from, { origin, gasPrice, plain: !probed && code === '0x', probed });
    return typeof result === 'string' && result.startsWith('raw:')
      ? result.slice(4)
      : encodeFunctionResult({ abi, functionName, result });
  };
  // Stands in for Probe.sol, which test/probe.test.js runs on a real EVM. `pays` lets a contract lie about what it paid.
  const probe = ({ to: owner, data, from: origin, gasPrice }) => {
    const {
      args: [target, exit],
    } = decodeFunctionData({ abi, data });
    const report = (outcome, received = 0n, said = '0x') =>
      encodeFunctionResult({ abi, functionName: 'leave', result: [MARK, outcome, received, said] });
    try {
      const answer = run({ to: target, data: exit, from: owner, origin, gasPrice, probed: true });
      return report(1n, contracts[target.toLowerCase()].pays?.() ?? (answer === '0x' ? 0n : BigInt(answer)));
    } catch (e) {
      if (e.gas) return report(2n);
      if (e.data === undefined) throw e;
      return report(0n, 0n, e.data);
    }
  };
  const calls = [];
  const fetch = async (url, init) => {
    if (url.includes('llama.fi'))
      return new Response(
        JSON.stringify({
          coins: Object.fromEntries(
            Object.entries(prices).map(([a, price]) => [`ethereum:${a}`, { price, confidence: 0.99 }]),
          ),
        }),
      );
    if (url.includes('/api/v2/'))
      return new Response(
        JSON.stringify({
          items: index.map((a) => ({ token: { address_hash: a, reputation: 'ok' } })),
          next_page_params: null,
        }),
      );
    const body = JSON.parse(init.body);
    const answer = (r) => {
      calls.push({ url, ...r });
      if (r.method === 'eth_blockNumber') return { id: r.id, result: `0x${(block + 2).toString(16)}` };
      if (r.method === 'eth_getCode') return { id: r.id, result: r.params[0].toLowerCase() === OWNER ? code : '0x' };
      pretended = r.params[2] ?? {};
      try {
        return {
          id: r.id,
          result: Object.values(r.params[2] ?? {}).some((o) => o.code) ? probe(r.params[0]) : run(r.params[0]),
        };
      } catch (e) {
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

/**
 * A small Morpho Vault V2: idle cash, and one adapter that lent the rest to a few markets, each with its own free cash.
 * Every simulated call starts again from the same state, as on a real node.
 */
export function vaultV2({ asset, held, idle, penalty = 0n, markets, broken = [], more = {} }) {
  const ADAPTER = at(0xada);
  const params = markets.map((_, i) => [asset, at(0xc0 + i), at(0xd0), at(0xe0), BigInt(i)]);
  const ids = params.map((p) =>
    keccak256(encodeAbiParameters(parseAbiParameters('address, address, address, address, uint256'), p)),
  );
  const give = (functionName, result) => encodeFunctionResult({ abi: second, functionName, result });
  const answer = (table) => (data, from) => {
    let call;
    try {
      call = decodeFunctionData({ abi: second, data });
    } catch {
      return undefined;
    }
    const f = table[call.functionName];
    if (!f) return undefined;
    const result = f(...(call.args ?? []), from);
    return call.functionName === 'multicall' ? result : give(call.functionName, result);
  };
  const VAULT = {
    ...token({ symbol: 'v', decimals: 6, balances: { [OWNER]: held } }),
    name: () => 'Forced vault',
    asset: () => asset,
    convertToAssets: (s) => s,
    redeem: (s) => {
      if (s > idle) revert('NotEnoughLiquidity()');
      return s;
    },
    ...more,
    raw: answer({
      adaptersLength: () => 1n,
      adapters: () => ADAPTER,
      liquidityAdapter: () => at(0),
      liquidityData: () => '0x',
      forceDeallocatePenalty: () => penalty,
      multicall: (calls) => {
        let cash = idle;
        let shares = held;
        let paid = 0n;
        const left = markets.map((m) => m.cash);
        for (const data of calls) {
          const { functionName, args } = decodeFunctionData({ abi: second, data });
          if (functionName === 'forceDeallocate') {
            const i = ids.indexOf(keccak256(args[1]));
            if (args[0].toLowerCase() !== ADAPTER || i < 0 || broken.includes(i) || args[2] > left[i]) revert('');
            left[i] -= args[2];
            cash += args[2];
            shares -= (args[2] * penalty + 10n ** 18n - 1n) / 10n ** 18n;
          } else {
            if (args[0] > cash || args[0] > shares) revert('NotEnoughLiquidity()');
            cash -= args[0];
            shares -= args[0];
            paid += args[0];
          }
          if (shares < 0n) revert('');
        }
        return `0x${paid.toString(16).padStart(64, '0')}`;
      },
    }),
  };
  return {
    [ADAPTER]: { raw: answer({ marketIdsLength: () => BigInt(ids.length), marketIds: (i) => ids[Number(i)] }) },
    [MORPHO.toLowerCase()]: {
      raw: answer({
        idToMarketParams: (id) => params[ids.indexOf(id)],
        position: () => [10n ** 24n, 0n, 0n], // the vault lent far more than what's free
        market: (id) => {
          const m = markets[ids.indexOf(id)];
          return [m.cash + 10n ** 15n + 1n, 10n ** 21n, 10n ** 15n, 1n, 1n, 0n];
        },
      }),
    },
    vault: VAULT,
  };
}
