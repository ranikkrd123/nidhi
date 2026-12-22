// Registered multi-process concurrency tests for sanction replacement reassignment.
// The fixture is built in this process; the racing requests are then sent to TWO separate server
// processes that share one isolated SQLite file, so the competitors hold independent database
// connections. Scheduling is natural (not forced), so every race is repeated over several fresh
// scenarios and each observed outcome is checked against the complete set of legal end states.
import {beforeAll, afterAll, describe, it, expect} from 'vitest';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn, type ChildProcess} from 'node:child_process';
import {createServer} from 'node:net';
import request from 'supertest';
import type {Express} from 'express';

type Agent = ReturnType<typeof request.agent>;
type Actors = {maker: Agent; checker: Agent; second: Agent};
let db: typeof import('./database.js').db, app: Express, dir: string;
let local: Actors, servers: Actors[] = [];
const children: ChildProcess[] = [];
let makerId: number, customerId: number, productId: number, revisionId: number, documentId: number;
const base = '/test-only/applications';
const password = 'DemoAdmin!2026';
const rounds = 4;
const one = <T,>(sql: string, ...args: unknown[]) => db.prepare(sql).get(...args) as T;
const count = (sql: string, ...args: unknown[]) => one<{n: number}>(sql, ...args).n;

const freePort = () => new Promise<number>((ok, fail) => { const s = createServer(); s.once('error', fail); s.listen(0, '127.0.0.1', () => { const port = (s.address() as {port: number}).port; s.close(() => ok(port)); }); });
async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['--import', 'tsx', 'tests/loan-application-test-server.mjs'], {cwd: process.cwd(), env: {...process.env, NODE_ENV: 'test', FINORA_ISOLATED_TEST_ONLY: '1', PORT: String(port)}, stdio: ['ignore', 'pipe', 'pipe']});
  children.push(child);
  await new Promise<void>((ok, fail) => {
    let output = '';
    const timer = setTimeout(() => fail(Error('Isolated server did not start: ' + output)), 60000);
    child.stdout!.on('data', chunk => { output += chunk; if (output.includes('Isolated test server ready')) { clearTimeout(timer); ok(); } });
    child.stderr!.on('data', chunk => { output += chunk; });
    child.once('exit', code => { clearTimeout(timer); fail(Error(`Isolated server exited (${code}): ${output}`)); });
  });
  return `http://127.0.0.1:${port}`;
}
async function actors(target: Express | string): Promise<Actors> {
  const out = {} as Actors;
  for (const [key, email] of [['maker', 'admin@finora.test'], ['checker', 'race-checker@fictional.test'], ['second', 'race-second@fictional.test']] as const) {
    const agent = request.agent(target as Express);
    expect((await agent.post('/api/staff/login').send({email, password})).status).toBe(200);
    out[key] = agent;
  }
  return out;
}

