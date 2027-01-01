// How the record is written. One character per measurement: the largest size that left the usual way, and by either way.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export const pack = ({ usual, either }) => DIGITS[usual * 5 + either];
export function unpack(char) {
  const n = DIGITS.indexOf(char ?? '.');
  return n < 0 ? null : { usual: Math.floor(n / 5), either: n % 5 };
}
const DAY = 86400;
/** The last answer for an exit. One that a node didn't answer lately keeps the answer before, for up to a day. */
export function latest(log, times) {
  for (let i = times.length - 1; i >= 0 && times[i] > times.at(-1) - DAY; i--) {
    const seen = unpack(log[i]);
    if (seen) return seen;
  }
  return null;
}

/** The last answer of each exit, however old: after days without one, a change since then is still news. */
export const lastKnown = (items) =>
  Object.fromEntries(
    Object.entries(items).map(([key, { log }]) => [key, unpack([...log].findLast((char) => char !== '.'))]),
  );

/**
 * What to measure: everything listed, and everything that was in the record and hasn't left it. A vault that people are
 * running from shrinks and gets delisted, so a list of today would drop it just when its exit closes.
 */
export function targetsOf(listed, items) {
  const keyOf = (t) => `${t.chain === 1 ? 'ethereum' : 'base'}:${t.at}${t.part === undefined ? '' : `-${t.part}`}`;
  const now = new Set(listed.map(keyOf));
  const before = Object.entries(items).filter(([key, item]) => !now.has(key) && !item.left);
  return [
    ...listed.map((t) => (items[keyOf(t)] && !items[keyOf(t)].left ? { ...t, kept: true } : t)),
    ...before.map(([, { log, all, of, slot, left, tried, ...t }]) => ({ ...t, kept: true })),
  ];
}

/** The nodes for the second measurement: the one that gave the first comes last, so one node can't raise an alert alone. */
export const secondLook = ([first, ...others]) => [...others, first];

/**
 * A block made within a minute of a given time, at or before `tip`. It's looked for, never worked out from a block time:
 * Base went from 2 seconds to a fifth of a second, and ninety days of its past were measured in nine.
 */
export async function blockAt(time, tip, timeOf) {
  const see = async (n) => ({ n, t: await timeOf(n) });
  let high = await see(tip);
  if (high.t <= time) return tip;
  let low = null;
  const { t: ago } = await see(Math.max(1, tip - 1000));
  let pace = Math.max((high.t - ago) / 1000, 0.01); // seconds a block, near `high`
  for (let i = 1; ; i++) {
    if (high.n - (low?.n ?? 0) <= 1) return low?.n ?? 1;
    // Guess from the pace, and now and then just take the middle, in case the pace changed on the way.
    const guess = low && i % 3 === 0 ? (low.n + high.n) / 2 : high.n - (high.t - time) / pace;
    const at = await see(Math.min(high.n - 1, Math.max((low?.n ?? 0) + 1, Math.round(guess))));
    if (Math.abs(at.t - time) < 60) return at.n;
    if (at.t <= time) low = at;
    else {
      if (!low) pace = Math.max((high.t - at.t) / (high.n - at.n), 0.01);
      high = at;
    }
    if (low) pace = (high.t - low.t) / (high.n - low.n);
  }
}

/** A past day: the time it has in the record, or `then` if it has none, and the chains that have no answers for it. */
export function gap({ times, items }, then, chains) {
  const day = (t) => Math.floor(t / DAY);
  const at = times.flatMap((t, i) => (day(t) === day(then) ? [i] : []));
  const has = (c) => Object.values(items).some((item) => item.chain === c.id && at.some((i) => item.log[i] !== '.'));
  return { time: at.length ? times[at[0]] : then, missing: chains.filter((c) => !has(c)) };
}

/** The day before which an exit that joined the record later hasn't been measured yet. Once it has been, there's none. */
export const isLate = (item, then) => item?.tried !== undefined && item.tried - then > DAY / 2;

export const VERSION = 2;
const FIRST = Date.UTC(2026, 11, 26) / 1000; // the days before this one were filled in later
/** Version 1 filled in Base's past from the wrong days. That part is emptied, and later runs fill it in again. */
export function repaired(history) {
  if (history.version === VERSION) return history;
  const cut = history.times.filter((t) => t < FIRST).length;
  const empty = (item) => ({ ...item, log: '.'.repeat(cut) + item.log.slice(cut) });
  return {
    version: VERSION,
    times: history.times,
    items: Object.fromEntries(
      Object.entries(history.items).map(([key, item]) => [key, item.chain === 8453 ? empty(item) : item]),
    ),
  };
}

export const NAMES = ['under $10,000', '$10,000', '$100,000', '$1 million', '$10 million'];
const KEY = 2; // alerts are about the $100,000 exit

/** Who runs the vault, or the name of the market. */
export const venue = (item) => item.venue ?? (item.type === 'market' ? 'Aave V3' : 'Morpho');
/** Whether the item is an asset in a market, and not a vault with a name of its own. */
export const isMarket = (item) => ['market', 'comet', 'spoke'].includes(item.type);
const where = (item) =>
  (isMarket(item) ? `${item.name} in ${venue(item)}` : item.name) + (item.chain === 1 ? ' on Ethereum' : ' on Base');

/** Exits of $100,000 that stopped working, or work again, since the last measurement. */
export function eventsOf(before, found, items, time) {
  const out = [];
  for (const [key, now] of found) {
    const was = before[key];
    if (!was || !items[key] || was.usual >= KEY === now.usual >= KEY) continue;
    const kind = now.usual >= KEY ? 'opened' : 'closed';
    const text =
      kind === 'opened'
        ? `${where(items[key])}: a $100,000 withdrawal works again.`
        : `${where(items[key])}: a $100,000 withdrawal no longer works. ${now.usual ? `The largest that does is ${NAMES[now.usual]}.` : 'Not even $10,000 can leave the usual way.'}${now.either >= KEY ? ' Morpho’s forced exit still works, for a penalty.' : ''}`;
    out.push({ time, key, kind, text });
  }
  return out;
}

/** Exits that hold too little to be measured any more. It's said once, so that nobody waits for an alert that can't come. */
export const leaving = (small, items, time) =>
  small
    .filter((key) => items[key] && !items[key].left)
    .map((key) => ({
      time,
      key,
      kind: 'left',
      text: `${where(items[key])}: it holds under $100,000 now, so it’s no longer measured.`,
    }));

const xml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const APP = 'https://joaodiniscosta.github.io/akhet/#history';
const RAW = 'https://raw.githubusercontent.com/joaodiniscosta/akhet/data/';

export function feed(title, name, events, time) {
  const iso = (t) => new Date(t * 1000).toISOString();
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>${xml(title)}</title><id>${RAW}${name}</id><link rel="self" href="${RAW}${name}"/><link href="${APP}"/><updated>${iso(events[0]?.time ?? time)}</updated><author><name>Akhet</name></author>
${events.map((e) => `<entry><title>${xml(e.text)}</title><id>urn:akhet:${e.key}:${e.time}</id><updated>${iso(e.time)}</updated><link href="${APP}"/><content>${xml(e.text)}</content></entry>`).join('\n')}
</feed>
`;
}
