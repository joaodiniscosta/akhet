// The published site with the real chains, as somebody who opens it. The answers change, so only their shape is checked.
import { expect, test } from '@playwright/test';

const TREASURY = '0x464C71f6c2F760DdA6093dCB91C24c39e5d6e18c'; // Aave's own
const SUM = /\$[\d.,]+[KMB]? (of \$[\d.,]+[KMB]? )?(could leave|found)/;

test.beforeEach(({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  // A node that fails is part of the app's life. One that the page itself doesn't allow is a mistake in index.html.
  page.on('console', (m) => /content security policy/i.test(m.text()) && page.errors.push(m.text()));
});
test.afterEach(({ page }) => expect(page.errors).toEqual([]));

// GitHub keeps more than one copy of the site. On 2 January 2027 one of them was saved with empty files, and a third of
// the answers were blank. If it happens again, run the deploy job again: that saves new copies.
test('every file arrives whole', async ({ request }) => {
  const get = (file, encoding) => request.get(`./${file}`, { headers: { 'accept-encoding': encoding } });
  const pages = ['', 'fluid/', 'v/'];
  const files = new Set([...pages, 'akhet.svg', 'share.jpg', 'sitemap.xml']);
  for (const from of pages)
    for (const [asset] of (await (await get(from, 'gzip')).text()).matchAll(/assets\/[\w.-]+/g)) files.add(asset);
  for (const style of [...files].filter((file) => file.endsWith('.css')))
    for (const [, font] of (await (await get(style, 'gzip')).text()).matchAll(/url\(\.\/([\w.-]+)\)/g))
      files.add(`assets/${font}`);
  expect(files.size).toBeGreaterThan(10);
  // Each encoding is stored apart, so asking for both finds more of the copies.
  const empty = [];
  for (const file of files)
    for (const encoding of ['gzip', 'identity']) {
      const answer = await get(file, encoding);
      if (!answer.ok() || !(await answer.body()).length) empty.push(`${file}, ${encoding}`);
    }
  expect(empty).toEqual([]);
});

test('the front page reads Aave’s market', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: /\$[\d.]+B of \$[\d.]+B in Aave could leave now/ })).toBeVisible();
});

test('Aave’s treasury is checked in under a minute', async ({ page }) => {
  await page.goto(`./#${TREASURY}`);
  await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: SUM })).toBeVisible();
  const [, count] = (await page.getByRole('button', { name: /^All \d+$/ }).textContent()).match(/(\d+)/);
  expect(Number(count)).toBeGreaterThan(50);
});

test('a vault can be tested with an amount, from its own page', async ({ page }) => {
  const sitemap = await (await page.request.get('./sitemap.xml')).text();
  const [vault] = sitemap.match(/v\/ethereum-0x[0-9a-f]{40}\//g);
  const html = await (await page.request.get(`./${vault}`)).text();
  expect(html).toContain('<h1>Could you leave ');
  await page.goto(`./${vault}`);
  await expect(page.getByRole('heading', { name: /\$10,000 could(n’t)? leave now/ })).toBeVisible();
});

test('the list has a link to every page', async ({ page }) => {
  const sitemap = await (await page.request.get('./sitemap.xml')).text();
  await page.goto('./v/');
  await expect(page.locator('main li a')).toHaveCount(sitemap.match(/\/v\/[^<]+/g).length);
});

test('the article opens', async ({ page }) => {
  await page.goto('./fluid/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('almost five days');
});

test('the public record opens', async ({ page }) => {
  await page.goto('./#history');
  await expect(page.getByRole('heading', { name: /\d+ of \d+ exits could pay out/ })).toBeVisible();
});
