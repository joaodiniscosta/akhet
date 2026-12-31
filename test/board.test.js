import { expect, it } from 'vitest';
import { marketBoard } from '../src/engine/board.ts';
import { at, chain, token } from './fake.js';

const [MAIN, ORACLE, A, B, C, RA, RB, RC] = [1, 2, 0xa, 0xb, 0xc, 0x1a, 0x1b, 0x1c].map((n) => at(0xabc0000000 + n));
const RECEIPTS = { [A]: RA, [B]: RB, [C]: RC };
const active = 1n << 56n;
const settings = { [A]: active, [B]: active | (1n << 60n), [C]: 0n };
const asset = (receipt) => token({ balances: { [receipt]: 600_000000n } });
const receipt = { ...token(), totalSupply: () => 1000_000000n };

it('does not count the cash of an asset whose withdrawals are paused', async () => {
  const { fetch } = chain({
    ...Object.fromEntries(
      Object.entries(RECEIPTS).flatMap(([a, r]) => [
        [a, asset(r)],
        [r, receipt],
      ]),
    ),
    [MAIN]: {
      getReservesList: () => [A, B, C],
      getReserveData: (a) => [
        settings[a.toLowerCase()],
        ...Array(6).fill(0n),
        1n,
        BigInt(RECEIPTS[a.toLowerCase()]),
        0n,
      ],
    },
    [ORACLE]: { getAssetPrice: () => 10n ** 8n },
  });
  const network = { id: 1, slug: 'ethereum', main: MAIN, oracle: ORACLE, nodes: [{ url: 'https://one', batch: 20 }] };
  const board = await marketBoard(network, { fetch, pause: 0 });
  expect(board).toMatchObject({ all: 3000, free: 600 });
  expect(board.rows.map((r) => [r.asset.toLowerCase(), r.free])).toEqual([
    [A, 600],
    [B, 0],
    [C, 0],
  ]);
});