async function createApplication() {
  const r = await local.maker.post(base).send({customerId, branchId: 1, productId, revisionId, principal: '1000.00', termCount: 12, purpose: 'Fictional', applicationDate: '2026-01-02'});
  expect(r.status).toBe(201); return r.body.application.id as number;
}
async function prepare(id: number) {
  const m = local.maker;
  expect((await m.post(`${base}/${id}/documents`).send({documentId})).status).toBe(201);
  const profile = {employmentType: 'SALARIED', employer: 'Fictional', employmentMonths: 12, monthlyIncome: '1000', annualIncome: null, additionalIncome: '100', householdExpenses: '300', existingEmi: '100', assets: null, liabilities: null, proposedInstallment: '200', source: 'DOCUMENT_REVIEWED', reviewRemarks: 'Fictional review', evidenceDocumentIds: [documentId]};
  expect((await m.post(`${base}/${id}/credit/profile`).send({expectedRevision: 0, profile})).status).toBe(201);
  expect((await m.post(`${base}/${id}/credit/assess`).send({expectedRevision: 0, expectedProfileRevision: 1})).status).toBe(201);
  for (const [from, to] of [['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'UNDER_REVIEW']]) expect((await m.post(`${base}/${id}/transition`).send({expectedStatus: from, newStatus: to, remarks: ''})).status).toBe(200);
  expect((await m.post(`${base}/${id}/credit/reviews`).send({expectedRevision: 0, expectedAssessmentRevision: 1, recommendation: 'RECOMMEND_CONSIDERATION', reason: 'Fictional recommendation'})).status).toBe(201);
  expect((await m.post(`${base}/${id}/transition`).send({expectedStatus: 'UNDER_REVIEW', newStatus: 'READY_FOR_REVIEW', remarks: ''})).status).toBe(200);
}
const decision = (agent: Agent, id: number, workflowId: number, expectedSequence: number) => agent.post(`${base}/${id}/sanction-approvals/decision`).send({workflowId, expectedSequence, decision: 'APPROVE', remarks: 'Fictional decision'});
/** Draft, submit and first-level approval; returns the workflow waiting for its final approver. */
async function toFinalApproval(id: number) {
  const draft = await local.maker.post(`${base}/${id}/sanction-drafts`).send({expectedRevision: 0, expectedAssessmentRevision: 1, expectedReviewRevision: 1, startDate: '2028-01-31', expiryDate: '2099-12-31', conditions: 'Fictional'}); expect(draft.status).toBe(201);
  const submitted = await local.maker.post(`${base}/${id}/sanction-approvals`).send({draftId: draft.body.draft.id, expectedDraftRevision: 1}); expect(submitted.status).toBe(201);
  const workflowId = submitted.body.workflow.workflowId as number;
  expect((await decision(local.checker, id, workflowId, 1)).body.status).toBe('PARTIALLY_APPROVED');
  return workflowId;
}
/** A cancelled approved sanction with an open replacement request to a prepared target. */
async function scenario() {
  const original = await createApplication(); await prepare(original);
  const workflowId = await toFinalApproval(original);
  const approved = await decision(local.second, original, workflowId, 2); expect(approved.body.status).toBe('APPROVED');
  const sanction = approved.body.approved.id as number;
  expect((await local.maker.post(`${base}/${original}/approved-sanction/cancel`).send({approvedSanctionId: sanction, reason: 'Fictional cancellation'})).status).toBe(201);
  const target = await createApplication(); await prepare(target);
  const linked = await local.maker.post(`${base}/${original}/approved-sanction/replacement`).send({approvedSanctionId: sanction, replacementApplicationId: target, reason: 'Fictional replacement'}); expect(linked.status).toBe(201);
  return {original, sanction, target, requestId: Number(linked.body.replacement.requestId), first: await createApplication(), other: await createApplication()};
}
const reassign = (agent: Agent, s: {original: number; requestId: number}, newApplicationId: number, reason: string) =>
  agent.post(`${base}/${s.original}/approved-sanction/replacement/reassign`).send({requestId: s.requestId, expectedRevision: 0, newApplicationId, reason});
const auditActions = (applications: number[]) => db.prepare(`SELECT action,count(*) n FROM loan_application_audit WHERE application_id IN (${applications.join(',')}) AND action LIKE 'SANCTION_REPLACEMENT_%' GROUP BY action ORDER BY action`).all();

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'finora-reassignment-race-'));
  process.env.SQLITE_PATH = join(dir, 'race.sqlite'); process.env.JWT_SECRET = 'fictional-only-test-secret';
  db = (await import('./database.js')).db;
  const seed = await import('./staff-seed.js'); await seed.seedDevelopmentStaff(); seed.assignLegacyDemoScope();
  const staff = await import('./staff.js'); app = (await import('./app.js')).app;
  const {loanApplicationRouter} = await import('./loan-applications.js');
  app.use(base, loanApplicationRouter(staff.requireStaff, staff.requirePermission));
  const admin = request.agent(app);
  expect((await admin.post('/api/staff/login').send({email: 'admin@finora.test', password})).status).toBe(200);
  for (const name of ['checker', 'second']) expect((await admin.post('/api/staff/users').send({fullName: `Fictional ${name}`, email: `race-${name}@fictional.test`, password, branchId: 1, role: 'ADMIN'})).status).toBe(201);
  local = await actors(app);
  makerId = one<{id: number}>("SELECT id FROM users WHERE email='admin@finora.test'").id;
  customerId = Number(db.prepare("INSERT INTO customers(company_id,branch_id,customer_no,full_name,status,lifecycle_state) VALUES(1,1,'RACE-1','Fictional Applicant','ACTIVE','ACTIVE')").run().lastInsertRowid);
  const config = {name: 'Fictional Race Product', category: 'Personal Loan', description: '', notes: '', branchIds: [1], customerType: 'INDIVIDUAL', minAge: 18, maxAge: 70, currency: 'INR', minAmount: '100.00', maxAmount: '100000.00', defaultAmount: '1000.00', minTenure: 1, maxTenure: 36, defaultTenure: 12, interestMethod: 'FLAT', annualRate: '12', rateConvention: 'ANNUAL', interestFrequency: 'MONTHLY', rounding: 'HALF_UP', repaymentFrequency: 'MONTHLY', firstRepayment: 'ONE_PERIOD', gracePeriods: 0, dueDatePolicy: 'SAME_DAY_CLAMP_MONTH_END', fees: [], penalty: {kind: 'NONE', value: '0', basis: 'NONE', graceDays: 0, maximum: null}, eligibility: {minMonthlyIncome: '0', minExperienceMonths: 0, requiredKyc: 'NONE', requiredDocuments: [], minCreditScore: null, existingLoanRestriction: '', customConditions: ''}, approval: {levels: [{role: 'ADMIN', permission: 'loan_products.approve'}], branchManagerRequired: false, finalRole: 'ADMIN', makerChecker: false}};
  const made = await local.maker.post('/api/staff/loan-products').send({code: 'RACE', config}); expect(made.status).toBe(201);
  productId = made.body.product.id;
  let product = (await local.maker.get(`/api/staff/loan-products/${productId}`)).body.product;
  expect((await local.maker.post(`/api/staff/loan-products/${productId}/activate`).send({baseRevisionId: product.currentRevisionId})).status).toBe(200);
  product = (await local.maker.get(`/api/staff/loan-products/${productId}`)).body.product; revisionId = product.currentRevisionId;
  expect((await local.maker.post(`${base}/credit-rules`).send({expectedRevision: 0, effectiveDate: '2000-01-01', maxDti: '30', minDisposable: '400'})).status).toBe(201);
  documentId = Number(db.prepare("INSERT INTO customer_kyc_documents(customer_id,document_type,storage_key,mime_type,uploaded_by,scan_status) VALUES(?,'OTHER','fictional-test-only','application/pdf',?,'CLEAN')").run(customerId, makerId).lastInsertRowid);
  const bands = [{minimumPrincipal: '0', levels: [{role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}, {role: 'ADMIN', permission: 'sanctions.review', requiredApprovers: 1}]}];
  const policy = await local.maker.post(`${base}/sanction-approval-policy`).send({expectedRevision: 0, reason: 'Fictional policy', bands}); expect(policy.status).toBe(201);
  expect((await local.checker.post(`${base}/sanction-approval-policy/activations`).send({policyRevisionId: policy.body.revision.id, expectedSequence: 0, action: 'ACTIVATED', reason: 'Fictional activation'})).status).toBe(201);
  const urls = await Promise.all([startServer(), startServer()]);
  servers = [await actors(urls[0]), await actors(urls[1])];
}, 180000);
afterAll(() => { for (const child of children) child.kill(); db.close(); try { rmSync(dir, {recursive: true, force: true}); } catch { /* the child processes may still hold the file briefly on Windows */ } });

