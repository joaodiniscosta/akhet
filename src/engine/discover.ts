import { decode, encode, lower } from './abi.ts';
import { MULTICALL } from './chains.ts';
import type { Paired } from './rpc.ts';
import type {
  Address,
  Chain,
  Factory,
  Hex,
  MarketPosition,
  Options,
  Position,
  Read,
  Reserve,
  Rpc,
  VaultPosition,
} from './types.ts';

const QUESTIONS = ['decimals', 'symbol', 'name', 'asset', 'UNDERLYING_ASSET_ADDRESS', 'POOL'] as const;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
export const isAddress = (at: unknown): at is Address => typeof at === 'string' && ADDRESS.test(at);

/** Token names come from strangers' contracts: keep them short, plain, and free of links. */
export function tidy(text: unknown, max = 48): string {
  if (typeof text !== 'string') return '';
  const plain = text
    .replace(/[\p{C}\u2028\u2029]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Written in other letters, a dot can look like a dot and be something else: NFKC turns those into the plain one.
  if (/https?:|www\.|\w[.。][a-z]{2,}|claim|visit/i.test(plain.normalize('NFKC'))) return '';
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
}

/** Whether the index gave the whole list of tokens, part of it, or nothing. */
export type ListState = 'whole' | 'cut' | 'missing';

interface TokenPage {
  items?: { token?: { address_hash?: string; address?: string; reputation?: string } }[];
  next_page_params?: Record<string, string> | null;
}

/** The tokens an address holds, from a public index. Only a list of candidates: balances are read again on-chain. */
export async function tokensOf(
  chain: Chain,
  address: Address,
  { fetch: fetcher = (...a) => fetch(...a), pages = 5 }: Options = {},
): Promise<{ tokens: Address[]; list: ListState }> {
  const found = new Set<Address>();
  let next = '';
  for (let page = 0; page < pages; page++) {
    let json: TokenPage;
    try {
      const response = await fetcher(`${chain.index}/api/v2/addresses/${address}/tokens?type=ERC-20${next}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) break; // an address this chain has never seen
      if (!response.ok) throw new Error(`Index answered ${response.status}`);
      json = (await response.json()) as TokenPage;
      if (!Array.isArray(json?.items)) throw new Error('The index answered something else');
    } catch {
      return { tokens: [...found], list: found.size ? 'cut' : 'missing' }; // wallets full of spam can be too much for the index
    }
    for (const item of json.items ?? []) {
      const token = item?.token;
      const at = token?.address_hash ?? token?.address;
      if (isAddress(at) && token?.reputation !== 'scam') found.add(lower(at));
    }
    if (!json.next_page_params) return { tokens: [...found], list: 'whole' };
    next = `&${new URLSearchParams(json.next_page_params)}`;
    if (page === pages - 1) return { tokens: [...found], list: 'cut' };
  }
  return { tokens: [...found], list: 'whole' };
}

/**
 * Every vault that Euler's factory made. The other factories keep no list. It's a lot of reading, so it's only for when
 * the index doesn't give the tokens of an address.
 */
export async function madeBy(rpc: Rpc, chain: Chain, block: number): Promise<Address[]> {
  const at = chain.factories.find((f) => f.ask === 'isProxy')?.at;
  if (!at) return [];
  const [length] = await inGroups(rpc, [{ to: at, data: encode('getProxyListLength') }], block);
  const all = Math.min(Number(decode('getProxyListLength', length) ?? 0n), 5000);
  const slices = await inGroups(
    rpc,
    Array.from({ length: Math.ceil(all / 200) }, (_, i) => ({
      to: at,
      data: encode('getProxyListSlice', [BigInt(i * 200), BigInt(Math.min((i + 1) * 200, all))]),
    })),
    block,
    4,
  );
  return slices.flatMap((s) => (decode('getProxyListSlice', s) ?? []).map(lower));
}

/** The vaults of the makers that give a whole list, and who made each one. */
export async function listedBy(rpc: Rpc, chain: Chain, block: number): Promise<Map<Address, string>> {
  const answers = await inGroups(
    rpc,
    chain.lists.map(({ at }) => ({ to: at, data: encode('allTokens') })),
    block,
  );
  return new Map(
    chain.lists.flatMap(({ maker }, i) =>
      (decode('allTokens', answers[i]) ?? []).slice(0, 500).map((at) => [lower(at), maker] as const),
    ),
  );
}

/** Every asset and receipt token of the given markets, read from the chain, so these never depend on the index. */
export async function reservesOf(rpc: Rpc, pools: Address[], block: number): Promise<Reserve[]> {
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
  return answers.flatMap((answer, i): Reserve[] => {
    const words = decode('getReserveData', answer);
    if (!words) return [];
    // Version 3 keeps a small reserve number in word 7 and the receipt in word 8. Version 2 has the receipt in word 7.
    const third = words[7] < 65536n;
    const receipt = third ? words[8] : words[7];
    // In version 3's settings, bit 56 says that the asset is active and bit 60 that it's paused.
    const paused = third && (((words[0] >> 60n) & 1n) === 1n || ((words[0] >> 56n) & 1n) === 0n);
    return receipt > 0n && receipt < 2n ** 160n
      ? [{ ...listed[i], receipt: `0x${receipt.toString(16).padStart(40, '0')}`, paused }]
      : [];
  });
}

/**
 * Many reads in one call. A hostile token can burn all the gas, so a failed group is split until it is alone.
 * Undefined where the contract had no answer, and null where the node had none.
 */
export async function readMany(
  rpc: Pick<Rpc, 'call'>,
  reads: Read[],
  block: number,
): Promise<(Hex | undefined | null)[]> {
  if (!reads.length) return [];
  const data = encode('aggregate3', [reads.map((r) => ({ target: r.to, allowFailure: true, callData: r.data }))]);
  const {
    replies: [reply],
  } = await rpc.call([{ to: MULTICALL, data, many: reads.length > 1 }], block);
  const results = reply.status === 'ok' ? decode('aggregate3', reply.data) : undefined;
  if (results) return results.map((r) => (r.success ? r.returnData : undefined));
  if (reads.length === 1) return [reply.status === 'unknown' ? null : undefined];
  const half = Math.ceil(reads.length / 2);
  const halves = [reads.slice(0, half), reads.slice(half)];
  return (await Promise.all(halves.map((h) => readMany(rpc, h, block)))).flat();
}

/**
 * Answers in the order of the questions. Undefined where the contract had none, or where two nodes disagree: a node can
 * lie, and a hostile token can tell nodes apart, so each answer is compared alone and only the disputed ones are lost.
 */
export async function inGroups(
  rpc: Rpc | Paired,
  reads: Read[],
  block: number,
  size = 120,
): Promise<(Hex | undefined)[]> {
  const all = async (from: Pick<Rpc, 'call'>, wanted: Read[]) => {
    const groups: Read[][] = [];
    for (let i = 0; i < wanted.length; i += size) groups.push(wanted.slice(i, i + size));
    return (await Promise.all(groups.map((g) => readMany(from, g, block)))).flat();
  };
  const answers = await all(rpc, reads);
  if (!('other' in rpc)) return answers.map((a) => a ?? undefined);
  // What no node could read, such as a token that burns all the gas, has nothing to compare and would only slow it down.
  const read = reads.filter((_, i) => answers[i] !== null);
  const again = read.length ? await all(rpc.other, read).catch(() => null) : [];
  if (!again || again.includes(null)) rpc.alone = true; // no second node was free
  let next = 0;
  return answers.map((answer) => {
    if (answer === null) return undefined;
    const other = again?.[next++];
    if (!again || other === null || other === answer) return answer;
    rpc.disputed += 1;
    return undefined;
  });
}

/** A position before anybody has looked up a price. */
export type Unpriced<P extends Position = Position> = P extends Position ? Omit<P, 'price'> : never;
type Candidate =
  | Omit<MarketPosition, 'price' | 'unit' | 'cash'>
  | Omit<VaultPosition, 'price' | 'unit' | 'value' | 'known' | 'maker' | 'forced'>;

/** Works out which tokens are deposits: shares in a standard vault, or receipts from an Aave-style market. */
export async function positionsOf(
  rpc: Rpc,
  chain: Chain,
  address: Address,
  tokens: Address[],
  block: number,
  reserves: Reserve[] = [],
  made: Map<Address, string> = new Map(),
): Promise<Unpriced[]> {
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
  const candidates = held.flatMap(({ token, balance }, i): Candidate[] => {
    const [decimals, symbol, name, asset, underlying, pool] = answers.slice(i * QUESTIONS.length);
    const said = {
      name: tidy(decode('name', name)),
      asset: decode('asset', asset),
      underlying: decode('UNDERLYING_ASSET_ADDRESS', underlying),
      pool: decode('POOL', pool),
    };
    const base = {
      chain: chain.id,
      token,
      balance,
      decimals: decode('decimals', decimals) ?? 18,
      name: said.name,
      symbol: tidy(decode('symbol', symbol), 16),
    };
    if (said.pool && said.underlying) {
      const market = chain.pools[lower(said.pool)];
      // A fake receipt can claim to belong to Aave. Aave's own list says which ones do.
      const real = receipts.has(token);
      if (listed.has(lower(said.pool)) && !real) return [];
      return [
        {
          ...base,
          kind: 'market',
          pool: said.pool,
          asset: said.underlying,
          known: Boolean(market) && real,
          title: market ?? (said.name || 'Unnamed market'),
          maker: market ?? null,
          value: balance,
        },
      ];
    }
    if (said.asset && !/^0x0{40}$/.test(said.asset)) {
      return [{ ...base, kind: 'vault', asset: said.asset, title: said.name || 'Unnamed vault' }];
    }
    return [];
  });

  const vaults = candidates.filter((p) => p.kind === 'vault');
  const asked = await inGroups(
    rpc,
    vaults.flatMap((p) => chain.factories.map((f) => ({ to: f.at, data: encode(f.ask, [p.token]) }))),
    block,
  );
  const factoryOf = new Map<Address, Factory | undefined>(
    vaults.map((p, i) => [
      p.token,
      chain.factories.find((f, k) => decode(f.ask, asked[i * chain.factories.length + k]) === true),
    ]),
  );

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

  return candidates.flatMap((p, i): Unpriced[] => {
    const decimals = decode('decimals', details[i * 3]);
    if (decimals === undefined || decimals > 36) return [];
    const unit = { decimals, symbol: tidy(decode('symbol', details[i * 3 + 1]), 16) || 'tokens' };
    if (p.kind === 'market') return [{ ...p, unit, cash: decode('balanceOf', details[i * 3 + 2]) }];
    const value = decode('convertToAssets', details[i * 3 + 2]);
    if (!value) return [];
    const factory = factoryOf.get(p.token);
    const maker = factory?.maker ?? made.get(p.token) ?? chain.vaults[p.token] ?? null;
    return [
      {
        ...p,
        unit,
        value,
        known: maker !== null,
        maker,
        forced: factory?.ask === 'isVaultV2',
      },
    ];
  });
}

/** Under a hundred-thousandth of a token: leftovers, not a deposit worth testing. */
export const isDust = (p: Pick<Position, 'value' | 'unit'>) => p.value * 100000n < 10n ** BigInt(p.unit.decimals);
