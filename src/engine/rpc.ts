// A small JSON-RPC client that keeps two things apart: "the contract said no" and "the node failed".
// Mixing them up would show a closed exit every time a server has a bad day.

import { lower } from './abi.ts';
import type { Address, Answers, Call, Hex, Node, Options, Reply, Rpc } from './types.ts';

const HEX = /^0x[0-9a-f]*$/i;
const isHex = (value: unknown): value is Hex => typeof value === 'string' && HEX.test(value);

/** What nodes really send. The order of the words and the place of the data change from one to another. */
interface NodeReply {
  id?: number;
  result?: unknown;
  error?: { code?: number; message?: string; data?: string | { data?: string } };
}

/** Turns a node's reply to one eth_call into ok, revert, unknown, or null when the node is at fault. */
export function readReply(reply: unknown): Reply | null {
  if (!reply || typeof reply !== 'object') return null;
  const { result, error } = reply as NodeReply;
  if (isHex(result)) return { status: 'ok', data: result };
  if (!error) return null;
  const message = String(error.message ?? '');
  if (/out of gas|gas required exceeds|gas limit|timed? ?out/i.test(message)) return { status: 'unknown', message };
  const raw = typeof error.data === 'string' ? error.data : error.data?.data;
  const data = isHex(raw) ? raw : undefined;
  if (error.code === 3 || /revert/i.test(message) || (data && data.length >= 10))
    return { status: 'revert', data: data ?? '0x', message };
  return null;
}

/** A client for reading what an address holds, where one node's word isn't enough. */
export interface Paired extends Rpc {
  /** The same questions, for nodes that haven't answered yet. */
  other: Pick<Rpc, 'call'>;
  /** How many answers two nodes disagreed on. Nobody's answer is used for those. */
  disputed: number;
  /** Whether some answers have only one node behind them. */
  alone: boolean;
}
export function paired(rpc: Rpc): Paired {
  const used = new Set<string>();
  return {
    ...rpc,
    disputed: 0,
    alone: false,
    async call(calls, block) {
      const answers = await rpc.call(calls, block);
      // A node that couldn't answer is still free to give a second opinion on the rest.
      answers.nodes.forEach((n, i) => answers.replies[i].status !== 'unknown' && used.add(n));
      return answers;
    },
    other: {
      async call(calls, block) {
        const answers = await rpc.second(calls, block, [...used]);
        if (!answers) throw new Error('No other node answered');
        return answers;
      },
    },
  };
}

/** What the node should pretend for this one call: code at the caller's address, or values in a contract's storage. */
function overrides({ from, to, code, gasPrice, state = {} }: Call) {
  const out: Record<Address, { code?: Hex; balance?: Hex; stateDiff?: Record<Hex, Hex> }> = {};
  for (const [address, stateDiff] of Object.entries(state)) out[address as Address] = { stateDiff };
  if (code) out[to] = { ...out[to], code };
  if (from && gasPrice) out[from] = { ...out[from], balance: '0xd3c21bcecceda1000000' };
  return out;
}