describe('sanction replacement reassignment across independent server processes', () => {
  it('withdrawal racing reassignment always ends in one consistent history', async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < rounds; round++) {
      const s = await scenario();
      const [x, y] = round % 2 ? [servers[1], servers[0]] : servers;
      const [withdrawal, moved] = await Promise.all([
        x.maker.post(`${base}/${s.original}/approved-sanction/replacement/withdraw`).send({requestId: s.requestId, reason: 'Fictional withdrawal'}),
        reassign(y.checker, s, s.first, 'Fictional racing reassignment'),
      ]);
      outcomes.push(`${withdrawal.status}/${moved.status}`);
      const withdrawals = count('SELECT count(*) n FROM sanction_replacement_withdrawals WHERE request_id=?', s.requestId);
      const revisions = count('SELECT count(*) n FROM sanction_replacement_reassignments WHERE request_id=?', s.requestId);
      // Reassignment after withdrawal is never legal. Withdrawal after a reassignment is legal here
      // because no target has sanction work yet. So the withdrawal always succeeds, and the
      // reassignment either lost (409, nothing written) or committed strictly before the withdrawal.
      expect(withdrawal.status).toBe(201);
      expect(withdrawals).toBe(1);
      expect([201, 409]).toContain(moved.status);
      expect(revisions).toBe(moved.status === 201 ? 1 : 0);
      if (moved.status === 201) {
        const order = one<{revisionAudit: number; withdrawalAudit: number}>('SELECT x.audit_id AS revisionAudit,w.audit_id AS withdrawalAudit FROM sanction_replacement_reassignments x JOIN sanction_replacement_withdrawals w ON w.request_id=x.request_id WHERE x.request_id=?', s.requestId);
        expect(order.revisionAudit).toBeLessThan(order.withdrawalAudit);
      } else expect(moved.body.code).toBe('CLOSED');
      // Audit rows exist only for committed operations: no orphan from the losing request.
      const expected = moved.status === 201
        ? [{action: 'SANCTION_REPLACEMENT_REASSIGNED_AWAY', n: 1}, {action: 'SANCTION_REPLACEMENT_REASSIGNED_TO', n: 1}, {action: 'SANCTION_REPLACEMENT_REQUESTED', n: 1}, {action: 'SANCTION_REPLACEMENT_WITHDRAWN', n: 1}]
        : [{action: 'SANCTION_REPLACEMENT_REQUESTED', n: 1}, {action: 'SANCTION_REPLACEMENT_WITHDRAWN', n: 1}];
      expect(auditActions([s.original, s.target, s.first, s.other])).toEqual(expected);
      expect(count('SELECT count(*) n FROM sanction_replacement_active_targets WHERE request_id=?', s.requestId)).toBe(0);
      expect(count('SELECT count(*) n FROM approved_sanction_cancellations WHERE approved_sanction_id=?', s.sanction)).toBe(1);
    }
    console.log('withdrawal/reassignment outcomes (withdraw status/reassign status):', outcomes.join(', '));
    expect(db.pragma('foreign_key_check')).toHaveLength(0);
  }, 180000);

  it('competing reassignments of one request produce exactly one revision', async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < rounds; round++) {
      const s = await scenario();
      const [x, y] = round % 2 ? [servers[1], servers[0]] : servers;
      const [a, b] = await Promise.all([reassign(x.maker, s, s.first, 'Fictional racing reassignment A'), reassign(y.checker, s, s.other, 'Fictional racing reassignment B')]);
      outcomes.push(`${a.status}/${b.status}`);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const winner = a.status === 201 ? {target: s.first, body: a.body} : {target: s.other, body: b.body};
      const loser = a.status === 201 ? b : a;
      expect(loser.body.code).toBe('STALE');
      const rows = db.prepare('SELECT revision,previous_application_id,new_application_id FROM sanction_replacement_reassignments WHERE request_id=?').all(s.requestId);
      expect(rows).toEqual([{revision: 1, previous_application_id: s.target, new_application_id: winner.target}]);
      expect(winner.body.reassignment).toMatchObject({revision: 1, newApplicationId: winner.target, replayed: false});
      expect(auditActions([s.original, s.target, s.first, s.other])).toEqual([{action: 'SANCTION_REPLACEMENT_REASSIGNED_AWAY', n: 1}, {action: 'SANCTION_REPLACEMENT_REASSIGNED_TO', n: 1}, {action: 'SANCTION_REPLACEMENT_REQUESTED', n: 1}]);
      expect(one('SELECT application_id AS id,revision FROM sanction_replacement_active_targets WHERE request_id=?', s.requestId)).toEqual({id: winner.target, revision: 1});
    }
    // Two processes sending the SAME reassignment as the same actor: one row, the other is an idempotent replay.
    const s = await scenario();
    const [a, b] = await Promise.all([reassign(servers[0].maker, s, s.first, 'Fictional identical retry'), reassign(servers[1].maker, s, s.first, 'Fictional identical retry')]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.reassignment.reassignmentId).toBe(b.body.reassignment.reassignmentId);
    expect(count('SELECT count(*) n FROM sanction_replacement_reassignments WHERE request_id=?', s.requestId)).toBe(1);
    console.log('competing reassignment outcomes:', outcomes.join(', '));
    expect(db.pragma('foreign_key_check')).toHaveLength(0);
  }, 180000);

  it('final approval racing reassignment never approves a target that is no longer active', async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < rounds; round++) {
      const s = await scenario();
      const workflowId = await toFinalApproval(s.target);
      const sequenceBefore = one<{v: number}>('SELECT last_value AS v FROM sanction_approved_sequences WHERE company_id=1').v;
      const [x, y] = round % 2 ? [servers[1], servers[0]] : servers;
      const [approval, moved] = await Promise.all([decision(x.second, s.target, workflowId, 2), reassign(y.maker, s, s.first, 'Fictional racing reassignment')]);
      outcomes.push(`${approval.status}/${moved.status}`);
      expect([approval.status, moved.status].sort()).toEqual([201, 409]);
      const approvedRows = count('SELECT count(*) n FROM approved_sanctions WHERE application_id=?', s.target);
      const events = count('SELECT count(*) n FROM sanction_approval_events WHERE workflow_id=?', workflowId);
      const sequenceAfter = one<{v: number}>('SELECT last_value AS v FROM sanction_approved_sequences WHERE company_id=1').v;
      if (approval.status === 201) {
        // Approval committed first: the legacy link exists for the original target and the request is closed.
        expect(approval.body.status).toBe('APPROVED'); expect(moved.body.code).toBe('CLOSED');
        expect(approvedRows).toBe(1); expect(events).toBe(3); expect(sequenceAfter).toBe(sequenceBefore + 1);
        expect(count('SELECT count(*) n FROM sanction_replacement_links WHERE request_id=?', s.requestId)).toBe(1);
        expect(count('SELECT count(*) n FROM sanction_replacement_reassignments WHERE request_id=?', s.requestId)).toBe(0);
      } else {
        // Reassignment committed first: the approval transaction saw the new revision and wrote nothing.
        expect(approvedRows).toBe(0); expect(events).toBe(2); expect(sequenceAfter).toBe(sequenceBefore);
        expect(count('SELECT count(*) n FROM sanction_replacement_links WHERE request_id=?', s.requestId)).toBe(0);
        expect(one('SELECT application_id AS id,revision FROM sanction_replacement_active_targets WHERE request_id=?', s.requestId)).toEqual({id: s.first, revision: 1});
        expect(count("SELECT count(*) n FROM loan_application_audit WHERE application_id=? AND action IN ('SANCTION_APPROVAL_APPROVED','SANCTION_SUPERSEDED')", s.target)).toBe(0);
      }
      expect(count('SELECT count(*) n FROM sanction_reassignment_links WHERE request_id=?', s.requestId)).toBe(0);
    }
    console.log('final approval/reassignment outcomes (approval status/reassign status):', outcomes.join(', '));
    expect(db.pragma('foreign_key_check')).toHaveLength(0);
  }, 180000);
});
