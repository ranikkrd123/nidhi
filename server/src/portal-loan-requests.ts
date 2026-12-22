// Loan requests from the customer portal. A portal account is not a verified customer, so a request
// never becomes a loan application on its own: staff of the chosen branch convert it for a customer
// record they have checked, or decline it. Every state change and its history row share one
// immediate transaction; monetary values are compared with Decimal and stored as fixed 2-place text.
import {Router, type RequestHandler, type Response} from 'express';
import {z} from 'zod';
import {Decimal} from 'decimal.js';
import {db} from './database.js';
import {customerLoanAccount} from './loan-accounts.js';
import type {PortalRequest} from './portal.js';
import type {StaffRequest} from './staff.js';
import type {StaffIdentity} from './staff-repository.js';

const MAX_OPEN_REQUESTS = 3;
const money = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/);
const submitInput = z.object({
  branchId: z.number().int().positive(), productId: z.number().int().positive().optional(), revisionId: z.number().int().positive().optional(),
  principal: money, termCount: z.number().int().min(1).max(360), purpose: z.string().trim().min(3).max(500),
  contactPhone: z.string().trim().regex(/^[0-9+() -]{0,20}$/).default(''), consent: z.literal(true),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
}).strict().refine(x => (x.productId === undefined) === (x.revisionId === undefined));
/** Shown wherever a request has no product: the applicant asked for an amount and left the product to the branch. */
export const OPEN_REQUEST_NAME = 'Any suitable loan';
const sequenceInput = z.object({expectedSequence: z.number().int().positive()}).strict();
const declineInput = z.object({expectedSequence: z.number().int().positive(), reason: z.string().trim().min(3).max(300)}).strict();
const isoDate = z.string().refine(s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s);
const convertInput = z.object({expectedSequence: z.number().int().positive(), customerId: z.number().int().positive(), applicationDate: isoDate, productId: z.number().int().positive().optional(), principal: money.optional(), termCount: z.number().int().min(1).max(360).optional()}).strict();

class RequestError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }
const fail = (status: number, code: string, message: string): never => { throw new RequestError(status, code, message); };
function send(res: Response, error: unknown, fallback: string) {
  if (error instanceof RequestError) { res.status(error.status).json({error: error.message, code: error.code}); return; }
  res.status(500).json({error: fallback});
}
const utc = (value: string) => value.replace(' ', 'T') + 'Z';

type ProductConfig = {name?: string; category?: string; description?: string; branchIds?: number[]; currency?: string; minAmount: string; maxAmount: string; minTenure: number; maxTenure: number; annualRate?: string; interestMethod?: string; scheduleMode?: string; repaymentFrequency?: string};
type Offer = {companyId: number; branchId: number; productId: number; revisionId: number; config: ProductConfig};
/** Products a branch currently offers: active, with an approved current revision that lists the branch. */
function offers(branchId?: number): Offer[] {
  const rows = db.prepare(`SELECT b.company_id AS companyId,b.id AS branchId,p.id AS productId,r.id AS revisionId,r.configuration_json AS json
    FROM branches b JOIN loan_products p ON p.company_id=b.company_id AND p.status='ACTIVE'
    JOIN loan_product_revisions r ON r.id=p.current_revision_id AND r.product_id=p.id AND r.state='APPROVED'
    WHERE b.status='ACTIVE' AND (? IS NULL OR b.id=?) ORDER BY b.id,p.id`).all(branchId ?? null, branchId ?? null) as {companyId: number; branchId: number; productId: number; revisionId: number; json: string}[];
  const result: Offer[] = [];
  for (const row of rows) {
    try { const config = JSON.parse(row.json) as ProductConfig; if (Array.isArray(config.branchIds) && config.branchIds.includes(row.branchId)) result.push({companyId: row.companyId, branchId: row.branchId, productId: row.productId, revisionId: row.revisionId, config}); } catch { /* unreadable configuration is never offered */ }
  }
  return result;
}
const termKind = (config: ProductConfig) => config.scheduleMode === 'ACTUAL_DAYS_V1' ? 'INSTALLMENTS' : 'MONTHS';

