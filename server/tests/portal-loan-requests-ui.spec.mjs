// Browser journey for customer portal loan requests, on a temporary database. Fictional data only.
// A portal user sends, withdraws and tracks loan requests; staff convert one into a draft application
// and decline another. Run from the server folder:
//   NIDHI_ROOT=<repo root> npx playwright test tests/portal-loan-requests-ui.spec.mjs
import {test, expect} from 'playwright/test';
import AxeBuilder from '@axe-core/playwright';
import Database from 'better-sqlite3';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const root = process.env.NIDHI_ROOT || resolve('..'), shots = process.env.SCREENSHOT_DIR;
const tmp = mkdtempSync(join(tmpdir(), 'finora-portal-loans-ui-'));
const env = {...process.env, NODE_ENV: 'development', PORT: '3155', SQLITE_PATH: join(tmp, 't.sqlite'), PRIVATE_DOCUMENT_DIR: join(tmp, 'd'), JWT_SECRET: 'fictional-only-test-secret'};
const base = 'http://127.0.0.1:5205';
const children = [];
const wait = async url => { for (let i = 0; i < 120; i++) { try { if ((await fetch(url)).ok) return; } catch {} await new Promise(r => setTimeout(r, 500)); } throw Error('timeout ' + url); };
const stop = p => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.once('exit', r); p.kill(); setTimeout(r, 5000); });
const serious = async (page, selector) => (await new AxeBuilder({page}).include(selector).analyze()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id + ' ' + v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' ' + (n.any[0]?.message || '')).join(' || '));

