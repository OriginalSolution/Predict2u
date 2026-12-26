const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const feeds = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/betagree-feeds-lite.json'), 'utf8'));
const intel = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/betagree-high-odds-intel.json'), 'utf8'));

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 }
];

async function prep(page, mode) {
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.addInitScript(() => {
    try { localStorage.setItem('p2u-age-ok', '1'); } catch (_) {}
  });
  const fulfillFeed = async route => {
    if (mode === 'mock') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(feeds), headers: { 'Access-Control-Allow-Origin': '*' } });
    } else {
      await route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>404</title>', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
  };
  const fulfillIntel = async route => {
    if (mode === 'mock') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(intel), headers: { 'Access-Control-Allow-Origin': '*' } });
    } else {
      await route.fulfill({ status: 404, contentType: 'text/html', body: '<!doctype html><title>404</title>', headers: { 'Access-Control-Allow-Origin': '*' } });
    }
  };
  await page.context().route('https://betagree.com/data/feeds-lite.json', fulfillFeed);
  await page.context().route('https://betagree.com/data/high-odds-intel.json', fulfillIntel);
  return errors;
}

for (const vp of viewports) {
  test(`sportybet codes mock render · ${vp.name}`, async ({ page }) => {
    const errors = await prep(page, 'mock');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/sportybet-codes-today/', { waitUntil: 'domcontentloaded' });
    const root = page.locator('#p2u-betagree-codes');
    await expect(root).toHaveAttribute('data-ba-state', 'ready', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'BetAgree Consensus Codes (8 Modes)' })).toBeVisible();
    await expect(root.locator('[data-ba-code]')).toHaveText('CONFGH1');
    await expect(root.getByText('Kotoko v Hearts of Oak')).toBeVisible();
    await expect(root.locator('.p2u-ba-legs').getByText('Simulated FC SRL')).toHaveCount(0);
    await expect(root.locator('.p2u-ba-legs').getByText('BTTS No')).toHaveCount(0);
    await expect(root.locator('.p2u-ba-legs li')).toHaveCount(3);
    await expect(page.locator('h1')).toContainText('SportyBet booking codes today');
    await expect(page.getByText('DC Shield Goals')).toBeVisible();

    for (const label of ['Safe', 'Balanced', 'Value', 'Odds ↑', 'Odds ↓', 'Kickoff', 'Market', 'BetEX', 'BetKing', 'Streaks']) {
      await root.getByRole('button', { name: label, exact: true }).first().click();
      await expect(root.locator('[data-ba-code]')).not.toHaveText('—');
    }
    await root.getByRole('button', { name: 'Confidence', exact: true }).click();
    await root.getByRole('button', { name: 'Copy Code' }).click();
    await expect(root.getByRole('button', { name: 'Copied' })).toBeVisible();
    await expect(root.getByRole('link', { name: 'Load on SportyBet GH' })).toHaveAttribute('href', /sportybet\.com\/gh\/\?shareCode=CONFGH1/);
    await expect(root.getByRole('link', { name: 'More on BetAgree' })).toHaveAttribute('href', 'https://betagree.com');

    const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(3);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test(`sportybet codes 404 fallback · ${vp.name}`, async ({ page }) => {
    const errors = await prep(page, '404');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/sportybet-codes-today/', { waitUntil: 'domcontentloaded' });
    const root = page.locator('#p2u-betagree-codes');
    await expect(root).toHaveAttribute('data-ba-state', 'fallback');
    await expect(root.getByText('Live BetAgree consensus codes will appear here')).toBeVisible();
    await expect(page.getByText('DC Shield Goals')).toBeVisible();
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test(`high-odds intel mock render · ${vp.name}`, async ({ page }) => {
    const errors = await prep(page, 'mock');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/high-odds/', { waitUntil: 'domcontentloaded' });
    const root = page.locator('#p2u-betagree-intel');
    await expect(root).toHaveAttribute('data-ba-state', 'ready', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'BetAgree High-Odds Market Intel' })).toBeVisible();
    await expect(root.locator('[data-ba-count="value"]')).toHaveText('1');
    await expect(root.locator('[data-ba-count="caution"]')).toHaveText('1');
    await expect(root.locator('[data-ba-count="trap"]')).toHaveText('1');
    await expect(root.getByText('Alanyaspor v Hekimoglu Trabzon')).toBeVisible();
    await expect(root.locator('.p2u-ba-cards').getByText('Virtual City SRL')).toHaveCount(0);
    await expect(root.locator('.p2u-ba-cards').getByText('BTTS No')).toHaveCount(0);
    await root.getByRole('button', { name: 'Verified Value', exact: true }).click();
    await expect(root.getByText('Madura United v Persita Tangerang')).toBeVisible();
    await expect(root.getByText('Alanyaspor v Hekimoglu Trabzon')).toHaveCount(0);
    await root.getByRole('button', { name: 'Market Trap', exact: true }).click();
    await expect(root.getByText('Alanyaspor missing')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'High Odds.' })).toBeVisible();
    await expect(page.locator('#watch-title')).toHaveText('SportyBet codes');

    const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(3);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test(`high-odds intel 404 fallback · ${vp.name}`, async ({ page }) => {
    const errors = await prep(page, '404');
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/high-odds/', { waitUntil: 'domcontentloaded' });
    const root = page.locator('#p2u-betagree-intel');
    await expect(root).toHaveAttribute('data-ba-state', 'fallback');
    await expect(root.getByText('High-odds market notes will appear here')).toBeVisible();
    await expect(page.locator('#watch-title')).toHaveText('SportyBet codes');
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
