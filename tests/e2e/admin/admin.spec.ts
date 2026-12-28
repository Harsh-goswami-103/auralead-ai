/**
 * R33 / R46 (T29) end to end against the built apps of the T09 harness.
 *
 * LIVE (the harness's empty LIVE app: no seed, no test control). The first project to run does the
 * whole onboarding once: the operator runs `npm run admin:bootstrap` (ADR-68) against the LIVE data
 * dir and opens the printed link; the first administrator creates a workspace in the browser and
 * copies the owner's single-use invite link; the owner joins through it and lands in the Client
 * panel on the new, empty workspace, and the used link no longer works. The administrator creates
 * a password reset link for the owner (shown once); the owner sets a new password through it and
 * signs in with it. The audit log finds the creation without either link, and the workspace's
 * audited view opens with its banner after a reason.
 *   The credential routes (invite accept, reset, login) are rate limited per client address, and
 * every project shares this one LIVE app and address, so the onboarding runs once per harness run:
 * it leaves the administrator's browser state in the LIVE data dir, and every later project signs
 * in with that state and re-checks the same installation's admin pages at its own viewport.
 *
 * DEMO: the Super admin persona sees the seeded people and workspaces and cannot change the role
 * of a role-switcher persona (gated with its reason).
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { parse } from 'dotenv';
import { HARNESS_STATE_FILE } from '../support/state';
import { baseEnv } from '../support/start-app';

const REPO_ROOT = process.env.E2E_REPO_ROOT ?? process.cwd();
const ADMIN_EMAIL = 'founder@e2e-live.example';
const ADMIN_PASSWORD = 'founder long passphrase 2026';
const OWNER_NAME = 'Meera Iyer';

type LiveApp = { baseURL: string; dataDir: string };
type Onboarded = { name: string; slug: string; ownerEmail: string; storageState: Awaited<ReturnType<BrowserContext['storageState']>> };

function liveApp(): LiveApp {
  if (!existsSync(HARNESS_STATE_FILE)) throw new Error('harness state file missing: run through the T09 harness');
  const state = JSON.parse(readFileSync(HARNESS_STATE_FILE, 'utf8')) as { apps: Array<{ mode: string; baseURL: string; dataDir: string }> };
  const app = state.apps.find((a) => a.mode === 'live');
  if (!app) throw new Error('no LIVE app in the harness state');
  return { baseURL: app.baseURL, dataDir: app.dataDir };
}

const onboardedFile = (app: LiveApp) => path.join(app.dataDir, 'e2e-admin-onboarded.json');

function readOnboarded(app: LiveApp): Onboarded | null {
  const file = onboardedFile(app);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Onboarded) : null;
}

/** `npm run admin:bootstrap -- <args>` against the LIVE app's data dir, the way an operator runs it. */
function bootstrap(app: LiveApp, args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  const generated = parse(readFileSync(path.join(app.dataDir, '.env'), 'utf8'));
  const env: Record<string, string> = {
    ...baseEnv(),
    ...generated,
    APP_MODE: 'live',
    NEXT_PUBLIC_APP_MODE: 'live',
    APP_ORIGIN: app.baseURL,
    AURALEAD_DATA_DIR: path.join(app.dataDir, 'data'),
    DATABASE_URL: '',
    AURALEAD_TEST_CONTROL: '0',
    LOG_LEVEL: 'warn',
  };
  const loader = pathToFileURL(path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'loader.mjs')).href;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', loader, path.join(REPO_ROOT, 'scripts', 'admin-bootstrap.ts'), ...args], {
      cwd: REPO_ROOT,
      env: env as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => (err += c.toString('utf8')));
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code, out, err }));
  });
}

const linkIn = (text: string, kind: 'invite' | 'reset') => {
  const m = new RegExp(`(https?://\\S+/${kind}/[A-Za-z0-9_-]{43})`).exec(text);
  if (!m) throw new Error(`no ${kind} link in: ${text}`);
  return m[1]!;
};

async function signInWithPassword(page: Page, email: string, password: string, landing: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL(`**${landing}`);
}

