-- Restricted internal draft snapshots only; no approval, customer offer or settlement.
CREATE TABLE sanction_draft_revisions (
 id INTEGER PRIMARY KEY,
 application_id INTEGER NOT NULL REFERENCES loan_applications(id),revision INTEGER NOT NULL,
 assessment_id INTEGER NOT NULL REFERENCES credit_assessment_revisions(id),review_id INTEGER NOT NULL REFERENCES credit_review_revisions(id),
 product_revision_id INTEGER NOT NULL REFERENCES loan_product_revisions(id),snapshot_json TEXT NOT NULL,
 maker_id INTEGER NOT NULL REFERENCES users(id),audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(application_id,revision)
);
CREATE INDEX ix_sanction_drafts_application ON sanction_draft_revisions(application_id,revision DESC);
CREATE TRIGGER sanction_draft_no_update BEFORE UPDATE ON sanction_draft_revisions BEGIN SELECT RAISE(ABORT,'Sanction draft history is immutable'); END;
CREATE TRIGGER sanction_draft_no_delete BEFORE DELETE ON sanction_draft_revisions BEGIN SELECT RAISE(ABORT,'Sanction draft history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('sanctions.read','Read internal sanction drafts'),('sanctions.propose','Create internal sanction drafts');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('sanctions.read','sanctions.propose');
