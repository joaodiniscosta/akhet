/**
 * The address a name points to, once two nodes agree. The steps to withdraw send money to this address, so one node's
 * word isn't enough. `ask` returns an address, or null when the name has none, and throws when the node fails.
 */
export async function agreed(name, nodes, ask) {
  const said = [];
  for (const node of nodes) {
    try {
      said.push(await ask(node, name));
    } catch {
      /* next node */
    }
    if (said.length === 2) break;
  }
  if (said.length < 2) throw new Error('The name couldn’t be looked up right now. Try again, or paste the address.');
  if (said[0]?.toLowerCase() !== said[1]?.toLowerCase())
    throw new Error(`Two nodes gave different addresses for ${name}, so neither is used. Paste the address instead.`);
  return said[0];
}
