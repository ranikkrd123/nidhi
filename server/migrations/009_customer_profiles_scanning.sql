CREATE TABLE customer_extended_profiles (
 customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
 profile_ciphertext TEXT NOT NULL,
 mobile_hash TEXT, email_hash TEXT, name_dob_hash TEXT,
 updated_by INTEGER NOT NULL REFERENCES users(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_customer_profile_mobile ON customer_extended_profiles(mobile_hash);
CREATE INDEX ix_customer_profile_email ON customer_extended_profiles(email_hash);
CREATE INDEX ix_customer_profile_name_dob ON customer_extended_profiles(name_dob_hash);
CREATE TABLE customer_bank_details (
 customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
 bank_ciphertext TEXT NOT NULL,
 account_last4 TEXT NOT NULL,
 updated_by INTEGER NOT NULL REFERENCES users(id),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE customer_archives (
 customer_id INTEGER PRIMARY KEY REFERENCES customers(id),
 reason TEXT NOT NULL,
 archived_by INTEGER NOT NULL REFERENCES users(id),
 archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE customer_lifecycle_history (
 id INTEGER PRIMARY KEY,
 customer_id INTEGER NOT NULL REFERENCES customers(id),
 action TEXT NOT NULL CHECK(action IN ('ARCHIVED','RESTORED')),
 reason TEXT NOT NULL,
 actor_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE customer_kyc_documents ADD COLUMN scan_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(scan_status IN ('PENDING','CLEAN','INFECTED','UNAVAILABLE','ERROR'));
ALTER TABLE customer_kyc_documents ADD COLUMN scan_at TEXT;
ALTER TABLE customer_kyc_documents ADD COLUMN scan_result TEXT NOT NULL DEFAULT '';
ALTER TABLE customer_kyc_documents ADD COLUMN document_subtype TEXT CHECK(document_subtype IS NULL OR document_subtype='AADHAAR');
INSERT INTO permissions(code,description) VALUES ('customers.bank.read','View masked bank details'),('customers.bank.write','Create or update bank details'),('customers.archive','Archive or restore customers');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('customers.bank.read','customers.bank.write','customers.archive');
