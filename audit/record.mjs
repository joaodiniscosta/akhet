// What a run of the History job changed in the record: node audit/record.mjs <before> <after>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [before, after] = process.argv.slice(2).map((folder) => ({
  ...JSON.parse(readFileSync(join(folder, 'history.json'), 'utf8')),
  events: JSON.parse(readFileSync(join(folder, 'events.json'), 'utf8')),
}));
const day = (t) => new Date(t * 1000).toISOString().slice(0, 10);
for (const [name, h] of Object.entries({ before, after })) {
  const items = Object.values(h.items);
  console.log(
    `RECORD ${name}: version ${h.version ?? 1}, ${h.times.length} times, ${items.length} exits, ${h.events.length} events`,
  );
  for (const chain of [1, 8453]) {
    const mine = items.filter((v) => v.chain === chain);
    const days = [...new Set(h.times.filter((_, i) => mine.some((v) => v.log[i] !== '.')).map(day))];
    console.log(`RECORD   chain ${chain}: ${mine.length} exits, answers on ${days.length} days, from ${days[0]}`);
  }
  const ragged = items.filter((v) => v.log.length !== h.times.length).length;
  if (ragged || h.times.some((t, i) => i && t <= h.times[i - 1])) throw new Error(`${name} is damaged`);
}
// Everything measured live has to be there still, and the past of Ethereum too.
let lost = 0;
for (const [key, item] of Object.entries(before.items))
  before.times.forEach((t, i) => {
    const kept = after.items[key]?.log[after.times.indexOf(t)];
    if ((item.chain === 1 || t >= Date.UTC(2026, 11, 26) / 1000) && kept !== item.log[i]) lost += 1;
  });
if (lost) throw new Error(`${lost} answers were lost or changed`);
console.log('RECORD nothing that was right has changed');
for (const e of after.events.filter((e) => !before.events.some((x) => x.key === e.key && x.time === e.time)))
  console.log('RECORD new event:', e.kind, e.text);
