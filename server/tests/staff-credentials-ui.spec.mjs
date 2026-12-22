// Browser journey for creating a staff account with a generated password and an automatic Staff ID,
// on a temporary database. Fictional data only. Run from the server folder:
//   NIDHI_ROOT=<repo root> npx playwright test tests/staff-credentials-ui.spec.mjs
import {test, expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = process.env.NIDHI_ROOT || resolve('..'), shots = process.env.SCREENSHOT_DIR;
const tmp = mkdtempSync(join(tmpdir(), 'finora-staff-credentials-ui-'));
const env = {...process.env, NODE_ENV: 'development', PORT: '3157', SQLITE_PATH: join(tmp, 't.sqlite'), PRIVATE_DOCUMENT_DIR: join(tmp, 'd'), JWT_SECRET: 'fictional-only-test-secret'};
const base = 'http://127.0.0.1:5207';
const children = [];
const wait = async url => { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); } throw Error('timeout ' + url); };
const stop = p => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.once('exit', r); p.kill(); setTimeout(r, 5000); });

test.use({channel: process.env.PW_CHANNEL || undefined, viewport: {width: 1440, height: 950}, permissions: ['clipboard-read', 'clipboard-write']});
test.beforeAll(async () => {
  children.push(spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {cwd: join(root, 'server'), env, stdio: 'ignore'}));
  await wait('http://127.0.0.1:3157/api/health');
  children.push(spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5207', '--strictPort'], {cwd: join(root, 'client'), env: {...env, API_PROXY_TARGET: 'http://127.0.0.1:3157'}, stdio: 'ignore'}));
  await wait(base);
});
test.afterAll(async () => { await Promise.all(children.map(stop)); rmSync(tmp, {recursive: true, force: true}); });

test('administrator generates a password, creates a staff account and gets its Staff ID and sign-in details', async ({page, browser}) => {
  test.setTimeout(120000);
  expect((await page.request.post(`${base}/api/staff/login`, {data: {email: 'admin@finora.test', password: 'DemoAdmin!2026'}})).status()).toBe(200);
  await page.goto(`${base}/staff`); await page.getByRole('heading', {name: /Welcome,/}).waitFor();
  // Existing staff show their Staff ID in the directory and the sidebar.
  await expect(page.getByRole('complementary', {name: 'Staff navigation'})).toContainText('EMP-0001');
  await expect(page.getByRole('row').filter({hasText: 'admin@finora.test'})).toContainText('EMP-0001');
  await page.getByRole('button', {name: /Add staff/i}).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', {name: 'Add a staff member'})).toBeVisible();
  await expect(dialog.getByText('A Staff ID is assigned automatically when the account is created.')).toBeVisible();
  const password = dialog.getByLabel('Temporary password');
  await expect(password).toHaveAttribute('type', 'password');
  // Generate: a strong 16-character password, shown so it can be read; a second click gives a different one.
  await dialog.getByRole('button', {name: 'Generate password'}).click();
  await expect(password).toHaveAttribute('type', 'text');
  const first = await password.inputValue();
  expect(first).toMatch(/^[A-Za-z0-9!@#$%*\-_+?]{16}$/);
  for (const part of [/[A-Z]/, /[a-z]/, /[0-9]/, /[!@#$%*\-_+?]/]) expect(first).toMatch(part);
  await dialog.getByRole('button', {name: 'Generate password'}).click();
  const generated = await password.inputValue();
  expect(generated).not.toBe(first);
  await dialog.getByRole('button', {name: 'Hide'}).click(); await expect(password).toHaveAttribute('type', 'password');
  await dialog.getByLabel('Full name').fill('Fictional New Officer');
  await dialog.getByLabel('Email address').fill('fictional-new-officer@finora.test');
  expect((await new AxeBuilder({page}).include('[role="dialog"]').analyze()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)).toEqual([]);
  if (shots) await dialog.screenshot({path: join(shots, 'staff-form-generate.png')});
  await dialog.getByRole('button', {name: /Create account/}).click();
  // The one-time summary: Staff ID, email and the password that was set.
  await expect(dialog.getByRole('heading', {name: 'Account created'})).toBeVisible();
  const seeded = (await (await page.request.get(`${base}/api/staff/users`)).json()).users.length - 1;
  const staffNo = `EMP-${String(seeded + 1).padStart(4, '0')}`;
  await expect(dialog).toContainText(staffNo); await expect(dialog).toContainText('fictional-new-officer@finora.test'); await expect(dialog).toContainText(generated);
  await dialog.getByRole('button', {name: 'Copy sign-in details'}).click();
  await expect(dialog.getByRole('status')).toContainText('Copied to the clipboard.');
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '')).toBe(`Staff ID: ${staffNo}\nEmail: fictional-new-officer@finora.test\nTemporary password: ${generated}`);
  expect((await new AxeBuilder({page}).include('[role="dialog"]').analyze()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)).toEqual([]);
  if (shots) await dialog.screenshot({path: join(shots, 'staff-created.png')});
  await dialog.getByRole('button', {name: /Done/}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('row').filter({hasText: 'fictional-new-officer@finora.test'})).toContainText(staffNo);
  // The generated password really signs the new person in.
  const other = await browser.newContext();
  try { expect((await other.request.post(`${base}/api/staff/login`, {data: {email: 'fictional-new-officer@finora.test', password: generated}})).status()).toBe(200); } finally { await other.close(); }
  // A customer who registers gets an Account ID shown in the portal.
  const customerContext = await browser.newContext({viewport: {width: 1440, height: 950}});
  try {
    const customer = await customerContext.newPage();
    expect([200, 201]).toContain((await customer.request.post(`${base}/api/portal/register`, {data: {fullName: 'Fictional Customer', email: 'fictional-customer@finora.test', password: 'FictionalPass!2026'}})).status());
    await customer.goto(`${base}/portal`); await customer.getByRole('heading', {name: 'Welcome, Fictional.'}).waitFor();
    await expect(customer.getByText('Your account ID is ACC-000001.')).toBeVisible();
    await expect(customer.getByRole('complementary', {name: 'Customer navigation'})).toContainText('Account ID ACC-000001');
  } finally { await customerContext.close(); }
});
