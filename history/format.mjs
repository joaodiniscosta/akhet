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
  const keyOf = (t) => `${t.chain === 1 ? 'ethereum' : 'base'}:${t.at}`;
  const now = new Set(listed.map(keyOf));
  const before = Object.entries(items).filter(([key, item]) => !now.has(key) && !item.left);
  return [
    ...listed.map((t) => (items[keyOf(t)] && !items[keyOf(t)].left ? { ...t, kept: true } : t)),
    ...before.map(([, { log, all, of, slot, left, ...t }]) => ({ ...t, kept: true })),
  ];
}

/** The nodes for the second measurement: the one that gave the first comes last, so one node can't raise an alert alone. */
export const secondLook = ([first, ...others]) => [...others, first];

/**
 * The last block made by a given time. It's looked for, never worked out from a block time: Base went from 2 seconds to
 * a fifth of a second, and ninety days of its past were measured in nine.
 */
export async function blockAt(time, tip, timeOf) {
  let low = 1;
  let high = tip;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if ((await timeOf(middle)) <= time) low = middle;
    else high = middle;
  }
  return low;
}

/** The record without the measurements before a time, so that those days are measured again. */
export function forget({ times, items }, before) {
  const from = times.findIndex((t) => t >= before);
  const cut = from < 0 ? times.length : from;
  return {
    times: times.slice(cut),
    items: Object.fromEntries(Object.entries(items).map(([key, item]) => [key, { ...item, log: item.log.slice(cut) }])),
  };
}

export const NAMES = ['under $10,000', '$10,000', '$100,000', '$1 million', '$10 million'];
const KEY = 2; // alerts are about the $100,000 exit

const where = (item) =>
  (item.type === 'market' ? `${item.name} in Aave V3` : item.name) + (item.chain === 1 ? ' on Ethereum' : ' on Base');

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