type Row = {id: number; companyId: number; reference: string; portalUserId: number; branchId: number; productId: number | null; productRevisionId: number; productName: string; principal: string; termCount: number; purpose: string; contactPhone: string; idempotencyKey: string; status: string; sequence: number; applicationId: number | null; createdAt: string; updatedAt: string};
const columns = 'r.id,r.company_id AS companyId,r.reference,r.portal_user_id AS portalUserId,r.branch_id AS branchId,r.product_id AS productId,r.product_revision_id AS productRevisionId,r.product_name AS productName,r.principal,r.term_count AS termCount,r.purpose,r.contact_phone AS contactPhone,r.idempotency_key AS idempotencyKey,r.status,r.sequence,r.application_id AS applicationId,r.created_at AS createdAt,r.updated_at AS updatedAt';
const byId = (id: number) => db.prepare(`SELECT ${columns} FROM portal_loan_requests r WHERE r.id=?`).get(id) as Row | undefined;
const event = (requestId: number, sequence: number, action: string, actor: {portal?: number; staff?: number}, reason = '') =>
  db.prepare('INSERT INTO portal_loan_request_events(request_id,sequence,action,portal_actor_id,staff_actor_id,reason) VALUES (?,?,?,?,?,?)').run(requestId, sequence, action, actor.portal ?? null, actor.staff ?? null, reason);
const close = (row: Row, status: string, applicationId: number | null = null) => {
  if (db.prepare("UPDATE portal_loan_requests SET status=?,sequence=sequence+1,application_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='SUBMITTED' AND sequence=?").run(status, applicationId, row.id, row.sequence).changes !== 1) fail(409, 'STALE', 'This request changed. Refresh and try again.');
};

export type CustomerStage = 'OPENED' | 'IN_REVIEW' | 'DOCUMENTS_NEEDED' | 'FINAL_REVIEW' | 'APPROVED' | 'DISBURSED' | 'REPAID' | 'NOT_APPROVED' | 'CLOSED';
/**
 * The applicant's view of an application's progress. It deliberately carries no amounts, terms,
 * remarks or staff identities beyond what the applicant submitted: an approval is reported as a
 * fact only, and a cancelled approval returns the application to review.
 */
