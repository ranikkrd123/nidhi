// Sanction replacement reassignment: moves an open replacement request to another eligible
// application by appending an immutable revision. Nothing in the original request, its previous
// targets, approved sanctions or cancellations is ever updated. Development-only like the rest of
// the loan-application router; no production-readiness claim.
import {type Router, type RequestHandler, type Response} from 'express';
import {z} from 'zod';
import {db} from './database.js';
import type {AppRow} from './loan-applications.js';
import type {StaffIdentity} from './staff-repository.js';
import type {StaffRequest} from './staff.js';

type Deps = {
  get: (a: StaffIdentity, id: number) => AppRow | undefined;
  writable: (a: StaffIdentity, r: AppRow) => boolean;
  writeActor: (req: StaffRequest, p: string[]) => StaffIdentity;
  audit: (id: number, actor: number, action: string) => number;
};

/** The open replacement request whose ACTIVE target is the given application, if any. */
export type ActiveReplacement = {
  id: number;
  originalSanctionId: number;
  originalReference: string;
  applicationId: number;
  reassignmentId: number | null;
  revision: number;
};

export function activeReplacementFor(applicationId: number): ActiveReplacement | undefined {
  return db.prepare(`SELECT v.request_id AS id,v.original_sanction_id AS originalSanctionId,s.reference AS originalReference,
    v.application_id AS applicationId,v.reassignment_id AS reassignmentId,v.revision
    FROM sanction_replacement_active_targets v JOIN approved_sanctions s ON s.id=v.original_sanction_id
    JOIN approved_sanction_cancellations c ON c.approved_sanction_id=s.id WHERE v.application_id=?`).get(applicationId) as ActiveReplacement | undefined;
}

/**
 * The exact `replaces` value a draft snapshot must carry for this application.
 * Never-reassigned targets keep the original three-key shape so drafts created before this
 * feature remain valid; reassigned targets additionally pin the reassignment row and revision.
 */
export function draftReplacementBinding(active: ActiveReplacement | undefined) {
  if (!active) return null;
  const legacy = {requestId: active.id, sanctionId: active.originalSanctionId, reference: active.originalReference};
  return active.reassignmentId === null ? legacy : {...legacy, reassignmentId: active.reassignmentId, revision: active.revision};
}

/** True when the draft snapshot is bound to exactly the active request and reassignment revision. */
export function draftMatchesActiveReplacement(snapshotReplaces: unknown, active: ActiveReplacement | undefined) {
  return JSON.stringify(snapshotReplaces ?? null) === JSON.stringify(draftReplacementBinding(active));
}

export function replacementAlreadyLinked(requestId: number, originalSanctionId: number) {
  return !!db.prepare('SELECT 1 FROM sanction_replacement_links WHERE request_id=? OR original_sanction_id=?').get(requestId, originalSanctionId)
    || !!db.prepare('SELECT 1 FROM sanction_reassignment_links WHERE request_id=? OR original_sanction_id=?').get(requestId, originalSanctionId);
}

/** True when the application has ever been a replacement target (original or reassigned). */
export function everReplacementTarget(applicationId: number) {
  return !!db.prepare('SELECT 1 FROM sanction_replacement_requests WHERE replacement_application_id=?').get(applicationId)
    || !!db.prepare('SELECT 1 FROM sanction_replacement_reassignments WHERE new_application_id=?').get(applicationId);
}

export function hasSanctionWork(applicationId: number) {
  return !!db.prepare('SELECT 1 FROM sanction_draft_revisions WHERE application_id=?').get(applicationId)
    || !!db.prepare('SELECT 1 FROM sanction_approval_workflows WHERE application_id=?').get(applicationId)
    || !!db.prepare('SELECT 1 FROM approved_sanctions WHERE application_id=?').get(applicationId);
}

type RequestRow = {id: number; originalSanctionId: number; originalReference: string; originalTargetId: number; actorId: number; reason: string; createdAt: string};
type RevisionRow = {id: number; revision: number; previousApplicationId: number; newApplicationId: number; actorId: number; reason: string; auditId: number; createdAt: string};

