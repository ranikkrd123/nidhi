INSERT INTO permissions(code,description) VALUES ('kyc.documents.read','View private KYC documents'),('kyc.documents.upload','Submit private KYC documents'),('kyc.documents.review','Review submitted documents internally');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('kyc.documents.read','kyc.documents.upload','kyc.documents.review');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='BRANCH_OFFICER' AND p.code IN ('kyc.documents.read','kyc.documents.upload');
CREATE TABLE customer_kyc_documents (
 id INTEGER PRIMARY KEY,
 customer_id INTEGER NOT NULL REFERENCES customers(id),
 document_type TEXT NOT NULL CHECK(document_type IN ('PAN','PASSPORT','VOTER_ID','DRIVING_LICENCE','ADDRESS_PROOF','PHOTOGRAPH','OTHER')),
 storage_key TEXT NOT NULL UNIQUE,
 mime_type TEXT NOT NULL CHECK(mime_type IN ('image/jpeg','image/png','application/pdf')),
 reference_last4 TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','UNDER_REVIEW','VERIFIED','REJECTED','EXPIRED')),
 uploaded_by INTEGER NOT NULL REFERENCES users(id),
 uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 expiry_date TEXT,
 reviewed_by INTEGER REFERENCES users(id),
 reviewed_at TEXT,
 rejection_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX ix_kyc_customer ON customer_kyc_documents(customer_id,id DESC);
CREATE INDEX ix_kyc_status ON customer_kyc_documents(status,customer_id);
CREATE TABLE customer_kyc_reviews (
 id INTEGER PRIMARY KEY,
 document_id INTEGER NOT NULL REFERENCES customer_kyc_documents(id),
 reviewer_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('UNDER_REVIEW','VERIFIED','REJECTED')),
 reason TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_kyc_reviews_document ON customer_kyc_reviews(document_id,id DESC);
CREATE TABLE customer_document_access_audit (
 id INTEGER PRIMARY KEY,
 document_id INTEGER NOT NULL REFERENCES customer_kyc_documents(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('UPLOAD','DOWNLOAD','REVIEW')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
