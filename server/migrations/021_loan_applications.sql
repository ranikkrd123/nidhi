CREATE TABLE loan_application_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id),last_value INTEGER NOT NULL DEFAULT 0);
CREATE TABLE loan_applications (
 id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), reference TEXT NOT NULL,
 customer_id INTEGER NOT NULL REFERENCES customers(id), branch_id INTEGER NOT NULL REFERENCES branches(id),
 product_id INTEGER NOT NULL REFERENCES loan_products(id), product_revision_id INTEGER NOT NULL REFERENCES loan_product_revisions(id),
 provenance_revision_id INTEGER NOT NULL REFERENCES loan_revision_provenance(revision_id), approval_audit_id INTEGER NOT NULL REFERENCES loan_product_audit_history(id),
 product_snapshot_json TEXT NOT NULL, approval_snapshot_json TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','DOCUMENTS_REQUIRED','DOCUMENTS_SUBMITTED','READY_FOR_REVIEW','REJECTED','CANCELLED')),
 principal TEXT NOT NULL, term_count INTEGER NOT NULL CHECK(term_count BETWEEN 1 AND 360), term_kind TEXT NOT NULL CHECK(term_kind IN ('MONTHS','INSTALLMENTS')),
 purpose TEXT NOT NULL, application_date TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id), assigned_employee_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(company_id,reference),
 CHECK(product_revision_id=provenance_revision_id)
);
CREATE INDEX ix_loan_apps_scope ON loan_applications(company_id,branch_id,status,id DESC);
CREATE INDEX ix_loan_apps_customer ON loan_applications(customer_id,id DESC);
CREATE TABLE loan_application_audit (id INTEGER PRIMARY KEY,application_id INTEGER NOT NULL REFERENCES loan_applications(id),actor_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE loan_application_status_history (id INTEGER PRIMARY KEY,application_id INTEGER NOT NULL REFERENCES loan_applications(id),previous_status TEXT,new_status TEXT NOT NULL,actor_id INTEGER NOT NULL REFERENCES users(id),remarks TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id));
CREATE TABLE loan_application_documents (application_id INTEGER NOT NULL REFERENCES loan_applications(id),document_id INTEGER NOT NULL REFERENCES customer_kyc_documents(id),linked_by INTEGER NOT NULL REFERENCES users(id),linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),PRIMARY KEY(application_id,document_id));
CREATE TRIGGER loan_app_snapshot_immutable BEFORE UPDATE OF company_id,reference,customer_id,branch_id,product_id,product_revision_id,provenance_revision_id,approval_audit_id,product_snapshot_json,approval_snapshot_json,principal,term_count,term_kind,purpose,application_date,created_by,created_at ON loan_applications BEGIN SELECT RAISE(ABORT,'Application binding and request are immutable'); END;
CREATE TRIGGER loan_app_no_delete BEFORE DELETE ON loan_applications BEGIN SELECT RAISE(ABORT,'Applications cannot be deleted'); END;
CREATE TRIGGER loan_app_audit_no_update BEFORE UPDATE ON loan_application_audit BEGIN SELECT RAISE(ABORT,'Application audit is immutable'); END;
CREATE TRIGGER loan_app_audit_no_delete BEFORE DELETE ON loan_application_audit BEGIN SELECT RAISE(ABORT,'Application audit is immutable'); END;
CREATE TRIGGER loan_app_history_no_update BEFORE UPDATE ON loan_application_status_history BEGIN SELECT RAISE(ABORT,'Application history is immutable'); END;
CREATE TRIGGER loan_app_history_no_delete BEFORE DELETE ON loan_application_status_history BEGIN SELECT RAISE(ABORT,'Application history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('loan_applications.read','Read loan applications'),('loan_applications.create','Create loan applications'),('loan_applications.manage','Manage loan applications'),('loan_applications.submit','Submit loan applications'),('loan_applications.review','Review loan applications'),('loan_applications.cancel','Cancel loan applications'),('loan_applications.read.all','Read applications across branches');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('loan_applications.read','loan_applications.create','loan_applications.manage','loan_applications.submit','loan_applications.review','loan_applications.cancel','loan_applications.read.all');
