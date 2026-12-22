// Registered tests for loan accounts: maker-checker disbursement of an approved sanction, the
// repayment schedule, receipts and second-person reversal. Every case runs against an isolated
// temporary SQLite database through the real HTTP handlers, inside a savepoint that is rolled back
// afterwards. All people, products and amounts are fictional.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

type Agent = ReturnType<typeof request.agent>;
let db: typeof import('./database.js').db, app: Express, dir: string;
let maker: Agent, checker: Agent, second: Agent, officer: Agent, outsider: Agent;
let makerId: number, checkerId: number;
let customerId: number, productId: number, revisionId: number, documentId: number;
let A: number, B: number, S: number, S2: number, today: string;
const base = '/test-only/loan-accounts';
const password = 'DemoAdmin!2026';
let keys = 0;
const key = () => `fictional-key-${String(++keys).padStart(6, '0')}`;

const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const all = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args);
const count = (table: string) => one<{n: number}>(`SELECT count(*) n FROM ${table}`).n;
const tables = ['loan_disbursement_requests', 'loan_disbursement_decisions', 'loan_accounts', 'loan_account_installments', 'loan_repayments', 'loan_repayment_allocations', 'loan_repayment_reversals'];
const state = () => Object.fromEntries([...tables, 'loan_application_audit', 'approved_sanctions', 'approved_sanction_cancellations', 'loan_application_status_history'].map(t => [t, all(`SELECT * FROM ${t} ORDER BY id`)]));
async function rejected(send: () => PromiseLike<{status: number; body: {code?: string}}>, status: number, code?: string) {
  const before = state(); const r = await send();
  expect(r.status).toBe(status); if (code) expect(r.body.code).toBe(code);
  expect(state()).toEqual(before);
}

