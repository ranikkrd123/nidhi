// Registered tests for the sanction replacement reassignment engine. Every case runs against an
// isolated temporary SQLite database through the real HTTP handlers, inside a savepoint that is
// rolled back afterwards. All people, products and applications are fictional.
import {beforeAll, beforeEach, afterEach, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {Express} from 'express';

type Agent = ReturnType<typeof request.agent>;
let db: typeof import('./database.js').db, app: Express, dir: string;
let maker: Agent, checker: Agent, second: Agent;
let makerId: number, checkerId: number;
let customerId: number, otherCustomerId: number, productId: number, revisionId: number, documentId: number;
// A: approved then cancelled (sanction S). B: original replacement target of request R.
// C: fully prepared candidate. D: plain open candidate. E: another customer's application.
// F: another branch. G: another institution. A2: second approved then cancelled sanction (S2).
let A: number, B: number, C: number, D: number, E: number, F: number, G: number, A2: number;
let S: number, S2: number, R: number;
const base = '/test-only/reassignment';
const password = 'DemoAdmin!2026';

const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const all = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...args);
const count = (table: string) => one<{n: number}>(`SELECT count(*) n FROM ${table}`).n;

async function createApplication(agent: Agent, customer: number, branch = 1, product = productId, revision = revisionId) {
  const r = await agent.post(base).send({customerId: customer, branchId: branch, productId: product, revisionId: revision, principal: '1000.00', termCount: 12, purpose: 'Fictional', applicationDate: '2026-01-02'});
  expect(r.status).toBe(201);
  return r.body.application.id as number;
}
/** Takes a new application through evidence, credit profile, assessment and review to READY_FOR_REVIEW. */
async function prepare(id: number) {
  expect((await maker.post(`${base}/${id}/documents`).send({documentId})).status).toBe(201);
  const profile = {employmentType: 'SALARIED', employer: 'Fictional', employmentMonths: 12, monthlyIncome: '1000', annualIncome: null, additionalIncome: '100', householdExpenses: '300', existingEmi: '100', assets: null, liabilities: null, proposedInstallment: '200', source: 'DOCUMENT_REVIEWED', reviewRemarks: 'Fictional review', evidenceDocumentIds: [documentId]};
  expect((await maker.post(`${base}/${id}/credit/profile`).send({expectedRevision: 0, profile})).status).toBe(201);
  expect((await maker.post(`${base}/${id}/credit/assess`).send({expectedRevision: 0, expectedProfileRevision: 1})).status).toBe(201);
  for (const [from, to] of [['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'UNDER_REVIEW']]) expect((await maker.post(`${base}/${id}/transition`).send({expectedStatus: from, newStatus: to, remarks: ''})).status).toBe(200);
  expect((await maker.post(`${base}/${id}/credit/reviews`).send({expectedRevision: 0, expectedAssessmentRevision: 1, recommendation: 'RECOMMEND_CONSIDERATION', reason: 'Fictional recommendation'})).status).toBe(201);
  expect((await maker.post(`${base}/${id}/transition`).send({expectedStatus: 'UNDER_REVIEW', newStatus: 'READY_FOR_REVIEW', remarks: ''})).status).toBe(200);
}
const createDraft = (id: number, expectedRevision = 0) => maker.post(`${base}/${id}/sanction-drafts`).send({expectedRevision, expectedAssessmentRevision: 1, expectedReviewRevision: 1, startDate: '2028-01-31', expiryDate: '2099-12-31', conditions: 'Fictional'});
const submit = (id: number, draftId: number, revision = 1) => maker.post(`${base}/${id}/sanction-approvals`).send({draftId, expectedDraftRevision: revision});
const decide = (agent: Agent, id: number, workflowId: number, expectedSequence: number, decision = 'APPROVE', remarks = 'Fictional decision') =>
  agent.post(`${base}/${id}/sanction-approvals/decision`).send({workflowId, expectedSequence, decision, remarks});
async function approveFully(id: number) {
  const draft = await createDraft(id); expect(draft.status).toBe(201);
  const submitted = await submit(id, draft.body.draft.id); expect(submitted.status).toBe(201);
  const workflowId = submitted.body.workflow.workflowId as number;
  expect((await decide(checker, id, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
  const final = await decide(second, id, workflowId, 2); expect(final.body.status).toBe('APPROVED');
  return final.body.approved.id as number;
}
const reassign = (agent: Agent, newApplicationId: number, expectedRevision = 0, reason = 'Fictional reassignment', requestId = R, originalApp = A) =>
  agent.post(`${base}/${originalApp}/approved-sanction/replacement/reassign`).send({requestId, expectedRevision, newApplicationId, reason});
const history = (agent: Agent = maker) => agent.get(`${base}/${A}/approved-sanction/replacement/${R}/reassignments`);

/** Everything a rejected reassignment must leave untouched. */
function state() {
  return {
    requests: all('SELECT * FROM sanction_replacement_requests ORDER BY id'),
    reassignments: all('SELECT * FROM sanction_replacement_reassignments ORDER BY id'),
    withdrawals: all('SELECT * FROM sanction_replacement_withdrawals ORDER BY id'),
    legacyLinks: all('SELECT * FROM sanction_replacement_links ORDER BY id'),
    reassignedLinks: all('SELECT * FROM sanction_reassignment_links ORDER BY id'),
    approved: all('SELECT * FROM approved_sanctions ORDER BY id'),
    cancellations: all('SELECT * FROM approved_sanction_cancellations ORDER BY id'),
    drafts: all('SELECT * FROM sanction_draft_revisions ORDER BY id'),
    workflows: all('SELECT * FROM sanction_approval_workflows ORDER BY id'),
    events: all('SELECT * FROM sanction_approval_events ORDER BY id'),
    audit: all('SELECT * FROM loan_application_audit ORDER BY id'),
    sequence: all('SELECT * FROM sanction_approved_sequences ORDER BY company_id'),
  };
}
async function rejected(send: () => PromiseLike<{status: number; body: {code?: string}}>, status: number, code?: string) {
  const before = state();
  const r = await send();
  expect(r.status).toBe(status);
  if (code) expect(r.body.code).toBe(code);
  expect(state()).toEqual(before);
}
/** A direct SQL insert that bypasses the API must still be refused by the database guards. */
function directReassignment(newApplicationId: number, revision: number, previous: number, requestId = R) {
  const audit = Number(db.prepare("INSERT INTO loan_application_audit(application_id,actor_id,action) VALUES(?,?,'FICTIONAL_DIRECT_ATTEMPT')").run(newApplicationId, makerId).lastInsertRowid);
  return db.prepare('INSERT INTO sanction_replacement_reassignments(request_id,revision,previous_application_id,new_application_id,actor_id,reason,audit_id) VALUES(?,?,?,?,?,?,?)').run(requestId, revision, previous, newApplicationId, makerId, 'Fictional direct attempt', audit);
}
/** Creates a staff user, product and application in another institution or branch. */
async function foreignApplication(company: number, branch: number, tag: string) {
  const user = Number(db.prepare("INSERT INTO users(company_id,branch_id,email,password_hash,status) SELECT ?,?,?,password_hash,'ACTIVE' FROM users WHERE id=?").run(company, branch, `reassign-${tag}@fictional.test`, makerId).lastInsertRowid);
  db.prepare("INSERT INTO staff_profiles(user_id,full_name) VALUES(?,'Fictional foreign actor')").run(user);
  db.prepare("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE code='ADMIN'").run(user);
  const agent = request.agent(app);
  expect((await agent.post('/api/staff/login').send({email: `reassign-${tag}@fictional.test`, password})).status).toBe(200);
  const customer = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(?,?,?,'Fictional foreign customer','ACTIVE','ACTIVE')").run(company, branch, `REASSIGN-${tag}`).lastInsertRowid);
  const config = JSON.parse(one<{config: string}>('SELECT product_snapshot_json AS config FROM loan_applications WHERE id=?', A).config);
  config.branchIds = [branch];
  const product = await agent.post('/api/staff/loan-products').send({code: `REASSIGN-${tag}`, config}); expect(product.status).toBe(201);
  const pid = product.body.product.id;
  let details = (await agent.get(`/api/staff/loan-products/${pid}`)).body.product;
  expect((await agent.post(`/api/staff/loan-products/${pid}/activate`).send({baseRevisionId: details.currentRevisionId})).status).toBe(200);
  details = (await agent.get(`/api/staff/loan-products/${pid}`)).body.product;
  return createApplication(agent, customer, branch, pid, details.currentRevisionId);
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-reassignment-'));
  process.env.SQLITE_PATH = join(dir, 'test.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  const staff = await import('./staff.js'); app = (await import('./app.js')).app;
  const {loanApplicationRouter} = await import('./loan-applications.js');
  app.use(base, loanApplicationRouter(staff.requireStaff, staff.requirePermission));
  maker = request.agent(app);
  expect((await maker.post('/api/staff/login').send({email: 'admin@finora.test', password})).status).toBe(200);
  makerId = one<{id: number}>("SELECT id FROM users WHERE email='admin@finora.test'").id;
  customerId = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'REASSIGN-1','Fictional Applicant','ACTIVE','ACTIVE')").run().lastInsertRowid);
  otherCustomerId = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'REASSIGN-2','Fictional Other Applicant','ACTIVE','ACTIVE')").run().lastInsertRowid);
  const config = {name: 'Fictional Reassignment Product', category: 'Personal Loan', description: '', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '100.00', maxAmount: '100000.00', defaultAmount: '1000.00', minTenure: 1, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
  const made = await maker.post('/api/staff/loan-products').send({code: 'REASSIGN', config}); expect(made.status).toBe(201);
  productId = made.body.product.id;
  let product = (await maker.get(`/api/staff/loan-products/${productId}`)).body.product;
  expect((await maker.post(`/api/staff/loan-products/${productId}/activate`).send({baseRevisionId: product.currentRevisionId})).status).toBe(200);
  product = (await maker.get(`/api/staff/loan-products/${productId}`)).body.product; revisionId = product.currentRevisionId;
  expect((await maker.post(`${base}/credit-rules`).send({expectedRevision: 0, effectiveDate: '2000-01-01', maxDti: '30', minDisposable: '400'})).status).toBe(201);
  documentId = Number(db.prepare("INSERT INTO customer_kyc_documents(customer_id,document_type,storage_key,mime_type,uploaded_by,scan_status) VALUES(?,'OTHER','fictional-test-only','application/pdf',?,'CLEAN')").run(customerId, makerId).lastInsertRowid);
  for (const name of ['checker', 'second']) expect((await maker.post('/api/staff/users').send({fullName: `Fictional ${name}`, email: `reassign-${name}@fictional.test`, password, branchId: 1, role: 'ADMIN'})).status).toBe(201);
  checker = request.agent(app); second = request.agent(app);
  for (const [agent, name] of [[checker, 'checker'], [second, 'second']] as const) expect((await agent.post('/api/staff/login').send({email: `reassign-${name}@fictional.test`, password})).status).toBe(200);
  checkerId = one<{id: number}>("SELECT id FROM users WHERE email='reassign-checker@fictional.test'").id;
  const bands = [{minimumPrincipal: '0', levels: [{role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}, {role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}]}];
  const policy = await maker.post(`${base}/sanction-approval-policy`).send({expectedRevision: 0, reason: 'Fictional policy', bands}); expect(policy.status).toBe(201);
  expect((await checker.post(`${base}/sanction-approval-policy/activations`).send({policyRevisionId: policy.body.revision.id, expectedSequence: 0, action: 'ACTIVATED', reason: 'Fictional activation'})).status).toBe(201);

  A = await createApplication(maker, customerId); await prepare(A); S = await approveFully(A);
  A2 = await createApplication(maker, customerId); await prepare(A2); S2 = await approveFully(A2);
  for (const [application, sanction] of [[A, S], [A2, S2]]) expect((await maker.post(`${base}/${application}/approved-sanction/cancel`).send({approvedSanctionId: sanction, reason: 'Fictional cancellation'})).status).toBe(201);
  B = await createApplication(maker, customerId); await prepare(B);
  C = await createApplication(maker, customerId); await prepare(C);
  D = await createApplication(maker, customerId);
  E = await createApplication(maker, otherCustomerId);
  const linked = await maker.post(`${base}/${A}/approved-sanction/replacement`).send({approvedSanctionId: S, replacementApplicationId: B, reason: 'Fictional replacement'});
  expect(linked.status).toBe(201); R = Number(linked.body.replacement.requestId);
  db.exec("INSERT INTO companies(id,legal_name) VALUES(77,'Fictional other institution'); INSERT INTO branches(id,company_id,code,name) VALUES(77,77,'REASSIGN-OTHER','Fictional other branch')");
  F = await foreignApplication(1, 2, 'BRANCH');
  G = await foreignApplication(77, 77, 'COMPANY');
}, 120000);
beforeEach(() => db.exec('SAVEPOINT reassignment_case'));
afterEach(() => db.exec('ROLLBACK TO reassignment_case; RELEASE reassignment_case'));
afterAll(() => { db.close(); rmSync(dir, {recursive: true, force: true}); });

describe('sanction replacement reassignment', () => {
  it('reassigns an active replacement request, records an immutable revision and audit, and replays an identical retry', async () => {
    const requestBefore = one('SELECT * FROM sanction_replacement_requests WHERE id=?', R);
    const auditBefore = count('loan_application_audit');
    const r = await reassign(maker, C);
    expect(r.status).toBe(201);
    expect(r.body.reassignment).toMatchObject({revision: 1, previousApplicationId: B, newApplicationId: C, replayed: false});
    const row = one<Record<string, unknown>>('SELECT * FROM sanction_replacement_reassignments WHERE request_id=?', R);
    expect(row).toMatchObject({request_id: R, revision: 1, previous_application_id: B, new_application_id: C, actor_id: makerId, reason: 'Fictional reassignment'});
    expect(row.created_at).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    // One audit row on the new target (referenced by the revision) and one on the released target.
    expect(count('loan_application_audit')).toBe(auditBefore + 2);
    expect(one('SELECT application_id,actor_id,action FROM loan_application_audit WHERE id=?', row.audit_id)).toEqual({application_id: C, actor_id: makerId, action: 'SANCTION_REPLACEMENT_REASSIGNED_TO'});
    expect(one<{n: number}>("SELECT count(*) n FROM loan_application_audit WHERE application_id=? AND action='SANCTION_REPLACEMENT_REASSIGNED_AWAY'", B).n).toBe(1);
    // The original request row, including its original target, is untouched.
    expect(one('SELECT * FROM sanction_replacement_requests WHERE id=?', R)).toEqual(requestBefore);
    const h = await history(); expect(h.status).toBe(200);
    expect(h.body).toMatchObject({currentRevision: 1, activeApplicationId: C, state: 'ACTIVE'});
    expect(h.body.assignments).toHaveLength(2);
    expect(h.body.assignments[0]).toMatchObject({revision: 0, previousApplicationId: null, applicationId: B, status: 'SUPERSEDED', reason: 'Fictional replacement', actorId: makerId});
    expect(h.body.assignments[1]).toMatchObject({revision: 1, previousApplicationId: B, applicationId: C, status: 'ACTIVE', reason: 'Fictional reassignment', actorId: makerId, actorName: 'Demo Administrator'});
    expect(h.body.assignments[1].createdAt).toBeTruthy();
    // The new target now reports the replacement; the released target no longer does.
    expect((await maker.get(`${base}/${C}/sanction-approvals`)).body.replacementRequest).toMatchObject({id: R, revision: 1, applicationId: C});
    expect((await maker.get(`${base}/${B}/sanction-approvals`)).body.replacementRequest).toBeNull();
    const original = (await maker.get(`${base}/${A}/sanction-approvals`)).body.replacementTargets[0];
    expect(original).toMatchObject({id: R, currentRevision: 1, activeApplicationId: C, state: 'ACTIVE'});
    // Idempotent retry of exactly the same request: same revision, no new rows.
    const before = state();
    const replay = await reassign(maker, C);
    expect(replay.status).toBe(200);
    expect(replay.body.reassignment).toMatchObject({reassignmentId: r.body.reassignment.reassignmentId, revision: 1, replayed: true});
    expect(state()).toEqual(before);
    // A different actor repeating it is not a replay and is refused as stale.
    await rejected(() => reassign(checker, C), 409, 'STALE');
  });

  it('rejects a target that belongs to another customer, in the API and in the database', async () => {
    await rejected(() => reassign(maker, E), 409, 'INELIGIBLE');
    expect(() => directReassignment(E, 1, B)).toThrow(/Invalid replacement reassignment target/);
    const candidates = await maker.get(`${base}/${A}/approved-sanction/replacement/${R}/reassignment-candidates`);
    expect(candidates.status).toBe(200);
    expect(candidates.body.candidates.map((x: {id: number}) => x.id).sort()).toEqual([C, D].sort());
  });

  it('rejects a target in another branch, in the API and in the database', async () => {
    expect(one<{branch_id: number}>('SELECT branch_id FROM loan_applications WHERE id=?', F).branch_id).toBe(2);
    await rejected(() => reassign(maker, F), 404, 'NOT_FOUND');
    expect(() => directReassignment(F, 1, B)).toThrow(/Invalid replacement reassignment target/);
  });

  it('rejects a target in another institution, in the API and in the database', async () => {
    expect(one<{company_id: number}>('SELECT company_id FROM loan_applications WHERE id=?', G).company_id).toBe(77);
    await rejected(() => reassign(maker, G), 404, 'NOT_FOUND');
    expect(() => directReassignment(G, 1, B)).toThrow(/Invalid replacement reassignment target/);
    // A staff member of the other institution cannot see or change this request either.
    const foreign = request.agent(app);
    expect((await foreign.post('/api/staff/login').send({email: 'reassign-COMPANY@fictional.test', password})).status).toBe(200);
    await rejected(() => reassign(foreign, C), 404, 'NOT_FOUND');
    expect((await history(foreign)).status).toBe(404);
  });

  it('rejects ineligible targets: the original application, the current target, closed, drafted and unknown applications', async () => {
    await rejected(() => reassign(maker, A), 409, 'INELIGIBLE');
    await rejected(() => reassign(maker, B), 409, 'INELIGIBLE');
    await rejected(() => reassign(maker, 999999), 404, 'NOT_FOUND');
    await rejected(() => maker.post(`${base}/${A}/approved-sanction/replacement/reassign`).send({requestId: R, expectedRevision: 0, newApplicationId: C, reason: 'x'}), 400);
    await rejected(() => maker.post(`${base}/${A}/approved-sanction/replacement/reassign`).send({requestId: R, expectedRevision: 0, newApplicationId: C}), 400);
    await rejected(() => reassign(maker, C, 0, 'Fictional', 999999), 404, 'NOT_FOUND');
    await rejected(() => reassign(maker, C, 5), 409, 'STALE');
    // A cancelled application.
    expect((await maker.post(`${base}/${D}/transition`).send({expectedStatus: 'DRAFT', newStatus: 'CANCELLED', remarks: 'Fictional cancellation'})).status).toBe(200);
    await rejected(() => reassign(maker, D), 409, 'INELIGIBLE');
    expect(() => directReassignment(D, 1, B)).toThrow(/Invalid replacement reassignment target/);
    // An application that already has its own sanction draft.
    expect((await createDraft(C)).status).toBe(201);
    await rejected(() => reassign(maker, C), 409, 'INELIGIBLE');
    expect(() => directReassignment(C, 1, B)).toThrow(/Invalid replacement reassignment target/);
    // An application that already holds an approved sanction.
    await rejected(() => reassign(maker, A2), 409, 'INELIGIBLE');
  });

  it('rejects duplicate assignment of one application to two replacement requests', async () => {
    expect((await reassign(maker, C)).status).toBe(201);
    // C is now a reassigned target: it cannot become the original target of another request.
    await rejected(() => maker.post(`${base}/${A2}/approved-sanction/replacement`).send({approvedSanctionId: S2, replacementApplicationId: C, reason: 'Fictional duplicate'}), 409);
    const audit = Number(db.prepare("INSERT INTO loan_application_audit(application_id,actor_id,action) VALUES(?,?,'FICTIONAL_DIRECT_ATTEMPT')").run(C, makerId).lastInsertRowid);
    expect(() => db.prepare('INSERT INTO sanction_replacement_requests(original_sanction_id,replacement_application_id,actor_id,reason,audit_id) VALUES(?,?,?,?,?)').run(S2, C, makerId, 'Fictional direct duplicate', audit)).toThrow(/already a replacement target/);
    // D becomes the original target of the second request, so the first request cannot take it.
    const other = await maker.post(`${base}/${A2}/approved-sanction/replacement`).send({approvedSanctionId: S2, replacementApplicationId: D, reason: 'Fictional second replacement'});
    expect(other.status).toBe(201);
    await rejected(() => reassign(maker, D, 1), 409, 'DUPLICATE');
    expect(() => directReassignment(D, 2, C)).toThrow(/already a replacement target/);
    // The second request cannot take the first request's active target either.
    await rejected(() => reassign(maker, C, 0, 'Fictional cross assignment', Number(other.body.replacement.requestId), A2), 409, 'DUPLICATE');
  });

  it('rejects reassignment cycles back to any earlier target', async () => {
    expect((await reassign(maker, C)).status).toBe(201);
    await rejected(() => reassign(maker, B, 1, 'Fictional cycle to original target'), 409, 'DUPLICATE');
    expect(() => directReassignment(B, 2, C)).toThrow(/already a replacement target/);
    expect((await reassign(maker, D, 1, 'Fictional second reassignment')).body.reassignment.revision).toBe(2);
    await rejected(() => reassign(maker, C, 2, 'Fictional cycle to previous target'), 409, 'DUPLICATE');
    await rejected(() => reassign(maker, B, 2, 'Fictional cycle to original target'), 409, 'DUPLICATE');
    await rejected(() => reassign(maker, A, 2, 'Fictional cycle to the cancelled original'), 409, 'INELIGIBLE');
    expect(() => directReassignment(C, 3, D)).toThrow(/UNIQUE|already a replacement target/);
    expect(() => directReassignment(A, 3, D)).toThrow(/Invalid replacement reassignment target/);
    const h = await history();
    expect(h.body.assignments.map((x: {applicationId: number; status: string}) => [x.applicationId, x.status])).toEqual([[B, 'SUPERSEDED'], [C, 'SUPERSEDED'], [D, 'ACTIVE']]);
  });

  it('rejects unauthorized reassignment without changing any record', async () => {
    await rejected(() => reassign(request.agent(app), C), 401);
    const role = one<{id: number}>("SELECT id FROM roles WHERE code='ADMIN'").id;
    for (const code of ['sanctions.replace', 'sanctions.propose']) {
      const permission = one<{id: number}>('SELECT id FROM permissions WHERE code=?', code).id;
      db.prepare('DELETE FROM role_permissions WHERE role_id=? AND permission_id=?').run(role, permission);
      try {
        await rejected(() => reassign(checker, C), 403);
        expect((await checker.get(`${base}/${A}/approved-sanction/replacement/${R}/reassignment-candidates`)).status).toBe(403);
      } finally { db.prepare('INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)').run(role, permission); }
    }
    // A viewer-level role without any sanction permission.
    const viewer = one<{id: number}>("SELECT id FROM roles WHERE code='VIEWER'").id;
    db.prepare('DELETE FROM user_roles WHERE user_id=?').run(checkerId); db.prepare('INSERT INTO user_roles(user_id,role_id) VALUES(?,?)').run(checkerId, viewer);
    try { await rejected(() => reassign(checker, C), 403); } finally { db.prepare('DELETE FROM user_roles WHERE user_id=?').run(checkerId); db.prepare('INSERT INTO user_roles(user_id,role_id) VALUES(?,?)').run(checkerId, role); }
    // Staff of another branch of the same institution.
    db.prepare('UPDATE users SET branch_id=2 WHERE id=?').run(checkerId);
    try { await rejected(() => reassign(checker, C), 404); expect((await history(checker)).status).toBe(404); } finally { db.prepare('UPDATE users SET branch_id=1 WHERE id=?').run(checkerId); }
    // Suspended staff with a still-valid session cookie.
    db.prepare("UPDATE users SET status='SUSPENDED' WHERE id=?").run(checkerId);
    try { await rejected(() => reassign(checker, C), 401); } finally { db.prepare("UPDATE users SET status='ACTIVE' WHERE id=?").run(checkerId); }
    // The database guard also refuses an actor outside the sanction's branch.
    db.prepare('UPDATE users SET branch_id=2 WHERE id=?').run(makerId);
    try { expect(() => directReassignment(C, 1, B)).toThrow(/Invalid replacement reassignment actor or audit/); } finally { db.prepare('UPDATE users SET branch_id=1 WHERE id=?').run(makerId); }
    // After every denial the authorized actor still succeeds.
    expect((await reassign(checker, C)).status).toBe(201);
  });

  it('keeps every historical revision, request and target immutable', async () => {
    const requestBefore = one('SELECT * FROM sanction_replacement_requests WHERE id=?', R);
    const sanctionBefore = one('SELECT * FROM approved_sanctions WHERE id=?', S);
    const cancellationBefore = one('SELECT * FROM approved_sanction_cancellations WHERE approved_sanction_id=?', S);
    expect((await reassign(maker, C)).status).toBe(201);
    const first = one<{id: number}>('SELECT * FROM sanction_replacement_reassignments WHERE request_id=? AND revision=1', R);
    expect(() => db.prepare('UPDATE sanction_replacement_reassignments SET new_application_id=? WHERE id=?').run(D, first.id)).toThrow(/immutable/);
    expect(() => db.prepare("UPDATE sanction_replacement_reassignments SET reason='Fictional rewrite' WHERE id=?").run(first.id)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM sanction_replacement_reassignments WHERE id=?').run(first.id)).toThrow(/immutable/);
    expect(() => db.prepare('UPDATE sanction_replacement_requests SET replacement_application_id=? WHERE id=?').run(C, R)).toThrow(/immutable/);
    // Revisions must be gapless and continue from the real current target.
    expect(() => directReassignment(D, 3, C)).toThrow(/Stale replacement reassignment revision/);
    expect(() => directReassignment(D, 2, B)).toThrow(/Stale replacement reassignment revision/);
    expect((await reassign(maker, D, 1, 'Fictional second reassignment')).status).toBe(201);
    // A later revision does not rewrite the earlier one, the request, the sanction or its cancellation.
    expect(one('SELECT * FROM sanction_replacement_reassignments WHERE id=?', first.id)).toEqual(first);
    expect(one('SELECT * FROM sanction_replacement_requests WHERE id=?', R)).toEqual(requestBefore);
    expect(one('SELECT * FROM approved_sanctions WHERE id=?', S)).toEqual(sanctionBefore);
    expect(one('SELECT * FROM approved_sanction_cancellations WHERE approved_sanction_id=?', S)).toEqual(cancellationBefore);
    expect(all('SELECT revision,previous_application_id,new_application_id FROM sanction_replacement_reassignments WHERE request_id=? ORDER BY revision', R)).toEqual([{revision: 1, previous_application_id: B, new_application_id: C}, {revision: 2, previous_application_id: C, new_application_id: D}]);
  });

  it('reassigns after a draft exists without switching that draft to the new target', async () => {
    const draft = await createDraft(B); expect(draft.status).toBe(201);
    expect(draft.body.draft.snapshot.replaces).toEqual({requestId: R, sanctionId: S, reference: one<{reference: string}>('SELECT reference FROM approved_sanctions WHERE id=?', S).reference});
    const draftRow = one('SELECT * FROM sanction_draft_revisions WHERE id=?', draft.body.draft.id);
    expect((await reassign(maker, C)).status).toBe(201);
    // The old draft is byte-for-byte unchanged and still belongs to the old application.
    expect(one('SELECT * FROM sanction_draft_revisions WHERE id=?', draft.body.draft.id)).toEqual(draftRow);
    expect(one<{n: number}>('SELECT count(*) n FROM sanction_draft_revisions WHERE application_id=?', C).n).toBe(0);
    // It can no longer be submitted for approval.
    await rejected(() => submit(B, draft.body.draft.id), 409);
    // A draft on the new target pins the exact reassignment row and revision.
    const fresh = await createDraft(C); expect(fresh.status).toBe(201);
    const reassignmentId = one<{id: number}>('SELECT id FROM sanction_replacement_reassignments WHERE request_id=? AND revision=1', R).id;
    expect(fresh.body.draft.snapshot.replaces).toMatchObject({requestId: R, sanctionId: S, reassignmentId, revision: 1});
    // The database refuses a draft on the new target that is not bound to the active revision.
    const copy = one<{assessment_id: number; review_id: number; product_revision_id: number}>('SELECT assessment_id,review_id,product_revision_id FROM sanction_draft_revisions WHERE id=?', fresh.body.draft.id);
    const audit = Number(db.prepare("INSERT INTO loan_application_audit(application_id,actor_id,action) VALUES(?,?,'FICTIONAL_DIRECT_ATTEMPT')").run(C, makerId).lastInsertRowid);
    for (const replaces of [null, {requestId: R, sanctionId: S, reference: 'x'}, {requestId: R, sanctionId: S, reference: 'x', reassignmentId: reassignmentId + 1, revision: 1}, {requestId: R, sanctionId: S, reference: 'x', reassignmentId, revision: 2}])
      expect(() => db.prepare('INSERT INTO sanction_draft_revisions(application_id,revision,assessment_id,review_id,product_revision_id,snapshot_json,maker_id,audit_id) VALUES(?,2,?,?,?,?,?,?)').run(C, copy.assessment_id, copy.review_id, copy.product_revision_id, JSON.stringify({replaces}), makerId, audit)).toThrow(/not bound to the active replacement reassignment/);
    // A later reassignment makes this draft stale too.
    expect((await reassign(maker, D, 1, 'Fictional second reassignment')).status).toBe(201);
    await rejected(() => submit(C, fresh.body.draft.id), 409);
  });

  it('rejects final approval of a stale draft after reassignment, in the API and in the database', async () => {
    const draft = await createDraft(B); expect(draft.status).toBe(201);
    const submitted = await submit(B, draft.body.draft.id); expect(submitted.status).toBe(201);
    const workflowId = submitted.body.workflow.workflowId;
    expect((await decide(checker, B, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
    expect((await reassign(maker, C)).status).toBe(201);
    // The last approver's decision is refused inside the approval transaction; nothing is written.
    await rejected(() => decide(second, B, workflowId, 2), 409);
    expect(one<{n: number}>('SELECT count(*) n FROM approved_sanctions WHERE application_id=?', B).n).toBe(0);
    // Even a direct insert of an approved sanction for the stale draft is refused by the database.
    const template = one<Record<string, number | string>>('SELECT * FROM approved_sanctions WHERE id=?', S);
    expect(() => db.prepare('INSERT INTO approved_sanctions(company_id,branch_id,customer_id,application_id,workflow_id,draft_id,assessment_id,product_revision_id,policy_revision_id,activation_event_id,reference,snapshot_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(template.company_id, template.branch_id, template.customer_id, B, workflowId, draft.body.draft.id, template.assessment_id, template.product_revision_id, template.policy_revision_id, template.activation_event_id, 'SAN-FICTIONAL-STALE', '{}')).toThrow(/not bound to the active replacement reassignment/);
    expect(count('sanction_replacement_links') + count('sanction_reassignment_links')).toBe(0);
  });

  it('allows reassignment after workflow submission and makes the submitted workflow unapprovable', async () => {
    const draft = await createDraft(B); expect(draft.status).toBe(201);
    const submitted = await submit(B, draft.body.draft.id); expect(submitted.status).toBe(201);
    const workflowId = submitted.body.workflow.workflowId;
    const workflowRow = one('SELECT * FROM sanction_approval_workflows WHERE id=?', workflowId);
    const moved = await reassign(maker, C); expect(moved.status).toBe(201);
    expect(one('SELECT * FROM sanction_approval_workflows WHERE id=?', workflowId)).toEqual(workflowRow);
    // Neither the first-level approval nor a resubmission of the old draft is accepted.
    await rejected(() => decide(checker, B, workflowId, 1), 409);
    // The maker can still cancel the stale workflow, which is appended as history.
    expect((await decide(maker, B, workflowId, 1, 'CANCEL', 'Fictional stale workflow')).status).toBe(201);
    await rejected(() => submit(B, draft.body.draft.id), 409);
    // The database refuses a workflow for the stale draft.
    const w = workflowRow as Record<string, number | string>;
    expect(() => db.prepare('INSERT INTO sanction_approval_workflows(application_id,draft_id,company_id,branch_id,maker_id,policy_revision_id,activation_event_id,policy_snapshot_json,band_json) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(B, w.draft_id, w.company_id, w.branch_id, w.maker_id, w.policy_revision_id, w.activation_event_id, w.policy_snapshot_json, w.band_json)).toThrow(/not bound to the active replacement reassignment/);
    // Because the original target now has sanction work, the 037 guard still refuses withdrawal.
    await rejected(() => maker.post(`${base}/${A}/approved-sanction/replacement/withdraw`).send({requestId: R, reason: 'Fictional withdrawal'}), 409);
  });

  it('applies withdrawal and reassignment consistently in both sequential orders', async () => {
    db.exec('SAVEPOINT withdraw_first');
    try {
      expect((await maker.post(`${base}/${A}/approved-sanction/replacement/withdraw`).send({requestId: R, reason: 'Fictional withdrawal'})).status).toBe(201);
      await rejected(() => reassign(maker, C), 409, 'CLOSED');
      expect(() => directReassignment(C, 1, B)).toThrow(/not open for reassignment/);
      expect((await history()).body).toMatchObject({state: 'WITHDRAWN', currentRevision: 0});
    } finally { db.exec('ROLLBACK TO withdraw_first; RELEASE withdraw_first'); }
    expect((await reassign(maker, C)).status).toBe(201);
    // No target has sanction work yet, so the reassigned request can still be withdrawn.
    const withdrawn = await maker.post(`${base}/${A}/approved-sanction/replacement/withdraw`).send({requestId: R, reason: 'Fictional withdrawal'});
    expect(withdrawn.status).toBe(201);
    const h = await history();
    expect(h.body).toMatchObject({state: 'WITHDRAWN', currentRevision: 1});
    expect(h.body.assignments.map((x: {status: string}) => x.status)).toEqual(['SUPERSEDED', 'WITHDRAWN']);
    await rejected(() => reassign(maker, D, 1, 'Fictional after withdrawal'), 409, 'CLOSED');
    // A draft on the withdrawn target is an ordinary draft again and replaces nothing.
    const draft = await createDraft(C); expect(draft.status).toBe(201); expect(draft.body.draft.snapshot.replaces).toBeNull();
  });

  it('rolls back completely when the database fails during reassignment or the reassigned final approval', async () => {
    // Failure while writing the revision: both audit rows of the attempt must disappear with it.
    db.exec("CREATE TRIGGER fictional_reassignment_failure BEFORE INSERT ON sanction_replacement_reassignments BEGIN SELECT RAISE(ABORT,'Fictional injected failure'); END");
    await rejected(() => reassign(maker, C), 500);
    db.exec('DROP TRIGGER fictional_reassignment_failure');
    expect((await reassign(maker, C)).status).toBe(201);
    // Failure while writing the reassigned link at final approval: no approval event, sanction,
    // audit row or reference number may survive.
    const draft = await createDraft(C); expect(draft.status).toBe(201);
    const submitted = await submit(C, draft.body.draft.id); expect(submitted.status).toBe(201);
    const workflowId = submitted.body.workflow.workflowId;
    expect((await decide(checker, C, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
    db.exec("CREATE TRIGGER fictional_link_failure BEFORE INSERT ON sanction_reassignment_links BEGIN SELECT RAISE(ABORT,'Fictional injected failure'); END");
    await rejected(() => decide(second, C, workflowId, 2), 500);
    db.exec('DROP TRIGGER fictional_link_failure');
    // The same decision succeeds once the failure is removed, proving nothing was half-written.
    const final = await decide(second, C, workflowId, 2);
    expect(final.status).toBe(201); expect(final.body.status).toBe('APPROVED');
    expect(count('sanction_reassignment_links')).toBe(1);
  });

  it('completes a fresh draft and full approval on the new revision and links the correct target', async () => {
    expect((await reassign(maker, C)).status).toBe(201);
    const reassignment = one<{id: number}>('SELECT id FROM sanction_replacement_reassignments WHERE request_id=? AND revision=1', R);
    const draft = await createDraft(C); expect(draft.status).toBe(201);
    const submitted = await submit(C, draft.body.draft.id); expect(submitted.status).toBe(201);
    const workflowId = submitted.body.workflow.workflowId;
    // Maker-checker still applies: the maker cannot approve their own submission.
    await rejected(() => decide(maker, C, workflowId, 1), 403);
    expect((await decide(checker, C, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
    const final = await decide(second, C, workflowId, 2);
    expect(final.status).toBe(201); expect(final.body.status).toBe('APPROVED');
    const approved = one<{id: number; application_id: number; draft_id: number; snapshot_json: string; reference: string}>('SELECT * FROM approved_sanctions WHERE id=?', final.body.approved.id);
    expect(approved).toMatchObject({application_id: C, draft_id: draft.body.draft.id});
    expect(JSON.parse(approved.snapshot_json).replaces).toMatchObject({requestId: R, sanctionId: S, reassignmentId: reassignment.id, revision: 1});
    // The link is recorded in the reassigned family for the exact revision; the legacy family stays empty.
    const link = one<Record<string, number>>('SELECT * FROM sanction_reassignment_links WHERE request_id=?', R);
    expect(link).toMatchObject({request_id: R, reassignment_id: reassignment.id, original_sanction_id: S, replacement_sanction_id: approved.id});
    expect(one('SELECT application_id,action FROM loan_application_audit WHERE id=?', link.audit_id)).toEqual({application_id: C, action: 'SANCTION_SUPERSEDED'});
    expect(count('sanction_replacement_links')).toBe(0);
    expect(() => db.prepare('UPDATE sanction_reassignment_links SET replacement_sanction_id=? WHERE id=?').run(S2, link.id)).toThrow(/immutable/);
    expect(() => db.prepare('DELETE FROM sanction_reassignment_links WHERE id=?').run(link.id)).toThrow(/immutable/);
    const audit = Number(db.prepare("INSERT INTO loan_application_audit(application_id,actor_id,action) VALUES(?,?,'FICTIONAL_DIRECT_ATTEMPT')").run(C, makerId).lastInsertRowid);
    expect(() => db.prepare('INSERT INTO sanction_replacement_links(request_id,original_sanction_id,replacement_sanction_id,audit_id) VALUES(?,?,?,?)').run(R, S, approved.id, audit)).toThrow();
    // The old target never received a sanction, and the original stays cancelled and unchanged.
    expect(one<{n: number}>('SELECT count(*) n FROM approved_sanctions WHERE application_id=?', B).n).toBe(0);
    expect(one<{n: number}>('SELECT count(*) n FROM approved_sanction_cancellations WHERE approved_sanction_id=?', S).n).toBe(1);
    const view = (await maker.get(`${base}/${A}/sanction-approvals`)).body.replacementTargets[0];
    expect(view).toMatchObject({state: 'COMPLETED', replacementSanctionId: approved.id, replacementReference: approved.reference, activeApplicationId: C});
    expect((await history()).body.assignments.map((x: {status: string}) => x.status)).toEqual(['SUPERSEDED', 'COMPLETED']);
    // A completed request is closed: no further reassignment or withdrawal.
    await rejected(() => reassign(maker, D, 1, 'Fictional after approval'), 409, 'CLOSED');
    await rejected(() => maker.post(`${base}/${A}/approved-sanction/replacement/withdraw`).send({requestId: R, reason: 'Fictional withdrawal'}), 409);
    // An exact retry of the final approval is idempotent and creates nothing new.
    const before = state();
    const retry = await decide(second, C, workflowId, 2);
    expect(retry.status).toBe(201); expect(retry.body.replayed).toBe(true); expect(state()).toEqual(before);
  });

  it('keeps a never-reassigned replacement on the original link path', async () => {
    const draft = await createDraft(B); expect(draft.status).toBe(201);
    const submitted = await submit(B, draft.body.draft.id); expect(submitted.status).toBe(201);
    const workflowId = submitted.body.workflow.workflowId;
    expect((await decide(checker, B, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
    const final = await decide(second, B, workflowId, 2); expect(final.body.status).toBe('APPROVED');
    expect(one('SELECT request_id,original_sanction_id,replacement_sanction_id FROM sanction_replacement_links WHERE request_id=?', R)).toEqual({request_id: R, original_sanction_id: S, replacement_sanction_id: final.body.approved.id});
    expect(count('sanction_reassignment_links')).toBe(0);
    await rejected(() => reassign(maker, C), 409, 'CLOSED');
  });
});