/** The first administrator of the fresh LIVE install (or, after an earlier failed run, the same one through the break-glass reset). */
async function signInFirstAdmin(page: Page, app: LiveApp) {
  const first = await bootstrap(app, ['--email', ADMIN_EMAIL]);
  if (first.code === 0) {
    await page.goto(linkIn(first.out, 'invite'));
    await page.getByLabel('Your name').fill('Founder Admin');
    await page.getByLabel('Password').fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Join' }).click();
    await page.waitForURL('**/dashboard/admin');
    return;
  }
  expect(first.err).toMatch(/administrator already exists/);
  const recover = await bootstrap(app, ['--email', ADMIN_EMAIL, '--recover']);
  expect(recover.code, recover.err).toBe(0);
  await page.goto(linkIn(recover.out, 'reset'));
  await page.getByLabel('New password').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Set password' }).click();
  await page.waitForURL('**/login');
  await signInWithPassword(page, ADMIN_EMAIL, ADMIN_PASSWORD, '/dashboard/admin');
}

async function onboard(browser: Browser, app: LiveApp, run: string): Promise<Onboarded> {
  const slug = `e2e-${run}`.slice(0, 48).replace(/-+$/, '');
  const name = `Kaveri Yoga ${run}`;
  const ownerEmail = `owner-${run}@kaveri.example`;

  const context = await browser.newContext({ baseURL: app.baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
  const admin = await context.newPage();
  await signInFirstAdmin(admin, app);

  // Create the workspace; the owner's invite link is shown once.
  await admin.goto('/dashboard/admin/workspaces');
  await expect(admin.getByRole('heading', { level: 1, name: 'Workspaces' })).toBeVisible();
  await admin.getByLabel('Business name').fill(name);
  await admin.getByLabel('Slug').fill(slug);
  await admin.getByLabel('Plan label').fill('Starter');
  await admin.getByLabel("Owner's email address").fill(ownerEmail);
  await admin.getByLabel('Reason (stored on the audit record)').first().fill('E2E onboarding of a new customer');
  await admin.getByRole('button', { name: 'Create workspace' }).click();
  const inviteBox = admin.getByRole('textbox', { name: 'Owner invite link', exact: true });
  await expect(inviteBox).toHaveValue(/\/invite\/[A-Za-z0-9_-]{43}$/);
  const inviteLink = await inviteBox.inputValue();
  await admin.getByRole('button', { name: 'Copy owner invite link' }).click();
  expect(await admin.evaluate(() => navigator.clipboard.readText())).toBe(inviteLink);
  await expect(admin.getByRole('link', { name, exact: true })).toBeVisible();

  // The owner joins through the link and lands on the new, empty workspace.
  const ownerContext = await browser.newContext({ baseURL: app.baseURL });
  const owner = await ownerContext.newPage();
  await owner.goto(inviteLink);
  await owner.getByLabel('Your name').fill(OWNER_NAME);
  await owner.getByLabel('Password').fill('meera first long passphrase');
  await owner.getByRole('button', { name: 'Join' }).click();
  await owner.waitForURL('**/dashboard/user');
  await expect(owner.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(owner.getByText('No leads yet', { exact: true })).toBeVisible();
  await owner.goto('/dashboard/user/pricing');
  await expect(owner.getByText('No services', { exact: true })).toBeVisible();

  // The used link no longer works.
  const reused = await ownerContext.newPage();
  await reused.goto(inviteLink);
  await reused.getByLabel('Your name').fill('Someone Else');
  await reused.getByLabel('Password').fill('another long passphrase here');
  await reused.getByRole('button', { name: 'Join' }).click();
  await expect(reused.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
  await reused.close();

  // A reset link for the owner, shown once; the owner sets a new password and signs in with it.
  await admin.goto('/dashboard/admin/people');
  await admin.getByLabel('Name or email').fill(ownerEmail);
  await admin.getByRole('button', { name: 'Search' }).click();
  await admin.getByRole('link', { name: OWNER_NAME }).first().click();
  await expect(admin.getByRole('heading', { level: 1, name: OWNER_NAME })).toBeVisible();
  await admin.getByRole('button', { name: 'Create password reset link' }).click();
  const dialog = admin.getByRole('alertdialog');
  await dialog.getByLabel('Reason (stored on the audit record)').fill('Owner forgot the password on the onboarding call');
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const resetBox = admin.getByRole('textbox', { name: 'Password reset link', exact: true });
  await expect(resetBox).toHaveValue(/\/reset\/[A-Za-z0-9_-]{43}$/);
  const resetLink = await resetBox.inputValue();

  await owner.goto(resetLink);
  await owner.getByLabel('New password').fill('meera second long passphrase');
  await owner.getByRole('button', { name: 'Set password' }).click();
  await owner.waitForURL('**/login');
  await signInWithPassword(owner, ownerEmail, 'meera second long passphrase', '/dashboard/user');
  await expect(owner.getByRole('heading', { level: 1, name })).toBeVisible();
  await ownerContext.close();

  // The audit log finds the creation, without the address or either link.
  await admin.goto(`/dashboard/admin/audit?action=workspace.create&workspace=${slug}`);
  await expect(admin.locator('[data-audit-row="workspace.create"]')).toHaveCount(1);
  await expect(admin.locator('body')).not.toContainText(inviteLink);
  await expect(admin.locator('body')).not.toContainText(resetLink);
  await expect(admin.locator('body')).not.toContainText(ownerEmail);

  // The audited view needs a reason and opens with its banner.
  await admin.goto('/dashboard/admin/workspaces');
  await admin.getByRole('link', { name, exact: true }).first().click();
  await expect(admin.getByRole('heading', { level: 1, name })).toBeVisible();
  await admin.getByLabel('Reason for opening (stored on the audit record)').fill('E2E check of the onboarding defaults');
  await admin.getByRole('button', { name: 'Open audited view' }).click();
  const banner = admin.getByRole('note', { name: 'Audited view' });
  await expect(banner).toContainText(`Audited view of ${name}: read-only`);
  await expect(banner).toContainText('E2E check of the onboarding defaults');
  await expect(admin.getByText('No leads yet.')).toBeVisible();

  const onboarded: Onboarded = { name, slug, ownerEmail, storageState: await context.storageState() };
  await context.close();
  return onboarded;
}

/** A later project: the administrator's saved browser state, and the same installation's admin pages at this viewport. */
async function recheck(browser: Browser, app: LiveApp, done: Onboarded) {
  const context = await browser.newContext({ baseURL: app.baseURL, storageState: done.storageState });
  const admin = await context.newPage();
  await admin.goto('/dashboard/admin/workspaces');
  await expect(admin.getByRole('heading', { level: 1, name: 'Workspaces' })).toBeVisible();
  await admin.getByRole('link', { name: done.name, exact: true }).first().click();
  await expect(admin.getByRole('heading', { level: 1, name: done.name })).toBeVisible();
  await expect(admin.getByRole('link', { name: OWNER_NAME }).first()).toBeVisible();
  await expect(admin.getByRole('button', { name: 'Open audited view' })).toBeVisible();

  await admin.goto(`/dashboard/admin/people?q=${encodeURIComponent(done.ownerEmail)}`);
  await expect(admin.getByRole('link', { name: OWNER_NAME }).first()).toBeVisible();
  await admin.goto(`/dashboard/admin/audit?action=workspace.create&workspace=${done.slug}`);
  await expect(admin.locator('[data-audit-row="workspace.create"]')).toHaveCount(1);
  await context.close();
}

test('LIVE: the first administrator onboards a workspace owner by link and resets their password', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const app = liveApp();
  const done = readOnboarded(app);
  if (done) {
    await recheck(browser, app, done);
    return;
  }
  const run = `${testInfo.project.name.replace(/[^a-z0-9]/gi, '').toLowerCase()}-${Date.now().toString(36)}`;
  const onboarded = await onboard(browser, app, run);
  writeFileSync(onboardedFile(app), JSON.stringify(onboarded));
});

test('LIVE: homepage role buttons, assigned dashboards and cross-role refusals', async ({ browser }, testInfo) => {
  test.setTimeout(180_000);
  const app = liveApp();
  let done = readOnboarded(app);
  if (!done) {
    done = await onboard(browser, app, 'roles');
    writeFileSync(onboardedFile(app), JSON.stringify(done));
  }
  const employee = 'operator@e2e-live.example';
  const operatorPassword = 'operator long passphrase 2026';
  const roles = [
    { label: 'Super Admin', panel: 'admin', email: ADMIN_EMAIL, password: ADMIN_PASSWORD, title: 'Global metrics' },
    { label: 'Business Owner / Client', panel: 'user', email: done.ownerEmail, password: 'meera second long passphrase', title: done.name },
    { label: 'Employee / Operator', panel: 'employee', email: employee, password: operatorPassword, title: 'Assignments' },
  ];
  const select = async (page: Page, label: string) => {
    await page.goto('/');
    const link = page.getByRole('link', { name: label, exact: true });
    await expect(link).toBeInViewport();
    await link.click();
  };
  // The projects share a rate-limited server. Exercise password sign-in once per server.
  const completed = path.join(app.dataDir, 'e2e-role-sign-ins.checked');
  const first = !existsSync(completed);
  if (first) {
    const admin = await browser.newContext({ baseURL: app.baseURL, storageState: done.storageState });
    const people = await admin.newPage();
    await people.goto('/dashboard/admin/people');
    const invite = people.locator('form').filter({ has: people.getByLabel('Invite as') });
    await invite.getByLabel('Invite as').selectOption('EMPLOYEE');
    await invite.getByLabel('Email address').fill(employee);
    await invite.getByLabel(/Reason/).fill('Test operator role sign-in');
    await invite.getByRole('button', { name: 'Create invite link' }).click();
    const link = await people.getByLabel('Invite link', { exact: true }).inputValue();
    const joiner = await browser.newContext({ baseURL: app.baseURL });
    const join = await joiner.newPage();
    await join.goto(link);
    await join.getByLabel('Your name').fill('Operator Example');
    await join.getByLabel('Password').fill(operatorPassword);
    await join.getByRole('button', { name: 'Join' }).click();
    await join.waitForURL('**/dashboard/employee');
    await joiner.close();
    await admin.close();
  }
  for (const [i, account] of roles.entries()) {
    const context = await browser.newContext({ baseURL: app.baseURL, viewport: testInfo.project.use.viewport ?? undefined });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await select(page, account.label);
    await page.waitForURL(app.baseURL + '/login?panel=' + account.panel);
    await expect(page.getByText(account.label, { exact: true })).toBeVisible();
    await expect(page.getByLabel('Email')).toBeVisible();
    await expect(page.locator('[data-demo-role-switcher]')).toHaveCount(0);
    if (first) {
      const enter = async (email: string, password: string) => {
        await page.getByLabel('Email').fill(email);
        await page.getByLabel('Password').fill(password);
        await page.getByRole('button', { name: 'Sign in' }).click();
      };
      if (account.panel === 'admin') {
        await enter(roles[1]!.email, roles[1]!.password);
        await expect(page.locator('form').getByRole('alert')).toContainText('does not have access');
        expect((await context.cookies()).some(c => c.name.includes('aura_session'))).toBe(false);
      }
      await enter(account.email, account.password);
      await page.waitForURL('**/dashboard/' + account.panel);
      await expect(page.getByRole('heading', { level: 1, name: account.title })).toBeVisible();
      await select(page, account.label);
      await page.waitForURL('**/dashboard/' + account.panel);
      await select(page, roles[(i + 1) % roles.length]!.label);
      await expect(page.getByText(/Your current account does not have access/)).toBeVisible();
      await page.getByRole('link', { name: 'Open my dashboard' }).click();
      await page.waitForURL('**/dashboard/' + account.panel);
      for (const other of roles) {
        if (other.panel === account.panel) continue;
        const denied = await page.goto('/dashboard/' + other.panel);
        expect(denied?.status()).toBe(404);
        await expect(page.getByRole('heading', { level: 1, name: other.title })).toHaveCount(0);
      }
    }
    await context.close();
  }
  if (first) writeFileSync(completed, 'ok');
});

test('DEMO: the Super admin sees seeded people and workspaces; a role-switcher persona keeps its role', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: /^Super admin/ }).first().click();
  await page.waitForURL('**/dashboard/admin');

  await page.goto('/dashboard/admin/workspaces');
  await expect(page.getByRole('link', { name: 'Smile Avenue Dental Clinic', exact: true }).first()).toBeVisible();

  await page.goto('/dashboard/admin/people');
  await page.getByLabel('Name or email').fill('owner@demo.auralead.test');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: 'Ananya Sharma' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ananya Sharma' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change role' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('The DEMO role switcher signs in as this person, so their role and status stay as seeded.').first()).toBeVisible();
});

