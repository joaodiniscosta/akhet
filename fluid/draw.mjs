// Draws the measurements into the article: node fluid/draw.mjs. The page itself runs no script.
import { readFileSync, writeFileSync } from 'node:fs';
import { dollars } from '../src/format.js';

const here = (name) => new URL(name, import.meta.url);
const rows = JSON.parse(readFileSync(here('exits.json'), 'utf8'));
const DAY = 86400;
const noon = rows.filter((r) => r.time % DAY === DAY / 2);
const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const TOP = 19e6; // the scale, the same above and below the line
const BOTTOM = 38e6;
const at = (date) => ((noon.findIndex((r) => day(r.time) === date) + 0.5) / noon.length) * 100;
const part = (n, of) => `${Math.round((n / of) * 1000) / 10}%`;

const columns = noon
  .map(
    (r) =>
      `<i title="${day(r.time)}: ${dollars(r.most)} of ${dollars(r.deposited)}" style="--up: ${part(r.most, TOP)}; --down: ${part(r.deposited - r.most, BOTTOM)}"></i>`,
  )
  .join('\n        ');
const marks = [
  ['30 Oct', at('30 Oct')],
  ['16 Nov', at('16 Nov')],
  ['6 to 10 Dec', at('8 Dec')],
]
  .map(([name, x]) => `<span style="left: ${Math.round(x * 10) / 10}%">${name}</span>`)
  .join('\n        ');
const months = ['2 Oct', '1 Nov', '1 Dec', day(noon.at(-1).time)]
  .map(
    (name, i, all) =>
      `<span style="left: ${i === all.length - 1 ? 100 : i ? Math.round(at(name) * 10) / 10 : 0}%">${name}</span>`,
  )
  .join('\n        ');
const chart = `<div class="marks" aria-hidden="true">
        ${marks}
      </div>
      <div class="over-time" role="img" aria-label="How much could leave at noon of each of ${noon.length} days. Most days between $4 million and $15 million, $487,841 on 30 October, $44,713 on 16 November, and under $1,000 from 6 to 10 December.">
        ${columns}
      </div>
      <div class="marks" aria-hidden="true">
        ${months}
      </div>`;
const table = rows
  .map(
    (r) =>
      `<tr><th scope="row">${new Date(r.time * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })}</th><td class="n">${dollars(r.deposited)}</td><td class="n">${dollars(r.most)}</td></tr>`,
  )
  .join('\n          ');
const page = here('index.html');
const put = (html, name, text) => {
  const [from, to] = [`<!-- ${name} -->`, `<!-- /${name} -->`];
  if (!html.includes(from) || !html.includes(to)) throw new Error(`There's no place for the ${name}`);
  return html.slice(0, html.indexOf(from) + from.length) + `\n      ${text}\n      ` + html.slice(html.indexOf(to));
};
writeFileSync(page, put(put(readFileSync(page, 'utf8'), 'chart', chart), 'table', table));
