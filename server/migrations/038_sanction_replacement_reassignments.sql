-- Forward-only reassignment of an active replacement request to another application.
-- Migrations 035-037 are not modified: the original request row, its target, withdrawals and
-- legacy links stay immutable and keep their own guards. A reassigned target is represented by
-- append-only revisions; its approved replacement is recorded in a separate link table because
-- the 036 legacy link guard deliberately accepts only the request's original target.

CREATE TABLE sanction_replacement_reassignments (
 id INTEGER PRIMARY KEY,
 request_id INTEGER NOT NULL REFERENCES sanction_replacement_requests(id),
 revision INTEGER NOT NULL CHECK(revision>0),
 previous_application_id INTEGER NOT NULL REFERENCES loan_applications(id),
 -- Globally unique: an application can become a reassigned target only once, ever.
 new_application_id INTEGER NOT NULL UNIQUE REFERENCES loan_applications(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(request_id,revision),
 CHECK(previous_application_id<>new_application_id)
);
CREATE INDEX ix_sanction_reassignment_previous ON sanction_replacement_reassignments(previous_application_id);

CREATE TABLE sanction_reassignment_links (
 id INTEGER PRIMARY KEY,
 request_id INTEGER NOT NULL UNIQUE REFERENCES sanction_replacement_requests(id),
 reassignment_id INTEGER NOT NULL UNIQUE REFERENCES sanction_replacement_reassignments(id),
 original_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 replacement_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(original_sanction_id < replacement_sanction_id)
);

-- The active target of every request that has not been withdrawn: the newest reassignment
-- revision, or the original target when the request was never reassigned (revision 0).
CREATE VIEW sanction_replacement_active_targets AS
SELECT r.id AS request_id,r.original_sanction_id AS original_sanction_id,
 COALESCE(x.new_application_id,r.replacement_application_id) AS application_id,
 x.id AS reassignment_id,COALESCE(x.revision,0) AS revision
FROM sanction_replacement_requests r
LEFT JOIN sanction_replacement_reassignments x ON x.request_id=r.id
 AND x.revision=(SELECT max(m.revision) FROM sanction_replacement_reassignments m WHERE m.request_id=r.id)
WHERE NOT EXISTS(SELECT 1 FROM sanction_replacement_withdrawals w WHERE w.request_id=r.id);

CREATE TRIGGER sanction_reassignment_no_update BEFORE UPDATE ON sanction_replacement_reassignments BEGIN SELECT RAISE(ABORT,'Replacement reassignment history is immutable'); END;
CREATE TRIGGER sanction_reassignment_no_delete BEFORE DELETE ON sanction_replacement_reassignments BEGIN SELECT RAISE(ABORT,'Replacement reassignment history is immutable'); END;
CREATE TRIGGER sanction_reassignment_links_no_update BEFORE UPDATE ON sanction_reassignment_links BEGIN SELECT RAISE(ABORT,'Reassigned replacement link is immutable'); END;
CREATE TRIGGER sanction_reassignment_links_no_delete BEFORE DELETE ON sanction_reassignment_links BEGIN SELECT RAISE(ABORT,'Reassigned replacement link is immutable'); END;

CREATE TRIGGER sanction_reassignment_validate BEFORE INSERT ON sanction_replacement_reassignments BEGIN
 -- The request must be open: not withdrawn and not completed through either link family.
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sanction_replacement_requests r WHERE r.id=NEW.request_id)
  OR EXISTS(SELECT 1 FROM sanction_replacement_withdrawals w WHERE w.request_id=NEW.request_id)
  OR EXISTS(SELECT 1 FROM sanction_replacement_links l WHERE l.request_id=NEW.request_id)
  OR EXISTS(SELECT 1 FROM sanction_reassignment_links l WHERE l.request_id=NEW.request_id)
  THEN RAISE(ABORT,'Replacement request is not open for reassignment') END;
 -- Revisions are gapless and each one continues from the current active target.
 SELECT CASE WHEN NEW.revision<>(SELECT COALESCE(max(m.revision),0)+1 FROM sanction_replacement_reassignments m WHERE m.request_id=NEW.request_id)
  OR NEW.previous_application_id IS NOT (SELECT v.application_id FROM sanction_replacement_active_targets v WHERE v.request_id=NEW.request_id)
  THEN RAISE(ABORT,'Stale replacement reassignment revision') END;
 -- The current target must not already hold an approved sanction.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM approved_sanctions t WHERE t.application_id=NEW.previous_application_id)
  THEN RAISE(ABORT,'Replacement target is already approved') END;
 -- No application may ever be a replacement target twice (this also makes cycles impossible).
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_replacement_requests q WHERE q.replacement_application_id=NEW.new_application_id)
  THEN RAISE(ABORT,'Application was already a replacement target') END;
 -- Same institution, branch and customer as the cancelled original sanction; open and unsanctioned.
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM sanction_replacement_requests r JOIN approved_sanctions s ON s.id=r.original_sanction_id
  JOIN approved_sanction_cancellations c ON c.approved_sanction_id=s.id
  JOIN loan_applications a ON a.id=NEW.new_application_id
  WHERE r.id=NEW.request_id AND a.id<>s.application_id AND a.company_id=s.company_id
  AND a.branch_id=s.branch_id AND a.customer_id=s.customer_id AND a.status NOT IN ('CANCELLED','REJECTED')
  AND NOT EXISTS(SELECT 1 FROM approved_sanctions t WHERE t.application_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM sanction_draft_revisions d WHERE d.application_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM sanction_approval_workflows w WHERE w.application_id=a.id)
 ) THEN RAISE(ABORT,'Invalid replacement reassignment target') END;
 -- The actor is active in the same institution and branch, and the audit row is theirs for the new target.
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM sanction_replacement_requests r JOIN approved_sanctions s ON s.id=r.original_sanction_id
  JOIN users u ON u.id=NEW.actor_id AND u.company_id=s.company_id AND u.branch_id=s.branch_id AND u.status='ACTIVE'
  JOIN loan_application_audit la ON la.id=NEW.audit_id AND la.application_id=NEW.new_application_id AND la.actor_id=NEW.actor_id
  WHERE r.id=NEW.request_id
 ) THEN RAISE(ABORT,'Invalid replacement reassignment actor or audit') END;
