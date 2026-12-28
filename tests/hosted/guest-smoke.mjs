// Run against two built services with node tests/hosted/guest-smoke.mjs <site origin> <demo origin>.
// Only writes fictional records in the disposable demo. Never attempts a real send.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const [site, demo] = process.argv.slice(2).map(origin => new URL(origin).origin);
assert(site && demo && site !== demo);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  page.setDefaultTimeout(25_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const button = name => page.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const download = async (action, signature) => {
    const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
    assert.equal(await file.failure(), null);
    assert.equal((await readFile(await file.path())).subarray(0, signature.length).toString(), signature);
  };
  const health = async (origin, mode) => {
    const response = await page.request.get(origin + '/api/health');
    assert.equal(response.status(), 200);
    assert.deepEqual(await response.json(), { status: 'ok', mode });
  };
  await health(site, 'live');
  await health(demo, 'demo');
  assert.equal((await page.request.get(site + '/api/demo/enter?section=admin')).status(), 404);
  assert.equal((await page.request.get(demo + '/api/demo/enter?section=unknown')).status(), 404);
  assert.equal((await page.request.get(demo + '/api/demo/enter?section=essence')).status(), 404);
  const retired = /essence[ -]soap|open owner dashboard|preview advertisement|product catalogue|test delivery|send test (email|whatsapp)|cleansing bar/i;
  await page.goto(site);
  assert.doesNotMatch(await page.content(), retired);
  await link('Register Your Business').first().click();
  await page.waitForURL(site + '/register');
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await expect(page.getByText(/Practice registration/)).toHaveCount(0);
  await button('Continue').click();
  await expect(page.locator('form').getByRole('alert')).toContainText('business name');
  await page.goto(site + '/dashboard/admin');
  await page.waitForURL(/\/login(?:\?|$)/);
  await expect(page.locator('body')).not.toContainText('Business registrations');
  await page.goto(site);
  for (const [name, panel, dashboard] of [
    ['Super Admin', 'admin', 'Platform Admin Dashboard'],
    ['Business Owner / Client', 'user', 'Client Dashboard'],
    ['Employee / Operator', 'employee', 'Operator Dashboard'],
  ]) {
    await link(name).click();
    await page.waitForURL(site + '/login?panel=' + panel);
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.locator('main')).toContainText(dashboard);
    await expect(page.locator('[data-demo-role-switcher]')).toHaveCount(0);
    await link('Choose another role').click();
    await page.waitForURL(site + '/#dashboards');
  }
  console.log('All three public account shortcuts require sign-in and keep demo identities separate');
  await link('Explore Demo').first().click();
  await page.waitForURL(site + '/guest');
  const grid = page.getByRole('navigation', { name: 'Demo tools' });
  await expect(grid.locator('section')).toHaveCount(4);
  await expect(page.locator('main button')).toHaveCount(0);
  assert.doesNotMatch(await page.content(), retired);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const urls = new Map(await page.locator('a[href*="/api/demo/enter?section="]').evaluateAll(links =>
    links.map(a => [new URL(a.href).searchParams.get('section'), a.href])));
  assert.equal(urls.size, 16);
  for (const url of urls.values()) assert.equal(new URL(url).origin, demo);
  console.log('Homepage, guest entry, 16 tool links, retired shortcuts and production access checks passed');
  await page.locator('a[href$="section=finder"]').click();
  await page.waitForURL(demo + '/dashboard/employee/codecraft-web/finder?noWebsite=1');
  await expect(page.locator('[data-filter="noWebsite"]')).toHaveAttribute('aria-current', 'true');
  assert((await page.locator('tr[data-website-listed="false"]').count()) > 0);
  await expect(page.locator('tr[data-website-listed="true"]')).toHaveCount(0);
  await download(link('Download Excel'), 'PK');
  await page.getByLabel('Keywords, one per line').fill('Local businesses');
  await page.getByLabel('Locations, one per line').fill('Jaipur');
  await button('Start search').click();
  await page.waitForURL(/finder\?run=/);
  const run = page.locator('[data-run-id]').filter({ hasText: 'Local businesses' });
  await expect(run).toHaveAttribute('data-run-status', 'SUCCEEDED', { timeout: 35_000 });
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await other.goto(site + '/guest');
  assert.doesNotMatch(await other.content(), retired);
  assert(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await other.locator('a[href$="section=finder"]').click();
  await expect(other.locator('[data-run-id]').first()).toBeVisible({ timeout: 15_000 });
  await expect(other.locator('[data-run-id]').filter({ hasText: 'Local businesses' })).toHaveCount(0);
  await page.reload();
  await expect(run).toHaveCount(1);
  console.log('Filtered results, Excel download, background search and browser isolation passed');
  await link('All demo tools').click();
  await page.waitForURL(site + '/guest');
  for (const [key, url] of urls) {
    const result = await page.goto(url);
    assert.equal(result.status(), 200, key);
    assert(page.url().startsWith(demo + '/dashboard/'), key);
    await expect(page.locator('[data-mode-banner="demo"]')).toBeVisible();
    await expect(page.locator('h1').first()).toBeVisible();
    const heading = await page.locator('h1').first().innerText();
    assert.doesNotMatch(await page.content(), /essence[ -]soap/i);
    assert.doesNotMatch(heading, /error|not found|something went wrong|not available/i);
    console.log(key, heading);
  }
  await page.goto(urls.get('quotes'));
  await link('New quotation').first().click();
  await page.getByLabel('Lead', { exact: true }).selectOption({ index: 1 });
  await button('Use this lead').click();
  await expect(page.getByRole('heading', { name: /^Quotation for / })).toBeVisible({ timeout: 15_000 });
  if (!await page.getByRole('button', { name: /^Remove / }).count()) {
    await page.getByLabel('Add a service').selectOption({ index: 1 });
    await button('Add').click();
  }
  await page.getByLabel('Scope of work').fill('Prepare the selected service for the client.');
  await page.getByLabel('Timeline').fill('Two days');
  await button('Create draft quotation').click();
  await button('Approve v1').click();
  await expect(page.locator('[data-quote-status]').first()).toHaveAttribute('data-quote-status', 'APPROVED', { timeout: 15_000 });
  await expect(async () => {
    await page.reload();
    await expect(page.getByText(/PDF ready/).first()).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await download(button('Download PDF'), '%PDF-');
  console.log('Sample quote creation, approval and PDF download passed');
  // Complete a practice request in one disposable session and check isolation in another.
  await page.goto(demo + '/register');
  await expect(page.getByText(/Practice registration/)).toBeVisible();
  const name = 'Practice Studio ' + Date.now().toString(36);
  await page.getByLabel('Business name', { exact: true }).fill(name);
  await page.getByLabel('Industry').fill('Design');
  await page.getByLabel('Location').fill('Pune');
  await page.getByLabel('Business description').fill('Packaging design');
  await button('Continue').click();
  await page.getByLabel('Owner’s name').fill('Sample Owner');
  await page.getByLabel('Email address').fill('owner@practice.example');
  await page.getByLabel('Contact number').fill('+12025550111');
  await button('Continue').click();
  await button('Skip for now').click();
  await page.getByLabel(/Manual entry/).check();
  await button('Continue').click();
  await button('Skip for now').click();
  assert.equal(page.url(), demo + '/register');
  await button('Submit registration').click();
  await link('Review practice requests').click();
  await page.locator('summary').filter({ hasText: name }).click();
  await other.goto(urls.get('admin'));
  await expect(other.getByText(/Business registrations · 0 pending/)).toBeVisible();
  await expect(other.locator('body')).not.toContainText(name);
  await button('Reject').click();
  await button('Confirm rejection').click();
  await expect(page.getByText('Request rejected. No workspace was created.')).toBeVisible();
  assert.deepEqual(errors, []);
  console.log('Public registration entry, protected admin, isolated practice application and rejection passed');
} finally {
  await browser.close();
}
