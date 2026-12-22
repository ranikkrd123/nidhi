// The calculator pages are staff-only, and the old demo workspace addresses are gone. Checks, in a real browser on a temporary database,
// that anonymous visitors and signed-in portal customers are stopped and that staff can use them.
// Fictional data only. Run from the server folder: NIDHI_ROOT=<repo root> npx playwright test tests/tools-access-ui.spec.mjs
import {test, expect} from 'playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = process.env.NIDHI_ROOT || resolve('..'), shots = process.env.SCREENSHOT_DIR;
const tmp = mkdtempSync(join(tmpdir(), 'finora-tools-ui-'));
const env = {...process.env, NODE_ENV: 'development', PORT: '3156', SQLITE_PATH: join(tmp, 't.sqlite'), PRIVATE_DOCUMENT_DIR: join(tmp, 'd'), JWT_SECRET: 'fictional-only-test-secret'};
const base = 'http://127.0.0.1:5206';
const children = [];
const wait = async url => { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); } throw Error('timeout ' + url); };
const stop = p => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.once('exit', r); p.kill(); setTimeout(r, 5000); });
const paths = ['/tools', '/tools/fd', '/tools/rd', '/calculator'];
const removed = ['/workspace', '/guide', '/customers', '/reports'];

test.use({channel: process.env.PW_CHANNEL || undefined, viewport: {width: 1280, height: 900}});
test.beforeAll(async () => {
  children.push(spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {cwd: join(root, 'server'), env, stdio: 'ignore'}));
  await wait('http://127.0.0.1:3156/api/health');
  children.push(spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5206', '--strictPort'], {cwd: join(root, 'client'), env: {...env, API_PROXY_TARGET: 'http://127.0.0.1:3156'}, stdio: 'ignore'}));
  await wait(base);
});
test.afterAll(async () => { await Promise.all(children.map(stop)); rmSync(tmp, {recursive: true, force: true}); });

test('tools pages are closed to the public and to portal customers, and open to staff', async ({browser}) => {
  test.setTimeout(120000);
  const blocked = async page => {
    for (const path of paths) {
      await page.goto(base + path);
      await expect(page.getByRole('heading', {name: 'Staff sign-in required'})).toBeVisible();
      await expect(page.getByRole('link', {name: /Open staff portal/})).toBeVisible();
      // Nothing of the internal workspace is rendered: no navigation, no calculator form.
      await expect(page.getByRole('link', {name: 'Customers', exact: true})).toHaveCount(0);
      await expect(page.getByRole('button', {name: /Calculate/})).toHaveCount(0);
    }
  };
  const anonymous = await browser.newContext(), customer = await browser.newContext(), staff = await browser.newContext();
  try {
    const visitor = await anonymous.newPage();
    await blocked(visitor);
    if (shots) await visitor.screenshot({path: join(shots, 'tools-blocked.png')});
    expect((await visitor.request.post(`${base}/api/calculators/emi`, {data: {principal: 100000, annualPercent: 12, months: 12}})).status()).toBe(401);

    const portal = await customer.newPage();
    expect([200, 201]).toContain((await portal.request.post(`${base}/api/portal/register`, {data: {fullName: 'Fictional Customer', email: 'tools-customer@finora.test', password: 'FictionalPass!2026'}})).status());
    await portal.goto(`${base}/portal`); await portal.getByRole('heading', {name: 'Welcome, Fictional.'}).waitFor();
    // The portal no longer links to the calculators.
    await expect(portal.getByRole('link', {name: /calculator/i})).toHaveCount(0);
    await blocked(portal);
    expect((await portal.request.post(`${base}/api/calculators/fd`, {data: {amount: 1000, annualPercent: 7, months: 12}})).status()).toBe(401);

    const page = await staff.newPage();
    expect((await page.request.post(`${base}/api/staff/login`, {data: {email: 'admin@finora.test', password: 'DemoAdmin!2026'}})).status()).toBe(200);
    for (const path of paths) { await page.goto(base + path); await expect(page.getByRole('heading', {name: 'Staff sign-in required'})).toHaveCount(0); await expect(page.getByRole('navigation').getByRole('link', {name: 'Staff portal', exact: true})).toBeVisible(); await expect(page.getByRole('link', {name: 'Customers', exact: true})).toHaveCount(0); }
    // The demo workspace is removed for everyone, staff included.
    for (const path of removed) { await page.goto(base + path); await expect(page.getByRole('heading', {name: 'Page not found'})).toBeVisible(); }
    expect((await page.request.get(`${base}/api/demo/summary`)).status()).toBe(404);
    await page.goto(`${base}/staff`); await expect(page.getByText(/Development environment|fictional/i)).toHaveCount(0); await expect(page.getByRole('link', {name: 'Demo workspace'})).toHaveCount(0);
    await page.goto(`${base}/calculator`);
    const response = page.waitForResponse(r => r.url().endsWith('/api/calculators/emi') && r.request().method() === 'POST');
    await page.getByRole('button', {name: /Calculate/}).click();
    expect((await response).status()).toBe(200);
    if (shots) await page.screenshot({path: join(shots, 'tools-staff.png')});
  } finally { await anonymous.close(); await customer.close(); await staff.close(); }
});