test('LIVE: registration, review, owner invitation, price list, channels and first lead', async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const app = liveApp();
  const applicant = await browser.newContext({ baseURL: app.baseURL, viewport: { width: 390, height: 844 } });
  const page = await applicant.newPage();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  page.setDefaultTimeout(12_000);
  const business = 'Copper Finch ' + Date.now().toString(36);
  await page.goto('/');
  await page.getByRole('link', { name: 'Register Your Business', exact: true }).first().click();
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await button('Continue').click();
  await expect(page.locator('form').getByRole('alert')).toContainText('business name');
  await page.getByLabel('Business name', { exact: true }).fill(business);
  await page.getByLabel('Industry').fill('Home goods');
  await page.getByLabel('Location').fill('Pune');
  await page.getByLabel('Business description').fill('Handmade linen products.');
  await button('Continue').click();
  await page.getByLabel('Owner’s name').fill('Kiran Sen');
  await page.getByLabel('Email address').fill('hello-' + testInfo.project.name + '-' + Date.now() + '@copper.example');
  await page.getByLabel('Contact number').fill('+1 202-555-0123');
  await button('Continue').click();
  await button('Add product or service').click();
  await page.getByLabel('Item name').fill('Linen napkins');
  await page.getByLabel('Price (₹)').fill('275.50');
  await page.getByLabel('Description (optional)').fill('One set');
  await button('Add product or service').click();
  await page.getByRole('combobox').last().selectOption('Service');
  await page.getByLabel('Item name').last().fill('Gift wrapping');
  await page.getByLabel('Price (₹)').last().fill('50');
  await button('Continue').click();
  await page.getByLabel(/Manual entry/).check();
  await page.getByLabel(/Excel or CSV/).check();
  await page.getByLabel(/Google Maps/).check();
  await button('Continue').click();
  await page.getByLabel('Email with Resend').check();
  await page.getByLabel('Sender email address').fill('sales@copper.example');
  await page.getByLabel('WhatsApp Business', { exact: true }).check();
  await button('Continue').click();
  await expect(page.getByText('Step 6 of 6')).toBeVisible();
  await expect(page.getByText(/Linen napkins/)).toBeVisible();
  await expect(page.getByText(/Gift wrapping/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await button('Submit registration').click();
  await expect(page.getByRole('heading', { name: 'Registration request received' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('/invite/');
  const prior = readOnboarded(app);
  const adminContext = await browser.newContext({ baseURL: app.baseURL, storageState: prior?.storageState });
  const admin = await adminContext.newPage();
  if (!prior) await signInFirstAdmin(admin, app);
  await admin.goto('/dashboard/admin');
  const tests = admin.locator('details').filter({ has: admin.locator('summary', { hasText: 'Promotional message tests' }) });
  await tests.locator('summary').click();
  await expect(tests.getByLabel('Advertisement preview')).not.toContainText(/essence[ -]soap/i);
  await tests.getByRole('button', { name: 'Edit advertisement' }).click();
  await tests.getByLabel('Advertisement text').fill('Request a quotation for your project.');
  await tests.getByRole('button', { name: 'Preview advertisement' }).click();
  await expect(tests.getByLabel('Advertisement preview')).toContainText('Request a quotation for your project.');
  await tests.getByRole('button', { name: 'Restore template' }).click();
  await expect(tests.getByRole('button', { name: 'Send test Email' })).toBeDisabled();
  await tests.getByLabel('Message type').selectOption('whatsapp');
  await expect(tests.getByRole('button', { name: 'Send test WhatsApp' })).toBeDisabled();
  await tests.locator('summary').click();
  await admin.locator('summary').filter({ hasText: business }).click();
  await admin.getByRole('button', { name: 'Approve', exact: true }).click();
  await admin.getByRole('button', { name: 'Create workspace and invite' }).click();
  const box = admin.getByLabel('Owner invite link', { exact: true });
  await expect(box).toBeVisible();
  const invitation = await box.inputValue();
  const beforeScripts = await browser.newContext({ baseURL: app.baseURL, javaScriptEnabled: false });
  const coldInvite = await beforeScripts.newPage();
  await coldInvite.goto(invitation);
  await expect(coldInvite.locator('form')).toHaveAttribute('method', 'post');
  await expect(coldInvite.getByLabel('Password')).toBeDisabled();
  await beforeScripts.close();
  await page.goto(invitation);
  await page.getByLabel('Your name').fill('Kiran Sen');
  await page.getByLabel('Password').fill('owner e2e passphrase 2026');
  await button('Join').click();
  await page.waitForURL('**/dashboard/user');
  await expect(page.getByRole('heading', { name: 'Get started with ' + business })).toBeVisible();
  const slowOwner = await browser.newContext({ baseURL: app.baseURL, javaScriptEnabled: false, storageState: await applicant.storageState() });
  const coldHome = await slowOwner.newPage();
  await coldHome.goto('/dashboard/user');
  await expect(coldHome.getByLabel('Lead email')).toBeDisabled();
  await expect(coldHome.getByLabel(/From address/).first()).toBeDisabled();
  await expect(coldHome.locator('form').filter({ has: coldHome.getByLabel('Lead email') })).toHaveAttribute('method', 'post');
  await slowOwner.close();
  await page.getByText('Connect email, WhatsApp and lead sources', { exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Resend email' }).click();
  await expect(page.getByLabel(/From address/).first()).toHaveValue('sales@copper.example');
  await page.getByText('Add a lead manually', { exact: true }).click();
  await page.getByLabel('Lead name').fill('Sample Buyer');
  await page.getByLabel('Lead email').fill('buyer@copper.example');
  await button('Save lead').click();
  await expect(page.getByText(/Check the email or phone number/)).toBeVisible();
  await page.getByLabel('Lead email').fill('buyer@copper.example.com');
  await button('Save lead').click();
  await expect(page.getByText(/Lead added\./)).toBeVisible();
  await page.goto('/dashboard/user/leads');
  await expect(page.getByText('Sample Buyer').first()).toBeVisible();
  await page.goto('/dashboard/user/pricing');
  await expect(page.getByText('Linen napkins').first()).toBeVisible();
  await expect(page.getByText('Gift wrapping').first()).toBeVisible();
  await applicant.close();
  await adminContext.close();
});

test('DEMO: the form cannot lose an edit before its scripts finish loading', async ({ page }) => {
  let start!: () => void;
  const scriptsReady = new Promise<void>(resolve => { start = resolve; });
  await page.route('**/_next/static/**/*.js', async route => {
    await scriptsReady;
    await route.continue();
  });
  await page.goto('/register', { waitUntil: 'commit' });
  const input = page.getByLabel('Business name', { exact: true });
  try {
    await expect(input).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Loading form…' })).toBeDisabled();
  } finally { start(); }
  await input.fill('Studio North');
  await page.getByLabel('Industry').fill('Design');
  await expect(input).toHaveValue('Studio North');
});

test('DEMO: skip optional settings, edit the review, then reject a practice request', async ({ page }) => {
  const business = 'Practice Studio ' + Date.now().toString(36);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/register');
  await expect(page.getByText(/Practice registration/)).toBeVisible();
  await page.getByLabel('Business name', { exact: true }).fill(business);
  await page.getByLabel('Industry').fill('Design');
  await page.getByLabel('Location').fill('Pune');
  await page.getByLabel('Business description').fill('Brand design');
  await button('Continue').click();
  await page.getByLabel('Owner’s name').fill('Sam Kay');
  await page.getByLabel('Email address').fill('design@studio.example');
  await page.getByLabel('Contact number').fill('+12025550111');
  await button('Continue').click();
  await button('Skip for now').click();
  await page.getByLabel(/Google Sheets/).check();
  await page.getByLabel(/Meta Ads/).check();
  await button('Continue').click();
  await button('Skip for now').click();
  await button('Edit Lead sources').click();
  await expect(page.getByLabel(/Google Sheets/)).toBeChecked();
  await page.getByLabel(/Manual entry/).check();
  await button('Continue').click();
  await button('Skip for now').click();
  await expect(page.getByText('Google Sheets, Meta Ads, Manual entry')).toBeVisible();
  await button('Submit registration').click();
  await page.getByRole('link', { name: 'Review practice requests' }).click();
  await page.locator('summary').filter({ hasText: business }).click();
  await button('Reject').click();
  await button('Confirm rejection').click();
  await expect(page.getByText('Request rejected. No workspace was created.')).toBeVisible();
  await page.reload();
  await expect(page.locator('summary').filter({ hasText: business })).toHaveCount(0);
});
