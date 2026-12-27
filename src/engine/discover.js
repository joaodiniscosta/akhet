import { MULTICALL } from './chains.js';
import { decode, encode } from './abi.js';

const QUESTIONS = ['decimals', 'symbol', 'name', 'asset', 'UNDERLYING_ASSET_ADDRESS', 'POOL'];
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** Token names come from strangers' contracts: keep them short, plain, and free of links. */
export function tidy(text, max = 48) {
  if (typeof text !== 'string') return '';
  const plain = text
    .replace(/[\p{C}\u2028\u2029]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/https?:|www\.|\.(com|io|org|net|xyz|app|fi|finance)\b|claim|visit/i.test(plain)) return '';
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

/** The tokens an address holds, from a public index. Only a list of candidates: balances are read again on-chain. */
export async function tokensOf(chain, address, { fetch: fetcher = (...a) => fetch(...a), pages = 5 } = {}) {
  const found = new Set();
  let next = '';
  for (let page = 0; page < pages; page++) {
    let json;
    try {
      const response = await fetcher(`${chain.index}/api/v2/addresses/${address}/tokens?type=ERC-20${next}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) break; // an address this chain has never seen
      if (!response.ok) throw new Error(`Index answered ${response.status}`);
      json = await response.json();
    } catch {
      return { tokens: [...found], list: found.size ? 'cut' : 'missing' }; // wallets full of spam can be too much for the index
    }
    for (const { token } of json.items ?? []) {
      const at = token?.address_hash ?? token?.address;
      if (ADDRESS.test(at ?? '') && token.reputation !== 'scam') found.add(at.toLowerCase());
    }
    if (!json.next_page_params) return { tokens: [...found], list: 'whole' };
    next = `&${new URLSearchParams(json.next_page_params)}`;
    if (page === pages - 1) return { tokens: [...found], list: 'cut' };
  }
  return { tokens: [...found], list: 'whole' };
}

/** Every asset and receipt token of the given markets, read from the chain, so these never depend on the index. */
export async function reservesOf(rpc, pools, block) {
  const lists = await inGroups(
    rpc,
    pools.map((to) => ({ to, data: encode('getReservesList') })),
    block,
  );
  const listed = pools.flatMap((pool, i) =>
    (decode('getReservesList', lists[i]) ?? []).map((asset) => ({ pool, asset })),
  );
  const answers = await inGroups(
    rpc,
    listed.map(({ pool, asset }) => ({ to: pool, data: encode('getReserveData', [asset]) })),
    block,
  );
  return answers.flatMap((answer, i) => {
    const words = decode('getReserveData', answer);
    if (!words) return [];
    // Version 3 keeps a small reserve number in word 7 and the receipt in word 8. Version 2 has the receipt in word 7.
    const receipt = words[7] < 65536n ? words[8] : words[7];
    return receipt > 0n && receipt < 2n ** 160n
      ? [{ ...listed[i], receipt: `0x${receipt.toString(16).padStart(40, '0')}` }]
      : [];
  });
}

/** Many reads in one call. A hostile token can burn all the gas, so a failed group is split until it is alone. */
export async function readMany(rpc, reads, block) {
  if (!reads.length) return [];
  const data = encode('aggregate3', [reads.map((r) => ({ target: r.to, allowFailure: true, callData: r.data }))]);
  const {
    replies: [reply],
  } = await rpc.call([{ to: MULTICALL, data }], block);
  const results = reply.status === 'ok' ? decode('aggregate3', reply.data) : undefined;
  if (results) return results.map((r) => (r.success ? r.returnData : undefined));
  if (reads.length === 1) return [undefined];
  const half = Math.ceil(reads.length / 2);
  return [...(await readMany(rpc, reads.slice(0, half), block)), ...(await readMany(rpc, reads.slice(half), block))];
}

export async function inGroups(rpc, reads, block, size = 120) {
  const groups = [];
  for (let i = 0; i < reads.length; i += size) groups.push(reads.slice(i, i + size));
  return (await Promise.all(groups.map((g) => readMany(rpc, g, block)))).flat();
}

/** Works out which tokens are deposits: shares in a standard vault, or receipts from an Aave-style market. */
export async function positionsOf(rpc, chain, address, tokens, block, reserves = []) {
  const receipts = new Set(reserves.map((r) => r.receipt));
  const listed = new Set(reserves.map((r) => r.pool));
  const balances = await inGroups(
    rpc,
    tokens.map((to) => ({ to, data: encode('balanceOf', [address]) })),
    block,
  );
  const held = tokens
    .map((token, i) => ({ token, balance: decode('balanceOf', balances[i]) ?? 0n }))
    .filter((t) => t.balance > 0n);

  const answers = await inGroups(
    rpc,
    held.flatMap((t) => QUESTIONS.map((q) => ({ to: t.token, data: encode(q) }))),
    block,
  );
  const candidates = held
    .map((t, i) => {
      const said = Object.fromEntries(QUESTIONS.map((q, k) => [q, decode(q, answers[i * QUESTIONS.length + k])]));
      const base = {
        chain: chain.id,
        token: t.token,
        balance: t.balance,
        decimals: said.decimals ?? 18,
        name: tidy(said.name),
        symbol: tidy(said.symbol, 16),
      };
      if (ADDRESS.test(said.POOL ?? '') && ADDRESS.test(said.UNDERLYING_ASSET_ADDRESS ?? '')) {
        const market = chain.pools[said.POOL.toLowerCase()];
        // A fake receipt can claim to belong to Aave. Aave's own list says which ones do.
        const real = receipts.has(t.token);
        if (listed.has(said.POOL.toLowerCase()) && !real) return null;
        return {
          ...base,
          kind: 'market',
          pool: said.POOL,
          asset: said.UNDERLYING_ASSET_ADDRESS,
          known: Boolean(market) && real,
          title: market ?? (tidy(said.name) || 'Unnamed market'),
          maker: market ?? null,
          value: t.balance,
        };
      }
      if (ADDRESS.test(said.asset ?? '') && !/^0x0{40}$/.test(said.asset)) {
        return { ...base, kind: 'vault', asset: said.asset, title: tidy(said.name) || 'Unnamed vault' };
      }
      return null;
    })
    .filter(Boolean);

  const vaults = candidates.filter((p) => p.kind === 'vault');
  const asked = await inGroups(
    rpc,
    vaults.flatMap((p) => chain.factories.map((f) => ({ to: f.at, data: encode(f.ask, [p.token]) }))),
    block,
  );
  vaults.forEach((p, i) => {
    const maker = chain.factories.find((f, k) => decode(f.ask, asked[i * chain.factories.length + k]) === true);
    Object.assign(p, { known: Boolean(maker), maker: maker?.maker ?? null, forced: maker?.ask === 'isVaultV2' });
  });

  const details = await inGroups(
    rpc,
    candidates.flatMap((p) => [
      { to: p.asset, data: encode('decimals') },
      { to: p.asset, data: encode('symbol') },
      p.kind === 'vault'
        ? { to: p.token, data: encode('convertToAssets', [p.balance]) }
        : { to: p.asset, data: encode('balanceOf', [p.token]) },
    ]),
    block,
  );

  return candidates
    .map((p, i) => {
      const decimals = decode('decimals', details[i * 3]);
      const number = decode('balanceOf', details[i * 3 + 2]);
      if (decimals === undefined || decimals > 36) return null;
      return {
        ...p,
        unit: { decimals, symbol: tidy(decode('symbol', details[i * 3 + 1]), 16) || 'tokens' },
        ...(p.kind === 'vault' ? { value: number } : { cash: number }),
      };
    })
    .filter((p) => p && p.value !== undefined && p.value > 0n);
}

/** Under a hundred-thousandth of a token: leftovers, not a deposit worth testing. */
export const isDust = (p) => p.value * 100000n < 10n ** BigInt(p.unit.decimals);
