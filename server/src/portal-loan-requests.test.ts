// Registered tests for customer portal loan requests. Every case runs through the real HTTP handlers
// against an isolated temporary SQLite database, inside a savepoint that is rolled back afterwards.
// All people, products and institutions are fictional.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

type Agent = ReturnType<typeof request.agent>;
let db: typeof import('./database.js').db, app: Express, dir: string;
let admin: Agent, officer: Agent, otherBranch: Agent, centralAdmin: Agent, viewer: Agent, applicant: Agent, stranger: Agent;
let adminId: number, customerId: number, inactiveCustomerId: number, otherBranchCustomerId: number, productId: number, revisionId: number, applicantId: number;
const staffBase = '/test-only/applications', portalBase = '/test-only/portal-loans';
const password = 'DemoAdmin!2026';
const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const all = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args);
const count = (table: string) => one<{n: number}>(`SELECT count(*) n FROM ${table}`).n;
let keyCounter = 0;
const key = () => `fictional-key-${String(++keyCounter).padStart(6, '0')}`;
const body = (overrides: Record<string, unknown> = {}) => ({branchId: 1, productId, revisionId, principal: '25000', termCount: 12, purpose: 'Fictional home repair', contactPhone: '+91 90000 00000', consent: true, idempotencyKey: key(), ...overrides});
const submit = (agent: Agent, overrides: Record<string, unknown> = {}) => agent.post(portalBase).send(body(overrides));
const convert = (agent: Agent, id: number, customer = customerId, expectedSequence = 1) => agent.post(`${staffBase}/portal-requests/${id}/convert`).send({expectedSequence, customerId: customer, applicationDate: '2026-12-22'});
const decline = (agent: Agent, id: number, reason = 'Fictional decline reason', expectedSequence = 1) => agent.post(`${staffBase}/portal-requests/${id}/decline`).send({expectedSequence, reason});
const state = () => ({requests: all('SELECT * FROM portal_loan_requests ORDER BY id'), events: all('SELECT * FROM portal_loan_request_events ORDER BY id'), applications: all('SELECT * FROM loan_applications ORDER BY id'), audit: all('SELECT * FROM loan_application_audit ORDER BY id'), history: all('SELECT * FROM loan_application_status_history ORDER BY id')});
async function rejected(send: () => PromiseLike<{status: number; body: {code?: string}}>, status: number, code?: string) {
  const before = state(); const r = await send();
  expect(r.status).toBe(status); if (code) expect(r.body.code).toBe(code);
  expect(state()).toEqual(before);
}
async function staffLogin(email: string) { const agent = request.agent(app); expect((await agent.post('/api/staff/login').send({email, password})).status).toBe(200); return agent; }
async function portalUser(name: string, email: string) {
  const agent = request.agent(app);
  const r = await agent.post('/api/portal/register').send({fullName: name, email, password: 'FictionalPass!2026'});
  expect([200, 201]).toContain(r.status);
  return agent;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-portal-loans-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  const staff = await import('./staff.js'); app = (await import('./app.js')).app;
  const {loanApplicationRouter} = await import('./loan-applications.js');
  app.use(staffBase, loanApplicationRouter(staff.requireStaff, staff.requirePermission));
  const {requireUser} = await import('./portal.js'); const {portalLoanRequestRouter} = await import('./portal-loan-requests.js');
  app.use(portalBase, portalLoanRequestRouter(requireUser));
  admin = await staffLogin('admin@finora.test');
  adminId = one<{id: number}>("SELECT id FROM users WHERE email='admin@finora.test'").id;
  expect((await admin.post('/api/staff/users').send({fullName: 'Fictional Viewer', email: 'viewer@fictional.test', password, branchId: 1, role: 'VIEWER'})).status).toBe(201);
  viewer = await staffLogin('viewer@fictional.test');
  // Branch-scoped loan desk staff: a custom role without institution-wide reading.
  const role = await admin.post('/api/staff/roles').send({name: 'Loan Desk', description: 'Fictional', permissions: ['loan_applications.read', 'loan_applications.create', 'customers.read', 'loan_products.read', 'portal_loan_requests.read', 'portal_loan_requests.manage', 'staff.read']});
  expect(role.status).toBe(201);
  for (const [email, branch] of [['officer@finora.test', 1], ['other@finora.test', 2]] as const) { const id = one<{id: number}>('SELECT id FROM users WHERE email=?', email).id; expect((await admin.patch('/api/staff/users/' + id + '/access').send({branchId: branch, status: 'ACTIVE', role: role.body.role.code})).status).toBe(200); }
  officer = await staffLogin('officer@finora.test'); otherBranch = await staffLogin('other@finora.test');
  expect((await admin.post('/api/staff/users').send({fullName: 'Fictional Central Admin', email: 'central-admin@fictional.test', password, branchId: 2, role: 'ADMIN'})).status).toBe(201);
  centralAdmin = await staffLogin('central-admin@fictional.test');
  const customer = (no: string, branch: number, status: string) => Number(db.prepare('INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,?,?,?,?,?)').run(branch, no, `Fictional ${no}`, status, 'ACTIVE').lastInsertRowid);
  customerId = customer('PLR-1', 1, 'ACTIVE'); inactiveCustomerId = customer('PLR-2', 1, 'SUSPENDED'); otherBranchCustomerId = customer('PLR-3', 2, 'ACTIVE');
  const config = {name: 'Fictional Personal Loan', category: 'Personal Loan', description: 'Fictional product', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '1000.00', maxAmount: '100000.00', defaultAmount: '10000.00', minTenure: 3, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
  const made = await admin.post('/api/staff/loan-products').send({code: 'PLR', config}); expect(made.status).toBe(201);
  productId = made.body.product.id;
  let product = (await admin.get(`/api/staff/loan-products/${productId}`)).body.product;
  expect((await admin.post(`/api/staff/loan-products/${productId}/activate`).send({baseRevisionId: product.currentRevisionId})).status).toBe(200);
  product = (await admin.get(`/api/staff/loan-products/${productId}`)).body.product; revisionId = product.currentRevisionId;
  // A draft product that was never activated must not be offered.
  expect((await admin.post('/api/staff/loan-products').send({code: 'PLR-DRAFT', config: {...config, name: 'Fictional Draft Product'}})).status).toBe(201);
  applicant = await portalUser('Fictional Applicant', 'applicant@fictional.test'); stranger = await portalUser('Fictional Stranger', 'stranger@fictional.test');
  applicantId = one<{id: number}>("SELECT id FROM portal_users WHERE email='applicant@fictional.test'").id;
}, 120000);
beforeEach(() => db.exec('SAVEPOINT plr_case'));
afterEach(() => db.exec('ROLLBACK TO plr_case; RELEASE plr_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('customer portal loan requests', () => {
  it('offers only active approved products of each branch and requires a portal session', async () => {
    const r = await applicant.get(`${portalBase}/options`);
    expect(r.status).toBe(200);
    // Every active branch is listed, because any of them can take an open request; only branch 1 offers a product.
    expect(r.body.branches.map((b: {branchId: number; products: unknown[]}) => [b.branchId, b.products.length]).sort()).toEqual([[1, 1], [2, 0]]);
    expect(r.body.openRequests).toEqual({name: 'Any suitable loan', minTenure: 1, maxTenure: 360, termKind: 'MONTHS'});
    const north = r.body.branches.find((b: {branchId: number}) => b.branchId === 1);
    expect(north).toMatchObject({branchId: 1, institution: 'Finora Demo Institution'});
    expect(north.products).toEqual([{productId, revisionId, name: 'Fictional Personal Loan', category: 'Personal Loan', description: 'Fictional product', currency: 'INR', minAmount: '1000.00', maxAmount: '100000.00', minTenure: 3, maxTenure: 36, termKind: 'MONTHS', annualRate: '12', interestMethod: 'FLAT'}]);
    for (const path of ['/options', '']) expect((await request(app).get(portalBase + path)).status).toBe(401);
    await rejected(() => request(app).post(portalBase).send(body()), 401);
    // A staff session is not a portal session.
    expect((await admin.get(`${portalBase}/options`)).status).toBe(401);
  });

  it('submits a request with a decimal-safe amount, a reference and one history row, and creates no loan application', async () => {
    const applications = count('loan_applications');
    const r = await submit(applicant, {principal: '25000.5'});
    expect(r.status).toBe(201);
    expect(r.body.request).toMatchObject({reference: 'PLR-0000001', productName: 'Fictional Personal Loan', principal: '25000.50', termCount: 12, status: 'SUBMITTED', sequence: 1, declineReason: null, applicationReference: null, branchName: 'North Demo Branch'});
    expect(r.body.notice).toMatch(/not a loan approval/);
    expect(count('loan_applications')).toBe(applications);
    expect(all('SELECT sequence,action,portal_actor_id,staff_actor_id FROM portal_loan_request_events WHERE request_id=?', r.body.request.id)).toEqual([{sequence: 1, action: 'SUBMITTED', portal_actor_id: applicantId, staff_actor_id: null}]);
    const mine = await applicant.get(portalBase);
    expect(mine.body.requests.map((x: {reference: string}) => x.reference)).toEqual(['PLR-0000001']);
    expect((await stranger.get(portalBase)).body.requests).toEqual([]);
  });

  it('treats a repeated submission with the same key as one request and rejects a changed retry', async () => {
    const payload = body();
    const first = await applicant.post(portalBase).send(payload); expect(first.status).toBe(201);
    const again = await applicant.post(portalBase).send(payload);
    expect(again.status).toBe(200); expect(again.body.replayed).toBe(true); expect(again.body.request.id).toBe(first.body.request.id);
    expect(count('portal_loan_requests')).toBe(1); expect(count('portal_loan_request_events')).toBe(1);
    await rejected(() => applicant.post(portalBase).send({...payload, principal: '30000'}), 409, 'CONFLICT');
    // Another user may reuse the same key; keys are per account.
    expect((await stranger.post(portalBase).send(payload)).status).toBe(201);
  });

  it('rejects invalid, out-of-limit, unavailable and stale-product requests without writing', async () => {
    await rejected(() => submit(applicant, {principal: '999.99'}), 400, 'TERMS');
    await rejected(() => submit(applicant, {principal: '100000.01'}), 400, 'TERMS');
    await rejected(() => submit(applicant, {termCount: 2}), 400, 'TERMS');
    await rejected(() => submit(applicant, {termCount: 37}), 400, 'TERMS');
    await rejected(() => submit(applicant, {principal: '25000.123'}), 400, 'INVALID');
    await rejected(() => submit(applicant, {principal: '-5'}), 400, 'INVALID');
    await rejected(() => submit(applicant, {principal: 25000}), 400, 'INVALID');
    await rejected(() => submit(applicant, {consent: false}), 400, 'INVALID');
    await rejected(() => submit(applicant, {purpose: 'x'}), 400, 'INVALID');
    await rejected(() => submit(applicant, {idempotencyKey: 'short'}), 400, 'INVALID');
    await rejected(() => submit(applicant, {companyId: 1}), 400, 'INVALID');
    await rejected(() => submit(applicant, {branchId: 2}), 404, 'NOT_FOUND');
    await rejected(() => submit(applicant, {productId: productId + 1}), 404, 'NOT_FOUND');
    await rejected(() => submit(applicant, {revisionId: revisionId + 50}), 409, 'CHANGED');
  });

  it('limits open requests per account and lets the applicant withdraw only their own open request', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 3; i++) { const r = await submit(applicant); expect(r.status).toBe(201); ids.push(r.body.request.id); }
    await rejected(() => submit(applicant), 409, 'LIMIT');
    await rejected(() => stranger.post(`${portalBase}/${ids[0]}/withdraw`).send({expectedSequence: 1}), 404, 'NOT_FOUND');
    await rejected(() => applicant.post(`${portalBase}/${ids[0]}/withdraw`).send({expectedSequence: 5}), 409, 'STALE');
    const withdrawn = await applicant.post(`${portalBase}/${ids[0]}/withdraw`).send({expectedSequence: 1});
    expect(withdrawn.status).toBe(200); expect(withdrawn.body.request).toMatchObject({status: 'WITHDRAWN', sequence: 2});
    await rejected(() => applicant.post(`${portalBase}/${ids[0]}/withdraw`).send({expectedSequence: 2}), 409, 'CLOSED');
    await rejected(() => convert(admin, ids[0], customerId, 2), 409, 'CLOSED');
    // Withdrawing frees a slot.
    expect((await submit(applicant)).status).toBe(201);
  });

  it('shows the branch queue to permitted staff only, scoped by institution and branch', async () => {
    const made = (await submit(applicant)).body.request;
    const queue = await officer.get(`${staffBase}/portal-requests`);
    expect(queue.status).toBe(200); expect(queue.body.openCount).toBe(1); expect(queue.body.canManage).toBe(true);
    expect(queue.body.requests[0]).toMatchObject({id: made.id, reference: made.reference, principal: '25000.00', status: 'SUBMITTED', canAct: true, applicant: {fullName: 'Fictional Applicant', email: 'applicant@fictional.test', verified: false}});
    // Staff of another branch without institution-wide reading see nothing and cannot act.
    expect((await otherBranch.get(`${staffBase}/portal-requests`)).body.requests).toEqual([]);
    await rejected(() => convert(otherBranch, made.id, otherBranchCustomerId), 404, 'NOT_FOUND');
    await rejected(() => decline(otherBranch, made.id), 404, 'NOT_FOUND');
    // An administrator of another branch can see it institution-wide but cannot act on it.
    const central = await centralAdmin.get(staffBase + '/portal-requests');
    expect(central.body.requests[0]).toMatchObject({id: made.id, canAct: false});
    await rejected(() => decline(centralAdmin, made.id), 403, 'FORBIDDEN');
    await rejected(() => convert(centralAdmin, made.id, otherBranchCustomerId), 403, 'FORBIDDEN');
    // A viewer cannot read the queue or act; an anonymous caller is refused.
    expect((await viewer.get(`${staffBase}/portal-requests`)).status).toBe(403);
    await rejected(() => decline(viewer, made.id), 403);
    expect((await request(app).get(`${staffBase}/portal-requests`)).status).toBe(401);
    expect((await officer.get(`${staffBase}/portal-requests?status=NOPE`)).status).toBe(400);
    // Another institution never sees it.
    db.exec("INSERT INTO companies(id,legal_name) VALUES(88,'Fictional other institution'); INSERT INTO branches(id,company_id,code,name) VALUES(88,88,'PLR-OTHER','Fictional other branch')");
    const foreignUser = Number(db.prepare("INSERT INTO users(company_id,branch_id,email,password_hash,status) SELECT 88,88,'plr-foreign@fictional.test',password_hash,'ACTIVE' FROM users WHERE id=?").run(adminId).lastInsertRowid);
    db.prepare("INSERT INTO staff_profiles(user_id,full_name) VALUES(?,'Fictional foreign admin')").run(foreignUser);
    db.prepare("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='ADMIN'").run(foreignUser);
    const foreign = await staffLogin('plr-foreign@fictional.test');
    expect((await foreign.get(`${staffBase}/portal-requests?status=ALL`)).body.requests).toEqual([]);
    await rejected(() => decline(foreign, made.id), 404, 'NOT_FOUND');
  });

  it('converts a request into a draft loan application through the normal creation rules and tells the applicant', async () => {
    const made = (await submit(applicant, {principal: '40000', termCount: 24})).body.request;
    const applications = count('loan_applications');
    const r = await convert(officer, made.id);
    expect(r.status).toBe(201);
    expect(r.body.request).toMatchObject({status: 'CONVERTED', sequence: 2, canAct: false});
    expect(count('loan_applications')).toBe(applications + 1);
    const application = one<Record<string, unknown>>('SELECT * FROM loan_applications WHERE id=?', r.body.application.id);
    expect(application).toMatchObject({company_id: 1, branch_id: 1, customer_id: customerId, product_id: productId, product_revision_id: revisionId, status: 'DRAFT', principal: '40000.00', term_count: 24, purpose: 'Fictional home repair', application_date: '2026-12-22'});
    expect(one<{action: string}>('SELECT action FROM loan_application_audit WHERE application_id=?', r.body.application.id).action).toBe('APPLICATION_CREATED');
    expect(one<{n: number}>('SELECT count(*) n FROM loan_application_status_history WHERE application_id=?', r.body.application.id).n).toBe(1);
    expect(all('SELECT sequence,action FROM portal_loan_request_events WHERE request_id=? ORDER BY sequence', made.id)).toEqual([{sequence: 1, action: 'SUBMITTED'}, {sequence: 2, action: 'CONVERTED'}]);
    const seen = (await applicant.get(portalBase)).body.requests[0];
    expect(seen).toMatchObject({status: 'CONVERTED', applicationReference: r.body.application.reference, declineReason: null});
    expect(JSON.stringify(seen)).not.toMatch(/officer|Demo Branch Officer|staff/i);
    // A second conversion or a decline of the same request is refused.
    await rejected(() => convert(admin, made.id, customerId, 2), 409, 'CLOSED');
    await rejected(() => decline(admin, made.id, 'Fictional late decline', 2), 409, 'CLOSED');
    await rejected(() => applicant.post(`${portalBase}/${made.id}/withdraw`).send({expectedSequence: 2}), 409, 'CLOSED');
  });

  it('reports application progress to the applicant without remarks, staff or other customers\' data', async () => {
    const made = (await submit(applicant)).body.request;
    expect((await applicant.get(portalBase)).body.requests[0].application).toBeNull();
    const converted = await convert(officer, made.id); expect(converted.status).toBe(201);
    const id = converted.body.application.id as number;
    const seen = async () => (await applicant.get(portalBase)).body.requests[0].application;
    expect(await seen()).toMatchObject({reference: converted.body.application.reference, stage: 'OPENED', step: 2, label: 'Application opened'});
    const move = async (from: string, to: string) => expect((await admin.post(staffBase + '/' + id + '/transition').send({expectedStatus: from, newStatus: to, remarks: 'Fictional internal remark'})).status).toBe(200);
    await move('DRAFT', 'SUBMITTED'); expect((await seen()).stage).toBe('IN_REVIEW');
    await move('SUBMITTED', 'UNDER_REVIEW'); expect(await seen()).toMatchObject({stage: 'IN_REVIEW', step: 3});
    await move('UNDER_REVIEW', 'DOCUMENTS_REQUIRED'); expect((await seen()).stage).toBe('DOCUMENTS_NEEDED');
    await move('DOCUMENTS_REQUIRED', 'DOCUMENTS_SUBMITTED'); await move('DOCUMENTS_SUBMITTED', 'UNDER_REVIEW');
    await move('UNDER_REVIEW', 'REJECTED');
    const final = await seen();
    expect(final).toMatchObject({stage: 'NOT_APPROVED', step: 4, label: 'Not approved'});
    expect(Object.keys(final).sort()).toEqual(['detail', 'label', 'reference', 'stage', 'step', 'updatedAt']);
    expect(JSON.stringify((await applicant.get(portalBase)).body)).not.toMatch(/Fictional internal remark|Demo Administrator|customer_id|PLR-1"/);
    // Someone else's portal account sees nothing of it.
    expect((await stranger.get(portalBase)).body.requests).toEqual([]);
  });

  it('maps every application status and sanction state to a customer stage', async () => {
    const {customerStage} = await import('./portal-loan-requests.js');
    const stage = (status: string, sanction: 'NONE' | 'ACTIVE' | 'CANCELLED' = 'NONE') => customerStage(status, sanction).stage;
    expect(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'DOCUMENTS_REQUIRED', 'DOCUMENTS_SUBMITTED', 'READY_FOR_REVIEW', 'REJECTED', 'CANCELLED'].map(s => stage(s))).toEqual(['OPENED', 'IN_REVIEW', 'IN_REVIEW', 'DOCUMENTS_NEEDED', 'IN_REVIEW', 'FINAL_REVIEW', 'NOT_APPROVED', 'CLOSED']);
    expect(stage('READY_FOR_REVIEW', 'ACTIVE')).toBe('APPROVED');
    expect(customerStage('READY_FOR_REVIEW', 'ACTIVE').detail).toMatch(/No money has been paid out/);
    // A cancelled approval is never shown as approved; a closed or rejected application wins over any sanction.
    expect(stage('READY_FOR_REVIEW', 'CANCELLED')).toBe('FINAL_REVIEW');
    expect(stage('UNDER_REVIEW', 'CANCELLED')).toBe('IN_REVIEW');
    expect(stage('CANCELLED', 'ACTIVE')).toBe('CLOSED');
    expect(stage('REJECTED', 'ACTIVE')).toBe('NOT_APPROVED');
    expect(stage('SOMETHING_NEW')).toBe('OPENED');
  });

  it('refuses conversion for a wrong, inactive or other-branch customer and for a stale sequence, writing nothing', async () => {
    const made = (await submit(applicant)).body.request;
    await rejected(() => convert(officer, made.id, 999999), 404, 'CUSTOMER');
    await rejected(() => convert(officer, made.id, otherBranchCustomerId), 404, 'CUSTOMER');
    await rejected(() => convert(officer, made.id, inactiveCustomerId), 409, 'INACTIVE');
    await rejected(() => convert(officer, made.id, customerId, 7), 409, 'STALE');
    await rejected(() => officer.post(`${staffBase}/portal-requests/${made.id}/convert`).send({expectedSequence: 1, customerId, applicationDate: '2026-13-40'}), 400, 'INVALID');
    expect((await convert(officer, made.id)).status).toBe(201);
  });

  it('refuses conversion when the product was deactivated after the request, and still allows a decline', async () => {
    const made = (await submit(applicant)).body.request;
    db.prepare("UPDATE loan_products SET status='INACTIVE' WHERE id=?").run(productId);
    await rejected(() => convert(officer, made.id), 409, 'REVISION');
    expect((await applicant.get(`${portalBase}/options`)).body.branches.every((b: {products: unknown[]}) => b.products.length === 0)).toBe(true);
    expect((await decline(officer, made.id, 'Fictional: product withdrawn')).status).toBe(200);
  });

  it('accepts an open request for any amount without a product, and nothing else changes', async () => {
    const open = (overrides: Record<string, unknown> = {}) => { const {productId: _p, revisionId: _r, ...rest} = body(overrides); return applicant.post(portalBase).send(rest); };
    // Far above the product's 100000.00 limit, with paise, and a term no product offers.
    const idempotencyKey = key();
    const made = await open({principal: '7654321.05', termCount: 240, idempotencyKey}); expect(made.status).toBe(201);
    expect(made.body.request).toMatchObject({reference: 'PLR-0000001', productName: 'Any suitable loan', openRequest: true, principal: '7654321.05', termCount: 240, status: 'SUBMITTED'});
    expect(one('SELECT product_id,product_revision_id,product_name,principal FROM portal_loan_requests')).toEqual({product_id: null, product_revision_id: null, product_name: 'Any suitable loan', principal: '7654321.05'});
    expect(count('portal_loan_request_events')).toBe(1); expect(count('loan_applications')).toBe(0);
    // Replays once; a product request is unaffected and still bound by its limits.
    expect((await open({principal: '7654321.05', termCount: 240, idempotencyKey})).status).toBe(200);
    await rejected(() => open({principal: '99.00', termCount: 240, idempotencyKey}), 409, 'CONFLICT');
    await rejected(() => submit(applicant, {principal: '7654321.05'}), 400, 'TERMS');
    expect((await submit(applicant)).body.request).toMatchObject({openRequest: false, productName: 'Fictional Personal Loan'});
    // Small amounts are fine too; a branch with no products can be asked.
    expect((await open({principal: '1', termCount: 1, branchId: 2})).status).toBe(201);
    // Still refused: no amount, half a product, an unknown or inactive branch.
    await rejected(() => open({principal: '0'}), 400, 'TERMS');
    await rejected(() => open({principal: '10.005'}), 400, 'INVALID');
    await rejected(() => open({termCount: 361}), 400, 'INVALID');
    await rejected(() => applicant.post(portalBase).send({...body(), revisionId: undefined}), 400, 'INVALID');
    await rejected(() => open({branchId: 99999}), 404, 'NOT_FOUND');
    db.prepare("UPDATE branches SET status='INACTIVE' WHERE id=2").run();
    await rejected(() => open({branchId: 2}), 404, 'NOT_FOUND');
    // The limit on open requests applies to both kinds together.
    await rejected(() => open({principal: '500'}), 409, 'LIMIT');
  });

  it('converts an open request only with a product, amount and term chosen by staff', async () => {
    const {productId: _p, revisionId: _r, ...rest} = body({principal: '7654321.05', termCount: 240});
    const made = (await applicant.post(portalBase).send(rest)).body.request;
    const queue = (await officer.get(`${staffBase}/portal-requests`)).body.requests;
    expect(queue[0]).toMatchObject({id: made.id, openRequest: true, productId: null, productName: 'Any suitable loan', principal: '7654321.05'});
    const go = (extra: Record<string, unknown>) => officer.post(`${staffBase}/portal-requests/${made.id}/convert`).send({expectedSequence: 1, customerId, applicationDate: '2026-12-22', ...extra});
    await rejected(() => go({}), 400, 'PRODUCT');
    await rejected(() => go({productId, principal: '50000'}), 400, 'PRODUCT');
    await rejected(() => go({productId: 99999, principal: '50000', termCount: 24}), 404, 'PRODUCT');
    // What the applicant asked for is outside the product; staff must agree something the product allows.
    await rejected(() => go({productId, principal: '7654321.05', termCount: 240}), 409, 'TERMS');
    await rejected(() => go({productId, principal: '50000', termCount: 240}), 409, 'TERMS');
    const done = await go({productId, principal: '50000.5', termCount: 24}); expect(done.status).toBe(201);
    expect(one('SELECT product_id,principal,term_count,purpose,status FROM loan_applications WHERE id=?', done.body.application.id)).toEqual({product_id: productId, principal: '50000.50', term_count: 24, purpose: 'Fictional home repair', status: 'DRAFT'});
    // The request keeps what was asked; the applicant sees it was accepted for processing.
    expect(one('SELECT status,principal,term_count,product_id,application_id FROM portal_loan_requests WHERE id=?', made.id)).toEqual({status: 'CONVERTED', principal: '7654321.05', term_count: 240, product_id: null, application_id: done.body.application.id});
    expect((await applicant.get(portalBase)).body.requests[0]).toMatchObject({status: 'CONVERTED', openRequest: true, principal: '7654321.05', application: {stage: 'OPENED'}});
    // A request that names its product cannot have its terms replaced at conversion.
    const named = (await submit(applicant)).body.request;
    await rejected(() => officer.post(`${staffBase}/portal-requests/${named.id}/convert`).send({expectedSequence: 1, customerId, applicationDate: '2026-12-22', productId, principal: '50000', termCount: 24}), 400, 'INVALID');
    expect((await convert(officer, named.id)).status).toBe(201);
  });

  it('declines with a mandatory reason that the applicant can read', async () => {
    const made = (await submit(applicant)).body.request;
    await rejected(() => decline(officer, made.id, 'x'), 400, 'INVALID');
    await rejected(() => decline(officer, made.id, 'Fictional decline', 3), 409, 'STALE');
    const r = await decline(officer, made.id, 'Fictional: income proof missing');
    expect(r.status).toBe(200); expect(r.body.request).toMatchObject({status: 'DECLINED', sequence: 2});
    expect(r.body.request.events[1]).toMatchObject({action: 'DECLINED', reason: 'Fictional: income proof missing', by: 'STAFF', staffName: 'Demo Branch Officer'});
    expect((await applicant.get(portalBase)).body.requests[0]).toMatchObject({status: 'DECLINED', declineReason: 'Fictional: income proof missing', applicationReference: null});
    expect(count('loan_applications')).toBe(0);
    await rejected(() => convert(officer, made.id, customerId, 2), 409, 'CLOSED');
  });

  it('keeps requests and their history immutable under direct SQL', async () => {
    const made = (await submit(applicant)).body.request;
    expect(() => db.prepare("UPDATE portal_loan_requests SET principal='99999.00' WHERE id=?").run(made.id)).toThrow(/immutable/);
    expect(() => db.prepare('UPDATE portal_loan_requests SET portal_user_id=portal_user_id+1 WHERE id=?').run(made.id)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM portal_loan_requests WHERE id=?').run(made.id)).toThrow(/cannot be deleted/);
    expect(() => db.prepare("UPDATE portal_loan_requests SET status='DECLINED' WHERE id=?").run(made.id)).toThrow(/outcome is invalid/);
    expect(() => db.prepare("UPDATE portal_loan_request_events SET reason='changed' WHERE request_id=?").run(made.id)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM portal_loan_request_events WHERE request_id=?').run(made.id)).toThrow(/immutable/);
    // An event must describe the request's current state, and a staff actor must belong to the branch.
    expect(() => db.prepare("INSERT INTO portal_loan_request_events(request_id,sequence,action,staff_actor_id,reason) VALUES(?,2,'DECLINED',?,'Fictional forged')").run(made.id, adminId)).toThrow(/does not match the request/);
    expect((await decline(officer, made.id)).status).toBe(200);
    expect(() => db.prepare("UPDATE portal_loan_requests SET status='CONVERTED',sequence=3,application_id=NULL WHERE id=?").run(made.id)).toThrow();
    expect(() => db.prepare("UPDATE portal_loan_requests SET status='WITHDRAWN',sequence=3 WHERE id=?").run(made.id)).toThrow(/already closed/);
  });

  it('rolls back the application and the request together when a late write fails', async () => {
    const made = (await submit(applicant)).body.request;
    db.exec("CREATE TEMP TRIGGER fail_plr_event BEFORE INSERT ON portal_loan_request_events WHEN NEW.action IN ('CONVERTED','DECLINED','SUBMITTED') BEGIN SELECT RAISE(ABORT,'injected failure'); END");
    try {
      await rejected(() => convert(officer, made.id), 500);
      await rejected(() => decline(officer, made.id), 500);
      await rejected(() => submit(stranger), 500);
      expect(one<{last_value: number}>('SELECT last_value FROM loan_application_sequences WHERE company_id=1')?.last_value ?? 0).toBe(0);
    } finally { db.exec('DROP TRIGGER fail_plr_event'); }
    expect((await convert(officer, made.id)).status).toBe(201);
  });

  it('lets exactly one of a concurrent convert and decline succeed', async () => {
    const made = (await submit(applicant)).body.request;
    const [a, b] = await Promise.all([convert(officer, made.id), decline(admin, made.id)]);
    expect([a.status, b.status].sort()).toEqual(a.status === 201 ? [201, 409] : [200, 409]);
    const row = one<{status: string; sequence: number; application_id: number | null}>('SELECT status,sequence,application_id FROM portal_loan_requests WHERE id=?', made.id);
    expect(row.sequence).toBe(2);
    expect(count('loan_applications')).toBe(row.status === 'CONVERTED' ? 1 : 0);
    expect(one<{n: number}>('SELECT count(*) n FROM portal_loan_request_events WHERE request_id=?', made.id).n).toBe(2);
  });
});
