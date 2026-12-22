CREATE TABLE loan_products (
 id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), code TEXT NOT NULL COLLATE NOCASE,
 status TEXT NOT NULL CHECK(status IN ('DRAFT','ACTIVE','INACTIVE','ARCHIVED')) DEFAULT 'DRAFT',
 current_revision_id INTEGER, created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(company_id,code)
);
CREATE TABLE loan_product_revisions (
 id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES loan_products(id), revision_no INTEGER NOT NULL,
 configuration_json TEXT NOT NULL, proposed_status TEXT NOT NULL CHECK(proposed_status IN ('DRAFT','ACTIVE','INACTIVE','ARCHIVED')),
 state TEXT NOT NULL CHECK(state IN ('PENDING','APPROVED','SUPERSEDED')), created_by INTEGER NOT NULL REFERENCES users(id),
 reviewed_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_at TEXT,
 UNIQUE(product_id,revision_no)
);
CREATE UNIQUE INDEX ux_loan_pending ON loan_product_revisions(product_id) WHERE state='PENDING';
CREATE TABLE loan_product_branches (product_id INTEGER NOT NULL REFERENCES loan_products(id), branch_id INTEGER NOT NULL REFERENCES branches(id), PRIMARY KEY(product_id,branch_id));
CREATE TABLE loan_product_audit_history (id INTEGER PRIMARY KEY,product_id INTEGER NOT NULL REFERENCES loan_products(id),actor_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL,previous_json TEXT,new_json TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ix_loan_product_audit ON loan_product_audit_history(product_id,id DESC);
INSERT INTO permissions(code,description) VALUES ('loan_products.read','Read loan product configuration'),('loan_products.manage','Manage loan product configurations'),('loan_products.approve','Approve loan product changes'),('loan_products.read.all','Access product configurations across branches');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('loan_products.read','loan_products.manage','loan_products.approve','loan_products.read.all');