export function customerStage(status: string, sanction: 'NONE' | 'ACTIVE' | 'CANCELLED', account: 'NONE' | 'OPEN' | 'CLOSED' = 'NONE'): {stage: CustomerStage; step: number; label: string; detail: string} {
  if (account === 'CLOSED') return {stage: 'REPAID', step: 4, label: 'Loan fully repaid', detail: 'This loan was paid out and has been repaid in full.'};
  if (account === 'OPEN') return {stage: 'DISBURSED', step: 4, label: 'Loan paid out', detail: 'The branch approved this application and paid out the loan. Your repayment schedule is shown under My loans.'};
  if (status === 'REJECTED') return {stage: 'NOT_APPROVED', step: 4, label: 'Not approved', detail: 'The branch did not approve this application. Contact the branch for details.'};
  if (status === 'CANCELLED') return {stage: 'CLOSED', step: 4, label: 'Closed', detail: 'This application was closed without a decision.'};
  if (sanction === 'ACTIVE') return {stage: 'APPROVED', step: 4, label: 'Approved by the branch', detail: 'The branch approved this application. No money has been paid out; the branch will contact you about the terms and next steps.'};
  if (status === 'DOCUMENTS_REQUIRED') return {stage: 'DOCUMENTS_NEEDED', step: 3, label: 'Documents needed', detail: 'The branch needs more documents from you. Please contact or visit the branch.'};
  if (status === 'READY_FOR_REVIEW') return {stage: 'FINAL_REVIEW', step: 3, label: 'Final review', detail: sanction === 'CANCELLED' ? 'An earlier approval was withdrawn and the application is being reviewed again.' : 'The branch has finished its checks and is making a decision.'};
  if (status === 'UNDER_REVIEW' || status === 'DOCUMENTS_SUBMITTED' || status === 'SUBMITTED') return {stage: 'IN_REVIEW', step: 3, label: 'Under review', detail: 'The branch is reviewing this application.'};
  return {stage: 'OPENED', step: 2, label: 'Application opened', detail: 'The branch opened an application from your request and is preparing it for review.'};
}
function applicationProgress(applicationId: number) {
  const application = db.prepare('SELECT reference,status,updated_at AS updatedAt FROM loan_applications WHERE id=?').get(applicationId) as {reference: string; status: string; updatedAt: string};
  const sanction = db.prepare('SELECT s.id,c.id AS cancelled FROM approved_sanctions s LEFT JOIN approved_sanction_cancellations c ON c.approved_sanction_id=s.id WHERE s.application_id=?').get(applicationId) as {id: number; cancelled: number | null} | undefined;
  const last = db.prepare('SELECT max(created_at) AS at FROM loan_application_status_history WHERE application_id=?').get(applicationId) as {at: string | null};
  const account = customerLoanAccount(applicationId);
  return {progress: {reference: application.reference, ...customerStage(application.status, !sanction ? 'NONE' : sanction.cancelled ? 'CANCELLED' : 'ACTIVE', !account ? 'NONE' : account.status === 'CLOSED' ? 'CLOSED' : 'OPEN'), updatedAt: utc(last.at || application.updatedAt)}, account};
}

/** What the applicant sees: no staff identities, and a reason only when the request was declined. */
function forApplicant(row: Row) {
  const branch = db.prepare('SELECT b.name,c.legal_name AS institution FROM branches b JOIN companies c ON c.id=b.company_id WHERE b.id=?').get(row.branchId) as {name: string; institution: string};
  const declined = row.status === 'DECLINED' ? db.prepare("SELECT reason FROM portal_loan_request_events WHERE request_id=? AND action='DECLINED'").get(row.id) as {reason: string} | undefined : undefined;
  const application = row.applicationId ? db.prepare('SELECT reference FROM loan_applications WHERE id=?').get(row.applicationId) as {reference: string} : undefined;
  return {id: row.id, reference: row.reference, branchName: branch.name, institution: branch.institution, productName: row.productName, openRequest: row.productId === null, principal: row.principal, termCount: row.termCount, purpose: row.purpose, contactPhone: row.contactPhone, status: row.status, sequence: row.sequence, declineReason: declined?.reason ?? null, applicationReference: application?.reference ?? null, application: row.applicationId ? applicationProgress(row.applicationId).progress : null, loanAccount: row.applicationId ? applicationProgress(row.applicationId).account : null, createdAt: utc(row.createdAt), updatedAt: utc(row.updatedAt)};
}