function requestFor(requestId: number, originalApp: AppRow) {
  return db.prepare(`SELECT r.id,r.original_sanction_id AS originalSanctionId,s.reference AS originalReference,r.replacement_application_id AS originalTargetId,
    r.actor_id AS actorId,r.reason,r.created_at AS createdAt FROM sanction_replacement_requests r
    JOIN approved_sanctions s ON s.id=r.original_sanction_id JOIN approved_sanction_cancellations c ON c.approved_sanction_id=s.id
    WHERE r.id=? AND s.application_id=? AND s.company_id=? AND s.branch_id=? AND s.customer_id=?`)
    .get(requestId, originalApp.id, originalApp.companyId, originalApp.branchId, originalApp.customerId) as RequestRow | undefined;
}
function revisionsOf(requestId: number) {
  return db.prepare(`SELECT id,revision,previous_application_id AS previousApplicationId,new_application_id AS newApplicationId,actor_id AS actorId,
    reason,audit_id AS auditId,created_at AS createdAt FROM sanction_replacement_reassignments WHERE request_id=? ORDER BY revision`).all(requestId) as RevisionRow[];
}
const referenceOf = (applicationId: number) => (db.prepare('SELECT reference FROM loan_applications WHERE id=?').get(applicationId) as {reference: string} | undefined)?.reference ?? null;

/**
 * Full assignment history of one request, oldest first. Revision 0 is the original target recorded
 * by the request itself; every later revision is one immutable reassignment row.
 */
export function replacementAssignmentHistory(requestId: number, actor: StaffIdentity) {
  const request = db.prepare(`SELECT r.id,r.replacement_application_id AS originalTargetId,r.actor_id AS actorId,r.reason,r.created_at AS createdAt
    FROM sanction_replacement_requests r WHERE r.id=?`).get(requestId) as {id: number; originalTargetId: number; actorId: number; reason: string; createdAt: string} | undefined;
  if (!request) return {currentRevision: 0, activeApplicationId: null, activeApplicationReference: null, state: 'UNKNOWN', assignments: []};
  const revisions = revisionsOf(requestId);
  const withdrawn = !!db.prepare('SELECT 1 FROM sanction_replacement_withdrawals WHERE request_id=?').get(requestId);
  const linked = !!db.prepare('SELECT 1 FROM sanction_replacement_links WHERE request_id=?').get(requestId)
    || !!db.prepare('SELECT 1 FROM sanction_reassignment_links WHERE request_id=?').get(requestId);
  const state = withdrawn ? 'WITHDRAWN' : linked ? 'COMPLETED' : 'ACTIVE';
  const showNames = actor.permissions.includes('staff.read');
  const nameOf = (userId: number) => showNames
    ? (db.prepare('SELECT s.full_name AS n FROM staff_profiles s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND u.company_id=?').get(userId, actor.companyId) as {n: string} | undefined)?.n ?? null
    : null;
  const last = revisions.length;
  const entry = (revision: number, previousApplicationId: number | null, applicationId: number, actorId: number, reason: string, createdAt: string, reassignmentId: number | null) => ({
    revision, reassignmentId,
    previousApplicationId, previousApplicationReference: previousApplicationId === null ? null : referenceOf(previousApplicationId),
    applicationId, applicationReference: referenceOf(applicationId),
    actorId, actorName: nameOf(actorId), reason, createdAt,
    status: revision === last ? state : 'SUPERSEDED',
  });
  const assignments = [
    entry(0, null, request.originalTargetId, request.actorId, request.reason, request.createdAt, null),
    ...revisions.map(x => entry(x.revision, x.previousApplicationId, x.newApplicationId, x.actorId, x.reason, x.createdAt, x.id)),
  ];
  const active = assignments[assignments.length - 1];
  return {currentRevision: last, activeApplicationId: active.applicationId, activeApplicationReference: active.applicationReference, state, assignments};
}

const positiveId = (s: string | string[]) => typeof s === 'string' && /^[1-9]\d{0,14}$/.test(s) ? Number(s) : 0;
const reassign = z.object({
  requestId: z.number().int().positive().safe(),
  expectedRevision: z.number().int().min(0).safe(),
  newApplicationId: z.number().int().positive().safe(),
  reason: z.string().trim().min(3).max(500),
}).strict();

