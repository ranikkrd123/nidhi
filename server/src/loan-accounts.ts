// Loan accounts: disbursement of an approved sanction under maker-checker, the repayment schedule
// that results, and repayment receipts with second-person reversal. Everything is appended; balances
// are derived from the rows with Decimal arithmetic and never stored. Development-only like the rest
// of the loan-application router; fictional data; no production-readiness claim.
import {type Router, type RequestHandler, type Response} from 'express';
import {Decimal} from 'decimal.js';
import {z} from 'zod';
import {db} from './database.js';
import type {AppRow} from './loan-applications.js';
import {previewSchedule} from './loan-preview.js';
import {productConfig} from './loan-product-schema.js';
import type {StaffIdentity} from './staff-repository.js';
import type {StaffRequest} from './staff.js';

type Deps = {
  get: (a: StaffIdentity, id: number) => AppRow | undefined;
  writable: (a: StaffIdentity, r: AppRow) => boolean;
  writeActor: (req: StaffRequest, p: string[]) => StaffIdentity;
  audit: (id: number, actor: number, action: string) => number;
};

class RequestError extends Error { constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); } }
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): never => { throw new RequestError(status, code, message, extra); };
function respond(res: Response, error: unknown) {
  if (error instanceof RequestError) { res.status(error.status).json({error: error.message, code: error.code, ...error.extra}); return; }
  const code = (error as Error).message;
  if (code === 'AUTH') { res.status(401).json({error: 'Sign in again.', code}); return; }
  if (code === 'FORBIDDEN') { res.status(403).json({error: 'Permission denied.', code}); return; }
  if ((error as {code?: string}).code === 'SQLITE_BUSY') { res.status(503).json({error: 'The system is busy. Try again.', code: 'BUSY'}); return; }
  console.error('Loan account operation failed:', code);
  res.status(500).json({error: 'The operation could not be completed.', code: 'FAILED'});
}

const utc = (value: string) => value.replace(' ', 'T') + 'Z';
const today = () => (db.prepare("SELECT date('now') d").get() as {d: string}).d;
const money = (value: Decimal.Value) => new Decimal(value).toFixed(2);
const zero = new Decimal(0);
const idText = z.string().regex(/^[1-9]\d{0,14}$/).transform(Number);
const key = z.string().regex(/^[A-Za-z0-9-]{16,64}$/);
const reference = z.string().trim().max(80).default('');
const payoutMethods = ['CASH', 'BANK_TRANSFER', 'CHEQUE'] as const, receiptMethods = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'UPI'] as const;
const requestInput = z.object({sanctionId: z.number().int().positive().safe(), method: z.enum(payoutMethods), instrumentReference: reference, remarks: z.string().trim().min(3).max(500), idempotencyKey: key}).strict();
const decisionInput = z.object({decision: z.enum(['APPROVE', 'REJECT', 'WITHDRAW']), remarks: z.string().trim().max(500).default('')}).strict();
const repaymentInput = z.object({amount: z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/), method: z.enum(receiptMethods), instrumentReference: reference, remarks: z.string().trim().max(300).default(''), idempotencyKey: key}).strict();
const reversalInput = z.object({reason: z.string().trim().min(3).max(500)}).strict();
const needsReference = (method: string, value: string) => method !== 'CASH' && value.length < 3;

type Sanction = {id: number; companyId: number; branchId: number; customerId: number; applicationId: number; reference: string; snapshot: string; createdAt: string; cancelled: number | null};
const sanctionColumns = 's.id,s.company_id AS companyId,s.branch_id AS branchId,s.customer_id AS customerId,s.application_id AS applicationId,s.reference,s.snapshot_json AS snapshot,s.created_at AS createdAt,(SELECT c.id FROM approved_sanction_cancellations c WHERE c.approved_sanction_id=s.id) AS cancelled';
type Terms = {principal: string; termCount: number; rate?: string; interestMethod?: string; expiryDate: string; schedule: {schedule: {principal: string; interest: string}[]}};
type DisbursementRequest = {id: number; companyId: number; branchId: number; sanctionId: number; applicationId: number; customerId: number; amount: string; method: string; instrumentReference: string; remarks: string; makerId: number; idempotencyKey: string; createdAt: string};
const requestColumns = 'r.id,r.company_id AS companyId,r.branch_id AS branchId,r.sanction_id AS sanctionId,r.application_id AS applicationId,r.customer_id AS customerId,r.amount,r.method,r.instrument_reference AS instrumentReference,r.remarks,r.maker_id AS makerId,r.idempotency_key AS idempotencyKey,r.created_at AS createdAt';
type Decision = {id: number; decision: 'APPROVED' | 'REJECTED' | 'WITHDRAWN'; actorId: number; remarks: string; createdAt: string};
type Account = {id: number; companyId: number; branchId: number; customerId: number; applicationId: number; sanctionId: number; requestId: number; accountNo: string; principal: string; totalInterest: string; installmentCount: number; disbursedOn: string; method: string; instrumentReference: string; terms: string; createdAt: string};
const accountColumns = 'a.id,a.company_id AS companyId,a.branch_id AS branchId,a.customer_id AS customerId,a.application_id AS applicationId,a.sanction_id AS sanctionId,a.disbursement_request_id AS requestId,a.account_no AS accountNo,a.principal,a.total_interest AS totalInterest,a.installment_count AS installmentCount,a.disbursed_on AS disbursedOn,a.method,a.instrument_reference AS instrumentReference,a.terms_json AS terms,a.created_at AS createdAt';
type Repayment = {id: number; accountId: number; receiptNo: string; amount: string; receivedOn: string; method: string; instrumentReference: string; remarks: string; postedBy: number; idempotencyKey: string; createdAt: string; reversalId: number | null; reversedBy: number | null; reversalReason: string | null; reversedAt: string | null};
const repaymentColumns = 'p.id,p.account_id AS accountId,p.receipt_no AS receiptNo,p.amount,p.received_on AS receivedOn,p.method,p.instrument_reference AS instrumentReference,p.remarks,p.posted_by AS postedBy,p.idempotency_key AS idempotencyKey,p.created_at AS createdAt,x.id AS reversalId,x.actor_id AS reversedBy,x.reason AS reversalReason,x.created_at AS reversedAt';
const repaymentFrom = 'FROM loan_repayments p LEFT JOIN loan_repayment_reversals x ON x.repayment_id=p.id';