END;

-- A reassigned target can never be used as the original target of another request.
CREATE TRIGGER sanction_replacement_request_not_reassigned_target BEFORE INSERT ON sanction_replacement_requests BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_replacement_reassignments x WHERE x.new_application_id=NEW.replacement_application_id)
  THEN RAISE(ABORT,'Application was already a replacement target') END;
END;

-- Once a request has been reassigned, the legacy link family is closed for it.
CREATE TRIGGER sanction_replacement_link_not_reassigned BEFORE INSERT ON sanction_replacement_links BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_replacement_reassignments x WHERE x.request_id=NEW.request_id)
  OR EXISTS(SELECT 1 FROM sanction_reassignment_links l WHERE l.request_id=NEW.request_id OR l.original_sanction_id=NEW.original_sanction_id OR l.replacement_sanction_id=NEW.replacement_sanction_id)
  THEN RAISE(ABORT,'Replacement request was reassigned') END;
END;

CREATE TRIGGER sanction_reassignment_link_validate BEFORE INSERT ON sanction_reassignment_links BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM sanction_replacement_active_targets v
  JOIN sanction_replacement_requests r ON r.id=v.request_id
  JOIN approved_sanctions old ON old.id=r.original_sanction_id
  JOIN approved_sanction_cancellations c ON c.approved_sanction_id=old.id
  JOIN approved_sanctions replacement ON replacement.id=NEW.replacement_sanction_id
  WHERE v.request_id=NEW.request_id AND v.reassignment_id=NEW.reassignment_id
  AND r.original_sanction_id=NEW.original_sanction_id
  AND replacement.application_id=v.application_id
  AND replacement.company_id=old.company_id AND replacement.branch_id=old.branch_id AND replacement.customer_id=old.customer_id
 ) THEN RAISE(ABORT,'Invalid reassigned replacement link') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_replacement_links l WHERE l.request_id=NEW.request_id OR l.original_sanction_id=NEW.original_sanction_id OR l.replacement_sanction_id=NEW.replacement_sanction_id)
  THEN RAISE(ABORT,'Replacement already linked') END;
END;

-- Withdrawal additionally requires that the active (reassigned) target has no sanction work yet.
-- The 037 guard on the original target continues to apply unchanged.
CREATE TRIGGER sanction_replacement_withdrawal_active_target BEFORE INSERT ON sanction_replacement_withdrawals BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_reassignment_links l WHERE l.request_id=NEW.request_id)
  OR EXISTS(SELECT 1 FROM sanction_replacement_active_targets v WHERE v.request_id=NEW.request_id AND (
   EXISTS(SELECT 1 FROM sanction_draft_revisions d WHERE d.application_id=v.application_id)
   OR EXISTS(SELECT 1 FROM sanction_approval_workflows w WHERE w.application_id=v.application_id)
   OR EXISTS(SELECT 1 FROM approved_sanctions s WHERE s.application_id=v.application_id)))
  THEN RAISE(ABORT,'Replacement request cannot be withdrawn') END;
