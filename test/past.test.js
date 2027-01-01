// What the record says to somebody who's stuck.
import { describe, expect, it } from 'vitest';
import { isLate, pack, targetsOf, venue } from '../history/format.mjs';
import { linkOf, read, spellsOf } from '../src/record.js';
import { pastOf } from '../src/words.js';

const DAY = 86400;
const open = pack({ usual: 3, either: 3 });
const shut = pack({ usual: 0, either: 3 }); // the second way out isn't the usual one
const write = (text) => text.replaceAll('o', open).replaceAll('x', shut);
const daily = (n) => Array.from({ length: n }, (_, i) => 20_000 * DAY + i * DAY);
const spells = (text) => spellsOf(write(text), daily(text.length));
const says = (text, of = 4) => {
  const items = { 'ethereum:0xa': { chain: 1, at: '0xa', name: 'A', type: 'v2', of, log: write(text) } };
  return pastOf(read({ times: daily(text.length), items }).exits[0]);
};

describe('closures', () => {
  it('counts each one until the first measurement that says it’s open', () => {
    expect(spells('ooxxoxo')).toEqual([
      { ended: true, whole: false, days: 2 },
      { ended: true, whole: false, days: 1 },
    ]);
  });
  it('doesn’t take a measurement that nobody answered for an opening', () => {
    expect(spells('oxx.xo')).toEqual([{ ended: true, whole: false, days: 4 }]);
    expect(spells('ox...')).toEqual([{ ended: false, whole: false, days: 0 }]);
  });
  it('knows when it was closed from the start', () => {
    expect(spells('..xxx')).toEqual([{ ended: false, whole: true, days: 2 }]);
    expect(spells('')).toEqual([]);
  });
  it('doesn’t count a closure twice, whatever the record says', () => {
    for (let n = 0; n < 729; n++) {
      const text = [...n.toString(3).padStart(6, '0')].map((d) => 'ox.'[d]).join('');
      const runs = text.replaceAll('.', '').match(/x+/g) ?? [];
      const found = spells(text);
      expect(found.length, text).toBe(runs.length);
      expect(found.filter((s) => !s.ended).length, text).toBe(text.replaceAll('.', '').endsWith('x') ? 1 : 0);
      expect(found.every((s) => s.days >= 0 && s.days < 6)).toBe(true);
    }
  });
});

describe('what it says', () => {
  it('tells how long it’s been, and how long it took before', () => {
    expect(says('oxoxxxoxxxxxoxxx')).toBe(
      'The $100,000 exit has been closed for 2 days. Before that it closed 3 times in 16 days, for 3 days in the middle case and 5 days at most. That says how it went, not when it opens next.',
    );
    expect(says('oxxoxoo')).toBe(
      'The $100,000 exit closed twice in 7 days, for a day and 2 days. That says how it went, not how it will go.',
    );
    expect(says('oox')).toContain('closed for under a day. Before that it hadn’t closed in the 3 days on record.');
  });
  it('doesn’t promise anything about an exit that never closed or never opened', () => {
    expect(says('oooo')).toBe(
      'The $100,000 exit never closed in the 4 days on record. That says how it went, not how it will go.',
    );
    expect(says('xxxx')).toBe('The $100,000 exit hasn’t worked in any of the 4 days on record.');
  });
  it('says nothing about $100,000 in a vault that doesn’t hold it', () => expect(says('xxxx', 1)).toBe(''));
});

describe('the record’s new markets', () => {
  const comet = { chain: 1, at: '0xc', type: 'comet', venue: 'Compound', name: 'USDC' };
  const reserve = { chain: 8453, at: '0x5', type: 'spoke', venue: 'Aave V4 Main', part: '3', name: 'WETH' };
  it('says who runs each, and the old ones without a name still have one', () => {
    expect([comet, reserve, { type: 'market' }, { type: 'v1' }].map(venue)).toEqual([
      'Compound',
      'Aave V4 Main',
      'Aave V3',
      'Morpho',
    ]);
  });
  it('keeps two reserves of one spoke apart', () => {
    const other = { ...reserve, part: '4' };
    const items = { 'base:0x5-3': { ...reserve, log: open, all: 2e6, of: 3 } };
    const targets = targetsOf([other], items);
    expect(targets).toEqual([other, { ...reserve, kept: true }]);
    expect(linkOf('base:0x5-3')).toBe('base-0x5-3');
  });
  it('fills in the past only of what joined later, and only before it joined', () => {
    const now = 20_000 * DAY;
    expect(isLate({ tried: now }, now - DAY)).toBe(true);
    expect(isLate({ tried: now - 5 * DAY }, now - 5 * DAY)).toBe(false); // already done
    expect(isLate({}, now - DAY)).toBe(false); // it was there from the start
    expect(isLate(undefined, now - DAY)).toBe(false);
  });
});
