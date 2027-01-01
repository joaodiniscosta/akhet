// Gives each exit in the public record a page of its own: node scripts/pages.mjs [folder] [address of the record]
// A page is the app itself, with a title and a few dated facts already in it, so a link says what it's about before
// anything runs. The facts are from the day of the build. The app replaces them with what's true now.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMarket, venue } from '../history/format.mjs';
import { RECORD, linkOf, read } from '../src/record.js';
import { mixes, pastOf } from '../src/words.js';

const SITE = 'https://joaodiniscosta.github.io/akhet/';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const named = (e) => (isMarket(e) ? `${e.name} in ${venue(e)}` : e.name);
const network = (e) => (e.chain === 1 ? 'Ethereum' : 'Base');

/** The app's page, made about one exit. Everything that comes from a contract is escaped. */
export function pageOf(app, e, time) {
  const url = `${SITE}v/${linkOf(e.key)}/`;
  const title = `Could you leave ${named(e)} today?`;
  const about = `Akhet simulates the withdrawal, and shows how the exit from ${named(e)} on ${network(e)} went over the last 90 days. No wallet, nothing to sign.`;
  const day = new Date(time * 1000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const past = pastOf(e);
  const set = (html, [what, to]) => {
    if (!what.test(html)) throw new Error(`The app's page changed, and ${what} isn't in it`);
    return html.replace(what, () => to);
  };
  return [
    [/<meta\s+name="description"[^>]*>/, `<meta name="description" content="${esc(about)}" />`],
    [/<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(title)}" />`],
    [/<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(about)}" />`],
    [
      /<meta\s+property="og:url"[^>]*>/,
      `<meta property="og:url" content="${url}" />\n    <link rel="canonical" href="${url}" />`,
    ],
    [
      /<div id="root"><\/div>/,
      `<div id="root"><main class="page"><h1>${esc(title)}</h1><p>${esc(venue(e))}, ${network(e)}. ${past ? `Up to ${day}: ${esc(past)}` : ''}</p></main></div>`,
    ],
  ]
    .reduce(set, app)
    .replaceAll(/(src|href)="\.\//g, '$1="../../');
}

/** What has a page: everything that's still followed. A name that could pass for another doesn't get a headline. */
export const worthy = (e) => !e.left && e.now && !mixes(e.name);

export function write(folder, history) {
  const app = readFileSync(join(folder, 'index.html'), 'utf8');
  const { exits, times } = read(history);
  const mine = exits.filter(worthy);
  for (const e of mine) {
    const at = join(folder, 'v', linkOf(e.key));
    mkdirSync(at, { recursive: true });
    writeFileSync(join(at, 'index.html'), pageOf(app, e, times.at(-1)));
  }
  return mine.map((e) => `v/${linkOf(e.key)}/`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder = 'dist', record = RECORD] = process.argv.slice(2);
  const app = readFileSync(join(folder, 'index.html'), 'utf8');
  // What has no page of its own opens the app too, so a link to an exit that joined later still works.
  writeFileSync(join(folder, '404.html'), app.replaceAll(/(src|href)="\.\//g, '$1="/akhet/'));
  let pages = [];
  try {
    const response = await fetch(`${record}history.json`, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`it answered ${response.status}`);
    pages = write(folder, await response.json());
  } catch (e) {
    console.warn(`The record didn't load (${e.message}), so there are no pages for single exits in this build.`);
  }
  const all = ['', 'fluid/', ...pages];
  writeFileSync(
    join(folder, 'sitemap.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map((p) => `<url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`,
  );
  console.log(`${pages.length} pages for single exits`);
}
