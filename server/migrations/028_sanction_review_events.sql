-- Internal submission, return, rejection and cancellation only; no approval or customer acceptance.
CREATE TABLE sanction_review_events (
 id INTEGER PRIMARY KEY, draft_id INTEGER NOT NULL REFERENCES sanction_draft_revisions(id),
 sequence INTEGER NOT NULL CHECK(sequence>0), status TEXT NOT NULL CHECK(status IN ('SUBMITTED','RETURNED_FOR_REVISION','REJECTED','CANCELLED')),
 actor_id INTEGER NOT NULL REFERENCES users(id), approver_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(reason)<=500),audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(draft_id,sequence)
);
CREATE INDEX ix_sanction_review_events_draft ON sanction_review_events(draft_id,sequence DESC);
CREATE INDEX ix_sanction_review_events_approver ON sanction_review_events(approver_id,draft_id,sequence DESC);
CREATE TRIGGER sanction_review_events_no_update BEFORE UPDATE ON sanction_review_events BEGIN SELECT RAISE(ABORT,'Sanction review history is immutable'); END;
CREATE TRIGGER sanction_review_events_no_delete BEFORE DELETE ON sanction_review_events BEGIN SELECT RAISE(ABORT,'Sanction review history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('sanctions.review','Review internal sanction submissions');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.review';