export function portalLoanRequestRouter(requireUser: RequestHandler) {
  const r = Router();
  r.use(requireUser, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  r.get('/options', (_req, res) => {
    const branches = db.prepare("SELECT b.id,b.name,c.legal_name AS institution FROM branches b JOIN companies c ON c.id=b.company_id WHERE b.status='ACTIVE' ORDER BY c.legal_name,b.name").all() as {id: number; name: string; institution: string}[];
    const all = offers();
    res.json({maxOpenRequests: MAX_OPEN_REQUESTS, branches: branches.map(b => ({branchId: b.id, branchName: b.name, institution: b.institution, products: all.filter(o => o.branchId === b.id).map(o => ({productId: o.productId, revisionId: o.revisionId, name: o.config.name || 'Loan product', category: o.config.category || '', description: o.config.description || '', currency: o.config.currency || 'INR', minAmount: new Decimal(o.config.minAmount).toFixed(2), maxAmount: new Decimal(o.config.maxAmount).toFixed(2), minTenure: o.config.minTenure, maxTenure: o.config.maxTenure, termKind: termKind(o.config), annualRate: o.config.annualRate ?? null, interestMethod: o.config.interestMethod ?? null}))})), openRequests: {name: OPEN_REQUEST_NAME, minTenure: 1, maxTenure: 360, termKind: 'MONTHS'}});
  });

  r.get('/', (req: PortalRequest, res) => {
    const rows = db.prepare(`SELECT ${columns} FROM portal_loan_requests r WHERE r.portal_user_id=? ORDER BY r.id DESC LIMIT 100`).all(req.portalUser!.id) as Row[];
    res.json({requests: rows.map(forApplicant)});
  });

  r.post('/', (req: PortalRequest, res) => {
    const parsed = submitInput.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error: 'Check the branch, product, amount, term and purpose, and confirm the declaration.', code: 'INVALID'}); return; }
    const input = parsed.data, userId = req.portalUser!.id;
    try {
      const result = db.transaction(() => {
        if (!db.prepare('SELECT 1 FROM portal_users WHERE id=?').get(userId)) fail(401, 'AUTH', 'Sign in again.');
        const principal = new Decimal(input.principal).toFixed(2);
        const prior = db.prepare(`SELECT ${columns} FROM portal_loan_requests r WHERE r.portal_user_id=? AND r.idempotency_key=?`).get(userId, input.idempotencyKey) as Row | undefined;
        if (prior) {
          const same = prior.branchId === input.branchId && prior.productId === (input.productId ?? null) && prior.principal === principal && prior.termCount === input.termCount && prior.purpose === input.purpose && prior.contactPhone === input.contactPhone;
          if (!same) fail(409, 'CONFLICT', 'This request was already submitted with different details.');
          return {request: forApplicant(prior), replayed: true};
        }
        const amount = new Decimal(principal);
        if (amount.lte(0)) fail(400, 'TERMS', 'Enter an amount greater than zero.');
        // With a product the request must fit its limits; without one any amount may be asked for and staff choose the product later.
        let offer: {companyId: number; productId: number | null; revisionId: number | null; name: string};
        if (input.productId === undefined) {
          const branch = db.prepare("SELECT company_id AS companyId FROM branches WHERE id=? AND status='ACTIVE'").get(input.branchId) as {companyId: number} | undefined;
          if (!branch) return fail(404, 'NOT_FOUND', 'This branch is not available.');
          offer = {companyId: branch.companyId, productId: null, revisionId: null, name: OPEN_REQUEST_NAME};
        } else {
          const found = offers(input.branchId).find(o => o.productId === input.productId);
          if (!found) return fail(404, 'NOT_FOUND', 'This product is not available at the selected branch.');
          if (found.revisionId !== input.revisionId) fail(409, 'CHANGED', 'This product was updated. Review its current terms and submit again.');
          if (amount.lt(found.config.minAmount) || amount.gt(found.config.maxAmount) || input.termCount < found.config.minTenure || input.termCount > found.config.maxTenure) fail(400, 'TERMS', 'The amount or term is outside the limits of this product.');
          offer = {companyId: found.companyId, productId: found.productId, revisionId: found.revisionId, name: found.config.name || 'Loan product'};
        }
        if ((db.prepare("SELECT count(*) n FROM portal_loan_requests WHERE portal_user_id=? AND status='SUBMITTED'").get(userId) as {n: number}).n >= MAX_OPEN_REQUESTS) fail(409, 'LIMIT', `You can have at most ${MAX_OPEN_REQUESTS} open loan requests. Withdraw one or wait for a decision.`);
        db.prepare('INSERT INTO portal_loan_request_sequences(company_id,last_value) VALUES (?,0) ON CONFLICT(company_id) DO NOTHING').run(offer.companyId);
        db.prepare('UPDATE portal_loan_request_sequences SET last_value=last_value+1 WHERE company_id=?').run(offer.companyId);
        const n = (db.prepare('SELECT last_value FROM portal_loan_request_sequences WHERE company_id=?').get(offer.companyId) as {last_value: number}).last_value;
        const id = Number(db.prepare('INSERT INTO portal_loan_requests(company_id,reference,portal_user_id,branch_id,product_id,product_revision_id,product_name,principal,term_count,purpose,contact_phone,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(offer.companyId, `PLR-${String(n).padStart(7, '0')}`, userId, input.branchId, offer.productId, offer.revisionId, offer.name, principal, input.termCount, input.purpose, input.contactPhone, input.idempotencyKey).lastInsertRowid);
        event(id, 1, 'SUBMITTED', {portal: userId});
        return {request: forApplicant(byId(id)!), replayed: false};
      }).immediate();
      res.status(result.replayed ? 200 : 201).json({...result, notice: 'Request received. This is not a loan approval or offer; the branch will review it.'});
    } catch (error) { send(res, error, 'Unable to submit the loan request.'); }
  });

  r.post('/:id/withdraw', (req: PortalRequest, res) => {
    const id = Number(req.params.id), parsed = sequenceInput.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success) { res.status(400).json({error: 'Invalid request.', code: 'INVALID'}); return; }
    try {
      const request = db.transaction(() => {
        const row = byId(id);
        if (!row || row.portalUserId !== req.portalUser!.id) return fail(404, 'NOT_FOUND', 'Loan request not found.');
        if (row.status !== 'SUBMITTED') fail(409, 'CLOSED', 'This request is already closed.');
        if (row.sequence !== parsed.data.expectedSequence) fail(409, 'STALE', 'This request changed. Refresh and try again.');
        close(row, 'WITHDRAWN'); event(id, row.sequence + 1, 'WITHDRAWN', {portal: req.portalUser!.id});
        return forApplicant(byId(id)!);
      }).immediate();
      res.json({request});
    } catch (error) { send(res, error, 'Unable to withdraw the loan request.'); }
  });
  return r;
}