test.use({channel: process.env.PW_CHANNEL || undefined, viewport: {width: 1440, height: 950}});
test.beforeAll(async () => {
  children.push(spawn(process.execPath, [join(root, 'node_modules/tsx/dist/cli.mjs'), 'src/index.ts'], {cwd: join(root, 'server'), env, stdio: 'ignore'}));
  await wait('http://127.0.0.1:3155/api/health');
  children.push(spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5205', '--strictPort'], {cwd: join(root, 'client'), env: {...env, API_PROXY_TARGET: 'http://127.0.0.1:3155'}, stdio: 'ignore'}));
  await wait(base);
});
test.afterAll(async () => { await Promise.all(children.map(stop)); rmSync(tmp, {recursive: true, force: true}); });

test('customer sends loan requests from the portal and staff convert or decline them', async ({browser}) => {
  test.setTimeout(150000);
  const staffContext = await browser.newContext({viewport: {width: 1440, height: 950}}), customerContext = await browser.newContext({viewport: {width: 1440, height: 950}});
  try {
    const staff = await staffContext.newPage(), customer = await customerContext.newPage();
    // Prerequisites through the API and the database: an active approved product and an active customer record.
    expect((await staff.request.post(`${base}/api/staff/login`, {data: {email: 'admin@finora.test', password: 'DemoAdmin!2026'}})).status()).toBe(200);
    const config = {name: 'Fictional Personal Loan', category: 'Personal Loan', description: 'Fictional product', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '1000.00', maxAmount: '100000.00', defaultAmount: '10000.00', minTenure: 3, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
    const made = await staff.request.post(`${base}/api/staff/loan-products`, {data: {code: 'PLR-UI', config}}); expect(made.status()).toBe(201);
    const productId = (await made.json()).product.id;
    const details = (await (await staff.request.get(`${base}/api/staff/loan-products/${productId}`)).json()).product;
    expect((await staff.request.post(`${base}/api/staff/loan-products/${productId}/activate`, {data: {baseRevisionId: details.currentRevisionId}})).status()).toBe(200);
    const db = new Database(env.SQLITE_PATH);
    try { db.pragma('busy_timeout = 10000'); db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'PLR-UI-1','Fictional Matching Customer','ACTIVE','ACTIVE')").run(); } finally { db.close(); }
    expect([200, 201]).toContain((await customer.request.post(`${base}/api/portal/register`, {data: {fullName: 'Fictional Applicant', email: 'fictional-applicant@finora.test', password: 'FictionalPass!2026'}})).status());

    // Before any request: the finances card says so and lists what is not connected.
    await customer.goto(`${base}/portal`); await customer.getByRole('heading', {name: 'Welcome, Fictional.'}).waitFor();
    const finances = customer.getByRole('region', {name: 'Your finances'});
    await expect(finances.getByText('No loans or applications yet')).toBeVisible();
    // Two demo branches take requests, so no single branch can be named yet.
    await expect(finances.getByText('When the branch you apply to opens an application from your loan request, you can follow it here.')).toBeVisible();
    await expect(finances.getByRole('heading', {name: 'Not available yet'})).toBeVisible();
    for (const name of ['Deposits', 'Statements']) await expect(finances.locator('.feature-row').filter({hasText: name})).toBeVisible();
    // Customer: open the form from the sidebar; empty submit shows field errors and sends nothing.
    await customer.goto(`${base}/portal`); await customer.getByRole('heading', {name: 'Welcome, Fictional.'}).waitFor();
    await customer.getByRole('complementary', {name: 'Customer navigation'}).getByRole('link', {name: 'Apply for a loan'}).click();
    const card = customer.getByRole('region', {name: 'Apply for a loan'});
    await expect(card.getByLabel('Loan product')).toBeDisabled();
    await card.getByRole('combobox').first().selectOption({label: 'North Demo Branch — Finora Demo Institution'});
    await expect(card.getByLabel('Loan product')).toHaveValue(String(productId));
    await expect(card.getByLabel('Product limits')).toContainText('3 to 36 months');
    await card.getByRole('button', {name: 'Send loan request'}).click();
    await expect(card.getByText('Enter an amount using digits, with up to 2 decimal places.')).toBeVisible();
    await expect(card.getByText('Please confirm the declaration.')).toBeVisible();
    await card.getByLabel('Amount requested').fill('500');
    await expect(card.getByText(/Enter an amount between/)).toBeVisible();
    const send = async (amount, term, purpose) => {
      await card.getByLabel('Amount requested').fill(amount); await card.getByLabel(/^Term/).fill(term); await card.getByLabel('Purpose of the loan').fill(purpose);
      await card.getByLabel(/I confirm these details/).check(); await card.getByRole('button', {name: 'Send loan request'}).click();
    };
    await send('40000.50', '24', 'Fictional home repair');
    await expect(card.getByRole('status')).toContainText('Request PLR-0000001 received. This is not a loan approval');
    if (shots) await card.screenshot({path: join(shots, 'loan-request-form.png')});
    await send('15000', '12', 'Fictional second request'); await expect(card.getByRole('status')).toContainText('PLR-0000002');
    await send('9000', '6', 'Fictional third request'); await expect(card.getByRole('status')).toContainText('PLR-0000003');
    // Three open requests is the limit: the form is replaced by an explanation.
    await expect(card.getByText(/You have 3 open requests, which is the maximum/)).toBeVisible();
    await expect(card.getByRole('button', {name: 'Send loan request'})).toHaveCount(0);
    // Withdraw the third.
    await card.getByRole('button', {name: 'Withdraw PLR-0000003'}).click(); await card.getByRole('button', {name: 'Yes, withdraw PLR-0000003'}).click();
    await expect(card.getByRole('status')).toContainText('Request PLR-0000003 withdrawn.');
    await expect(card.getByRole('listitem').filter({hasText: 'PLR-0000003'})).toContainText('Withdrawn');
    await expect(card.getByRole('button', {name: 'Send loan request'})).toBeVisible();
    expect(await serious(customer, '[aria-label="Apply for a loan"]')).toEqual([]);
    // With requests waiting, the finances card names the branch they went to.
    await finances.getByRole('button', {name: 'Refresh my loans'}).click();
    await expect(finances.getByText('You have 2 loan requests waiting for North Demo Branch. An application appears here once it opens one.')).toBeVisible();

    // Staff: the queue shows the two open requests with the unverified-account warning.
    await staff.goto(`${base}/staff`); await staff.getByRole('heading', {name: /Welcome,/}).waitFor();
    await staff.getByRole('complementary', {name: 'Staff navigation'}).getByRole('link', {name: 'Portal loan requests'}).click();
    const queue = staff.getByRole('region', {name: 'Portal loan requests'});
    await expect(queue.getByText('2 open')).toBeVisible();
    const first = queue.getByRole('listitem').filter({hasText: 'PLR-0000001'});
    await expect(first).toContainText('Fictional Applicant'); await expect(first).toContainText('Unverified portal account'); await expect(first).toContainText('₹40,000.50');
    // Convert the first request for a matching customer record.
    await first.getByRole('button', {name: 'Convert PLR-0000001 to application'}).click();
    await expect(first.getByRole('button', {name: 'Create draft application'})).toBeDisabled();
    await first.getByLabel('Customer record').selectOption({label: 'Fictional Matching Customer · PLR-UI-1'});
    if (shots) await queue.screenshot({path: join(shots, 'loan-request-queue.png')});
    await first.getByRole('button', {name: 'Create draft application'}).click();
    await expect(queue.getByRole('status')).toContainText('Draft application LAPP-0000001 created from PLR-0000001.');
    await expect(queue.getByText('1 open')).toBeVisible();
    // Decline the second with a reason.
    const second = queue.getByRole('listitem').filter({hasText: 'PLR-0000002'});
    await second.getByRole('button', {name: 'Decline PLR-0000002'}).click();
    await expect(second.getByRole('button', {name: 'Decline request'})).toBeDisabled();
    await second.getByLabel(/Reason for declining/).fill('Fictional: income proof missing');
    await second.getByRole('button', {name: 'Decline request'}).click();
    await expect(queue.getByRole('status')).toContainText('Request PLR-0000002 declined.');
    await expect(queue.getByText('No open portal loan requests.')).toBeVisible();
    // All requests: outcomes and who acted; the new application is in the applications list.
    await queue.getByLabel('Show').selectOption('ALL');
    await expect(queue.getByRole('listitem').filter({hasText: 'PLR-0000001'})).toContainText('Converted to application LAPP-0000001 by Demo Administrator');
    await expect(queue.getByRole('listitem').filter({hasText: 'PLR-0000002'})).toContainText('Declined by Demo Administrator: Fictional: income proof missing');
    await expect(queue.getByRole('listitem').filter({hasText: 'PLR-0000003'})).toContainText('Withdrawn');
    await expect(staff.getByRole('row').filter({hasText: 'LAPP-0000001'}).first()).toBeVisible();
    expect(await serious(staff, '#portal-loan-requests')).toEqual([]);
    const check = new Database(env.SQLITE_PATH, {readonly: true});
    try {
      expect(check.prepare('SELECT status,principal,term_count,purpose FROM loan_applications').all()).toEqual([{status: 'DRAFT', principal: '40000.50', term_count: 24, purpose: 'Fictional home repair'}]);
      expect(check.prepare('SELECT reference,status FROM portal_loan_requests ORDER BY id').all()).toEqual([{reference: 'PLR-0000001', status: 'CONVERTED'}, {reference: 'PLR-0000002', status: 'DECLINED'}, {reference: 'PLR-0000003', status: 'WITHDRAWN'}]);
      expect(check.prepare('SELECT count(*) n FROM portal_loan_request_events').get().n).toBe(6);
    } finally { check.close(); }

    // Customer sees both outcomes, with no staff names.
    await customer.reload(); await card.getByRole('heading', {name: 'My loan requests'}).waitFor();
    const mineFirst = card.getByRole('listitem').filter({hasText: 'PLR-0000001'}), mineSecond = card.getByRole('listitem').filter({hasText: 'PLR-0000002'});
    await expect(mineFirst).toContainText('Accepted for processing'); await expect(mineFirst).toContainText('The branch opened application LAPP-0000001 for review. This is not an approval.');
    await expect(mineSecond).toContainText('Declined'); await expect(mineSecond).toContainText('Reason: Fictional: income proof missing');
    await expect(card).not.toContainText('Demo Administrator');
    if (shots) { await card.scrollIntoViewIfNeeded(); await card.screenshot({path: join(shots, 'loan-request-outcomes.png')}); }
    // Finances card: the application opened by staff is tracked; declined and withdrawn requests are not applications.
    const tracked = finances.getByRole('listitem').filter({hasText: 'LAPP-0000001'});
    await expect(tracked).toContainText('Fictional Personal Loan'); await expect(tracked).toContainText('Application opened'); await expect(tracked).toContainText('₹40,000.50 over 24 periods');
    await expect(finances.getByRole('list', {name: /Progress of application LAPP-0000001: step 2 of 4/})).toBeVisible();
    await expect(finances).not.toContainText('PLR-0000002');
    // Staff move the application on; Refresh shows the new stage without internal remarks.
    const appId = (await (await staff.request.get(`${base}/api/staff/loan-applications`)).json()).applications[0].id;
    const move = async (expectedStatus, newStatus) => expect((await staff.request.post(`${base}/api/staff/loan-applications/${appId}/transition`, {data: {expectedStatus, newStatus, remarks: 'Fictional internal remark'}})).status()).toBe(200);
    await move('DRAFT', 'SUBMITTED'); await move('SUBMITTED', 'UNDER_REVIEW');
    await finances.getByRole('button', {name: 'Refresh my loans'}).click();
    await expect(tracked).toContainText('Under review'); await expect(finances.getByRole('status')).toContainText('Updated at');
    await move('UNDER_REVIEW', 'DOCUMENTS_REQUIRED');
    await finances.getByRole('button', {name: 'Refresh my loans'}).click();
    await expect(tracked).toContainText('Documents needed'); await expect(tracked).toContainText('The branch needs more documents from you');
    await expect(finances).not.toContainText('Fictional internal remark'); await expect(finances).not.toContainText('Demo Administrator');
    expect(await serious(customer, '[aria-label="Your finances"]')).toEqual([]);
    if (shots) { await finances.scrollIntoViewIfNeeded(); await finances.screenshot({path: join(shots, 'finances-card.png')}); }
    // Open request: any amount, no product. A branch without products offers only this.
    await card.getByRole('combobox').first().selectOption({label: 'Central Demo Branch — Finora Demo Institution'});
    await expect(card.getByLabel('Loan product')).toHaveValue('open');
    await card.getByRole('combobox').first().selectOption({label: 'North Demo Branch — Finora Demo Institution'});
    await card.getByLabel('Loan product').selectOption({label: 'Not sure — any amount, let the branch advise'});
    await expect(card.getByRole('note')).toContainText('Ask for any amount and term.');
    await expect(card.getByLabel('Product limits')).toHaveCount(0);
    await card.getByLabel('Amount requested').fill('2500000'); await card.getByLabel(/^Term/).fill('120'); await card.getByLabel('Purpose of the loan').fill('Fictional shop expansion');
    await card.getByLabel(/I confirm these details/).check(); await card.getByRole('button', {name: 'Send loan request'}).click();
    await expect(card.getByRole('status')).toContainText('Request PLR-0000004 received.');
    const mineOpen = card.getByRole('listitem').filter({hasText: 'PLR-0000004'});
    await expect(mineOpen).toContainText('Any suitable loan'); await expect(mineOpen).toContainText('₹25,00,000.00 over 120 periods');
    expect(await serious(customer, '[aria-label="Apply for a loan"]')).toEqual([]);
    // Staff convert it by choosing the product and the agreed amount and term.
    await queue.getByLabel('Show').selectOption('SUBMITTED');
    const openItem = queue.getByRole('listitem').filter({hasText: 'PLR-0000004'});
    await expect(openItem).toContainText('No product chosen by the applicant'); await expect(openItem).toContainText('₹25,00,000.00');
    await openItem.getByRole('button', {name: 'Convert PLR-0000004 to application'}).click();
    const create = openItem.getByRole('button', {name: 'Create draft application'});
    await openItem.getByLabel('Customer record').selectOption({label: 'Fictional Matching Customer · PLR-UI-1'});
    await expect(create).toBeDisabled(); // a product must be chosen
    await expect(openItem.getByLabel('Agreed amount (₹)')).toHaveValue('2500000.00');
    await openItem.getByLabel('Loan product').selectOption({label: 'Fictional Personal Loan · PLR-UI'});
    await expect(openItem).toContainText('This product allows ₹1,000.00 to ₹1,00,000.00 over 3 to 36 periods.');
    await create.click();
    await expect(queue.getByRole('alert')).toContainText('outside the limits of the chosen product');
    // The form stays open with what was entered; correct the amount and term.
    await openItem.getByLabel('Agreed amount (₹)').fill('90000'); await openItem.getByLabel('Agreed term').fill('36');
    if (shots) await queue.screenshot({path: join(shots, 'open-request-convert.png')});
    await openItem.getByRole('button', {name: 'Create draft application'}).click();
    await expect(queue.getByRole('status')).toContainText('Draft application LAPP-0000002 created from PLR-0000004.');
    expect(await serious(staff, '#portal-loan-requests')).toEqual([]);
    const openCheck = new Database(env.SQLITE_PATH, {readonly: true});
    try {
      expect(openCheck.prepare("SELECT product_id,principal,term_count,status FROM portal_loan_requests WHERE reference='PLR-0000004'").get()).toEqual({product_id: null, principal: '2500000.00', term_count: 120, status: 'CONVERTED'});
      expect(openCheck.prepare("SELECT principal,term_count,purpose,status FROM loan_applications WHERE reference='LAPP-0000002'").get()).toEqual({principal: '90000.00', term_count: 36, purpose: 'Fictional shop expansion', status: 'DRAFT'});
    } finally { openCheck.close(); }
    // Mobile: no sideways scrolling.
    await customer.setViewportSize({width: 390, height: 844}); await customer.reload(); await card.scrollIntoViewIfNeeded();
    expect(await customer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (shots) await customer.screenshot({path: join(shots, 'loan-request-mobile.png')});
  } finally { await staffContext.close(); await customerContext.close(); }
});
