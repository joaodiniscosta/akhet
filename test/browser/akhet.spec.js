// The built app against a made-up network, so every answer is known. Nothing here reaches the internet.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { encodeAbiParameters } from 'viem';
import { OWNER } from '../fake.js';
import { answer } from '../server.mjs';

const check = async (page, address = OWNER) => {
  await page.getByRole('textbox', { name: 'Ethereum or Base address, or ENS name' }).fill(address);
  await page.getByRole('button', { name: 'Check', exact: true }).click();
};
const heading = (page, name) => page.getByRole('heading', { name });

test.beforeEach(async ({ page }) => {
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(m.text()));
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      const request = route.request();
      const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
      await route.fulfill({ headers, body: await answer(request.url(), request.postData()) });
    },
  );
});

test.afterEach(({ page }) => expect(page.errors).toEqual([]));

test('the front page says how much could leave Aave', async ({ page }) => {
  await page.goto('./');
  await expect(heading(page, '$12.4B of $29.3B in Aave could leave now')).toBeVisible();
});

test('an address is checked, and each deposit says why it can’t leave', async ({ page }) => {
  await page.goto('./');
  await check(page);
  await expect(heading(page, '$159,523 of $313,320 could leave now')).toBeVisible();
  const row = (name) => page.getByRole('row', { name });
  await expect(row(/Steakhouse Prime USDC/)).toContainText('40%');
  await expect(row(/Hyperithm USDC Apex/)).toContainText('No free cash');
  await expect(row(/EVK Vault/)).toContainText('Paused');
  await expect(row(/Free money vault/)).toContainText('Unrecognised');
  await expect(row(/A vault with a queue/)).toContainText('No answer'); // it says yes and pays nothing

  const deposit = page.getByRole('button', { name: '125,000 USDC' });
  await deposit.click();
  await expect(deposit).toHaveAttribute('aria-expanded', 'true');
  // An address made to look like another shares its first and last characters, so all of it has to be there.
  const steps = page.locator('.fold.is-open li', { hasText: 'before you sign' });
  await expect(steps).toContainText(OWNER);
  await expect(steps).toContainText('isn’t your own wallet');
  await page.getByRole('button', { name: 'Stuck 7' }).click();
  await expect(row(/Gauntlet WETH Prime/)).toHaveCount(0);
});

test('the second way out says who gets paid, and what can change before it’s sent', async ({ page }) => {
  await page.goto('./');
  await check(page);
  await page.getByRole('button', { name: /^Second way out/ }).click();
  await page.locator('.results .expand').first().click();
  const last = page.locator('.fold.is-open ol').first().locator('li').last();
  await expect(last).toContainText(OWNER);
  await expect(last).toContainText('If the penalty has gone up');
});

test('a link to an address opens its result, and Back returns to it from another page', async ({ page }) => {
  await page.goto(`./#${OWNER}`);
  await expect(heading(page, '$159,523 of $313,320 could leave now')).toBeVisible();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(heading(page, '13 of 16 exits could pay out $100,000 now')).toBeVisible();
  await page.goBack();
  await expect(heading(page, '$159,523 of $313,320 could leave now')).toBeVisible();
});

test('a name that two nodes resolve differently is not used', async ({ page }) => {
  const other = '0x2222222222222222222222222222222222222222';
  const says = (address) => {
    const inner = encodeAbiParameters([{ type: 'address' }], [address]);
    return encodeAbiParameters([{ type: 'bytes' }, { type: 'address' }], [inner, other]);
  };
  const lie = (address) => async (route) => {
    const body = JSON.parse(route.request().postData());
    if (!JSON.stringify(body).toLowerCase().includes('eeeeeeee14d718c2b47d9923deab1335e144eeee'))
      return route.fallback();
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: body.id, result: says(address) }),
    });
  };
  await page.route('https://ethereum-rpc.publicnode.com/**', lie(other));
  await page.route('https://eth.drpc.org/**', lie(OWNER));
  await page.goto('./');
  await check(page, 'treasury.eth');
  await expect(page.getByRole('alert')).toContainText('different addresses');
  await page.route('https://ethereum-rpc.publicnode.com/**', lie(OWNER));
  await check(page, 'treasury.eth');
  await expect(heading(page, '$159,523 of $313,320 could leave now')).toBeVisible();
});

test('what isn’t an address gets an explanation', async ({ page }) => {
  await page.goto('./');
  await check(page, '0x1234');
  await expect(page.getByRole('alert')).toContainText('That isn’t an address');
});

test('nothing is wider than the screen, and all of it is accessible', async ({ page }) => {
  for (const [name, hash, ready] of [
    ['the front page', '', /in Aave could leave now/],
    ['a result', OWNER, /of \$313,320 could leave now/],
    ['History', 'history', /exits could pay out/],
    ['About', 'about', /./],
    ['Method', 'method', /./],
  ]) {
    await page.goto('about:blank');
    await page.goto(`./#${hash}`);
    await expect(
      page.locator('main').getByRole('heading', { name: ready }).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-dawn'); // the page has opened
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${name}, ${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  }
});