async function createApplication(agent: Agent) {
  const r = await agent.post(base).send({customerId, branchId: 1, productId, revisionId, principal: '1000.00', termCount: 12, purpose: 'Fictional', applicationDate: '2026-01-02'});
  expect(r.status).toBe(201); return r.body.application.id as number;
}
async function prepare(id: number) {
  expect((await maker.post(`${base}/${id}/documents`).send({documentId})).status).toBe(201);
  const profile = {employmentType: 'SALARIED', employer: 'Fictional', employmentMonths: 12, monthlyIncome: '1000', annualIncome: null, additionalIncome: '100', householdExpenses: '300', existingEmi: '100', assets: null, liabilities: null, proposedInstallment: '200', source: 'DOCUMENT_REVIEWED', reviewRemarks: 'Fictional review', evidenceDocumentIds: [documentId]};
  expect((await maker.post(`${base}/${id}/credit/profile`).send({expectedRevision: 0, profile})).status).toBe(201);
  expect((await maker.post(`${base}/${id}/credit/assess`).send({expectedRevision: 0, expectedProfileRevision: 1})).status).toBe(201);
  for (const [from, to] of [['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'UNDER_REVIEW']]) expect((await maker.post(`${base}/${id}/transition`).send({expectedStatus: from, newStatus: to, remarks: ''})).status).toBe(200);
  expect((await maker.post(`${base}/${id}/credit/reviews`).send({expectedRevision: 0, expectedAssessmentRevision: 1, recommendation: 'RECOMMEND_CONSIDERATION', reason: 'Fictional recommendation'})).status).toBe(201);
  expect((await maker.post(`${base}/${id}/transition`).send({expectedStatus: 'UNDER_REVIEW', newStatus: 'READY_FOR_REVIEW', remarks: ''})).status).toBe(200);
}
async function approveFully(id: number) {
  const draft = await maker.post(`${base}/${id}/sanction-drafts`).send({expectedRevision: 0, expectedAssessmentRevision: 1, expectedReviewRevision: 1, startDate: '2028-01-31', expiryDate: '2099-12-31', conditions: 'Fictional'}); expect(draft.status).toBe(201);
  const submitted = await maker.post(`${base}/${id}/sanction-approvals`).send({draftId: draft.body.draft.id, expectedDraftRevision: 1}); expect(submitted.status).toBe(201);
  const workflowId = submitted.body.workflow.workflowId as number;
  const decide = (agent: Agent, expectedSequence: number) => agent.post(`${base}/${id}/sanction-approvals/decision`).send({workflowId, expectedSequence, decision: 'APPROVE', remarks: 'Fictional decision'});
  expect((await decide(checker, 1)).body.status).toBe('PARTIALLY_APPROVED');
  const final = await decide(second, 2); expect(final.body.status).toBe('APPROVED');
  return final.body.approved.id as number;
}
const ask = (agent: Agent, sanctionId = S, extra: Record<string, unknown> = {}) => agent.post(`${base}/disbursements`).send({sanctionId, method: 'CASH', instrumentReference: '', remarks: 'Fictional pay-out', idempotencyKey: key(), ...extra});
const decide = (agent: Agent, id: number, decision = 'APPROVE', remarks = '') => agent.post(`${base}/disbursements/${id}/decision`).send({decision, remarks});
/** Requests and approves disbursement of S, returning the new account id. */
async function open(sanctionId = S) {
  const made = await ask(maker, sanctionId); expect(made.status).toBe(201);
  const approved = await decide(checker, made.body.request.id); expect(approved.status).toBe(201);
  return approved.body.request.account.id as number;
}
const pay = (agent: Agent, account: number, amount: string, extra: Record<string, unknown> = {}) => agent.post(`${base}/accounts/${account}/repayments`).send({amount, method: 'CASH', instrumentReference: '', remarks: '', idempotencyKey: key(), ...extra});
const view = async (agent: Agent, account: number) => (await agent.get(`${base}/accounts/${account}`)).body.account;
const reverse = (agent: Agent, account: number, repaymentId: number, reason = 'Fictional reversal') => agent.post(`${base}/accounts/${account}/repayments/${repaymentId}/reverse`).send({reason});
const directAudit = (applicationId: number) => Number(db.prepare("INSERT INTO loan_application_audit(application_id,actor_id,action) VALUES(?,?,'FICTIONAL_DIRECT_ATTEMPT')").run(applicationId, makerId).lastInsertRowid);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-loan-accounts-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  const staff = await import('./staff.js'); app = (await import('./app.js')).app;
  const {loanApplicationRouter} = await import('./loan-applications.js');
  app.use(base, loanApplicationRouter(staff.requireStaff, staff.requirePermission));
  maker = request.agent(app);
  expect((await maker.post('/api/staff/login').send({email: 'admin@finora.test', password})).status).toBe(200);
  makerId = one<{id: number}>("SELECT id FROM users WHERE email='admin@finora.test'").id;
  customerId = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'LNACC-1','Fictional Borrower','ACTIVE','ACTIVE')").run().lastInsertRowid);
  const config = {name: 'Fictional Account Product', category: 'Personal Loan', description: '', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '100.00', maxAmount: '100000.00', defaultAmount: '1000.00', minTenure: 1, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
  const made = await maker.post('/api/staff/loan-products').send({code: 'LNACC', config}); expect(made.status).toBe(201);
  productId = made.body.product.id;
  let product = (await maker.get(`/api/staff/loan-products/${productId}`)).body.product;
  expect((await maker.post(`/api/staff/loan-products/${productId}/activate`).send({baseRevisionId: product.currentRevisionId})).status).toBe(200);
  product = (await maker.get(`/api/staff/loan-products/${productId}`)).body.product; revisionId = product.currentRevisionId;
  expect((await maker.post(`${base}/credit-rules`).send({expectedRevision: 0, effectiveDate: '2000-01-01', maxDti: '30', minDisposable: '400'})).status).toBe(201);
  documentId = Number(db.prepare("INSERT INTO customer_kyc_documents(customer_id,document_type,storage_key,mime_type,uploaded_by,scan_status) VALUES(?,'OTHER','fictional-test-only','application/pdf',?,'CLEAN')").run(customerId, makerId).lastInsertRowid);
  for (const [name, role] of [['checker', 'ADMIN'], ['second', 'ADMIN'], ['officer', 'BRANCH_OFFICER']]) expect((await maker.post('/api/staff/users').send({fullName: `Fictional ${name}`, email: `lnacc-${name}@fictional.test`, password, branchId: 1, role})).status).toBe(201);
  checker = request.agent(app); second = request.agent(app); officer = request.agent(app); outsider = request.agent(app);
  for (const [agent, name] of [[checker, 'checker'], [second, 'second'], [officer, 'officer']] as const) expect((await agent.post('/api/staff/login').send({email: `lnacc-${name}@fictional.test`, password})).status).toBe(200);
  checkerId = one<{id: number}>("SELECT id FROM users WHERE email='lnacc-checker@fictional.test'").id;
  // An administrator of a different institution.
  db.exec("INSERT INTO companies(id,legal_name) VALUES(77,'Fictional other institution'); INSERT INTO branches(id,company_id,code,name) VALUES(77,77,'LNACC-OTHER','Fictional other branch')");
  const foreign = Number(db.prepare("INSERT INTO users(company_id,branch_id,email,password_hash,status) SELECT 77,77,'lnacc-outsider@fictional.test',password_hash,'ACTIVE' FROM users WHERE id=?").run(makerId).lastInsertRowid);
  db.prepare("INSERT INTO staff_profiles(user_id,full_name) VALUES(?,'Fictional outsider')").run(foreign);
  db.prepare("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='ADMIN'").run(foreign);
  expect((await outsider.post('/api/staff/login').send({email: 'lnacc-outsider@fictional.test', password})).status).toBe(200);
  const bands = [{minimumPrincipal: '0', levels: [{role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}, {role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}]}];
  const policy = await maker.post(`${base}/sanction-approval-policy`).send({expectedRevision: 0, reason: 'Fictional policy', bands}); expect(policy.status).toBe(201);
  expect((await checker.post(`${base}/sanction-approval-policy/activations`).send({policyRevisionId: policy.body.revision.id, expectedSequence: 0, action: 'ACTIVATED', reason: 'Fictional activation'})).status).toBe(201);
  A = await createApplication(maker); await prepare(A); S = await approveFully(A);
  B = await createApplication(maker); await prepare(B); S2 = await approveFully(B);
  today = one<{d: string}>("SELECT date('now') d").d;
}, 120000);
beforeEach(() => db.exec('SAVEPOINT loan_account_case'));
afterEach(() => db.exec('ROLLBACK TO loan_account_case; RELEASE loan_account_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('disbursement of an approved sanction', () => {
  it('lists approved sanctions that are ready, with the schedule a pay-out today would produce', async () => {
    const r = await maker.get(`${base}/disbursements`); expect(r.status).toBe(200);
    expect(r.body.pending).toEqual([]); expect(r.body.decided).toEqual([]);
    expect(r.body.ready.map((x: {sanctionId: number}) => x.sanctionId).sort()).toEqual([S, S2].sort());
    const item = r.body.ready.find((x: {sanctionId: number}) => x.sanctionId === S);
    expect(item).toMatchObject({principal: '1000.00', termCount: 12, blocked: null, canRequest: true, customerName: 'Fictional Borrower', plan: {firstInstallment: '93.33', totalInterest: '120.00', totalPayable: '1120.00'}});
    expect(item.plan.firstDueDate > today).toBe(true);
    expect((await maker.get(`${base}/disbursements?x=1`)).status).toBe(400);
  });

  it('validates a request, records it once and refuses a second open request', async () => {
    await rejected(() => ask(maker, S, {method: 'CRYPTO'}), 400, 'INVALID');
    await rejected(() => ask(maker, S, {remarks: 'x'}), 400, 'INVALID');
    await rejected(() => ask(maker, S, {method: 'BANK_TRANSFER'}), 400, 'REFERENCE');
    await rejected(() => ask(maker, 999999), 404, 'NOT_FOUND');
    const audits = count('loan_application_audit'), idempotencyKey = key();
    const made = await ask(maker, S, {idempotencyKey}); expect(made.status).toBe(201);
    expect(made.body.request).toMatchObject({status: 'PENDING', amount: '1000.00', method: 'CASH', isOwn: true, canDecide: false, canWithdraw: true, account: null});
    expect(count('loan_application_audit')).toBe(audits + 1);
    expect(one<{action: string}>('SELECT action FROM loan_application_audit ORDER BY id DESC LIMIT 1').action).toBe('DISBURSEMENT_REQUESTED');
    // The same key replays the same request; a different payload under that key is refused.
    const replay = await ask(maker, S, {idempotencyKey}); expect(replay.status).toBe(200); expect(replay.body.request.id).toBe(made.body.request.id);
    await rejected(() => ask(maker, S, {idempotencyKey, remarks: 'Fictional different remarks'}), 409, 'IDEMPOTENCY');
    await rejected(() => ask(checker, S), 409, 'PENDING');
    expect(count('loan_disbursement_requests')).toBe(1); expect(count('loan_accounts')).toBe(0);
    const queue = (await checker.get(`${base}/disbursements`)).body;
    expect(queue.ready.map((x: {sanctionId: number}) => x.sanctionId)).toEqual([S2]);
    expect(queue.pending[0]).toMatchObject({id: made.body.request.id, canDecide: true, canWithdraw: false, makerName: 'Demo Administrator'});
  });

  it('never lets the maker approve or reject their own request, through the API or directly', async () => {
    const made = await ask(maker); const id = made.body.request.id;
    await rejected(() => decide(maker, id, 'APPROVE'), 403, 'SELF_APPROVAL');
    await rejected(() => decide(maker, id, 'REJECT', 'Fictional reason'), 403, 'SELF_APPROVAL');
    for (const decision of ['APPROVED', 'REJECTED']) expect(() => db.prepare('INSERT INTO loan_disbursement_decisions(request_id,decision,actor_id,remarks,audit_id) VALUES(?,?,?,?,?)').run(id, decision, makerId, 'Fictional direct attempt', directAudit(A))).toThrow(/maker cannot approve or reject/);
    expect(() => db.prepare('INSERT INTO loan_disbursement_decisions(request_id,decision,actor_id,remarks,audit_id) VALUES(?,?,?,?,?)').run(id, 'WITHDRAWN', checkerId, '', directAudit(A))).toThrow(/Only the maker can withdraw/);
    expect(count('loan_disbursement_decisions')).toBe(0);
  });

  it('opens exactly one account with the sanctioned installments when a second person approves', async () => {
    const made = await ask(maker, S, {method: 'BANK_TRANSFER', instrumentReference: 'FICT-UTR-001'}); const id = made.body.request.id;
    const sanctionBefore = one('SELECT * FROM approved_sanctions WHERE id=?', S);
    const approved = await decide(checker, id); expect(approved.status).toBe(201);
    expect(approved.body.request).toMatchObject({status: 'APPROVED', account: {accountNo: 'LN-0000001'}, decision: {decision: 'APPROVED', actorName: 'Fictional checker'}});
    const account = one<{id: number; principal: string; total_interest: string; installment_count: number; disbursed_on: string; method: string; instrument_reference: string}>('SELECT * FROM loan_accounts');
    expect(account).toMatchObject({principal: '1000.00', total_interest: '120.00', installment_count: 12, disbursed_on: today, method: 'BANK_TRANSFER', instrument_reference: 'FICT-UTR-001'});
    const rows = all('SELECT installment_no,due_date,principal_due,interest_due FROM loan_account_installments WHERE account_id=? ORDER BY installment_no', account.id) as {installment_no: number; due_date: string; principal_due: string; interest_due: string}[];
    const sanctioned = JSON.parse(one<{snapshot_json: string}>('SELECT snapshot_json FROM approved_sanctions WHERE id=?', S).snapshot_json).terms.schedule.schedule;
    expect(rows.map(x => [x.principal_due, x.interest_due])).toEqual(sanctioned.map((x: {principal: string; interest: string}) => [x.principal, x.interest]));
    expect(rows.map(x => x.principal_due)).toEqual([...Array(11).fill('83.33'), '83.37']);
    expect(rows.every((x, i) => x.due_date > (i ? rows[i - 1].due_date : today))).toBe(true);
    // The approved sanction is untouched; the decision replays and cannot be changed.
    expect(one('SELECT * FROM approved_sanctions WHERE id=?', S)).toEqual(sanctionBefore);
    const replay = await decide(checker, id); expect(replay.status).toBe(200);
    await rejected(() => decide(second, id), 409, 'DECIDED');
    await rejected(() => decide(second, id, 'REJECT', 'Fictional reason'), 409, 'DECIDED');
    await rejected(() => ask(maker), 409, 'DISBURSED');
    expect(count('loan_accounts')).toBe(1); expect(count('loan_account_installments')).toBe(12);
    expect((await maker.get(`${base}/disbursements`)).body.ready.map((x: {sanctionId: number}) => x.sanctionId)).toEqual([S2]);
  });

  it('lets a checker reject with a reason or the maker withdraw, after which a new request is possible', async () => {
    const first = (await ask(maker)).body.request.id;
    await rejected(() => decide(checker, first, 'REJECT', ''), 400, 'REASON');
    await rejected(() => decide(checker, first, 'WITHDRAW'), 403, 'NOT_MAKER');
    const no = await decide(checker, first, 'REJECT', 'Fictional: wrong reference'); expect(no.status).toBe(201);
    expect(no.body.request).toMatchObject({status: 'REJECTED', account: null, decision: {remarks: 'Fictional: wrong reference'}});
    const secondRequest = (await ask(maker)).body.request.id; expect(secondRequest).not.toBe(first);
    expect((await decide(maker, secondRequest, 'WITHDRAW')).body.request.status).toBe('WITHDRAWN');
    expect(count('loan_accounts')).toBe(0);
    expect((await ask(checker)).status).toBe(201);
    expect((await maker.get(`${base}/disbursements`)).body.decided.map((x: {status: string}) => x.status)).toEqual(['WITHDRAWN', 'REJECTED']);
  });

  it('keeps sanction cancellation and disbursement mutually exclusive', async () => {
    const cancel = (application: number, sanction: number) => maker.post(`${base}/${application}/approved-sanction/cancel`).send({approvedSanctionId: sanction, reason: 'Fictional cancellation'});
    // Cancelled sanction: cannot be requested, and is not listed as ready.
    expect((await cancel(B, S2)).status).toBe(201);
    await rejected(() => ask(maker, S2), 409, 'CANCELLED');
    expect((await maker.get(`${base}/disbursements`)).body.ready.map((x: {sanctionId: number}) => x.sanctionId)).toEqual([S]);
    // Open request: cancellation is refused until it is decided.
    const id = (await ask(maker)).body.request.id;
    await rejected(() => cancel(A, S), 409, 'DISBURSEMENT_PENDING');
    expect(() => db.prepare('INSERT INTO approved_sanction_cancellations(approved_sanction_id,actor_id,reason,audit_id) VALUES(?,?,?,?)').run(S, makerId, 'Fictional direct attempt', directAudit(A))).toThrow(/open disbursement request/);
    // Paid out: cancellation and status changes are refused for good.
    expect((await decide(checker, id)).status).toBe(201);
    await rejected(() => cancel(A, S), 409, 'DISBURSED');
    expect(() => db.prepare('INSERT INTO approved_sanction_cancellations(approved_sanction_id,actor_id,reason,audit_id) VALUES(?,?,?,?)').run(S, makerId, 'Fictional direct attempt', directAudit(A))).toThrow(/disbursed sanction cannot be cancelled/);
    await rejected(() => maker.post(`${base}/${A}/transition`).send({expectedStatus: 'READY_FOR_REVIEW', newStatus: 'REJECTED', remarks: 'Fictional rejection'}), 409, 'DISBURSED');
  });

  it('refuses an expired sanction and one whose installments depend on the start date', async () => {
    // The approved snapshot is immutable, so the test lifts that guard inside its savepoint only.
    const original = one<{snapshot_json: string}>('SELECT snapshot_json FROM approved_sanctions WHERE id=?', S).snapshot_json;
    const rewrite = (change: (snapshot: {terms: {expiryDate: string; schedule: {schedule: {interest: string}[]}}}) => void) => { const snapshot = JSON.parse(original); change(snapshot); db.prepare('UPDATE approved_sanctions SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), S); };
    expect(() => db.prepare('UPDATE approved_sanctions SET snapshot_json=snapshot_json WHERE id=?').run(S)).toThrow();
    db.exec('DROP TRIGGER approved_sanctions_no_update');
    rewrite(snapshot => { snapshot.terms.expiryDate = '2020-01-01'; });
    await rejected(() => ask(maker), 409, 'EXPIRED');
    expect((await maker.get(`${base}/disbursements`)).body.ready.find((x: {sanctionId: number}) => x.sanctionId === S).blocked.code).toBe('EXPIRED');
    rewrite(snapshot => { snapshot.terms.schedule.schedule[0].interest = '10.01'; });
    await rejected(() => ask(maker), 422, 'DATE_DEPENDENT');
    // A request made while valid is still refused at approval if the sanction has since expired.
    rewrite(() => {});
    const id = (await ask(maker)).body.request.id;
    rewrite(snapshot => { snapshot.terms.expiryDate = '2020-01-01'; });
    await rejected(() => decide(checker, id), 409, 'EXPIRED');
  });
});

describe('repayments', () => {
  it('validates receipts and never accepts more than the outstanding balance', async () => {
    const account = await open();
    await rejected(() => pay(maker, account, '0'), 400, 'INVALID');
    await rejected(() => pay(maker, account, '10.005'), 400, 'INVALID');
    await rejected(() => pay(maker, account, '-5'), 400, 'INVALID');
    await rejected(() => pay(maker, account, '50', {method: 'UPI'}), 400, 'REFERENCE');
    await rejected(() => pay(maker, account, '1120.01'), 409, 'EXCEEDS');
    await rejected(() => pay(maker, 999999, '50'), 404, 'NOT_FOUND');
    const before = await view(maker, account);
    expect(before).toMatchObject({status: 'ACTIVE', outstanding: '1120.00', outstandingPrincipal: '1000.00', outstandingInterest: '120.00', overdue: '0.00', totalPaid: '0.00', canCollect: true, nextDue: {installment: 1, amount: '93.33'}});
    expect(before.schedule).toHaveLength(12); expect(before.repayments).toEqual([]);
  });

  it('allocates in schedule order, interest before principal, with exact decimal arithmetic', async () => {
    const account = await open(), idempotencyKey = key();
    // 5.10 covers part of the first installment's interest only.
    const first = await pay(maker, account, '5.1', {idempotencyKey}); expect(first.status).toBe(201); expect(first.body.receiptNo).toBe('RCP-0000001');
    expect(first.body.account.repayments[0].allocations).toEqual([{installment: 1, principal: '0.00', interest: '5.10'}]);
    expect(first.body.account.schedule[0]).toMatchObject({interestPaid: '5.10', principalPaid: '0.00', outstanding: '88.23', status: 'PARTIAL'});
    // Replay of the same key posts nothing new; reuse for another amount is refused.
    const replay = await pay(maker, account, '5.10', {idempotencyKey}); expect(replay.status).toBe(200); expect(replay.body.receiptNo).toBe('RCP-0000001');
    await rejected(() => pay(maker, account, '6.00', {idempotencyKey}), 409, 'IDEMPOTENCY');
    expect(count('loan_repayments')).toBe(1);
    // 0.20 then 0.10: sums that floating point gets wrong must stay exact.
    await pay(checker, account, '0.20'); await pay(checker, account, '0.10');
    expect((await view(maker, account)).schedule[0]).toMatchObject({interestPaid: '5.40', outstanding: '87.93'});
    // 181.26 finishes installment 1 (4.60 + 83.33) and installment 2 (10.00 + 83.33) exactly.
    const big = await pay(checker, account, '181.26', {method: 'UPI', instrumentReference: 'FICT-UPI-9'}); expect(big.status).toBe(201);
    expect(big.body.account.repayments[0].allocations).toEqual([{installment: 1, principal: '83.33', interest: '4.60'}, {installment: 2, principal: '83.33', interest: '10.00'}]);
    expect(big.body.account).toMatchObject({totalPaid: '186.66', outstanding: '933.34', outstandingPrincipal: '833.34', outstandingInterest: '100.00', nextDue: {installment: 3, amount: '93.33'}});
    expect(big.body.account.schedule.slice(0, 3).map((x: {status: string}) => x.status)).toEqual(['PAID', 'PAID', 'UPCOMING']);
    // Every receipt is fully allocated and audited.
    for (const row of all('SELECT id,amount FROM loan_repayments') as {id: number; amount: string}[]) expect(one<{n: number}>('SELECT CAST(round(SUM(CAST(principal_part AS REAL)+CAST(interest_part AS REAL))*100) AS INTEGER) n FROM loan_repayment_allocations WHERE repayment_id=?', row.id).n).toBe(Math.round(Number(row.amount) * 100));
    expect(one<{n: number}>("SELECT count(*) n FROM loan_application_audit WHERE action='REPAYMENT_POSTED'").n).toBe(4);
  });

  it('closes the loan when everything is repaid and then accepts nothing more', async () => {
    const account = await open();
    const done = await pay(maker, account, '1120.00'); expect(done.status).toBe(201);
    expect(done.body.account).toMatchObject({status: 'CLOSED', outstanding: '0.00', totalPaid: '1120.00', nextDue: null, canCollect: false});
    expect(done.body.account.schedule.every((x: {status: string}) => x.status === 'PAID')).toBe(true);
    expect(done.body.account.repayments[0].allocations).toHaveLength(12);
    await rejected(() => pay(maker, account, '1.00'), 409, 'CLOSED');
    const list = (await maker.get(`${base}/accounts?status=CLOSED`)).body;
    expect(list.accounts.map((x: {id: number}) => x.id)).toEqual([account]); expect(list.totals).toMatchObject({count: 1, open: 0, outstanding: '0.00'});
    expect((await maker.get(`${base}/accounts?status=ACTIVE`)).body.accounts).toEqual([]);
  });

  it('reports overdue installments from the due dates without storing a status', async () => {
    const account = await open();
    const {position} = await import('./loan-accounts.js');
    const dues = all('SELECT due_date FROM loan_account_installments WHERE account_id=? ORDER BY installment_no', account) as {due_date: string}[];
    expect(position(account, dues[0].due_date)).toMatchObject({status: 'ACTIVE', overdue: '0.00', dueNow: '93.33'});
    expect(position(account, dues[0].due_date).schedule[0].status).toBe('DUE');
    const later = position(account, dues[2].due_date);
    expect(later).toMatchObject({status: 'OVERDUE', overdue: '186.66', dueNow: '279.99'});
    expect(later.schedule.slice(0, 4).map(x => x.status)).toEqual(['OVERDUE', 'OVERDUE', 'DUE', 'UPCOMING']);
    await pay(maker, account, '100.00');
    expect(position(account, dues[2].due_date)).toMatchObject({overdue: '86.66', nextDue: {installment: 2, amount: '86.66'}});
  });

  it('reverses only the latest receipt, only by a second person, and restores the balance', async () => {
    const account = await open();
    await pay(maker, account, '93.33'); await pay(maker, account, '50.00');
    const [latest, earlier] = (await view(maker, account)).repayments as {id: number; canReverse: boolean}[];
    expect((await view(maker, account)).repayments.map((x: {canReverse: boolean}) => x.canReverse)).toEqual([false, false]);
    expect((await view(checker, account)).repayments.map((x: {canReverse: boolean}) => x.canReverse)).toEqual([true, false]);
    await rejected(() => reverse(maker, account, latest.id), 403, 'SELF_REVERSAL');
    await rejected(() => reverse(checker, account, earlier.id), 409, 'NOT_LATEST');
    await rejected(() => reverse(checker, account, latest.id, 'x'), 400, 'INVALID');
    await rejected(() => reverse(checker, account, 999999), 404, 'NOT_FOUND');
    expect(() => db.prepare('INSERT INTO loan_repayment_reversals(repayment_id,actor_id,reason,audit_id) VALUES(?,?,?,?)').run(latest.id, makerId, 'Fictional direct attempt', directAudit(A))).toThrow(/cannot be reversed by the person who posted it/);
    expect(() => db.prepare('INSERT INTO loan_repayment_reversals(repayment_id,actor_id,reason,audit_id) VALUES(?,?,?,?)').run(earlier.id, checkerId, 'Fictional direct attempt', directAudit(A))).toThrow(/Only the latest receipt/);
    const done = await reverse(checker, account, latest.id); expect(done.status).toBe(201);
    expect(done.body.account).toMatchObject({totalPaid: '93.33', outstanding: '1026.67', nextDue: {installment: 2, amount: '93.33'}});
    expect(done.body.account.repayments[0]).toMatchObject({reversal: {reason: 'Fictional reversal', actorName: 'Fictional checker'}, canReverse: false});
    expect((await reverse(checker, account, latest.id)).status).toBe(200);
    await rejected(() => reverse(second, account, latest.id), 409, 'REVERSED');
    // The receipt and its allocations stay on record; the earlier receipt is now the latest.
    expect(count('loan_repayments')).toBe(2); expect(count('loan_repayment_allocations')).toBe(2); expect(count('loan_repayment_reversals')).toBe(1);
    expect((await reverse(second, account, earlier.id)).status).toBe(201);
    expect(await view(maker, account)).toMatchObject({totalPaid: '0.00', outstanding: '1120.00', status: 'ACTIVE'});
    // Money received again is allocated from the first installment.
    expect((await pay(maker, account, '10.00')).body.account.repayments[0].allocations).toEqual([{installment: 1, principal: '0.00', interest: '10.00'}]);
  });
});

describe('integrity and isolation', () => {
  it('keeps every record immutable and enforces the money rules in the database', async () => {
    const account = await open(); await pay(maker, account, '93.33'); await pay(maker, account, '10.00');
    const latest = one<{id: number}>('SELECT id FROM loan_repayments ORDER BY id DESC LIMIT 1').id;
    expect((await reverse(checker, account, latest)).status).toBe(201);
    for (const table of tables) {
      expect(count(table)).toBeGreaterThan(0);
      expect(() => db.prepare(`UPDATE ${table} SET id=id`).run()).toThrow(/immutable/);
      expect(() => db.prepare(`DELETE FROM ${table}`).run()).toThrow(/immutable/);
    }
    const receipt = one<{id: number}>('SELECT id FROM loan_repayments ORDER BY id LIMIT 1').id;
    const allocation = (repayment: number, installment: number, principal: string, interest: string) => db.prepare('INSERT INTO loan_repayment_allocations(repayment_id,account_id,installment_no,principal_part,interest_part) VALUES(?,?,?,?,?)').run(repayment, account, installment, principal, interest);
    expect(() => allocation(receipt, 2, '0.01', '0.00')).toThrow(/exceed the receipt amount/);
    expect(() => allocation(latest, 3, '1.00', '0.00')).toThrow(/reversed receipt/);
    expect(() => allocation(receipt, 99, '0.00', '0.00')).toThrow();
    // A bigger receipt inserted directly still cannot over-allocate an installment.
    const direct = Number(db.prepare("INSERT INTO loan_repayments(account_id,company_id,branch_id,receipt_no,amount,received_on,method,posted_by,idempotency_key,audit_id) VALUES(?,1,1,'RCP-DIRECT','500.00',?,'CASH',?,'fictional-direct-key-1',?)").run(account, today, makerId, directAudit(A)).lastInsertRowid);
    expect(() => allocation(direct, 2, '83.34', '0.00')).toThrow(/exceeds the installment principal/);
    expect(() => allocation(direct, 2, '0.00', '10.01')).toThrow(/exceeds the installment interest/);
    expect(() => allocation(direct, 1, '0.00', '0.01')).toThrow(/exceeds the installment interest/);
    // Accounts, schedules and requests cannot be created around the workflow.
    expect(() => db.prepare("INSERT INTO loan_account_installments(account_id,installment_no,due_date,principal_due,interest_due) VALUES(?,13,'2099-01-01','1.00','0.00')").run(account)).toThrow(/outside the account schedule/);
    expect(() => db.prepare("INSERT INTO loan_disbursement_requests(company_id,branch_id,sanction_id,application_id,customer_id,amount,method,remarks,maker_id,idempotency_key,audit_id) VALUES(1,1,?,?,?,'999.00','CASH','Fictional direct attempt',?,'fictional-direct-key-2',?)").run(S2, B, customerId, makerId, directAudit(B))).toThrow(/does not match the approved sanction/);
    const pending = (await ask(maker, S2)).body.request.id;
    expect(() => db.prepare("INSERT INTO loan_accounts(company_id,branch_id,customer_id,application_id,sanction_id,disbursement_request_id,decision_id,account_no,principal,total_interest,installment_count,disbursed_on,method,terms_json) VALUES(1,1,?,?,?,?,1,'LN-DIRECT','1000.00','120.00',12,?,'CASH','{}')").run(customerId, B, S2, pending, today)).toThrow(/requires an approved disbursement request/);
  });

  it('hides accounts from other institutions and refuses staff without the permissions', async () => {
    const account = await open(); const request = (await ask(maker, S2)).body.request.id;
    // Another institution sees nothing and can change nothing.
    expect((await outsider.get(`${base}/accounts`)).body.accounts).toEqual([]);
    expect((await outsider.get(`${base}/disbursements`)).body).toMatchObject({ready: [], pending: [], decided: []});
    expect((await outsider.get(`${base}/accounts/${account}`)).status).toBe(404);
    await rejected(() => pay(outsider, account, '10.00'), 404, 'NOT_FOUND');
    await rejected(() => decide(outsider, request), 404, 'NOT_FOUND');
    await rejected(() => ask(outsider, S2), 404, 'NOT_FOUND');
    // A branch officer has none of the loan-account permissions.
    for (const send of [() => officer.get(`${base}/accounts`), () => officer.get(`${base}/accounts/${account}`), () => officer.get(`${base}/disbursements`), () => ask(officer, S2), () => decide(officer, request), () => pay(officer, account, '10.00'), () => reverse(officer, account, 1)]) await rejected(send, 403);
    // Staff of another branch of the same institution cannot write, even with every permission.
    db.prepare('UPDATE users SET branch_id=2 WHERE id=?').run(checkerId);
    await rejected(() => decide(checker, request), 403, 'FORBIDDEN');
    await rejected(() => pay(checker, account, '10.00'), 403, 'FORBIDDEN');
    expect(() => db.prepare('INSERT INTO loan_disbursement_decisions(request_id,decision,actor_id,remarks,audit_id) VALUES(?,?,?,?,?)').run(request, 'APPROVED', checkerId, '', directAudit(B))).toThrow(/same branch/);
    // Anonymous callers are refused.
    expect((await request_anonymous().get(`${base}/accounts`)).status).toBe(401);
  });

  it('shows the borrower amounts, dates and receipts, and nothing about staff', async () => {
    const {customerLoanAccount} = await import('./loan-accounts.js'), {customerStage} = await import('./portal-loan-requests.js');
    expect(customerLoanAccount(A)).toBeNull();
    const account = await open(); await pay(maker, account, '93.33', {remarks: 'Fictional internal note'}); await pay(maker, account, '20.00');
    await reverse(checker, account, one<{id: number}>('SELECT id FROM loan_repayments ORDER BY id DESC LIMIT 1').id);
    const seen = customerLoanAccount(A)!;
    expect(seen).toMatchObject({accountNo: 'LN-0000001', principal: '1000.00', totalInterest: '120.00', disbursedOn: today, status: 'ACTIVE', outstanding: '1026.67', overdue: '0.00', totalPaid: '93.33', nextDue: {amount: '93.33'}});
    expect(seen.schedule[0]).toEqual({installment: 1, dueDate: seen.schedule[0].dueDate, amount: '93.33', paid: '93.33', status: 'PAID'});
    expect(seen.payments).toEqual([{receiptNo: 'RCP-0000002', amount: '20.00', receivedOn: today, method: 'CASH', reversed: true}, {receiptNo: 'RCP-0000001', amount: '93.33', receivedOn: today, method: 'CASH', reversed: false}]);
    expect(JSON.stringify(seen)).not.toMatch(/Fictional internal note|Fictional reversal|Demo Administrator|Fictional checker|postedBy|remarks/);
    expect(customerStage('READY_FOR_REVIEW', 'ACTIVE', 'OPEN')).toMatchObject({stage: 'DISBURSED', step: 4, label: 'Loan paid out'});
    expect(customerStage('READY_FOR_REVIEW', 'ACTIVE', 'CLOSED')).toMatchObject({stage: 'REPAID', step: 4});
    expect(customerStage('READY_FOR_REVIEW', 'ACTIVE').stage).toBe('APPROVED');
  });
});

const request_anonymous = () => request(app);
