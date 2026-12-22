// Browser journey for loan accounts, on a temporary database. Fictional data only.
// A customer's portal request becomes an approved sanction (through the API), then in the browser:
// one staff member requests the disbursement, a second approves it, repayments are posted and one
// is reversed by the other person, and the customer sees the loan in the portal.
// Run from the server folder:
//   NIDHI_ROOT=<repo root> npx playwright test tests/loan-accounts-ui.spec.mjs
import {test, expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import Database from 'better-sqlite3';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = process.env.NIDHI_ROOT || resolve('..'), shots = process.env.SCREENSHOT_DIR;
const tmp = mkdtempSync(join(tmpdir(), 'finora-loan-accounts-ui-'));
const env = {...process.env, NODE_ENV: 'development', PORT: '3156', SQLITE_PATH: join(tmp, 't.sqlite'), PRIVATE_DOCUMENT_DIR: join(tmp, 'd'), JWT_SECRET: 'fictional-only-test-secret'};
const base = 'http://127.0.0.1:5206', api = `${base}/api/staff/loan-applications`, password = 'DemoAdmin!2026';
const children = [];
const wait = async url => { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); } throw Error('timeout ' + url); };
const stop = p => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.once('exit', r); p.kill(); setTimeout(r, 5000); });
const serious = async (page, selector) => (await new AxeBuilder({page}).include(selector).analyze()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id + ' ' + v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' ' + (n.any[0]?.message || '')).join(' || '));

test.use({channel: process.env.PW_CHANNEL || undefined, viewport: {width: 1440, height: 950}});
test.beforeAll(async () => {
  children.push(spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {cwd: join(root, 'server'), env, stdio: 'ignore'}));
  await wait('http://127.0.0.1:3156/api/health');
  children.push(spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5206', '--strictPort'], {cwd: join(root, 'client'), env: {...env, API_PROXY_TARGET: 'http://127.0.0.1:3156'}, stdio: 'ignore'}));
  await wait(base);
});
test.afterAll(async () => { await Promise.all(children.map(stop)); rmSync(tmp, {recursive: true, force: true}); });

