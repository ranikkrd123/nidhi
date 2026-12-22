// Browser journey for sanction replacement reassignment, driven through the real staff UI
// against an isolated API, Vite server and temporary SQLite database. Fictional data only.
// Prerequisite records (product, applications, credit work, the first approved sanction and the
// sanction drafts) are created through the real API; the reassignment itself, its validation,
// history, permission-based visibility, the new workflow submission and both approvals are
// performed with browser controls.
// Run from the server folder: npx playwright test tests/sanction-reassignment-ui.spec.mjs --workers=1 --reporter=line
// Set PW_CHANNEL=msedge (or chrome) to use an installed browser instead of Playwright's Chromium.
import AxeBuilder from '@axe-core/playwright';
import {test, expect} from 'playwright/test';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join} from 'node:path';
import Database from 'better-sqlite3';

if (process.env.PW_CHANNEL) test.use({channel: process.env.PW_CHANNEL});
const root = resolve(process.cwd().replace(/\\/g, '/').endsWith('/server') ? '..' : '.');
const tmp = mkdtempSync(join(tmpdir(), 'finora-reassignment-ui-'));
const children = [];
const env = {...process.env, NODE_ENV: 'development', PORT: '3152', SQLITE_PATH: join(tmp, 'db.sqlite'), PRIVATE_DOCUMENT_DIR: join(tmp, 'docs'), DOCUMENT_ENCRYPTION_KEY: 'cd'.repeat(32), JWT_SECRET: 'fictional-reassignment-ui-only'};
delete env.CLAMD_SOCKET;
const base = 'http://127.0.0.1:5202', api = `${base}/api/staff/loan-applications`, password = 'DemoAdmin!2026';
const shots = process.env.SCREENSHOT_DIR;
const config = {name: 'Reassignment fictional', category: 'Personal Loan', description: '', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '100.00', maxAmount: '100000.00', defaultAmount: '1000.00', minTenure: 1, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
async function wait(url) { for (let i = 0; i < 160; i++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 250)); } throw Error('Server unavailable: ' + url); }
const stop = p => new Promise(r => { if (!p || p.exitCode !== null || p.signalCode !== null) return r(); p.once('exit', r); p.kill('SIGTERM'); setTimeout(() => { if (p.exitCode === null) p.kill('SIGKILL'); }, 3000).unref(); });
const ok = async (response, status) => { expect(response.status(), await response.text()).toBe(status); return response.json(); };

let server;
function startApi() { server = spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {cwd: join(root, 'server'), env, stdio: ['ignore', 'pipe', 'pipe']}); children.push(server); server.stderr.on('data', d => process.stderr.write(d)); }
// The development API allows 120 requests a minute. Restarting it between stages resets that
// in-memory limiter; sessions and all data live in the database, so the journey itself continues.
async function restartApi() { await stop(server); startApi(); await wait('http://127.0.0.1:3152/api/health'); }
test.beforeAll(async () => {
  startApi();
  await wait('http://127.0.0.1:3152/api/health');
  const vite = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5202', '--strictPort'], {cwd: join(root, 'client'), env: {...env, API_PROXY_TARGET: 'http://127.0.0.1:3152'}, stdio: ['ignore', 'pipe', 'pipe']});
  children.push(vite); await wait(base);
});
test.afterAll(async () => { await Promise.all(children.map(stop)); try { rmSync(tmp, {recursive: true, force: true}); } catch {} });

async function signIn(page, email) {
  page.on('dialog', d => d.accept());
  await page.goto(`${base}/staff`);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', {exact: true}).fill(password);
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByRole('complementary', {name: 'Staff navigation'}).waitFor();
}
async function openApproval(page, reference) {
  const dialog = page.getByRole('dialog', {name: 'Application details'});
  if (await dialog.isVisible()) await dialog.getByRole('button', {name: 'Close Application details'}).click();
  await page.getByLabel('Search', {exact: true}).fill(reference);
  await page.getByRole('row').filter({hasText: reference}).getByRole('button', {name: 'View details'}).click();
  const panel = page.getByRole('dialog').getByRole('region', {name: 'Final sanction approval'});
  await panel.getByRole('button', {name: 'Open approval'}).click();
  return panel;
}

