// Names such as name.eth. Few people type one, and this is more than a third of the code, so it's only loaded then.
import { createPublicClient, defineChain, http } from 'viem';
import { normalize } from 'viem/ens';
import { CHAINS } from './engine/chains.ts';
import { agreed } from './resolve.js';

const ENS = defineChain({
  id: 1,
  name: 'Ethereum',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [] } },
  contracts: {
    ensUniversalResolver: { address: '0xeeeeeeee14d718c2b47d9923deab1335e144eeee', blockCreated: 23085558 },
  },
});

export async function resolve(input) {
  const found = await agreed(normalize(input), CHAINS[1].nodes, (node, name) =>
    createPublicClient({ chain: ENS, transport: http(node.url) })
      .getEnsAddress({ name })
      .catch((e) => {
        if (e.walk?.((x) => x.name === 'ContractFunctionRevertedError')) return null;
        throw e;
      }),
  );
  if (!found) throw new Error(`${input} doesn’t point to an address.`);
  return found;
}
