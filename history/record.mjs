// Adds a measurement to the public record. `node history/record.mjs <folder> [minutes]`: with minutes, it then spends up
// to that long filling in days of the past that are missing, newest first, from nodes that keep old blocks.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHAINS, createRpc, id, listed, markets, measure, others } from './measure.mjs';
import {
  VERSION,
  blockAt,
  eventsOf,
  feed,
  gap,
  isLate,
  isMarket,
  lastKnown,
  leaving,
  pack,
  repaired,
  secondLook,
  targetsOf,
} from './format.mjs';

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

const history = repaired(read('history.json', { version: VERSION, times: [], items: {} }));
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
const beside = await Promise.all(
  chains.map((c) =>
    others(c, rpcs[c.id], tips[c.id]).catch((e) => {
      console.log(`${c.name}'s other markets didn't load (${e.message}), so the last ones are used.`);
      return [];
    }),
  ),
);
const wanted = targetsOf([...vaults, ...assets.flat(), ...beside.flat()], history.items);
const targets = Object.fromEntries(chains.map((c) => [c.id, wanted.filter((t) => t.chain === c.id)]));
const slots = new Map(
  Object.values(history.items)
    .filter((v) => v.slot !== undefined)
    .map((v) => [v.at, v.slot]),
); // where each token keeps its balances never changes

/** Measures these chains, each at its own block. One that fails gives nothing, and the other still counts. */
async function round(blocks, use = rpcs, small = [], which = targets) {
  const results = await Promise.all(
    chains
      .filter((c) => blocks[c.id])
      .map(async (c) => {
        try {
          return await measure(c, use[c.id], which[c.id], blocks[c.id], slots, small);
        } catch (e) {
          console.log(`${c.name} at ${blocks[c.id]}: ${e.message}`);
          return new Map();
        }
      }),
  );
  return new Map(results.flatMap((m) => [...m]));
}
/** Writes what was found into the record, at a time that may already have the answers of another chain. */
function put(found, time) {
  if (!history.times.includes(time)) {
    const k = history.times.findIndex((t) => t > time);
    const at = k < 0 ? history.times.length : k;
    history.times.splice(at, 0, time);
    for (const item of Object.values(history.items)) item.log = `${item.log.slice(0, at)}.${item.log.slice(at)}`;
  }
  const at = history.times.indexOf(time);
  const isNow = at === history.times.length - 1;
  for (const c of chains)
    for (const { kept, hub, assetId, ...t } of targets[c.id]) {
      const key = id(c, t);
      const r = found.get(key);
      if (!r) continue;
      // An exit that joins a record that already has a past gets its own past filled in by the next steps.
      const item = (history.items[key] ??= {
        ...t,
        log: '.'.repeat(history.times.length),
        ...(history.times.length > 1 ? { tried: time } : {}),
      });
      Object.assign(item, { name: t.name, slot: slots.get(t.at) }, isNow ? { all: r.all, of: r.of } : {});
      if (isNow) delete item.left; // it's back
      item.log = item.log.slice(0, at) + pack(r) + item.log.slice(at + 1);
    }
}

const time = Math.floor(Date.now() / 1000);
const last = history.times.length - 1;
const before = lastKnown(history.items);
const small = [];
const found = await round(tips, rpcs, small);
if (!found.size) throw new Error('Nothing could be measured');
put(found, time);

// An alert goes out only if a new measurement, a few blocks later and from another node first, says the same.
const changed = [...eventsOf(before, found, history.items, time), ...leaving(small, history.items, time)];
if (last >= 0 && changed.length) {
  const again = new Map();
  const smaller = [];
  for (const c of chains) {
    const other = createRpc(secondLook(c.nodes), { timeout: 25000, loose: true });
    const mine = targets[c.id].filter((t) => changed.some((e) => e.key === id(c, t)));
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
  // The free nodes that keep old blocks. They limit how often they can be asked, so this goes slowly, waits when told
  // to, and leaves the rest for the next run.
  const patient = { timeout: 25000, pause: 1500, tries: 6, lanes: 2, loose: true };
  const old = Object.fromEntries(
    chains.map((c) => [
      c.id,
      createRpc(
        c.nodes.filter((n) => /drpc|tenderly|base\.org/.test(n.url)),
        patient,
      ),
    ]),
  );
  const start = Date.now();
  // Each day is looked for from the one after it, which is much closer than today.
  const near = { ...tips };
  const failed = Object.fromEntries(chains.map((c) => [c.id, 0]));
  for (let back = 1; back <= PAST && Date.now() - start < Number(minutes) * 60000; back++) {
    const { time: then, missing } = gap(history, time - back * 86400, chains);
    // Where the day is missing for a whole chain, all of it is measured. Where it isn't, only the exits that joined
    // later are, with the largest market beside them: if even that one has no answer, it was the nodes.
    const which = Object.fromEntries(
      chains.map((c) => {
        if (missing.includes(c)) return [c.id, targets[c.id]];
        const late = targets[c.id].filter((t) => isLate(history.items[id(c, t)], then));
        const size = (t) => (isMarket(t) ? (history.items[id(c, t)]?.all ?? 0) : 0);
        const control = targets[c.id].reduce((a, b) => (size(b) > size(a) ? b : a), targets[c.id][0]);
        return [c.id, late.length ? [...new Set([...late, control])].map((t) => ({ ...t, kept: true })) : []];
      }),
    );
    const blocks = {};
    for (const c of chains.filter((m) => which[m.id].length && failed[m.id] < 2)) {
      try {
        blocks[c.id] = near[c.id] = await blockAt(then, near[c.id], old[c.id].time);
      } catch (e) {
        console.log(`${c.name}, ${new Date(then * 1000).toISOString().slice(0, 10)}: ${e.message}`);
        failed[c.id] += 1;
      }
    }
    if (!Object.keys(blocks).length) continue;
    const began = Date.now();
    const past = await round(blocks, old, [], which);
    for (const c of chains.filter((m) => blocks[m.id])) {
      const answered = [...past.keys()].some((key) => key.startsWith(`${c.slug}:`));
      failed[c.id] = answered ? 0 : failed[c.id] + 1;
      if (!answered) continue;
      for (const t of which[c.id]) {
        const item = history.items[id(c, t)];
        if (!isLate(item, then)) {
          if (!missing.includes(c)) past.delete(id(c, t)); // the market beside them already has its answer
          continue;
        }
        if (back === PAST) delete item.tried;
        else item.tried = then;
      }
    }
    if (past.size) put(past, then);
    console.log(
      `${new Date(then * 1000).toISOString().slice(0, 10)}: ${past.size} measured in ${Math.round((Date.now() - began) / 1000)} s, at ${JSON.stringify(blocks)}`,
    );
    write('history.json', JSON.stringify(history));
  }
}