test('staff reassign a replacement target, see its permanent history, and approve the new target through the UI', async ({page, browser}) => {
  test.setTimeout(240000);
  await signIn(page, 'admin@finora.test');

  // ---- Left sidebar: navigation is real and permission-aware ----
  const sidebar = page.getByRole('complementary', {name: 'Staff navigation'});
  for (const name of ['Dashboard', 'Staff & access', 'Customers & KYC', 'Loan products', 'Loan applications', 'Sanction approvals']) await expect(sidebar.getByRole('link', {name, exact: true})).toBeVisible();
  await expect(sidebar.getByRole('link', {name: 'Dashboard', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(sidebar.getByText('Demo Administrator')).toBeVisible();
  if (shots) await page.screenshot({path: join(shots, 'staff-sidebar-dashboard.png')});
  await sidebar.getByRole('link', {name: 'Loan products', exact: true}).click();
  await expect(page).toHaveURL(/\/staff#loan-products$/);
  await expect(page.getByRole('heading', {name: 'Loan products'})).toBeInViewport();
  await sidebar.getByRole('link', {name: 'Loan applications', exact: true}).click();
  await page.getByRole('heading', {name: 'All applications'}).waitFor();
  await expect(sidebar.getByRole('link', {name: 'Loan applications', exact: true})).toHaveAttribute('aria-current', 'page');
  const shellAxe = await new AxeBuilder({page}).include('#staff-sidebar').analyze();
  expect(shellAxe.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)).toEqual([]);

  // ---- Prerequisites through the real API (same session as the browser) ----
  const rq = page.request;
  const productId = (await ok(await rq.post(`${base}/api/staff/loan-products`, {data: {code: 'REASSIGN-UI', config}}), 201)).product.id;
  let product = (await ok(await rq.get(`${base}/api/staff/loan-products/${productId}`), 200)).product;
  await ok(await rq.post(`${base}/api/staff/loan-products/${productId}/activate`, {data: {baseRevisionId: product.currentRevisionId}}), 200);
  product = (await ok(await rq.get(`${base}/api/staff/loan-products/${productId}`), 200)).product;
  const setup = new Database(env.SQLITE_PATH);
  const customerId = Number(setup.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'REASSIGN-UI','Fictional Reassignment Customer','ACTIVE','ACTIVE')").run().lastInsertRowid);
  setup.close();
  for (const n of [2, 3]) await ok(await rq.post(`${base}/api/staff/users`, {data: {fullName: `Fictional checker ${n}`, email: `reassign-ui-${n}@finora.test`, password, branchId: 1, role: 'ADMIN'}}), 201);
  await ok(await rq.post(`${api}/credit-rules`, {data: {expectedRevision: 0, effectiveDate: '2000-01-01', maxDti: '30', minDisposable: '400'}}), 201);
  const bands = [{minimumPrincipal: '0', levels: [{role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}, {role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}]}];
  const policy = await ok(await rq.post(`${api}/sanction-approval-policy`, {data: {expectedRevision: 0, reason: 'Fictional policy', bands}}), 201);
  const checkers = [];
  for (const n of [2, 3]) { const ctx = await browser.newContext(); await ok(await ctx.request.post(`${base}/api/staff/login`, {data: {email: `reassign-ui-${n}@finora.test`, password}}), 200); checkers.push(ctx); }
  await ok(await checkers[0].request.post(`${api}/sanction-approval-policy/activations`, {data: {policyRevisionId: policy.revision.id, expectedSequence: 0, action: 'ACTIVATED', reason: 'Fictional activation'}}), 201);
  const create = async () => (await ok(await rq.post(api, {data: {customerId, branchId: 1, productId, revisionId: product.currentRevisionId, principal: '1000', termCount: 12, purpose: 'Fictional reassignment', applicationDate: '2026-01-02'}}), 201)).application;
  const prepare = async id => {
    const profile = {employmentType: 'SALARIED', employer: 'Fictional', employmentMonths: 12, monthlyIncome: '1000', annualIncome: null, additionalIncome: '100', householdExpenses: '300', existingEmi: '100', assets: null, liabilities: null, proposedInstallment: '200', source: 'CUSTOMER_PROVIDED', reviewRemarks: '', evidenceDocumentIds: []};
    await ok(await rq.post(`${api}/${id}/credit/profile`, {data: {expectedRevision: 0, profile}}), 201);
    await ok(await rq.post(`${api}/${id}/credit/assess`, {data: {expectedRevision: 0, expectedProfileRevision: 1}}), 201);
    for (const [from, to] of [['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'UNDER_REVIEW']]) await ok(await rq.post(`${api}/${id}/transition`, {data: {expectedStatus: from, newStatus: to, remarks: 'Fictional setup'}}), 200);
    await ok(await rq.post(`${api}/${id}/credit/reviews`, {data: {expectedRevision: 0, expectedAssessmentRevision: 1, recommendation: 'RECOMMEND_CONSIDERATION', reason: 'Fictional'}}), 201);
    await ok(await rq.post(`${api}/${id}/transition`, {data: {expectedStatus: 'UNDER_REVIEW', newStatus: 'READY_FOR_REVIEW', remarks: ''}}), 200);
  };
  const draft = async id => (await ok(await rq.post(`${api}/${id}/sanction-drafts`, {data: {expectedRevision: 0, expectedAssessmentRevision: 1, expectedReviewRevision: 1, startDate: '2028-01-01', expiryDate: '2099-12-31', conditions: 'Fictional'}}), 201)).draft;
  const original = await create(); await prepare(original.id);
  const originalDraft = await draft(original.id);
  const workflow = (await ok(await rq.post(`${api}/${original.id}/sanction-approvals`, {data: {draftId: originalDraft.id, expectedDraftRevision: 1}}), 201)).workflow;
  await ok(await checkers[0].request.post(`${api}/${original.id}/sanction-approvals/decision`, {data: {workflowId: workflow.workflowId, expectedSequence: 1, decision: 'APPROVE', remarks: 'Fictional'}}), 201);
  const sanction = (await ok(await checkers[1].request.post(`${api}/${original.id}/sanction-approvals/decision`, {data: {workflowId: workflow.workflowId, expectedSequence: 2, decision: 'APPROVE', remarks: 'Fictional'}}), 201)).approved;
  await ok(await rq.post(`${api}/${original.id}/approved-sanction/cancel`, {data: {approvedSanctionId: sanction.id, reason: 'Fictional cancellation'}}), 201);
  const firstTarget = await create(); await prepare(firstTarget.id);
  const newTarget = await create(); await prepare(newTarget.id);
  const spare = await create();
  const requestId = (await ok(await rq.post(`${api}/${original.id}/approved-sanction/replacement`, {data: {approvedSanctionId: sanction.id, replacementApplicationId: firstTarget.id, reason: 'Fictional original replacement'}}), 201)).replacement.requestId;
  // A draft on the first target, so the UI later has to show it as no longer approvable.
  const staleDraft = await draft(firstTarget.id);

  await restartApi();
  // ---- Permission-based visibility: history is readable, the action is hidden without sanctions.replace ----
  const guard = new Database(env.SQLITE_PATH);
  const role = guard.prepare("SELECT id FROM roles WHERE code='ADMIN'").get().id, permission = guard.prepare("SELECT id FROM permissions WHERE code='sanctions.replace'").get().id;
  guard.prepare('DELETE FROM role_permissions WHERE role_id=? AND permission_id=?').run(role, permission);
  const limitedCtx = await browser.newContext(); const limited = await limitedCtx.newPage();
  await signIn(limited, 'reassign-ui-2@finora.test');
  await limited.getByRole('complementary', {name: 'Staff navigation'}).getByRole('link', {name: 'Loan applications', exact: true}).click();
  await limited.getByRole('heading', {name: 'All applications'}).waitFor();
  const limitedPanel = await openApproval(limited, original.reference);
  const limitedHistory = limitedPanel.getByRole('region', {name: /Assignment history/});
  await expect(limitedHistory.getByRole('row').filter({hasText: firstTarget.reference})).toBeVisible();
  await expect(limitedHistory.getByRole('button', {name: 'Reassign target'})).toHaveCount(0);
  expect((await limitedCtx.request.post(`${api}/${original.id}/approved-sanction/replacement/reassign`, {data: {requestId, expectedRevision: 0, newApplicationId: newTarget.id, reason: 'Fictional unauthorized'}})).status()).toBe(403);
  guard.prepare('INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)').run(role, permission); guard.close();
  await limitedCtx.close();

  await restartApi();
  // ---- Reassign through the UI ----
  await page.reload(); await page.getByRole('heading', {name: 'All applications'}).waitFor();
  const panel = await openApproval(page, original.reference);
  const history = panel.getByRole('region', {name: /Assignment history/});
  await expect(history.getByText(`Current target: ${firstTarget.reference}`, {exact: false})).toBeVisible();
  await expect(history.getByRole('row')).toHaveCount(2); // header + original assignment
  await expect(history.getByRole('row').nth(1)).toContainText('0 (original)');
  await expect(history.getByRole('row').nth(1)).toContainText('Active target');
  await history.getByRole('button', {name: 'Reassign target'}).click();
  const select = history.getByLabel('New target application');
  // Only eligible applications are offered: not the cancelled original and not the current target.
  const options = await select.locator('option').allTextContents();
  expect(options.filter(o => o.includes(newTarget.reference))).toHaveLength(1);
  expect(options.filter(o => o.includes(spare.reference))).toHaveLength(1);
  expect(options.some(o => o.includes(original.reference) || o.includes(firstTarget.reference))).toBe(false);
  // Validation: a target and a reason are mandatory, and nothing is sent without them.
  await history.getByRole('button', {name: 'Confirm reassignment'}).click();
  await expect(history.getByRole('alert')).toHaveText('Choose the new target application.');
  await select.selectOption({label: options.find(o => o.includes(newTarget.reference))});
  await history.getByRole('button', {name: 'Confirm reassignment'}).click();
  await expect(history.getByRole('alert')).toHaveText('Give a reassignment reason of at least 3 characters.');
  const before = new Database(env.SQLITE_PATH, {readonly: true}); expect(before.prepare('SELECT count(*) n FROM sanction_replacement_reassignments').get().n).toBe(0); before.close();
  const formAxe = await new AxeBuilder({page}).include('.reassignment-panel').analyze();
  expect(formAxe.violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)).toEqual([]);
  await history.getByLabel('Reassignment reason (required)').fill('Fictional UI reassignment reason');
  if (shots) await page.screenshot({path: join(shots, 'reassignment-form.png'), fullPage: false});
  await history.getByRole('button', {name: 'Confirm reassignment'}).click(); // the confirmation dialog is accepted by the page handler
  await expect(panel.getByRole('status')).toContainText(`Replacement reassigned to ${newTarget.reference} (revision 1)`);
  await expect(history.getByText(`Current target: ${newTarget.reference}`, {exact: false})).toBeVisible();
  await expect(history.getByRole('row')).toHaveCount(3);
  const originalRow = history.getByRole('row').nth(1), revisionRow = history.getByRole('row').nth(2);
  await expect(originalRow).toContainText(firstTarget.reference); await expect(originalRow).toContainText('Superseded'); await expect(originalRow).toContainText('Fictional original replacement');
  await expect(revisionRow).toContainText(firstTarget.reference); await expect(revisionRow).toContainText(newTarget.reference);
  await expect(revisionRow).toContainText('Fictional UI reassignment reason'); await expect(revisionRow).toContainText('Demo Administrator'); await expect(revisionRow).toContainText('Active target');
  await expect(revisionRow).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  if (shots) await history.screenshot({path: join(shots, 'reassignment-history.png')});

  // ---- The previous target no longer carries the replacement and its draft cannot be submitted ----
  const oldPanel = await openApproval(page, firstTarget.reference);
  await expect(oldPanel.getByText(/Replacement of cancelled sanction/)).toHaveCount(0);
  await oldPanel.getByRole('button', {name: 'Submit for final approval'}).click();
  await expect(oldPanel.getByRole('alert')).toContainText('changed; refresh and retry');
  expect((await rq.post(`${api}/${firstTarget.id}/sanction-approvals`, {data: {draftId: staleDraft.id, expectedDraftRevision: 1}})).status()).toBe(409);

  await restartApi();
  // ---- Fresh draft on the new target, then submission and two independent approvals in the browser ----
  const freshDraft = await draft(newTarget.id);
  expect(freshDraft.snapshot.replaces).toMatchObject({requestId, sanctionId: sanction.id, revision: 1});
  const newPanel = await openApproval(page, newTarget.reference);
  await expect(newPanel.getByText(/Replacement of cancelled sanction .* reassignment revision 1/)).toBeVisible();
  await newPanel.getByRole('button', {name: 'Submit for final approval'}).click();
  await expect(newPanel.getByRole('status')).toHaveText('Approval workflow submitted.');
  for (const [index, ctx] of checkers.entries()) {
    const p = await ctx.newPage(); p.on('dialog', d => d.accept());
    await p.goto(`${base}/staff/loan-applications#sanction-approval-queue`);
    const queue = p.getByRole('region', {name: 'Sanction approval queue'});
    await queue.getByRole('button', {name: 'Show approval queue'}).click();
    await queue.getByRole('listitem').filter({hasText: newTarget.reference}).getByRole('button', {name: 'Open approval'}).click();
    const approval = p.getByRole('dialog').getByRole('region', {name: 'Final sanction approval'});
    await approval.getByRole('button', {name: 'Open approval'}).click();
    await approval.getByLabel('Decision remarks').fill('Fictional independent approval');
    await approval.getByRole('button', {name: 'Approve', exact: true}).click();
    await expect(approval.getByRole('status')).toContainText(index === 1 ? 'Approved sanction SAN-' : 'Decision recorded: PARTIALLY_APPROVED');
  }

  await restartApi();
  // ---- The original sanction now shows the approved replacement and a closed, complete history ----
  const finalPanel = await openApproval(page, original.reference);
  const finalHistory = finalPanel.getByRole('region', {name: /Assignment history/});
  await expect(finalPanel.getByText(/Superseded by SAN-/)).toBeVisible();
  await expect(finalHistory.getByRole('row').nth(2)).toContainText('Approved replacement');
  await expect(finalHistory.getByRole('button', {name: 'Reassign target'})).toHaveCount(0);
  if (shots) await page.screenshot({path: join(shots, 'reassignment-completed.png')});

  // ---- Database state behind the UI ----
  const db = new Database(env.SQLITE_PATH, {readonly: true});
  try {
    const revision = db.prepare('SELECT * FROM sanction_replacement_reassignments WHERE request_id=?').all(requestId);
    expect(revision).toHaveLength(1);
    expect(revision[0]).toMatchObject({revision: 1, previous_application_id: firstTarget.id, new_application_id: newTarget.id, reason: 'Fictional UI reassignment reason'});
    expect(db.prepare('SELECT replacement_application_id AS id FROM sanction_replacement_requests WHERE id=?').get(requestId).id).toBe(firstTarget.id);
    const replacement = db.prepare('SELECT * FROM approved_sanctions WHERE application_id=?').get(newTarget.id);
    expect(db.prepare('SELECT reassignment_id,original_sanction_id,replacement_sanction_id FROM sanction_reassignment_links WHERE request_id=?').get(requestId)).toEqual({reassignment_id: revision[0].id, original_sanction_id: sanction.id, replacement_sanction_id: replacement.id});
    expect(db.prepare('SELECT count(*) n FROM approved_sanctions WHERE application_id=?').get(firstTarget.id).n).toBe(0);
    expect(db.prepare('SELECT count(*) n FROM sanction_replacement_links').get().n).toBe(0);
    expect(db.pragma('foreign_key_check')).toHaveLength(0);
  } finally { db.close(); }
  await Promise.all(checkers.map(c => c.close()));
});