type CreateApplication = (actor: StaffIdentity, input: {customerId: number; branchId: number; productId: number; revisionId: number; principal: string; termCount: number; purpose: string; applicationDate: string}) => {id: number; reference: string; productRevisionId: number};
type Deps = {writeActor: (req: StaffRequest, required: string[]) => StaffIdentity; createApplication: CreateApplication};
const applicationErrors: Record<string, [number, string, string]> = {
  AUTH: [401, 'AUTH', 'Staff sign-in required.'], FORBIDDEN: [403, 'FORBIDDEN', 'Permission denied.'], SCOPE: [404, 'NOT_FOUND', 'Customer or branch unavailable.'], CUSTOMER: [404, 'CUSTOMER', 'Choose a customer of this branch.'],
  INACTIVE: [409, 'INACTIVE', 'The customer must be active and not archived.'], EMPLOYEE: [400, 'EMPLOYEE', 'You must be active in this branch.'],
  REVISION: [409, 'REVISION', 'The product is no longer available for this branch. Decline the request or ask the applicant to submit a new one.'],
  TERMS: [409, 'TERMS', 'The requested amount or term is outside the current limits of the product. Decline the request or ask the applicant to submit a new one.'],
};

/** Staff queue, mounted on the loan application router (which already requires loan_applications.read and customers.read). */
export function mountStaffPortalLoanRequests(r: Router, permission: (code: string) => RequestHandler, deps: Deps) {
  const forStaff = (row: Row, actor: StaffIdentity) => {
    const applicant = db.prepare('SELECT u.full_name AS fullName,u.email,(SELECT account_no FROM portal_account_numbers WHERE portal_user_id=u.id) AS accountNo FROM portal_users u WHERE u.id=?').get(row.portalUserId) as {fullName: string; email: string; accountNo: string | null};
    const names = actor.permissions.includes('staff.read');
    const events = (db.prepare('SELECT e.sequence,e.action,e.reason,e.staff_actor_id AS staffActorId,p.full_name AS staffName,e.created_at AS createdAt FROM portal_loan_request_events e LEFT JOIN staff_profiles p ON p.user_id=e.staff_actor_id WHERE e.request_id=? ORDER BY e.sequence').all(row.id) as {sequence: number; action: string; reason: string; staffActorId: number | null; staffName: string | null; createdAt: string}[])
      .map(e => ({sequence: e.sequence, action: e.action, reason: e.reason, by: e.staffActorId === null ? 'APPLICANT' : 'STAFF', staffName: names ? e.staffName : null, createdAt: utc(e.createdAt)}));
    const application = row.applicationId ? db.prepare('SELECT id,reference FROM loan_applications WHERE id=?').get(row.applicationId) as {id: number; reference: string} : null;
    const branch = db.prepare('SELECT name FROM branches WHERE id=?').get(row.branchId) as {name: string};
    return {id: row.id, reference: row.reference, branchId: row.branchId, branchName: branch.name, productId: row.productId, productName: row.productName, openRequest: row.productId === null, principal: row.principal, termCount: row.termCount, purpose: row.purpose, contactPhone: row.contactPhone, status: row.status, sequence: row.sequence, applicant: {...applicant, verified: false}, application, events, createdAt: utc(row.createdAt), updatedAt: utc(row.updatedAt), canAct: row.status === 'SUBMITTED' && actor.branchId === row.branchId && actor.permissions.includes('portal_loan_requests.manage')};
  };
  /** A request is visible inside its institution, and only in its own branch unless the actor reads all branches. */
  const scoped = (actor: StaffIdentity, id: number) => {
    const row = byId(id);
    if (!row || row.companyId !== actor.companyId || (!actor.permissions.includes('loan_applications.read.all') && row.branchId !== actor.branchId)) return fail(404, 'NOT_FOUND', 'Loan request not found.');
    return row;
  };
  const actionable = (actor: StaffIdentity, id: number, expectedSequence: number) => {
    const row = scoped(actor, id);
    if (row.branchId !== actor.branchId) fail(403, 'FORBIDDEN', 'Only staff of the request’s branch can act on it.');
    if (row.status !== 'SUBMITTED') fail(409, 'CLOSED', 'This request is already closed.');
    if (row.sequence !== expectedSequence) fail(409, 'STALE', 'This request changed. Refresh and try again.');
    return row;
  };
  const guarded = <T,>(work: () => T) => { try { return work(); } catch (error) { if (error instanceof RequestError) throw error; const mapped = applicationErrors[(error as Error).message]; if (mapped) return fail(mapped[0], mapped[1], mapped[2]); throw error; } };

  r.get('/portal-requests', permission('portal_loan_requests.read'), (req: StaffRequest, res) => {
    const status = z.enum(['SUBMITTED', 'WITHDRAWN', 'DECLINED', 'CONVERTED', 'ALL']).default('SUBMITTED').safeParse(req.query.status);
    if (!status.success || Object.keys(req.query).some(key => key !== 'status')) { res.status(400).json({error: 'Invalid filters.'}); return; }
    const actor = req.staff!, all = actor.permissions.includes('loan_applications.read.all');
    const rows = db.prepare(`SELECT ${columns} FROM portal_loan_requests r WHERE r.company_id=? AND (? OR r.branch_id=?) AND (?='ALL' OR r.status=?) ORDER BY r.id DESC LIMIT 200`).all(actor.companyId, all ? 1 : 0, actor.branchId, status.data, status.data) as Row[];
    const open = (db.prepare(`SELECT count(*) n FROM portal_loan_requests r WHERE r.company_id=? AND (? OR r.branch_id=?) AND r.status='SUBMITTED'`).get(actor.companyId, all ? 1 : 0, actor.branchId) as {n: number}).n;
    res.json({requests: rows.map(row => forStaff(row, actor)), openCount: open, canManage: actor.permissions.includes('portal_loan_requests.manage') && actor.permissions.includes('loan_applications.create')});
  });

  r.post('/portal-requests/:id/convert', permission('portal_loan_requests.manage'), permission('loan_applications.create'), (req: StaffRequest, res) => {
    const id = Number(req.params.id), parsed = convertInput.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Choose a customer and a valid application date.', code: 'INVALID'}); return; }
    const chosen = parsed.data;
    try {
      const result = db.transaction(() => guarded(() => {
        const actor = deps.writeActor(req, ['portal_loan_requests.manage', 'loan_applications.create', 'loan_products.read']);
        const row = actionable(actor, id, parsed.data.expectedSequence);
        // The application is always created on the product's current approved revision, through the same checks as a staff-created application.
        // An open request names no product: staff choose the product and the amount and term agreed with the applicant.
        // A request for a named product is converted exactly as it was asked.
        const open = row.productId === null;
        if (open && (chosen.productId === undefined || chosen.principal === undefined || chosen.termCount === undefined)) return fail(400, 'PRODUCT', 'Choose the loan product, amount and term for this request.');
        if (!open && (chosen.productId !== undefined || chosen.principal !== undefined || chosen.termCount !== undefined)) return fail(400, 'INVALID', 'This request already names its product, amount and term.');
        const productId = open ? chosen.productId! : row.productId!;
        const current = db.prepare('SELECT current_revision_id AS id FROM loan_products WHERE id=? AND company_id=?').get(productId, actor.companyId) as {id: number | null} | undefined;
        if (!current?.id) return fail(open ? 404 : 409, open ? 'PRODUCT' : 'REVISION', open ? 'Choose a loan product of this branch.' : applicationErrors.REVISION[2]);
        let application: ReturnType<CreateApplication>;
        try { application = deps.createApplication(actor, {customerId: chosen.customerId, branchId: row.branchId, productId, revisionId: current.id, principal: open ? new Decimal(chosen.principal!).toFixed(2) : row.principal, termCount: open ? chosen.termCount! : row.termCount, purpose: row.purpose, applicationDate: chosen.applicationDate}); }
        catch (error) {
          const code = (error as Error).message;
          if (open && code === 'TERMS') return fail(409, 'TERMS', 'The amount or term is outside the limits of the chosen product.');
          if (open && code === 'REVISION') return fail(409, 'PRODUCT', 'The chosen product is not available for this branch.');
          throw error;
        }
        close(row, 'CONVERTED', application.id); event(id, row.sequence + 1, 'CONVERTED', {staff: actor.id});
        return {request: forStaff(byId(id)!, actor), application: {id: application.id, reference: application.reference}};
      })).immediate();
      res.status(201).json({...result, notice: 'Draft application created. No loan or financial transaction was created.'});
    } catch (error) { send(res, error, 'Unable to convert the loan request.'); }
  });

  r.post('/portal-requests/:id/decline', permission('portal_loan_requests.manage'), (req: StaffRequest, res) => {
    const id = Number(req.params.id), parsed = declineInput.safeParse(req.body);
    if (!Number.isSafeInteger(id) || id < 1 || !parsed.success || Object.keys(req.query).length) { res.status(400).json({error: 'Enter a reason of 3 to 300 characters.', code: 'INVALID'}); return; }
    try {
      const request = db.transaction(() => guarded(() => {
        const actor = deps.writeActor(req, ['portal_loan_requests.manage']);
        const row = actionable(actor, id, parsed.data.expectedSequence);
        close(row, 'DECLINED'); event(id, row.sequence + 1, 'DECLINED', {staff: actor.id}, parsed.data.reason);
        return forStaff(byId(id)!, actor);
      })).immediate();
      res.json({request});
    } catch (error) { send(res, error, 'Unable to decline the loan request.'); }
  });
}