test('two staff pay out a sanction, collect and reverse repayments, and the customer sees the loan', async ({browser}) => {
  test.setTimeout(240000);
  const size = {viewport: {width: 1440, height: 950}};
  const makerContext = await browser.newContext(size), checkerContext = await browser.newContext(size), secondContext = await browser.newContext(size), customerContext = await browser.newContext(size);
  try {
    const maker = await makerContext.newPage(), checker = await checkerContext.newPage(), customer = await customerContext.newPage();
    const post = async (context, url, data, status) => { const r = await context.request.post(url, {data}); expect(r.status(), url).toBe(status); return r.json(); };
    // ---- Prerequisites through the API: product, staff, credit rule, approval policy.
    await post(makerContext, `${base}/api/staff/login`, {email: 'admin@finora.test', password}, 200);
    const config = {name: 'Fictional Personal Loan', category: 'Personal Loan', description: '', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '100.00', maxAmount: '100000.00', defaultAmount: '1000.00', minTenure: 1, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
    const productId = (await post(makerContext, `${base}/api/staff/loan-products`, {code: 'LNACC-UI', config}, 201)).product.id;
    let product = (await (await makerContext.request.get(`${base}/api/staff/loan-products/${productId}`)).json()).product;
    await post(makerContext, `${base}/api/staff/loan-products/${productId}/activate`, {baseRevisionId: product.currentRevisionId}, 200);
    product = (await (await makerContext.request.get(`${base}/api/staff/loan-products/${productId}`)).json()).product;
    await post(makerContext, `${api}/credit-rules`, {expectedRevision: 0, effectiveDate: '2000-01-01', maxDti: '30', minDisposable: '400'}, 201);
    for (const name of ['Checker', 'Second']) await post(makerContext, `${base}/api/staff/users`, {fullName: `Fictional ${name}`, email: `lnacc-${name.toLowerCase()}@fictional.test`, password, branchId: 1, role: 'ADMIN'}, 201);
    await post(checkerContext, `${base}/api/staff/login`, {email: 'lnacc-checker@fictional.test', password}, 200);
    await post(secondContext, `${base}/api/staff/login`, {email: 'lnacc-second@fictional.test', password}, 200);
    const bands = [{minimumPrincipal: '0', levels: [{role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}, {role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}]}];
    const policy = await post(makerContext, `${api}/sanction-approval-policy`, {expectedRevision: 0, reason: 'Fictional policy', bands}, 201);
    await post(checkerContext, `${api}/sanction-approval-policy/activations`, {policyRevisionId: policy.revision.id, expectedSequence: 0, action: 'ACTIVATED', reason: 'Fictional activation'}, 201);
    const db = new Database(env.SQLITE_PATH); let customerId, documentId;
    try {
      db.pragma('busy_timeout = 10000');
      customerId = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'LNACC-UI-1','Fictional Borrower','ACTIVE','ACTIVE')").run().lastInsertRowid);
      documentId = Number(db.prepare("INSERT INTO customer_kyc_documents(customer_id,document_type,storage_key,mime_type,uploaded_by,scan_status) SELECT ?,'OTHER','fictional-test-only','application/pdf',id,'CLEAN' FROM users WHERE email='admin@finora.test'").run(customerId).lastInsertRowid);
    } finally { db.close(); }
    // ---- The customer asks for a loan in the portal; staff convert it and take it to an approved sanction.
    const registered = await customerContext.request.post(`${base}/api/portal/register`, {data: {fullName: 'Fictional Borrower', email: 'fictional-borrower@finora.test', password: 'FictionalPass!2026'}}); expect([200, 201]).toContain(registered.status());
    const asked = await post(customerContext, `${base}/api/portal/loan-requests`, {branchId: 1, productId, revisionId: product.currentRevisionId, principal: '1000', termCount: 12, purpose: 'Fictional home repair', contactPhone: '', consent: true, idempotencyKey: 'fictional-ui-request-0001'}, 201);
    const converted = await post(makerContext, `${api}/portal-requests/${asked.request.id}/convert`, {expectedSequence: 1, customerId, applicationDate: '2026-01-02'}, 201);
    const id = converted.application.id;
    await post(makerContext, `${api}/${id}/documents`, {documentId}, 201);
    const profile = {employmentType: 'SALARIED', employer: 'Fictional', employmentMonths: 12, monthlyIncome: '1000', annualIncome: null, additionalIncome: '100', householdExpenses: '300', existingEmi: '100', assets: null, liabilities: null, proposedInstallment: '200', source: 'DOCUMENT_REVIEWED', reviewRemarks: 'Fictional review', evidenceDocumentIds: [documentId]};
    await post(makerContext, `${api}/${id}/credit/profile`, {expectedRevision: 0, profile}, 201);
    await post(makerContext, `${api}/${id}/credit/assess`, {expectedRevision: 0, expectedProfileRevision: 1}, 201);
    for (const [from, to] of [['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'UNDER_REVIEW']]) await post(makerContext, `${api}/${id}/transition`, {expectedStatus: from, newStatus: to, remarks: ''}, 200);
    await post(makerContext, `${api}/${id}/credit/reviews`, {expectedRevision: 0, expectedAssessmentRevision: 1, recommendation: 'RECOMMEND_CONSIDERATION', reason: 'Fictional recommendation'}, 201);
    await post(makerContext, `${api}/${id}/transition`, {expectedStatus: 'UNDER_REVIEW', newStatus: 'READY_FOR_REVIEW', remarks: ''}, 200);
    const draft = await post(makerContext, `${api}/${id}/sanction-drafts`, {expectedRevision: 0, expectedAssessmentRevision: 1, expectedReviewRevision: 1, startDate: '2028-01-31', expiryDate: '2099-12-31', conditions: 'Fictional'}, 201);
    const workflowId = (await post(makerContext, `${api}/${id}/sanction-approvals`, {draftId: draft.draft.id, expectedDraftRevision: 1}, 201)).workflow.workflowId;
    await post(checkerContext, `${api}/${id}/sanction-approvals/decision`, {workflowId, expectedSequence: 1, decision: 'APPROVE', remarks: 'Fictional decision'}, 201);
    await post(secondContext, `${api}/${id}/sanction-approvals/decision`, {workflowId, expectedSequence: 2, decision: 'APPROVE', remarks: 'Fictional decision'}, 201);

    // ---- Customer, before pay-out: approved, with no loan yet.
    await customer.goto(`${base}/portal`); await customer.getByRole('heading', {name: 'Welcome, Fictional.'}).waitFor();
    const finances = customer.getByRole('region', {name: 'Your finances'});
    await expect(finances.getByRole('list', {name: 'My loan applications'}).getByRole('listitem').filter({hasText: 'LAPP-0000001'})).toContainText('Approved by the branch');
    await expect(finances.getByRole('list', {name: 'My loans'})).toHaveCount(0);

    // ---- Maker: the sidebar leads to the page; the sanction is ready; request its disbursement.
    await maker.goto(`${base}/staff`); await maker.getByRole('heading', {name: /Welcome,/}).waitFor();
    await maker.getByRole('complementary', {name: 'Staff navigation'}).getByRole('link', {name: 'Loan accounts'}).click();
    await expect(maker.getByRole('heading', {name: 'Loan accounts', level: 1})).toBeVisible();
    const queue = maker.getByRole('region', {name: 'Disbursements'});
    const ready = queue.getByRole('list', {name: 'Approved sanctions ready to pay out'}).getByRole('listitem');
    await expect(ready).toContainText('Fictional Borrower'); await expect(ready).toContainText('₹93.33 a month'); await expect(ready).toContainText('total payable ₹1,120.00');
    await expect(maker.getByRole('region', {name: 'Loan accounts'}).getByText('No loan accounts yet.')).toBeVisible();
    await ready.getByRole('button', {name: 'Request disbursement for Fictional Borrower'}).click();
    const send = ready.getByRole('button', {name: 'Send for approval'});
    await expect(send).toBeDisabled();
    await ready.getByLabel('Pay-out method').selectOption('BANK_TRANSFER');
    await ready.getByLabel('Remarks for the approver').fill('Fictional pay-out to savings account');
    await expect(send).toBeDisabled(); // a transfer needs its reference
    await ready.getByLabel('Transfer or cheque reference').fill('FICT-UTR-001');
    if (shots) await queue.screenshot({path: join(shots, 'disbursement-request.png')});
    await send.click();
    await expect(queue.getByRole('status')).toContainText('Another staff member must approve it before any money is paid out.');
    const mine = queue.getByRole('list', {name: 'Disbursement requests waiting for approval'}).getByRole('listitem');
    await expect(mine).toContainText('You made this request, so another staff member must approve or reject it.');
    await expect(mine.getByRole('button', {name: /Approve and open loan account/})).toHaveCount(0);
    await expect(mine.getByRole('button', {name: 'Withdraw my request'})).toBeVisible();
    await expect(queue.getByText('No approved sanctions are waiting to be paid out.')).toBeVisible();
    expect(await serious(maker, '#disbursements')).toEqual([]);

    // ---- Checker: approve; the account opens with its schedule.
    await checker.goto(`${base}/staff/loan-accounts`);
    const checkerQueue = checker.getByRole('region', {name: 'Disbursements'});
    const waiting = checkerQueue.getByRole('list', {name: 'Disbursement requests waiting for approval'}).getByRole('listitem');
    await expect(waiting).toContainText('by Demo Administrator'); await expect(waiting).toContainText('Bank transfer FICT-UTR-001');
    await waiting.getByRole('button', {name: 'Approve and open loan account for Fictional Borrower'}).click();
    await expect(checkerQueue.getByRole('status')).toContainText('Loan account LN-0000001 opened for Fictional Borrower.');
    const list = checker.getByRole('region', {name: 'Loan accounts'});
    const row = list.getByRole('row').filter({hasText: 'LN-0000001'});
    await expect(row).toContainText('₹1,120.00'); await expect(row).toContainText('Active');
    await expect(checker.getByRole('definition').filter({hasText: '₹1,120.00'}).first()).toBeVisible();
    await row.getByRole('button', {name: 'Open LN-0000001'}).click();
    const detail = checker.getByRole('region', {name: 'Loan account LN-0000001'});
    await expect(detail.getByRole('table')).toContainText('₹83.37');
    await expect(detail.getByRole('row')).toHaveCount(13);
    // Post the next installment with the quick fill; the preview says where the money goes.
    const form = detail.getByRole('form', {name: 'Record a repayment'});
    await form.getByLabel('Amount received (₹)').fill('5000');
    await expect(form.getByRole('alert')).toContainText('more than the outstanding balance of ₹1,120.00');
    await expect(form.getByRole('button', {name: 'Post receipt'})).toBeDisabled();
    await form.getByRole('button', {name: /Next installment/}).click();
    await expect(form.getByLabel('Amount received (₹)')).toHaveValue('93.33');
    await expect(form).toContainText('installment 1: ₹10.00 interest + ₹83.33 principal');
    if (shots) await detail.screenshot({path: join(shots, 'loan-account-detail.png')});
    await form.getByRole('button', {name: 'Post receipt'}).click();
    await expect(detail.getByRole('status')).toContainText('Receipt RCP-0000001 posted for ₹93.33.');
    await expect(detail.getByRole('row').nth(1)).toContainText('Paid');
    // A second, partial receipt by UPI.
    await form.getByLabel('Amount received (₹)').fill('50');
    await form.getByLabel('Method').selectOption('UPI'); await form.getByLabel('Reference').fill('FICT-UPI-77');
    await form.getByRole('button', {name: 'Post receipt'}).click();
    await expect(detail.getByRole('status')).toContainText('Receipt RCP-0000002 posted');
    const receipts = detail.getByRole('list', {name: 'Receipts'});
    await expect(receipts.getByRole('listitem').first()).toContainText('You posted this receipt, so only another staff member can reverse it.');
    await expect(receipts.getByRole('button', {name: /^Reverse RCP/})).toHaveCount(0);
    expect(await serious(checker, '#loan-account-detail')).toEqual([]);
    expect(await serious(checker, '#accounts')).toEqual([]);

    // ---- Maker: reverses the checker's latest receipt with a reason.
    await maker.reload();
    await maker.getByRole('region', {name: 'Loan accounts'}).getByRole('button', {name: 'Open LN-0000001'}).click();
    const makerDetail = maker.getByRole('region', {name: 'Loan account LN-0000001'});
    const makerReceipts = makerDetail.getByRole('list', {name: 'Receipts'});
    await expect(makerReceipts.getByRole('button', {name: /^Reverse RCP/})).toHaveCount(1);
    await makerReceipts.getByRole('button', {name: 'Reverse RCP-0000002'}).click();
    await expect(makerReceipts.getByRole('button', {name: 'Reverse receipt'})).toBeDisabled();
    await makerReceipts.getByLabel('Reason for reversing RCP-0000002').fill('Fictional: UPI payment bounced');
    await makerReceipts.getByRole('button', {name: 'Reverse receipt'}).click();
    await expect(makerDetail.getByRole('status')).toContainText('Receipt RCP-0000002 reversed.');
    await expect(makerReceipts.getByRole('listitem').first()).toContainText('Reversed by Demo Administrator');
    await expect(makerDetail.getByRole('definition').filter({hasText: '₹1,026.67'}).first()).toBeVisible();
    if (shots) await maker.screenshot({path: join(shots, 'loan-accounts-page.png'), fullPage: true});
    // The sanction can no longer be cancelled, and the database agrees with the screen.
    const cancel = await makerContext.request.post(`${api}/${id}/approved-sanction/cancel`, {data: {approvedSanctionId: 1, reason: 'Fictional cancellation'}}); expect(cancel.status()).toBe(409);
    const check = new Database(env.SQLITE_PATH, {readonly: true});
    try {
      expect(check.prepare('SELECT account_no,principal,total_interest,installment_count,method,instrument_reference FROM loan_accounts').all()).toEqual([{account_no: 'LN-0000001', principal: '1000.00', total_interest: '120.00', installment_count: 12, method: 'BANK_TRANSFER', instrument_reference: 'FICT-UTR-001'}]);
      expect(check.prepare('SELECT receipt_no,amount,method FROM loan_repayments ORDER BY id').all()).toEqual([{receipt_no: 'RCP-0000001', amount: '93.33', method: 'CASH'}, {receipt_no: 'RCP-0000002', amount: '50.00', method: 'UPI'}]);
      expect(check.prepare('SELECT count(*) n FROM loan_repayment_reversals').get().n).toBe(1);
      expect(check.prepare('SELECT count(*) n FROM approved_sanction_cancellations').get().n).toBe(0);
    } finally { check.close(); }

    // ---- Customer: the loan, what is due next, the schedule and the payments; nothing about staff.
    await finances.getByRole('button', {name: 'Refresh my loans'}).click();
    const loan = finances.getByRole('list', {name: 'My loans'}).getByRole('listitem').filter({hasText: 'LN-0000001'});
    await expect(loan).toContainText('On schedule'); await expect(loan).toContainText('₹1,026.67'); await expect(loan).toContainText('₹93.33');
    await expect(finances.getByRole('list', {name: 'My loan applications'})).toHaveCount(0);
    await loan.getByText('Repayment schedule', {exact: true}).click();
    await expect(loan.getByRole('row')).toHaveCount(13); await expect(loan.getByRole('row').nth(1)).toContainText('Paid');
    await loan.getByText('Payments received (1)').click();
    await expect(loan).toContainText('Receipt RCP-0000002 · reversed by the branch, not counted');
    await expect(finances).not.toContainText('Demo Administrator'); await expect(finances).not.toContainText('Fictional Checker'); await expect(finances).not.toContainText('bounced');
    await expect(finances.locator('.feature-row').filter({hasText: 'Repayments'})).toHaveCount(0);
    expect(await serious(customer, '[aria-label="Your finances"]')).toEqual([]);
    if (shots) { await finances.scrollIntoViewIfNeeded(); await finances.screenshot({path: join(shots, 'portal-loan.png')}); }
    // Mobile: neither page scrolls sideways.
    for (const page of [customer, maker]) {
      await page.setViewportSize({width: 390, height: 844}); await page.reload(); await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1 && !el.closest('.loan-acc-scroll,.finance-scroll,.staff-sidebar')).slice(0, 6).map(el => el.tagName + '.' + el.className + ' ' + Math.round(el.getBoundingClientRect().right))), page === customer ? 'customer portal' : 'staff page').toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    }
    if (shots) await maker.screenshot({path: join(shots, 'loan-accounts-mobile.png')});
  } finally { for (const c of [makerContext, checkerContext, secondContext, customerContext]) await c.close(); }
});
