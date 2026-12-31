// Adds a measurement to the public record. `node history/record.mjs <folder> [minutes]`: with minutes, it then spends up
// to that long filling in days of the past that are missing, newest first, from nodes that keep old blocks.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAINS, createRpc, id, listed, markets, measure } from './measure.mjs';
import { blockAt, eventsOf, feed, lastKnown, leaving, pack, secondLook, targetsOf } from './format.mjs';

const [folder = 'data', minutes = '0'] = process.argv.slice(2);
const read = (name, empty) => {
  try {
    return JSON.parse(readFileSync(join(folder, name), 'utf8'));
  } catch {
    return empty;
  }
};
const write = (name, text) => writeFileSync(join(folder, name), text);
mkdirSync(join(folder, 'feeds'), { recursive: true });

const history = read('history.json', { times: [], items: {} });
const events = read('events.json', []);
const PAST = 90; // days
const chains = Object.values(CHAINS);
const rpcs = Object.fromEntries(chains.map((c) => [c.id, createRpc(c.nodes, { timeout: 25000, loose: true })]));
const tips = Object.fromEntries(await Promise.all(chains.map(async (c) => [c.id, await rpcs[c.id].block()])));

let vaults;
try {
  vaults = await listed();
} catch (e) {
  console.log(`The vault list didn't load (${e.message}), so the last one is used.`);
  vaults = [];
}
const assets = await Promise.all(chains.map((c) => markets(c, rpcs[c.id], tips[c.id])));
const wanted = targetsOf([...vaults, ...assets.flat()], history.items);
const targets = Object.fromEntries(chains.map((c) => [c.id, wanted.filter((t) => t.chain === c.id)]));
const slots = new Map(
  Object.values(history.items)
    .filter((v) => v.slot !== undefined)
    .map((v) => [v.at, v.slot]),
); // where each token keeps its balances never changes

async function round(time, blocks, use = rpcs, whole = false, small = []) {
  const results = await Promise.all(
    chains.map(async (c) => {
      try {
        return await measure(c, use[c.id], targets[c.id], blocks[c.id], slots, small);
      } catch (e) {
        console.log(`${c.name} at ${blocks[c.id]}: ${e.message}`);
        return new Map();
      }
    }),
  );
  const found = new Map(results.flatMap((m) => [...m]));
  // A past day with one chain missing is left for a later run, because a day is only filled in once.
  if (!found.size || (whole && results.some((m) => !m.size))) return null;
  const k = history.times.findIndex((t) => t > time);
  const at = k < 0 ? history.times.length : k;
  history.times.splice(at, 0, time);
  for (const item of Object.values(history.items)) item.log = item.log.slice(0, at) + '.' + item.log.slice(at);
  for (const c of chains)
    for (const t of targets[c.id]) {
      const key = id(c, t.at);
      const r = found.get(key);
      if (!r) continue;
      const { kept, ...plain } = t;
      const item = (history.items[key] ??= { ...plain, log: '.'.repeat(history.times.length) });
      Object.assign(
        item,
        { name: t.name, slot: slots.get(t.at) },
        at === history.times.length - 1 ? { all: r.all, of: r.of } : {},
      );
      if (at === history.times.length - 1) delete item.left; // it's back
      item.log = item.log.slice(0, at) + pack(r) + item.log.slice(at + 1);
    }
  return found;
}

const time = Math.floor(Date.now() / 1000);
const last = history.times.length - 1;
const before = lastKnown(history.items);
const small = [];
const found = await round(time, tips, rpcs, false, small);
if (!found) throw new Error('Nothing could be measured');

// An alert goes out only if a new measurement, a few blocks later and from another node first, says the same.
const changed = [...eventsOf(before, found, history.items, time), ...leaving(small, history.items, time)];
if (last >= 0 && changed.length) {
  const again = new Map();
  const smaller = [];
  for (const c of chains) {
    const other = createRpc(secondLook(c.nodes), { timeout: 25000, loose: true });
    const mine = targets[c.id].filter((t) => changed.some((e) => e.key === id(c, t.at)));
    if (mine.length)
      for (const [k, v] of await measure(c, other, mine, await other.block(), slots, smaller).catch(() => new Map()))
        again.set(k, v);
  }
  const sure = [...eventsOf(before, again, history.items, time), ...leaving(smaller, history.items, time)].filter((e) =>
    changed.some((x) => x.key === e.key && x.kind === e.kind),
  );
  for (const e of sure.filter((x) => x.kind === 'left')) history.items[e.key].left = time;
  events.unshift(...sure);
  for (const e of sure) console.log(`${e.kind}: ${e.text}`);
  const { TELEGRAM_TOKEN: token, TELEGRAM_CHAT: chat } = process.env;
  if (token && chat)
    for (const e of sure.slice(0, 20)) {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text: e.text, link_preview_options: { is_disabled: true } }),
      }).catch(() => console.log('Telegram didn’t answer'));
    }
}
events.splice(1000);

write('history.json', JSON.stringify(history));
write('events.json', JSON.stringify(events));
write('feed.xml', feed('Akhet: exits that closed or opened', 'feed.xml', events.slice(0, 100), time));
for (const [key, item] of Object.entries(history.items)) {
  const name = `feeds/${key.replace(':', '-')}.xml`;
  const mine = events.filter((e) => e.key === key);
  let there = true;
  try {
    readFileSync(join(folder, name));
  } catch {
    there = false;
  }
  if (!there || mine[0]?.time === time) write(name, feed(`Akhet: ${item.name}`, name, mine.slice(0, 50), time));
}
const now = [...found.values()];
console.log(
  `${history.times.length} measurements. ${now.length} exits: ${now.filter((r) => r.usual >= 2).length} let $100,000 leave the usual way, ${now.filter((r) => r.either >= 2).length} by either way.`,
);

if (Number(minutes)) {
  // The free nodes that keep old blocks: dRPC for Ethereum, PublicNode for Base.
  // Both limit how often they can be asked, so this goes slowly, waits when told to, and leaves the rest for the next run.
  const patient = { timeout: 25000, pause: 1500, tries: 6, lanes: 2, loose: true };
  const old = {
    1: createRpc(
      CHAINS[1].nodes.filter((n) => /drpc/.test(n.url)),
      patient,
    ),
    8453: createRpc(
      CHAINS[8453].nodes.filter((n) => /publicnode|base\.org/.test(n.url)),
      patient,
    ),
  };
  const start = Date.now();
  for (let back = 1; back <= PAST && Date.now() - start < Number(minutes) * 60000; back++) {
    const then = time - back * 86400;
    if (history.times.some((t) => Math.floor(t / 86400) === Math.floor(then / 86400))) continue;
    const began = Date.now();
    const past = await round(
      then,
      Object.fromEntries(
        await Promise.all(chains.map(async (c) => [c.id, await blockAt(then, tips[c.id], rpcs[c.id].time)])),
      ),
      old,
      true,
    );
    console.log(
      `${new Date(then * 1000).toISOString().slice(0, 10)}: ${past?.size ?? 0} measured in ${Math.round((Date.now() - began) / 1000)} s`,
    );
    write('history.json', JSON.stringify(history));
  }
}
