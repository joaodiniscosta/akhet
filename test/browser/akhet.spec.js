// The built app against a made-up network, so every answer is known. Nothing here reaches the internet.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { encodeAbiParameters } from 'viem';
import { OWNER } from '../fake.js';
import { answer } from '../server.mjs';
import { listOf, pageOf } from '../../scripts/pages.mjs';
import { read } from '../../src/record.js';

const check = async (page, address = OWNER) => {
  await page.getByRole('textbox', { name: 'Ethereum or Base address, ENS name or vault link' }).fill(address);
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

test('Aave’s market is read when it’s shown, also if another page came first', async ({ page }) => {
  for (const place of ['./#history', './#not-a-page']) {
    await page.goto(place);
    await page.getByRole('link', { name: 'Check', exact: true }).click();
    await expect(heading(page, /in Aave could leave now/)).toBeVisible();
    await page.goto('about:blank'); // the next one would only change what's after the #
  }
});

test('the page opens without waiting for the network, and the sun goes under when it answers', async ({ page }) => {
  let answers;
  const held = new Promise((go) => (answers = go));
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      await held;
      await route.fallback();
    },
  );
  await page.goto('./');
  await expect(page.locator('.dawn')).toHaveCount(0, { timeout: 3000 });
  await expect(heading(page, 'Reading how much could leave Aave now')).toBeVisible();
  const horizon = page.locator('.horizon');
  const { y } = await horizon.boundingBox();
  await expect(horizon.locator('.sun')).toHaveCSS('opacity', '1');
  answers();
  await expect(heading(page, /in Aave could leave now/)).toBeVisible();
  await expect(horizon.locator('.sun')).toHaveCSS('opacity', '0');
  expect(Math.abs((await horizon.boundingBox()).y - y)).toBeLessThan(1); // and the horizon stays where it was
});

test('the links on the page of a vault don’t load the app again', async ({ page, request }) => {
  const { exits, times } = read(JSON.parse(await answer('history.json')));
  const html = pageOf(await (await request.get('./')).text(), exits[0], times.at(-1));
  await page.route(`**/v/ethereum-${PRIME}/`, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(`./v/ethereum-${PRIME}/`);
  const vault = heading(page, '$10,000 could leave now');
  await expect(vault).toBeVisible();
  await page.evaluate(() => (window.same = true));
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(heading(page, /exits could pay out/)).toBeVisible();
  expect(page.url()).toMatch(/localhost:4173\/#history$/);
  await page.goBack();
  await expect(vault).toBeVisible();
  await page.getByRole('link', { name: 'Akhet', exact: true }).click();
  await expect(heading(page, /in Aave could leave now/)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue('');
  expect(await page.evaluate(() => window.same)).toBe(true);
});

test('with less motion asked for, everything is there without it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('./');
  await expect(heading(page, /in Aave could leave now/)).toBeVisible();
  await expect(page.locator('.dawn')).toHaveCount(0);
  await expect(page.locator('.horizon .sun')).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length))
    .toBe(0);
});

test('what’s further down comes up when it’s reached, and is never left out', async ({ page }) => {
  const hidden = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('main *')].filter((e) => {
          const { top, bottom, height } = e.getBoundingClientRect();
          return (
            e.checkVisibility() &&
            height &&
            bottom > 1 &&
            top < innerHeight - 1 &&
            getComputedStyle(e).opacity === '0' &&
            !e.closest('.sun')
          );
        }).length,
    );
  for (const [place, last] of [
    ['./#method', 'What it doesn’t check'],
    ['./#history', 'Get told when one closes'],
    ['./fluid/', 'How I measured it'],
  ]) {
    await page.goto('about:blank');
    await page.goto(place);
    const title = heading(page, last);
    const block = title.locator('xpath=ancestor-or-self::*[@data-rise]').last();
    await expect(block).toHaveCSS('opacity', '0');
    await page.emulateMedia({ media: 'print' });
    await expect(block).toHaveCSS('opacity', '1');
    await page.emulateMedia({ media: 'screen' });
    // A jump to the end, past everything in between, and back up.
    for (const to of ['end', 'title', 'start']) {
      if (to === 'title') await title.scrollIntoViewIfNeeded();
      else await page.evaluate((y) => scrollTo(0, y), to === 'end' ? 1e6 : 0);
      await expect.poll(hidden).toBe(0);
    }
  }
  await page.locator('summary').click(); // the rows of every measurement were folded away
  const row = page.locator('details tbody tr').last();
  await row.scrollIntoViewIfNeeded();
  await expect(row).toHaveCSS('opacity', '1');
  await expect.poll(hidden).toBe(0);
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

