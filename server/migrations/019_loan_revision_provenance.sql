-- No historical decisions are inferred or rewritten by this migration.
CREATE TABLE loan_revision_provenance (
 revision_id INTEGER PRIMARY KEY REFERENCES loan_product_revisions(id),
 decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
 method TEXT NOT NULL CHECK(method IN ('MANUAL','AUTOMATIC')),
 decided_by INTEGER NOT NULL REFERENCES users(id),
 decided_at TEXT NOT NULL,
 previous_approved_revision_id INTEGER REFERENCES loan_product_revisions(id),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_product_audit_history(id),
 CHECK(decision != 'REJECTED' OR method = 'MANUAL'),
 CHECK(previous_approved_revision_id IS NULL OR previous_approved_revision_id <> revision_id)
);
CREATE TRIGGER loan_revision_identity_immutable BEFORE UPDATE OF product_id,revision_no,configuration_json,created_by,created_at ON loan_product_revisions
BEGIN SELECT RAISE(ABORT,'Loan revision identity and configuration are immutable'); END;
CREATE TRIGGER loan_revision_no_delete BEFORE DELETE ON loan_product_revisions
BEGIN SELECT RAISE(ABORT,'Loan revisions cannot be deleted'); END;
CREATE TRIGGER loan_provenance_no_update BEFORE UPDATE ON loan_revision_provenance
BEGIN SELECT RAISE(ABORT,'Loan provenance cannot be modified'); END;
CREATE TRIGGER loan_provenance_no_delete BEFORE DELETE ON loan_revision_provenance
BEGIN SELECT RAISE(ABORT,'Loan provenance cannot be deleted'); END;
CREATE TRIGGER loan_audit_no_update BEFORE UPDATE ON loan_product_audit_history
BEGIN SELECT RAISE(ABORT,'Loan audit records cannot be modified'); END;
CREATE TRIGGER loan_audit_no_delete BEFORE DELETE ON loan_product_audit_history
BEGIN SELECT RAISE(ABORT,'Loan audit records cannot be deleted'); END;