const termsOf = (s: Sanction) => (JSON.parse(s.snapshot) as {terms: Terms; product: unknown});
const staffName = (id: number) => (db.prepare('SELECT full_name AS n FROM staff_profiles WHERE user_id=?').get(id) as {n: string} | undefined)?.n ?? null;

/**
 * The repayment schedule for a pay-out on `start`, produced by the same engine that produced the
 * sanctioned schedule. Only the due dates may move: every installment's principal and interest must
 * equal what was approved, otherwise the sanction cannot be paid out on this date.
 */
export function disbursementSchedule(snapshotJson: string, start: string) {
  const snapshot = JSON.parse(snapshotJson) as {terms: Terms; product: unknown};
  const config = productConfig.safeParse(snapshot.product);
  if (!config.success || config.data.fees.length || config.data.chargeRulesV1 || config.data.repaymentFrequency !== 'MONTHLY') return {ok: false as const, code: 'UNSUPPORTED', message: 'This sanction’s product terms are not supported for disbursement yet.'};
  let result: ReturnType<typeof previewSchedule>;
  try { result = previewSchedule(config.data, snapshot.terms.principal, snapshot.terms.termCount, start); } catch { return {ok: false as const, code: 'UNSUPPORTED', message: 'A repayment schedule cannot be produced for this sanction.'}; }
  const approved = snapshot.terms.schedule?.schedule ?? [];
  if (result.schedule.length !== approved.length || result.schedule.some((row, i) => row.principal !== approved[i].principal || row.interest !== approved[i].interest))
    return {ok: false as const, code: 'DATE_DEPENDENT', message: 'The sanctioned installments depend on the sanctioned start date, so this sanction cannot be paid out today.'};
  return {ok: true as const, schedule: result.schedule, totalInterest: result.totalInterest};
}