const PRIME = '0x0000000000000000000000000000000000003001'; // Steakhouse Prime USDC, with $50,123 in cash
const APEX = '0x0000000000000000000000000000000000003002'; // Hyperithm USDC Apex, closed for a month

test('a vault can be tested with any amount before depositing', async ({ page }) => {
  await page.goto('./');
  await check(page, `https://app.morpho.org/ethereum/vault/${PRIME}/steakhouse-prime-usdc`);
  await expect(heading(page, '$10,000 could leave now')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#ethereum-${PRIME}$`));
  const panel = page.getByRole('region', { name: /could/ });
  await expect(panel).toContainText('Steakhouse Prime USDC, Morpho, Ethereum');
  await expect(panel).toContainText(PRIME); // all of it, because another address can look like it
  await page.getByRole('button', { name: '$100,000' }).click();
  await expect(heading(page, /Only \$50,12\d of \$100,000 could leave now/)).toBeVisible();
  await expect(panel).toContainText('doesn’t hold enough free cash');
  await page.getByRole('textbox', { name: 'Another amount' }).fill('25k');
  await page.getByRole('button', { name: 'Try it' }).click();
  await expect(heading(page, '$25,000 could leave now')).toBeVisible();
  await page.getByRole('textbox', { name: 'Another amount' }).fill('9m');
  await page.getByRole('button', { name: 'Try it' }).click();
  await expect(panel).toContainText('Only $4.00M is deposited here in all');
});

test('the address of a vault opens the vault, and what it holds itself is one step away', async ({ page }) => {
  await page.goto('./');
  await check(page, APEX);
  await expect(heading(page, '$10,000 couldn’t leave now, and neither could less')).toBeVisible();
  await expect(page.getByText('The $100,000 exit has been closed for 29 days.')).toBeVisible();
  await page.getByRole('link', { name: 'See what the vault itself has deposited' }).click();
  await expect(heading(page, /^No deposits found/)).toBeVisible();
  await expect(page.getByText('address-0x')).toHaveCount(0); // that's for the address bar
  await page.goBack();
  await expect(heading(page, '$10,000 couldn’t leave now, and neither could less')).toBeVisible();
});

test('the record links to each vault, and somebody stuck reads how long it took before', async ({ page }) => {
  await page.goto('./#history');
  await page.getByRole('link', { name: 'Hyperithm USDC Apex' }).first().click();
  await expect(heading(page, '$10,000 couldn’t leave now, and neither could less')).toBeVisible();
  await check(page);
  await page.getByRole('button', { name: '28,550 USDC' }).click();
  await expect(page.locator('.fold.is-open')).toContainText('has been closed for 29 days');
});

test('the page of a vault says what it’s about before the app runs, and then tests it', async ({ page, request }) => {
  const app = await (await request.get('./')).text();
  const { byKey, times } = read(JSON.parse(await answer('history.json')));
  const html = pageOf(app, byKey.get(`ethereum:${PRIME}`), times.at(-1));
  expect(html).toContain('<h1>Could you leave Steakhouse Prime USDC today?</h1>');
  await page.route(`**/v/ethereum-${PRIME}/`, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  const refused = [];
  page.on('console', (m) => m.type() === 'error' && refused.push(m.text()));
  await page.goto(`./v/ethereum-${PRIME}/`);
  await expect(heading(page, '$10,000 could leave now')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Could you leave Steakhouse Prime USDC today?');
  expect(refused).toEqual([]); // what it says to search engines isn't a script, so the policy lets it be
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(/localhost:\d+\/#history$/);
  await expect(heading(page, /exits could pay out/)).toBeVisible();
});

test('every page is one link away, and a name from a contract stays a name', async ({ page, request }) => {
  const { exits, times } = read(JSON.parse(await answer('history.json')));
  const bad = { ...exits[0], key: `1:0x${'f'.repeat(40)}`, name: '</script><img src=x onerror=alert(1)>"&' };
  const app = await (await request.get('./')).text();
  const html = pageOf(app, bad, times.at(-1));
  expect(html).not.toContain('<img');
  const trail = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)[1]);
  expect(trail.itemListElement[2].name).toContain(bad.name);
  const list = listOf(await (await request.get('./fluid/')).text(), [bad, ...exits]);
  expect(list).not.toContain('<img');
  await page.route('**/v/', (route) => route.fulfill({ contentType: 'text/html', body: list }));
  await page.goto('./');
  await page.getByRole('link', { name: 'All vaults' }).click();
  await expect(page.locator('main li a')).toHaveCount(exits.length + 1);
  await expect(page.locator(`main a[href="ethereum-${PRIME}/"]`)).toHaveText('Steakhouse Prime USDC');
  await page.getByRole('link', { name: 'Akhet', exact: true }).click();
  await expect(heading(page, /in Aave could leave now/)).toBeVisible();
});

test('the article’s figures are the ones that were measured', async ({ page }) => {
  await page.goto('./fluid/');
  const rows = JSON.parse(readFileSync(new URL('../../fluid/exits.json', import.meta.url), 'utf8'));
  await expect(page.locator('.over-time i')).toHaveCount(rows.filter((r) => r.time % 86400 === 43200).length);
  const december = rows.filter((r) => r.time > Date.UTC(2026, 11, 1) / 1000 && r.most < 10_000);
  await expect(page.locator('main')).toContainText(`I measured the closed exit ${december.length} times`);
  await expect(page.locator('main')).toContainText(`In ${december.filter((r) => r.most < 1).length} of those`);
  await expect(page.locator('main')).toContainText(`at ${rows.length} blocks`);
  await page.getByRole('link', { name: 'Try this vault with your own amount' }).click();
  await expect(page).toHaveURL(/#ethereum-0x273d/);
});

test('an address with no vault and no deposits says so', async ({ page }) => {
  await page.goto(`./#base-${PRIME}`);
  await expect(heading(page, 'There’s no vault or market at this address')).toBeVisible();
});

test('what isn’t an address gets an explanation', async ({ page }) => {
  await page.goto('./');
  await check(page, '0x1234');
  await expect(page.getByRole('alert')).toContainText('That isn’t an address');
});

test('nothing is wider than the screen, and all of it is accessible', async ({ page, request }) => {
  test.slow(); // nine pages, one after another
  await page.emulateMedia({ reducedMotion: 'reduce' }); // what’s below the screen is there from the start, so it’s checked too
  const list = listOf(
    await (await request.get('./fluid/')).text(),
    read(JSON.parse(await answer('history.json'))).exits,
  );
  await page.route('**/v/', (route) => route.fulfill({ contentType: 'text/html', body: list }));
  for (const [name, hash, ready] of [
    ['the front page', '', /in Aave could leave now/],
    ['a result', OWNER, /of \$313,320 could leave now/],
    ['a vault', `ethereum-${PRIME}`, /\$10,000 could leave now/],
    ['a closed vault', `ethereum-${APEX}`, /couldn’t leave now/],
    ['History', 'history', /exits could pay out/],
    ['About', 'about', /./],
    ['Method', 'method', /./],
    ['the article', 'fluid/', /almost five days/],
    ['the list', 'v/', /Every vault and market/],
  ]) {
    await page.goto('about:blank');
    await page.goto(hash.endsWith('/') ? `./${hash}` : `./#${hash}`);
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