END;

-- Draft, workflow and approved-sanction rows must be bound to the exact active reassignment
-- revision of their application. Rows unrelated to a reassignment are unaffected (both sides NULL).
CREATE TRIGGER sanction_draft_reassignment_binding BEFORE INSERT ON sanction_draft_revisions BEGIN
 SELECT CASE WHEN
  (CASE WHEN json_valid(NEW.snapshot_json) THEN json_extract(NEW.snapshot_json,'$.replaces.reassignmentId') END)
   IS NOT (SELECT v.reassignment_id FROM sanction_replacement_active_targets v WHERE v.application_id=NEW.application_id)
  OR (CASE WHEN json_valid(NEW.snapshot_json) THEN json_extract(NEW.snapshot_json,'$.replaces.revision') END)
   IS NOT (SELECT NULLIF(v.revision,0) FROM sanction_replacement_active_targets v WHERE v.application_id=NEW.application_id)
  THEN RAISE(ABORT,'Draft is not bound to the active replacement reassignment') END;
 SELECT CASE WHEN json_valid(NEW.snapshot_json) AND json_extract(NEW.snapshot_json,'$.replaces.requestId') IS NOT NULL
  AND EXISTS(SELECT 1 FROM sanction_replacement_reassignments x WHERE x.request_id=json_extract(NEW.snapshot_json,'$.replaces.requestId'))
  AND NOT EXISTS(SELECT 1 FROM sanction_replacement_active_targets v WHERE v.request_id=json_extract(NEW.snapshot_json,'$.replaces.requestId') AND v.application_id=NEW.application_id)
  THEN RAISE(ABORT,'Draft is not bound to the active replacement reassignment') END;
END;
CREATE TRIGGER sanction_workflow_reassignment_binding BEFORE INSERT ON sanction_approval_workflows BEGIN
 SELECT CASE WHEN
  (SELECT CASE WHEN json_valid(d.snapshot_json) THEN json_extract(d.snapshot_json,'$.replaces.reassignmentId') END FROM sanction_draft_revisions d WHERE d.id=NEW.draft_id)
   IS NOT (SELECT v.reassignment_id FROM sanction_replacement_active_targets v WHERE v.application_id=NEW.application_id)
  THEN RAISE(ABORT,'Workflow draft is not bound to the active replacement reassignment') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM sanction_draft_revisions d WHERE d.id=NEW.draft_id AND json_valid(d.snapshot_json)
  AND json_extract(d.snapshot_json,'$.replaces.requestId') IS NOT NULL
  AND EXISTS(SELECT 1 FROM sanction_replacement_reassignments x WHERE x.request_id=json_extract(d.snapshot_json,'$.replaces.requestId'))
  AND NOT EXISTS(SELECT 1 FROM sanction_replacement_active_targets v WHERE v.request_id=json_extract(d.snapshot_json,'$.replaces.requestId') AND v.application_id=NEW.application_id)
 ) THEN RAISE(ABORT,'Workflow draft is not bound to the active replacement reassignment') END;
END;
CREATE TRIGGER approved_sanction_reassignment_binding BEFORE INSERT ON approved_sanctions BEGIN
 SELECT CASE WHEN
  (SELECT CASE WHEN json_valid(d.snapshot_json) THEN json_extract(d.snapshot_json,'$.replaces.reassignmentId') END FROM sanction_draft_revisions d WHERE d.id=NEW.draft_id)
   IS NOT (SELECT v.reassignment_id FROM sanction_replacement_active_targets v WHERE v.application_id=NEW.application_id)
  THEN RAISE(ABORT,'Approved sanction draft is not bound to the active replacement reassignment') END;
 SELECT CASE WHEN EXISTS(
  SELECT 1 FROM sanction_draft_revisions d WHERE d.id=NEW.draft_id AND json_valid(d.snapshot_json)
  AND json_extract(d.snapshot_json,'$.replaces.requestId') IS NOT NULL
  AND EXISTS(SELECT 1 FROM sanction_replacement_reassignments x WHERE x.request_id=json_extract(d.snapshot_json,'$.replaces.requestId'))
  AND NOT EXISTS(SELECT 1 FROM sanction_replacement_active_targets v WHERE v.request_id=json_extract(d.snapshot_json,'$.replaces.requestId') AND v.application_id=NEW.application_id)
 ) THEN RAISE(ABORT,'Approved sanction draft is not bound to the active replacement reassignment') END;
END;
