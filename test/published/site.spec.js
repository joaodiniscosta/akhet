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

test('the public record opens', async ({ page }) => {
  await page.goto('./#history');
  await expect(page.getByRole('heading', { name: /\d+ of \d+ exits could pay out/ })).toBeVisible();
});