export function createRpc(
  nodes: Node[],
  {
    fetch: fetcher = (...a) => fetch(...a),
    timeout = 15000,
    pause = 350,
    tries = 3,
    lanes = 4,
    loose = false,
  }: Options = {},
): Rpc {
  async function post(
    node: Node,
    requests: { method: string; params: unknown[] }[],
    limit = timeout,
  ): Promise<(NodeReply | undefined)[]> {
    const body = requests.map((r, id) => ({ jsonrpc: '2.0', id, ...r }));
    const response = await fetcher(node.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body.length === 1 ? body[0] : body),
      signal: AbortSignal.timeout(limit),
    });
    const json = await response.json();
    const list: (NodeReply | undefined)[] = Array.isArray(json) ? json : [json];
    if (list.length !== requests.length) throw new Error('Incomplete reply');
    return requests.map((_, id) => list.find((r) => r?.id === id));
  }

  /** Runs calls on one node, in batches. Throws if the node, and not a contract, is the problem. */
  async function callOn(node: Node, calls: Call[], block: Hex): Promise<Reply[]> {
    const parts: Call[][] = [];
    for (let i = 0; i < calls.length; i += node.batch) parts.push(calls.slice(i, i + node.batch));
    const run = async (part: Call[]): Promise<Reply[]> => {
      for (let attempt = 0; ; attempt++) {
        try {
          const replies = await post(
            node,
            part.map((c) => ({
              method: 'eth_call',
              params: [
                {
                  to: c.to,
                  data: c.data,
                  ...(c.from && { from: c.from }),
                  ...(c.gas && { gas: c.gas }),
                  ...(c.gasPrice && { gasPrice: c.gasPrice }),
                },
                block,
                ...(c.code || c.state || c.gasPrice ? [overrides(c)] : []),
              ],
            })),
          );
          const answers = replies.map((reply, i) => {
            const plain = readReply(reply);
            const { read } = part[i];
            return plain && read ? read(plain) : plain;
          });
          // A long survey can't stop for one call that a node keeps refusing: `loose` marks it unknown and goes on.
          if (answers.includes(null) && !(loose && attempt >= tries - 1)) throw new Error('Node error');
          return answers.map((r) => r ?? { status: 'unknown', message: 'The node refused this call' });
        } catch (e) {
          if (attempt >= tries - 1) throw e;
          await new Promise((r) => setTimeout(r, pause * 2 ** attempt)); // free nodes ask to be called less often
        }
      }
    };
    const out: Reply[] = [];
    for (let i = 0; i < parts.length; i += lanes)
      out.push(...(await Promise.all(parts.slice(i, i + lanes).map(run))).flat());
    return out;
  }

  /** Asks one node after another. What one couldn't answer, for example because it ran out of time, goes to the next. */
  async function ask(from: Node[], calls: Call[], block: number): Promise<Answers | null> {
    const at: Hex = `0x${block.toString(16)}`;
    const replies: Reply[] = [];
    const by: string[] = [];
    let open = calls.map((_, i) => i);
    for (const node of from) {
      try {
        const answers = await callOn(
          node,
          open.map((i) => calls[i]),
          at,
        );
        open.forEach((i, k) => {
          replies[i] = answers[k];
          by[i] = node.url;
        });
        open = open.filter((i) => {
          const reply = replies[i];
          return reply.status === 'unknown' && !(calls[i].many && /gas/i.test(reply.message ?? ''));
        });
        if (!open.length) break;
      } catch {
        /* next node */
      }
    }
    return Object.keys(by).length === calls.length ? { replies, nodes: by } : null;
  }

  return {
    async block() {
      const answers = await Promise.all(
        nodes.map(async (node) => {
          try {
            const [reply] = await post(node, [{ method: 'eth_blockNumber', params: [] }], Math.min(timeout, 5000));
            return Number(BigInt(reply?.result as string));
          } catch {
            return 0;
          }
        }),
      );
      const tips = answers.filter((n) => n > 0).sort((a, b) => b - a);
      if (!tips.length) throw new Error('No node answered');
      // One node alone can't take everybody to the past, where a closed exit was still open: with three answers the
      // highest and the lowest are left out, and with two the newer one counts. A block that's too new gets no answers.
      return (tips.length > 2 ? tips[1] : tips[0]) - 2;
    },
    async time(block) {
      for (const node of nodes) {
        try {
          const [reply] = await post(node, [
            { method: 'eth_getBlockByNumber', params: [`0x${block.toString(16)}`, false] },
          ]);
          const { timestamp } = reply?.result as { timestamp: string };
          return Number(BigInt(timestamp));
        } catch {
          /* next node */
        }
      }
      throw new Error('No node answered');
    },
    async code(address, block) {
      const said: Hex[] = [];
      for (const node of nodes) {
        try {
          const [reply] = await post(node, [{ method: 'eth_getCode', params: [address, `0x${block.toString(16)}`] }]);
          if (isHex(reply?.result)) said.push(lower(reply.result));
        } catch {
          /* next node */
        }
        if (said.length === 2) break;
      }
      if (!said.length) throw new Error('No node answered');
      if (said.length === 2 && said[0] !== said[1]) throw new Error('Two nodes disagree');
      return said[0];
    },
    async call(calls, block): Promise<Answers> {
      const answers = await ask(nodes, calls, block);
      if (!answers) throw new Error('No node answered');
      return answers;
    },
    second: (calls, block, not) =>
      ask(
        nodes.filter((n) => !not.includes(n.url)),
        calls,
        block,
      ),
  };
}
