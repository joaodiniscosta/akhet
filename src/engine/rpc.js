// A small JSON-RPC client that keeps two things apart: "the contract said no" and "the node failed".
// Mixing them up would show a closed exit every time a server has a bad day.

const HEX = /^0x[0-9a-f]*$/i;

/** Turns a node's reply to one eth_call into ok, revert, unknown, or null when the node is at fault. */
export function readReply(reply) {
  if (!reply || typeof reply !== 'object') return null;
  if ('result' in reply && HEX.test(reply.result ?? '')) return { status: 'ok', data: reply.result };
  const { error } = reply;
  if (!error) return null;
  const message = String(error.message ?? '');
  if (/out of gas|gas required exceeds|gas limit|timed? ?out/i.test(message)) return { status: 'unknown', message };
  const raw = typeof error.data === 'string' ? error.data : error.data?.data;
  const data = HEX.test(raw ?? '') ? raw : undefined;
  if (error.code === 3 || /revert/i.test(message) || (data && data.length >= 10))
    return { status: 'revert', data: data ?? '0x', message };
  return null;
}

/** What the node should pretend for this one call: code at the caller's address, or values in a contract's storage. */
function overrides({ to, code, state = {} }) {
  const out = Object.fromEntries(Object.entries(state).map(([address, stateDiff]) => [address, { stateDiff }]));
  if (code) out[to] = { ...out[to], code };
  return out;
}

export function createRpc(
  nodes,
  { fetch: fetcher = (...a) => fetch(...a), timeout = 15000, pause = 350, tries = 3, lanes = 4, loose = false } = {},
) {
  async function post(node, requests) {
    const body = requests.map((r, id) => ({ jsonrpc: '2.0', id, ...r }));
    const response = await fetcher(node.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body.length === 1 ? body[0] : body),
      signal: AbortSignal.timeout(timeout),
    });
    const json = await response.json();
    const list = Array.isArray(json) ? json : [json];
    if (list.length !== requests.length) throw new Error('Incomplete reply');
    return requests.map((_, id) => list.find((r) => r.id === id));
  }

  /** Runs calls on one node, in batches. Throws if the node, and not a contract, is the problem. */
  async function callOn(node, calls, block) {
    const parts = [];
    for (let i = 0; i < calls.length; i += node.batch) parts.push(calls.slice(i, i + node.batch));
    const run = async (part) => {
      for (let attempt = 0; ; attempt++) {
        try {
          const replies = await post(
            node,
            part.map((c) => ({
              method: 'eth_call',
              params: [
                { to: c.to, data: c.data, ...(c.from && { from: c.from }) },
                block,
                ...(c.code || c.state ? [overrides(c)] : []),
              ],
            })),
          );
          const read = replies.map((reply, i) => {
            const plain = readReply(reply);
            return plain && part[i].read ? part[i].read(plain) : plain;
          });
          // A long survey can't stop for one call that a node keeps refusing: `loose` marks it unknown and goes on.
          if (read.includes(null) && !(loose && attempt >= tries - 1)) throw new Error('Node error');
          return read.map((r) => r ?? { status: 'unknown', message: 'The node refused this call' });
        } catch (e) {
          if (attempt >= tries - 1) throw e;
          await new Promise((r) => setTimeout(r, pause * 2 ** attempt)); // free nodes ask to be called less often
        }
      }
    };
    const out = [];
    for (let i = 0; i < parts.length; i += lanes)
      out.push(...(await Promise.all(parts.slice(i, i + lanes).map(run))).flat());
    return out;
  }

  return {
    /** A block a couple behind the tip, so that every node already has it. */
    async block() {
      for (const node of nodes) {
        try {
          const [reply] = await post(node, [{ method: 'eth_blockNumber', params: [] }]);
          const n = Number(BigInt(reply.result));
          if (n > 0) return n - 2;
        } catch {
          /* next node */
        }
      }
      throw new Error('No node answered');
    },
    /** Tries each node in turn. Returns the replies and which node gave them. */
    async call(calls, block) {
      const at = `0x${block.toString(16)}`;
      for (const node of nodes) {
        try {
          return { replies: await callOn(node, calls, at), node: node.url };
        } catch {
          /* next node */
        }
      }
      throw new Error('No node answered');
    },
    /** Asks a different node the same question. Returns null if no other node can answer. */
    async second(calls, block, not) {
      const at = `0x${block.toString(16)}`;
      for (const node of nodes.filter((n) => n.url !== not)) {
        try {
          return { replies: await callOn(node, calls, at), node: node.url };
        } catch {
          /* next node */
        }
      }
      return null;
    },
  };
}
