// Takes the measurements before a day out of the record, so that they're made again: node history/forget.mjs data 2026-12-26
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { forget } from './format.mjs';

const [folder, day] = process.argv.slice(2);
const before = Date.parse(day) / 1000;
if (!folder || !Number.isFinite(before)) throw new Error('Say which folder and which day, such as data 2026-12-26');
const file = join(folder, 'history.json');
const history = JSON.parse(readFileSync(file, 'utf8'));
const kept = forget(history, before);
writeFileSync(file, JSON.stringify(kept));
console.log(`${history.times.length - kept.times.length} measurements taken out, ${kept.times.length} kept`);