type Line = {installment: number; dueDate: string; principalDue: string; interestDue: string; amountDue: string; principalPaid: string; interestPaid: string; amountPaid: string; outstanding: string; status: 'PAID' | 'OVERDUE' | 'DUE' | 'PARTIAL' | 'UPCOMING'};
/** Derives the account's position from the schedule and the allocations of receipts that were not reversed. */
export function position(accountId: number, on = today()) {
  const installments = db.prepare('SELECT installment_no AS n,due_date AS dueDate,principal_due AS principalDue,interest_due AS interestDue FROM loan_account_installments WHERE account_id=? ORDER BY installment_no').all(accountId) as {n: number; dueDate: string; principalDue: string; interestDue: string}[];
  const paid = new Map<number, {principal: Decimal; interest: Decimal}>();
  for (const row of db.prepare('SELECT l.installment_no AS n,l.principal_part AS principal,l.interest_part AS interest FROM loan_repayment_allocations l WHERE l.account_id=? AND NOT EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=l.repayment_id)').all(accountId) as {n: number; principal: string; interest: string}[]) {
    const current = paid.get(row.n) ?? {principal: zero, interest: zero};
    paid.set(row.n, {principal: current.principal.plus(row.principal), interest: current.interest.plus(row.interest)});
  }
  let outstandingPrincipal = zero, outstandingInterest = zero, overdue = zero, dueNow = zero, totalPaid = zero;
  const schedule: Line[] = installments.map(row => {
    const got = paid.get(row.n) ?? {principal: zero, interest: zero};
    const principalLeft = new Decimal(row.principalDue).minus(got.principal), interestLeft = new Decimal(row.interestDue).minus(got.interest), left = principalLeft.plus(interestLeft), amountPaid = got.principal.plus(got.interest);
    outstandingPrincipal = outstandingPrincipal.plus(principalLeft); outstandingInterest = outstandingInterest.plus(interestLeft); totalPaid = totalPaid.plus(amountPaid);
    if (row.dueDate < on) overdue = overdue.plus(left);
    if (row.dueDate <= on) dueNow = dueNow.plus(left);
    const status = left.isZero() ? 'PAID' : row.dueDate < on ? 'OVERDUE' : row.dueDate === on ? 'DUE' : amountPaid.gt(0) ? 'PARTIAL' : 'UPCOMING';
    return {installment: row.n, dueDate: row.dueDate, principalDue: row.principalDue, interestDue: row.interestDue, amountDue: money(new Decimal(row.principalDue).plus(row.interestDue)), principalPaid: money(got.principal), interestPaid: money(got.interest), amountPaid: money(amountPaid), outstanding: money(left), status};
  });
  const outstanding = outstandingPrincipal.plus(outstandingInterest), next = schedule.find(line => line.status !== 'PAID');
  return {
    schedule, status: outstanding.isZero() ? 'CLOSED' as const : overdue.gt(0) ? 'OVERDUE' as const : 'ACTIVE' as const,
    outstandingPrincipal: money(outstandingPrincipal), outstandingInterest: money(outstandingInterest), outstanding: money(outstanding), overdue: money(overdue), dueNow: money(dueNow), totalPaid: money(totalPaid),
    nextDue: next ? {installment: next.installment, dueDate: next.dueDate, amount: next.outstanding} : null,
  };
}

/** Splits a receipt across installments in schedule order, interest before principal within each. */
export function allocate(schedule: Line[], amount: Decimal) {
  let left = amount; const parts: {installment: number; principal: string; interest: string}[] = [];
  for (const line of schedule) {
    if (left.lte(0)) break;
    const interestLeft = new Decimal(line.interestDue).minus(line.interestPaid), principalLeft = new Decimal(line.principalDue).minus(line.principalPaid);
    const interest = Decimal.min(left, interestLeft); left = left.minus(interest);
    const principal = Decimal.min(left, principalLeft); left = left.minus(principal);
    if (interest.plus(principal).gt(0)) parts.push({installment: line.installment, principal: money(principal), interest: money(interest)});
  }
  return {parts, unallocated: left};
}

/** What the borrower may see of their own loan: amounts, dates and receipts, never staff or remarks. */
export function customerLoanAccount(applicationId: number) {
  const account = db.prepare(`SELECT ${accountColumns} FROM loan_accounts a WHERE a.application_id=?`).get(applicationId) as Account | undefined;
  if (!account) return null;
  const p = position(account.id);
  const payments = (db.prepare(`SELECT ${repaymentColumns} ${repaymentFrom} WHERE p.account_id=? ORDER BY p.id DESC LIMIT 200`).all(account.id) as Repayment[]).map(r => ({receiptNo: r.receiptNo, amount: r.amount, receivedOn: r.receivedOn, method: r.method, reversed: r.reversalId !== null}));
  return {accountNo: account.accountNo, principal: account.principal, totalInterest: account.totalInterest, disbursedOn: account.disbursedOn, status: p.status, outstanding: p.outstanding, overdue: p.overdue, totalPaid: p.totalPaid, nextDue: p.nextDue ? {dueDate: p.nextDue.dueDate, amount: p.nextDue.amount} : null,
    schedule: p.schedule.map(line => ({installment: line.installment, dueDate: line.dueDate, amount: line.amountDue, paid: line.amountPaid, status: line.status})), payments};
}
export const hasLoanAccount = (applicationId: number) => !!db.prepare('SELECT 1 FROM loan_accounts WHERE application_id=?').get(applicationId);