export function mountSanctionReassignments(r: Router, permission: (s: string) => RequestHandler, d: Deps) {
  const common = ['sanctions.read', 'credit.read', 'kyc.documents.read', 'loan_products.read'];
  const access = common.map(permission);
  const manage = ['sanctions.replace', 'sanctions.propose'];
  const scoped = (actor: StaffIdentity, applicationId: number) => {
    const app = d.get(actor, applicationId);
    return app && actor.branchId === app.branchId && d.writable(actor, app) ? app : undefined;
  };
  const messages: Record<string, [number, string]> = {
    AUTH: [401, 'Staff sign-in required.'],
    FORBIDDEN: [403, 'Permission denied.'],
    NOT_FOUND: [404, 'Application or replacement request unavailable.'],
    STALE: [409, 'Replacement request, target or revision changed; refresh and retry.'],
    CLOSED: [409, 'This replacement request is withdrawn or already completed and cannot be reassigned.'],
    INELIGIBLE: [409, 'Target must be another open application of the same customer and branch with no sanction draft, workflow or approval.'],
    DUPLICATE: [409, 'That application has already been a replacement target and cannot be assigned again.'],
  };
  const failure = (res: Response, e: unknown) => {
    const code = (e as Error).message;
    const [status, error] = messages[code] ?? [500, 'Unable to process reassignment.'];
    res.status(status).json(status === 500 ? {error} : {error, code});
  };
  /** Eligibility shared by the candidate list and the write path. Returns an error code or null. */
  const ineligible = (originalApp: AppRow, currentTargetId: number, target: AppRow) => {
    if (target.id === originalApp.id || target.id === currentTargetId) return 'INELIGIBLE';
    if (target.companyId !== originalApp.companyId || target.branchId !== originalApp.branchId || target.customerId !== originalApp.customerId) return 'INELIGIBLE';
    if (['CANCELLED', 'REJECTED'].includes(target.status)) return 'INELIGIBLE';
    if (everReplacementTarget(target.id)) return 'DUPLICATE';
    if (hasSanctionWork(target.id)) return 'INELIGIBLE';
    return null;
  };

  r.get('/:id/approved-sanction/replacement/:requestId/reassignments', ...access, (req: StaffRequest, res) => {
    if (Object.keys(req.query).length) { res.status(400).json({error: 'Unexpected query parameters.'}); return; }
    const app = scoped(req.staff!, positiveId(req.params.id));
    const request = app && requestFor(positiveId(req.params.requestId), app);
    if (!app || !request) { res.status(404).json({error: 'Application or replacement request unavailable.'}); return; }
    res.set('Cache-Control', 'no-store').json({
      request: {id: request.id, originalSanctionId: request.originalSanctionId, originalReference: request.originalReference},
      ...replacementAssignmentHistory(request.id, req.staff!),
      notice: 'Assignment history is append-only. Earlier targets are never changed or removed.',
    });
  });

  r.get('/:id/approved-sanction/replacement/:requestId/reassignment-candidates', ...access, ...manage.map(permission), (req: StaffRequest, res) => {
    if (Object.keys(req.query).length) { res.status(400).json({error: 'Unexpected query parameters.'}); return; }
    const actor = req.staff!;
    const app = scoped(actor, positiveId(req.params.id));
    const request = app && requestFor(positiveId(req.params.requestId), app);
    if (!app || !request) { res.status(404).json({error: 'Application or replacement request unavailable.'}); return; }
    const history = replacementAssignmentHistory(request.id, actor);
    if (history.state !== 'ACTIVE' || history.activeApplicationId === null) { res.set('Cache-Control', 'no-store').json({currentRevision: history.currentRevision, candidates: [], truncated: false, notice: messages.CLOSED[1]}); return; }
    const rows = db.prepare(`SELECT id FROM loan_applications WHERE company_id=? AND branch_id=? AND customer_id=? AND status NOT IN ('CANCELLED','REJECTED') ORDER BY id DESC LIMIT 201`)
      .all(app.companyId, app.branchId, app.customerId) as {id: number}[];
    const candidates = rows.slice(0, 200).flatMap(({id}) => {
      const target = scoped(actor, id);
      if (!target || ineligible(app, history.activeApplicationId!, target)) return [];
      return [{id: target.id, reference: target.reference, status: target.status, principal: target.principal, termCount: target.termCount, termKind: target.termKind, applicationDate: target.applicationDate}];
    });
    res.set('Cache-Control', 'no-store').json({currentRevision: history.currentRevision, candidates, truncated: rows.length > 200, notice: 'Eligibility is rechecked when the reassignment is saved.'});
  });

  r.post('/:id/approved-sanction/replacement/reassign', ...access, ...manage.map(permission), (req: StaffRequest, res) => {
    const p = reassign.safeParse(req.body);
    if (!p.success || Object.keys(req.query).length) { res.status(400).json({error: 'Choose a target application and give a reason of at least 3 characters.'}); return; }
    const input = p.data;
    try {
      const result = db.transaction(() => {
        // Session, status, institution and permissions are re-read while holding the write lock.
        const actor = d.writeActor(req, [...common, ...manage]);
        const originalApp = scoped(actor, positiveId(req.params.id));
        if (!originalApp) throw Error('NOT_FOUND');
        const request = requestFor(input.requestId, originalApp);
        if (!request) throw Error('NOT_FOUND');
        const revisions = revisionsOf(request.id);
        const latest = revisions[revisions.length - 1];
        // Idempotent retry: the same actor repeating the exact request that produced the latest
        // revision gets that revision back instead of an error or a second row.
        if (latest && input.expectedRevision === latest.revision - 1 && latest.newApplicationId === input.newApplicationId && latest.actorId === actor.id && latest.reason === input.reason) {
          return {reassignmentId: latest.id, revision: latest.revision, previousApplicationId: latest.previousApplicationId, newApplicationId: latest.newApplicationId,
            previousApplicationReference: referenceOf(latest.previousApplicationId), newApplicationReference: referenceOf(latest.newApplicationId), replayed: true};
        }
        if (db.prepare('SELECT 1 FROM sanction_replacement_withdrawals WHERE request_id=?').get(request.id)) throw Error('CLOSED');
        if (replacementAlreadyLinked(request.id, request.originalSanctionId)) throw Error('CLOSED');
        const currentRevision = latest?.revision ?? 0;
        if (input.expectedRevision !== currentRevision) throw Error('STALE');
        const currentTargetId = latest?.newApplicationId ?? request.originalTargetId;
        // The actor must be able to act on the target being released as well as the new one.
        if (!scoped(actor, currentTargetId)) throw Error('NOT_FOUND');
        if (db.prepare('SELECT 1 FROM approved_sanctions WHERE application_id=?').get(currentTargetId)) throw Error('CLOSED');
        const target = scoped(actor, input.newApplicationId);
        if (!target) throw Error('NOT_FOUND');
        const problem = ineligible(originalApp, currentTargetId, target);
        if (problem) throw Error(problem);
        const auditId = d.audit(target.id, actor.id, 'SANCTION_REPLACEMENT_REASSIGNED_TO');
        d.audit(currentTargetId, actor.id, 'SANCTION_REPLACEMENT_REASSIGNED_AWAY');
        const reassignmentId = Number(db.prepare('INSERT INTO sanction_replacement_reassignments(request_id,revision,previous_application_id,new_application_id,actor_id,reason,audit_id) VALUES(?,?,?,?,?,?,?)')
          .run(request.id, currentRevision + 1, currentTargetId, target.id, actor.id, input.reason, auditId).lastInsertRowid);
        return {reassignmentId, revision: currentRevision + 1, previousApplicationId: currentTargetId, newApplicationId: target.id,
          previousApplicationReference: referenceOf(currentTargetId), newApplicationReference: target.reference, replayed: false};
      }).immediate();
      res.status(result.replayed ? 200 : 201).json({reassignment: result, notice: 'Replacement target reassigned. Drafts and workflows on the previous target can no longer be approved; a new draft and complete approval are required on the new target.'});
    } catch (e) { failure(res, e); }
  });
}
