// Gives each exit in the public record a page of its own: node scripts/pages.mjs [folder] [address of the record]
// A page is the app itself, with a title and a few dated facts already in it, so a link says what it's about before
// anything runs. The facts are from the day of the build. The app replaces them with what's true now.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMarket, venue } from '../history/format.mjs';
import { RECORD, linkOf, named, read } from '../src/record.js';
import { mixes, pastOf } from '../src/words.js';

const SITE = 'https://joaodiniscosta.github.io/akhet/';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const network = (e) => (e.chain === 1 ? 'Ethereum' : 'Base');

/** Makes a page that exists about something else: what it says to search engines and in previews, and its content. */
function remade(html, { url, title, about, what, content }) {
  return [
    [/<meta\s+name="description"[^>]*>/, `<meta name="description" content="${esc(about)}" />`],
    [/<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}" />`],
    [/<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(title)}" />`],
    [/<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(about)}" />`],
    [/<meta\s+property="og:url"[^>]*>/, `<meta property="og:url" content="${url}" />`],
    [what, content],
  ].reduce((page, [from, to]) => {
    if (!from.test(page)) throw new Error(`The page changed, and ${from} isn't in it`);
    return page.replace(from, () => to);
  }, html);
}

/** The app's page, made about one exit. Everything that comes from a contract is escaped. */
export function pageOf(app, e, time) {
  const url = `${SITE}v/${linkOf(e.key)}/`;
  const title = `Could you leave ${named(e)} today?`;
  const day = new Date(time * 1000).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const past = pastOf(e);
  // Where the page is, for the line above a search result.
  const trail = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Akhet', item: SITE },
      { '@type': 'ListItem', position: 2, name: 'Vaults and markets', item: `${SITE}v/` },
      { '@type': 'ListItem', position: 3, name: named(e) },
    ],
  }).replaceAll('<', '\\u003c');
  return remade(app, {
    url,
    title,
    about: `Akhet simulates the withdrawal, and shows how the exit from ${named(e)} on ${network(e)} went over the last 90 days. No wallet, nothing to sign.`,
    what: /<div id="root"><\/div>/,
    content: `<script type="application/ld+json">${trail}</script>
    <div id="root"><main class="page"><h1>${esc(title)}</h1><p>${esc(venue(e))}, ${network(e)}. ${past ? `Up to ${day}: ${esc(past)}` : ''}</p></main></div>`,
  }).replaceAll(/(src|href)="\.\//g, '$1="../../');
}

/** One page with a link to each of the others, made from the article's, which doesn't need the app. */
export const listOf = (article, exits) =>
  remade(article, {
    url: `${SITE}v/`,
    title: 'Every vault and market that Akhet follows',
    about: 'The vaults and lending markets on Ethereum and Base whose exit Akhet tries several times a day.',
    what: /<article[\s\S]*<\/article>/,
    content: `<article class="page story">
        <h1>Every vault and market that Akhet follows</h1>
        <p>Akhet tries to leave each of these several times a day. Open one to try your own amount.</p>
        ${['Ethereum', 'Base']
          .map((name) => {
            const mine = exits.filter((e) => network(e) === name).sort((a, b) => named(a).localeCompare(named(b)));
            return `<h2>${name}</h2>\n<ul>\n${mine.map((e) => `<li><a href="${linkOf(e.key)}/">${esc(named(e))}</a>${isMarket(e) ? '' : `, ${esc(venue(e))}`}</li>`).join('\n')}\n</ul>`;
          })
          .join('\n')}
      </article>`,
  }).replace(/<title>.*<\/title>/, '<title>Akhet</title>');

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
  const article = readFileSync(join(folder, 'fluid', 'index.html'), 'utf8');
  writeFileSync(join(folder, 'v', 'index.html'), listOf(article, mine));
  const day = new Date(times.at(-1) * 1000).toISOString().slice(0, 10);
  return ['v/', ...mine.map((e) => `v/${linkOf(e.key)}/`)].map((at) => ({ at, day }));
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
  const all = [{ at: '' }, { at: 'fluid/' }, ...pages];
  const entry = ({ at, day }) => `<url><loc>${SITE}${at}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`;
  writeFileSync(
    join(folder, 'sitemap.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map(entry).join('\n')}\n</urlset>\n`,
  );
  console.log(`${all.length} pages in the sitemap`);
}