export function mountLoanAccounts(r: Router, permission: (code: string) => RequestHandler, deps: Deps) {
  const readAll = (actor: StaffIdentity) => actor.permissions.includes('loan_applications.read.all') ? 1 : 0;
  const names = (actor: StaffIdentity) => actor.permissions.includes('staff.read');
  const decisionOf = (requestId: number) => db.prepare('SELECT id,decision,actor_id AS actorId,remarks,created_at AS createdAt FROM loan_disbursement_decisions WHERE request_id=?').get(requestId) as Decision | undefined;
  const sanctionById = (id: number) => db.prepare(`SELECT ${sanctionColumns} FROM approved_sanctions s WHERE s.id=?`).get(id) as Sanction | undefined;
  const accountById = (id: number) => db.prepare(`SELECT ${accountColumns} FROM loan_accounts a WHERE a.id=?`).get(id) as Account | undefined;
  const noQuery = (req: StaffRequest, res: Response) => { if (Object.keys(req.query).length) { res.status(400).json({error: 'Unexpected query parameters.', code: 'INVALID'}); return false; } return true; };

  /** Visible only with access to the underlying application: institution, branch and customer scope. */
  const visibleApp = (actor: StaffIdentity, applicationId: number) => deps.get(actor, applicationId);
  const sanctionSummary = (s: Sanction, app: AppRow, on: string) => {
    const terms = termsOf(s).terms, expired = terms.expiryDate < on, plan = disbursementSchedule(s.snapshot, on);
    return {sanctionId: s.id, sanctionReference: s.reference, applicationId: app.id, applicationReference: app.reference, customerName: app.customerName, customerNo: app.customerNo, branchId: s.branchId,
      principal: money(terms.principal), termCount: terms.termCount, rate: terms.rate ?? null, interestMethod: terms.interestMethod ?? null, expiryDate: terms.expiryDate, approvedAt: utc(s.createdAt),
      blocked: expired ? {code: 'EXPIRED', message: `This sanction expired on ${terms.expiryDate}.`} : plan.ok ? null : {code: plan.code, message: plan.message},
      plan: plan.ok ? {firstDueDate: plan.schedule[0].dueDate, lastDueDate: plan.schedule[plan.schedule.length - 1].dueDate, firstInstallment: plan.schedule[0].installmentAmount, totalInterest: plan.totalInterest, totalPayable: money(new Decimal(terms.principal).plus(plan.totalInterest))} : null};
  };
  const requestView = (row: DisbursementRequest, actor: StaffIdentity, on: string) => {
    const s = sanctionById(row.sanctionId)!, app = visibleApp(actor, row.applicationId);
    if (!app) return null;
    const decision = decisionOf(row.id), account = decision?.decision === 'APPROVED' ? db.prepare('SELECT id,account_no AS accountNo FROM loan_accounts WHERE disbursement_request_id=?').get(row.id) as {id: number; accountNo: string} : null;
    const own = row.branchId === actor.branchId, open = !decision;
    return {id: row.id, ...sanctionSummary(s, app, on), amount: row.amount, method: row.method, instrumentReference: row.instrumentReference, remarks: row.remarks, makerId: row.makerId, makerName: names(actor) ? staffName(row.makerId) : null, requestedAt: utc(row.createdAt),
      status: decision ? decision.decision : 'PENDING', decision: decision ? {decision: decision.decision, remarks: decision.remarks, actorName: names(actor) ? staffName(decision.actorId) : null, decidedAt: utc(decision.createdAt)} : null, account,
      isOwn: row.makerId === actor.id,
      canDecide: open && own && row.makerId !== actor.id && actor.permissions.includes('loan_accounts.disburse.approve'),
      canWithdraw: open && own && row.makerId === actor.id && actor.permissions.includes('loan_accounts.disburse.request')};
  };

  r.get('/disbursements', permission('loan_accounts.read'), (req: StaffRequest, res) => {
    if (!noQuery(req, res)) return;
    const actor = req.staff!, on = today(), all = readAll(actor);
    const ready = (db.prepare(`SELECT ${sanctionColumns} FROM approved_sanctions s WHERE s.company_id=? AND (? OR s.branch_id=?)
      AND NOT EXISTS (SELECT 1 FROM approved_sanction_cancellations c WHERE c.approved_sanction_id=s.id) AND NOT EXISTS (SELECT 1 FROM loan_accounts a WHERE a.sanction_id=s.id)
      AND NOT EXISTS (SELECT 1 FROM loan_disbursement_requests q WHERE q.sanction_id=s.id AND NOT EXISTS (SELECT 1 FROM loan_disbursement_decisions d WHERE d.request_id=q.id))
      ORDER BY s.id DESC LIMIT 100`).all(actor.companyId, all, actor.branchId) as Sanction[])
      .flatMap(s => { const app = visibleApp(actor, s.applicationId); return app ? [{...sanctionSummary(s, app, on), canRequest: s.branchId === actor.branchId && actor.permissions.includes('loan_accounts.disburse.request') && deps.writable(actor, app)}] : []; });
    const rows = db.prepare(`SELECT ${requestColumns} FROM loan_disbursement_requests r WHERE r.company_id=? AND (? OR r.branch_id=?) ORDER BY r.id DESC LIMIT 100`).all(actor.companyId, all, actor.branchId) as DisbursementRequest[];
    const views = rows.flatMap(row => { const view = requestView(row, actor, on); return view ? [view] : []; });
    res.set('Cache-Control', 'no-store').json({ready, pending: views.filter(v => v.status === 'PENDING'), decided: views.filter(v => v.status !== 'PENDING').slice(0, 20), today: on});
  });

  r.post('/disbursements', permission('loan_accounts.disburse.request'), (req: StaffRequest, res) => {
    const parsed = requestInput.safeParse(req.body);
    if (!parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Choose a method and give remarks of at least 3 characters.', code: 'INVALID'}); return; }
    const input = parsed.data;
    if (needsReference(input.method, input.instrumentReference)) { res.status(400).json({error: 'Enter the transfer or cheque reference.', code: 'REFERENCE'}); return; }
    try {
      const out = db.transaction(() => {
        const actor = deps.writeActor(req, ['loan_accounts.read', 'loan_accounts.disburse.request', 'sanctions.read']), on = today();
        const prior = db.prepare(`SELECT ${requestColumns} FROM loan_disbursement_requests r WHERE r.maker_id=? AND r.idempotency_key=?`).get(actor.id, input.idempotencyKey) as DisbursementRequest | undefined;
        if (prior) {
          if (prior.sanctionId !== input.sanctionId || prior.method !== input.method || prior.instrumentReference !== input.instrumentReference || prior.remarks !== input.remarks) fail(409, 'IDEMPOTENCY', 'This request key was already used for a different disbursement request.');
          return {created: false, request: requestView(prior, actor, on)};
        }
        const s = sanctionById(input.sanctionId);
        if (!s || s.companyId !== actor.companyId || s.branchId !== actor.branchId) return fail(404, 'NOT_FOUND', 'Approved sanction not found.');
        const app = visibleApp(actor, s.applicationId);
        if (!app || !deps.writable(actor, app)) return fail(404, 'NOT_FOUND', 'Approved sanction not found.');
        if (s.cancelled) fail(409, 'CANCELLED', 'This sanction was cancelled and cannot be disbursed.');
        if (db.prepare('SELECT 1 FROM loan_accounts WHERE sanction_id=?').get(s.id)) fail(409, 'DISBURSED', 'This sanction already has a loan account.');
        if (db.prepare('SELECT 1 FROM loan_disbursement_requests q WHERE q.sanction_id=? AND NOT EXISTS (SELECT 1 FROM loan_disbursement_decisions d WHERE d.request_id=q.id)').get(s.id)) fail(409, 'PENDING', 'A disbursement request for this sanction is already waiting for a decision.');
        const terms = termsOf(s).terms;
        if (terms.expiryDate < on) fail(409, 'EXPIRED', `This sanction expired on ${terms.expiryDate}.`);
        const plan = disbursementSchedule(s.snapshot, on);
        if (!plan.ok) fail(422, plan.code, plan.message);
        const auditId = deps.audit(app.id, actor.id, 'DISBURSEMENT_REQUESTED');
        const id = Number(db.prepare('INSERT INTO loan_disbursement_requests(company_id,branch_id,sanction_id,application_id,customer_id,amount,method,instrument_reference,remarks,maker_id,idempotency_key,audit_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(s.companyId, s.branchId, s.id, s.applicationId, s.customerId, money(terms.principal), input.method, input.instrumentReference, input.remarks, actor.id, input.idempotencyKey, auditId).lastInsertRowid);
        return {created: true, request: requestView(db.prepare(`SELECT ${requestColumns} FROM loan_disbursement_requests r WHERE r.id=?`).get(id) as DisbursementRequest, actor, on)};
      }).immediate();
      res.status(out.created ? 201 : 200).json({request: out.request, notice: 'Disbursement requested. No money is paid out until another staff member approves it.'});
    } catch (error) { respond(res, error); }
  });

  r.post('/disbursements/:id/decision', permission('loan_accounts.read'), (req: StaffRequest, res) => {
    const id = idText.safeParse(req.params.id), parsed = decisionInput.safeParse(req.body);
    if (!id.success || !parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Invalid decision.', code: 'INVALID'}); return; }
    const {decision, remarks} = parsed.data;
    if (decision === 'REJECT' && remarks.length < 3) { res.status(400).json({error: 'Give a reason of at least 3 characters for rejecting.', code: 'REASON'}); return; }
    const needed = decision === 'WITHDRAW' ? 'loan_accounts.disburse.request' : 'loan_accounts.disburse.approve';
    const stored = decision === 'APPROVE' ? 'APPROVED' : decision === 'REJECT' ? 'REJECTED' : 'WITHDRAWN';
    try {
      const out = db.transaction(() => {
        const actor = deps.writeActor(req, ['loan_accounts.read', needed, 'sanctions.read']), on = today();
        const row = db.prepare(`SELECT ${requestColumns} FROM loan_disbursement_requests r WHERE r.id=? AND r.company_id=?`).get(id.data, actor.companyId) as DisbursementRequest | undefined;
        const app = row && visibleApp(actor, row.applicationId);
        if (!row || !app) return fail(404, 'NOT_FOUND', 'Disbursement request not found.');
        if (row.branchId !== actor.branchId) fail(403, 'FORBIDDEN', 'Only staff of the sanction’s branch can decide this request.');
        const prior = decisionOf(row.id);
        if (prior) {
          if (prior.actorId === actor.id && prior.decision === stored && prior.remarks === remarks) return {created: false, request: requestView(row, actor, on)};
          fail(409, 'DECIDED', 'This disbursement request was already decided.');
        }
        if (decision === 'WITHDRAW') { if (row.makerId !== actor.id) fail(403, 'NOT_MAKER', 'Only the person who made the request can withdraw it.'); }
        else if (row.makerId === actor.id) fail(403, 'SELF_APPROVAL', 'You cannot approve or reject a disbursement you requested. Another staff member must decide it.');
        if (decision !== 'APPROVE') {
          const auditId = deps.audit(app.id, actor.id, decision === 'REJECT' ? 'DISBURSEMENT_REJECTED' : 'DISBURSEMENT_WITHDRAWN');
          db.prepare('INSERT INTO loan_disbursement_decisions(request_id,decision,actor_id,remarks,audit_id) VALUES(?,?,?,?,?)').run(row.id, stored, actor.id, remarks, auditId);
          return {created: true, request: requestView(row, actor, on)};
        }
        const s = sanctionById(row.sanctionId)!;
        if (s.cancelled) fail(409, 'CANCELLED', 'This sanction was cancelled and cannot be disbursed.');
        const snapshot = termsOf(s), terms = snapshot.terms;
        if (terms.expiryDate < on) fail(409, 'EXPIRED', `This sanction expired on ${terms.expiryDate}.`);
        const plan = disbursementSchedule(s.snapshot, on);
        if (!plan.ok) return fail(422, plan.code, plan.message);
        const principalTotal = plan.schedule.reduce((sum, line) => sum.plus(line.principal), zero);
        if (!principalTotal.eq(row.amount) || !new Decimal(terms.principal).eq(row.amount)) fail(422, 'UNSUPPORTED', 'The schedule does not add up to the sanctioned principal.');
        const auditId = deps.audit(app.id, actor.id, 'DISBURSEMENT_APPROVED');
        const decisionId = Number(db.prepare('INSERT INTO loan_disbursement_decisions(request_id,decision,actor_id,remarks,audit_id) VALUES(?,?,?,?,?)').run(row.id, stored, actor.id, remarks, auditId).lastInsertRowid);
        const n = (db.prepare('INSERT INTO loan_account_sequences(company_id,last_value) VALUES(?,1) ON CONFLICT(company_id) DO UPDATE SET last_value=last_value+1 RETURNING last_value AS n').get(row.companyId) as {n: number}).n;
        const accountTerms = {sanctionReference: s.reference, applicationReference: app.reference, principal: money(terms.principal), termCount: terms.termCount, rate: terms.rate ?? null, interestMethod: terms.interestMethod ?? null, sanctionedStartDate: (terms as Terms & {startDate?: string}).startDate ?? null, expiryDate: terms.expiryDate, productName: (snapshot.product as {name?: string}).name ?? null,
          allocationRule: 'Receipts settle installments in schedule order, interest before principal. No penalty, fee, prepayment rebate or foreclosure is calculated.'};
        const accountId = Number(db.prepare('INSERT INTO loan_accounts(company_id,branch_id,customer_id,application_id,sanction_id,disbursement_request_id,decision_id,account_no,principal,total_interest,installment_count,disbursed_on,method,instrument_reference,terms_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(row.companyId, row.branchId, row.customerId, row.applicationId, row.sanctionId, row.id, decisionId, `LN-${String(n).padStart(7, '0')}`, row.amount, money(plan.totalInterest), plan.schedule.length, on, row.method, row.instrumentReference, JSON.stringify(accountTerms)).lastInsertRowid);
        const insert = db.prepare('INSERT INTO loan_account_installments(account_id,installment_no,due_date,principal_due,interest_due) VALUES(?,?,?,?,?)');
        for (const line of plan.schedule) insert.run(accountId, line.installment, line.dueDate, money(line.principal), money(line.interest));
        return {created: true, request: requestView(row, actor, on)};
      }).immediate();
      res.status(out.created ? 201 : 200).json({request: out.request});
    } catch (error) { respond(res, error); }
  });

  const accountSummary = (account: Account, app: AppRow, on: string) => {
    const p = position(account.id, on);
    return {id: account.id, accountNo: account.accountNo, applicationId: app.id, applicationReference: app.reference, customerName: app.customerName, customerNo: app.customerNo, branchId: account.branchId, principal: account.principal, totalInterest: account.totalInterest, installmentCount: account.installmentCount, disbursedOn: account.disbursedOn,
      status: p.status, outstanding: p.outstanding, outstandingPrincipal: p.outstandingPrincipal, outstandingInterest: p.outstandingInterest, overdue: p.overdue, dueNow: p.dueNow, totalPaid: p.totalPaid, nextDue: p.nextDue, position: p};
  };

  r.get('/accounts', permission('loan_accounts.read'), (req: StaffRequest, res) => {
    const status = z.enum(['ALL', 'ACTIVE', 'OVERDUE', 'CLOSED']).default('ALL').safeParse(req.query.status);
    if (!status.success || Object.keys(req.query).some(name => name !== 'status')) { res.status(400).json({error: 'Invalid filters.', code: 'INVALID'}); return; }
    const actor = req.staff!, on = today();
    const rows = db.prepare(`SELECT ${accountColumns} FROM loan_accounts a WHERE a.company_id=? AND (? OR a.branch_id=?) ORDER BY a.id DESC LIMIT 200`).all(actor.companyId, readAll(actor), actor.branchId) as Account[];
    const accounts = rows.flatMap(account => { const app = visibleApp(actor, account.applicationId); if (!app) return []; const {position: _, ...summary} = accountSummary(account, app, on); return [summary]; });
    const total = (list: typeof accounts, field: 'outstanding' | 'overdue') => money(list.reduce((sum, a) => sum.plus(a[field]), zero));
    res.set('Cache-Control', 'no-store').json({accounts: accounts.filter(a => status.data === 'ALL' || a.status === status.data || (status.data === 'ACTIVE' && a.status === 'OVERDUE')),
      totals: {count: accounts.length, open: accounts.filter(a => a.status !== 'CLOSED').length, overdueCount: accounts.filter(a => a.status === 'OVERDUE').length, outstanding: total(accounts, 'outstanding'), overdue: total(accounts, 'overdue')}, today: on});
  });

  const detail = (account: Account, app: AppRow, actor: StaffIdentity, on: string) => {
    const {position: p, ...summary} = accountSummary(account, app, on);
    const repayments = db.prepare(`SELECT ${repaymentColumns} ${repaymentFrom} WHERE p.account_id=? ORDER BY p.id DESC LIMIT 500`).all(account.id) as Repayment[];
    const latestLive = repayments.find(row => row.reversalId === null)?.id, own = account.branchId === actor.branchId, show = names(actor);
    const allocations = db.prepare('SELECT installment_no AS installment,principal_part AS principal,interest_part AS interest FROM loan_repayment_allocations WHERE repayment_id=? ORDER BY installment_no');
    return {...summary, method: account.method, instrumentReference: account.instrumentReference, terms: JSON.parse(account.terms), schedule: p.schedule,
      repayments: repayments.map(row => ({id: row.id, receiptNo: row.receiptNo, amount: row.amount, receivedOn: row.receivedOn, method: row.method, instrumentReference: row.instrumentReference, remarks: row.remarks, postedByName: show ? staffName(row.postedBy) : null, postedAt: utc(row.createdAt), isOwn: row.postedBy === actor.id,
        allocations: allocations.all(row.id), reversal: row.reversalId === null ? null : {reason: row.reversalReason, actorName: show && row.reversedBy ? staffName(row.reversedBy) : null, reversedAt: utc(row.reversedAt!)},
        canReverse: row.reversalId === null && row.id === latestLive && own && row.postedBy !== actor.id && actor.permissions.includes('loan_accounts.reverse')})),
      canCollect: own && p.status !== 'CLOSED' && actor.permissions.includes('loan_accounts.collect')};
  };
  const scopedAccount = (actor: StaffIdentity, id: number) => {
    const account = accountById(id), app = account && account.companyId === actor.companyId ? visibleApp(actor, account.applicationId) : undefined;
    if (!account || !app) return fail(404, 'NOT_FOUND', 'Loan account not found.');
    return {account, app};
  };

  r.get('/accounts/:id', permission('loan_accounts.read'), (req: StaffRequest, res) => {
    const id = idText.safeParse(req.params.id);
    if (!id.success || Object.keys(req.query).length) { res.status(400).json({error: 'Invalid account.', code: 'INVALID'}); return; }
    try { const actor = req.staff!, {account, app} = scopedAccount(actor, id.data); res.set('Cache-Control', 'no-store').json({account: detail(account, app, actor, today())}); } catch (error) { respond(res, error); }
  });

  r.post('/accounts/:id/repayments', permission('loan_accounts.collect'), (req: StaffRequest, res) => {
    const id = idText.safeParse(req.params.id), parsed = repaymentInput.safeParse(req.body);
    if (!id.success || !parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Enter an amount using digits, with up to 2 decimal places.', code: 'INVALID'}); return; }
    const input = parsed.data, amount = new Decimal(input.amount);
    if (amount.lte(0)) { res.status(400).json({error: 'Enter an amount greater than zero.', code: 'INVALID'}); return; }
    if (needsReference(input.method, input.instrumentReference)) { res.status(400).json({error: 'Enter the transfer, cheque or UPI reference.', code: 'REFERENCE'}); return; }
    try {
      const out = db.transaction(() => {
        const actor = deps.writeActor(req, ['loan_accounts.read', 'loan_accounts.collect']), on = today();
        const {account, app} = scopedAccount(actor, id.data);
        const prior = db.prepare(`SELECT ${repaymentColumns} ${repaymentFrom} WHERE p.posted_by=? AND p.idempotency_key=?`).get(actor.id, input.idempotencyKey) as Repayment | undefined;
        if (prior) {
          if (prior.accountId !== account.id || !amount.eq(prior.amount) || prior.method !== input.method) fail(409, 'IDEMPOTENCY', 'This request key was already used for a different receipt.');
          return {created: false, receiptNo: prior.receiptNo, account: detail(account, app, actor, on)};
        }
        if (account.branchId !== actor.branchId) fail(403, 'FORBIDDEN', 'Only staff of the account’s branch can post receipts.');
        const p = position(account.id, on);
        if (p.status === 'CLOSED') fail(409, 'CLOSED', 'This loan is fully repaid.');
        if (amount.gt(p.outstanding)) fail(409, 'EXCEEDS', `The amount is more than the outstanding balance of ${p.outstanding}.`, {outstanding: p.outstanding});
        const split = allocate(p.schedule, amount);
        if (!split.unallocated.isZero()) fail(409, 'EXCEEDS', 'The amount could not be allocated in full.', {outstanding: p.outstanding});
        const auditId = deps.audit(app.id, actor.id, 'REPAYMENT_POSTED');
        const n = (db.prepare('INSERT INTO loan_receipt_sequences(company_id,last_value) VALUES(?,1) ON CONFLICT(company_id) DO UPDATE SET last_value=last_value+1 RETURNING last_value AS n').get(account.companyId) as {n: number}).n;
        const receiptNo = `RCP-${String(n).padStart(7, '0')}`;
        const repaymentId = Number(db.prepare('INSERT INTO loan_repayments(account_id,company_id,branch_id,receipt_no,amount,received_on,method,instrument_reference,remarks,posted_by,idempotency_key,audit_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(account.id, account.companyId, account.branchId, receiptNo, money(amount), on, input.method, input.instrumentReference, input.remarks, actor.id, input.idempotencyKey, auditId).lastInsertRowid);
        const insert = db.prepare('INSERT INTO loan_repayment_allocations(repayment_id,account_id,installment_no,principal_part,interest_part) VALUES(?,?,?,?,?)');
        for (const part of split.parts) insert.run(repaymentId, account.id, part.installment, part.principal, part.interest);
        return {created: true, receiptNo, account: detail(account, app, actor, on)};
      }).immediate();
      res.status(out.created ? 201 : 200).json({receiptNo: out.receiptNo, account: out.account});
    } catch (error) { respond(res, error); }
  });

  r.post('/accounts/:id/repayments/:repaymentId/reverse', permission('loan_accounts.reverse'), (req: StaffRequest, res) => {
    const id = idText.safeParse(req.params.id), repaymentId = idText.safeParse(req.params.repaymentId), parsed = reversalInput.safeParse(req.body);
    if (!id.success || !repaymentId.success || !parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Give a reason of at least 3 characters.', code: 'INVALID'}); return; }
    try {
      const out = db.transaction(() => {
        const actor = deps.writeActor(req, ['loan_accounts.read', 'loan_accounts.reverse']), on = today();
        const {account, app} = scopedAccount(actor, id.data);
        const row = db.prepare(`SELECT ${repaymentColumns} ${repaymentFrom} WHERE p.id=? AND p.account_id=?`).get(repaymentId.data, account.id) as Repayment | undefined;
        if (!row) return fail(404, 'NOT_FOUND', 'Receipt not found.');
        if (account.branchId !== actor.branchId) fail(403, 'FORBIDDEN', 'Only staff of the account’s branch can reverse receipts.');
        if (row.reversalId !== null) {
          if (row.reversedBy === actor.id && row.reversalReason === parsed.data.reason) return {created: false, account: detail(account, app, actor, on)};
          fail(409, 'REVERSED', 'This receipt was already reversed.');
        }
        if (row.postedBy === actor.id) fail(403, 'SELF_REVERSAL', 'You cannot reverse a receipt you posted. Another staff member must reverse it.');
        if (db.prepare('SELECT 1 FROM loan_repayments later WHERE later.account_id=? AND later.id>? AND NOT EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=later.id)').get(account.id, row.id)) fail(409, 'NOT_LATEST', 'Only the latest receipt can be reversed. Reverse the newer receipts first.');
        const auditId = deps.audit(app.id, actor.id, 'REPAYMENT_REVERSED');
        db.prepare('INSERT INTO loan_repayment_reversals(repayment_id,actor_id,reason,audit_id) VALUES(?,?,?,?)').run(row.id, actor.id, parsed.data.reason, auditId);
        return {created: true, account: detail(account, app, actor, on)};
      }).immediate();
      res.status(out.created ? 201 : 200).json({account: out.account});
    } catch (error) { respond(res, error); }
  });
}
