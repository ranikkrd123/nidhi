-- Loan requests submitted by signed-in portal users. A portal account is not a verified customer,
-- so a request is only an expression of interest: staff of the chosen branch either convert it into
-- a real loan application for a customer record they have checked, or decline it. Forward-only.
CREATE TABLE portal_loan_request_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id), last_value INTEGER NOT NULL DEFAULT 0);

CREATE TABLE portal_loan_requests (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  reference TEXT NOT NULL,
  portal_user_id INTEGER NOT NULL REFERENCES portal_users(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  product_id INTEGER NOT NULL REFERENCES loan_products(id),
  product_revision_id INTEGER NOT NULL REFERENCES loan_product_revisions(id),
  product_name TEXT NOT NULL,
  principal TEXT NOT NULL CHECK(principal GLOB '[0-9]*' AND principal NOT GLOB '*[^0-9.]*' AND CAST(principal AS REAL)>0),
  term_count INTEGER NOT NULL CHECK(term_count BETWEEN 1 AND 360),
  purpose TEXT NOT NULL CHECK(length(trim(purpose)) BETWEEN 3 AND 500),
  contact_phone TEXT NOT NULL DEFAULT '' CHECK(length(contact_phone)<=20),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 64),
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','WITHDRAWN','DECLINED','CONVERTED')),
  sequence INTEGER NOT NULL DEFAULT 1 CHECK(sequence>0),
  application_id INTEGER UNIQUE REFERENCES loan_applications(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,reference),
  UNIQUE(portal_user_id,idempotency_key),
  CHECK((status='CONVERTED')=(application_id IS NOT NULL))
);
CREATE INDEX ix_portal_loan_requests_branch ON portal_loan_requests(company_id,branch_id,status,id DESC);
CREATE INDEX ix_portal_loan_requests_user ON portal_loan_requests(portal_user_id,id DESC);

-- Append-only history. Exactly one of the two actors is set.
CREATE TABLE portal_loan_request_events (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES portal_loan_requests(id),
  sequence INTEGER NOT NULL CHECK(sequence>0),
  action TEXT NOT NULL CHECK(action IN ('SUBMITTED','WITHDRAWN','DECLINED','CONVERTED')),
  portal_actor_id INTEGER REFERENCES portal_users(id),
  staff_actor_id INTEGER REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=300),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(request_id,sequence),
  CHECK((portal_actor_id IS NULL)<>(staff_actor_id IS NULL)),
  CHECK((action IN ('SUBMITTED','WITHDRAWN'))=(portal_actor_id IS NOT NULL)),
  CHECK(action<>'DECLINED' OR length(trim(reason))>=3)
);
CREATE TRIGGER portal_loan_request_events_no_update BEFORE UPDATE ON portal_loan_request_events BEGIN SELECT RAISE(ABORT,'portal loan request history is immutable'); END;
CREATE TRIGGER portal_loan_request_events_no_delete BEFORE DELETE ON portal_loan_request_events BEGIN SELECT RAISE(ABORT,'portal loan request history is immutable'); END;
CREATE TRIGGER portal_loan_request_events_validate BEFORE INSERT ON portal_loan_request_events
BEGIN
  SELECT RAISE(ABORT,'portal loan request event does not match the request')
  WHERE NOT EXISTS(SELECT 1 FROM portal_loan_requests r WHERE r.id=NEW.request_id AND r.sequence=NEW.sequence AND r.status=NEW.action);
  SELECT RAISE(ABORT,'portal loan request event actor is not the applicant')
  WHERE NEW.portal_actor_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portal_loan_requests r WHERE r.id=NEW.request_id AND r.portal_user_id=NEW.portal_actor_id);
  SELECT RAISE(ABORT,'portal loan request event actor is outside the branch')
  WHERE NEW.staff_actor_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portal_loan_requests r JOIN users u ON u.id=NEW.staff_actor_id WHERE r.id=NEW.request_id AND u.company_id=r.company_id AND u.branch_id=r.branch_id AND u.status='ACTIVE');
END;

CREATE TRIGGER portal_loan_requests_no_delete BEFORE DELETE ON portal_loan_requests BEGIN SELECT RAISE(ABORT,'portal loan requests cannot be deleted'); END;
CREATE TRIGGER portal_loan_requests_insert_validate BEFORE INSERT ON portal_loan_requests
BEGIN
  SELECT RAISE(ABORT,'portal loan request must start as submitted') WHERE NEW.status<>'SUBMITTED' OR NEW.sequence<>1 OR NEW.application_id IS NOT NULL;
  SELECT RAISE(ABORT,'portal loan request branch or product is outside the institution')
  WHERE NOT EXISTS(SELECT 1 FROM branches b JOIN loan_products p ON p.company_id=b.company_id JOIN loan_product_revisions v ON v.product_id=p.id
                   WHERE b.id=NEW.branch_id AND b.company_id=NEW.company_id AND b.status='ACTIVE' AND p.id=NEW.product_id AND v.id=NEW.product_revision_id);
END;
-- What the applicant asked for never changes; only the outcome is recorded, once, one step at a time.
CREATE TRIGGER portal_loan_requests_update_validate BEFORE UPDATE ON portal_loan_requests
BEGIN
  SELECT RAISE(ABORT,'portal loan request details are immutable')
  WHERE NEW.id IS NOT OLD.id OR NEW.company_id IS NOT OLD.company_id OR NEW.reference IS NOT OLD.reference OR NEW.portal_user_id IS NOT OLD.portal_user_id
     OR NEW.branch_id IS NOT OLD.branch_id OR NEW.product_id IS NOT OLD.product_id OR NEW.product_revision_id IS NOT OLD.product_revision_id OR NEW.product_name IS NOT OLD.product_name
     OR NEW.principal IS NOT OLD.principal OR NEW.term_count IS NOT OLD.term_count OR NEW.purpose IS NOT OLD.purpose OR NEW.contact_phone IS NOT OLD.contact_phone
     OR NEW.idempotency_key IS NOT OLD.idempotency_key OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT,'portal loan request is already closed') WHERE OLD.status<>'SUBMITTED';
  SELECT RAISE(ABORT,'portal loan request outcome is invalid') WHERE NEW.status='SUBMITTED' OR NEW.sequence<>OLD.sequence+1;
  SELECT RAISE(ABORT,'portal loan request application is outside the branch')
  WHERE NEW.application_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM loan_applications a WHERE a.id=NEW.application_id AND a.company_id=NEW.company_id AND a.branch_id=NEW.branch_id AND a.product_id=NEW.product_id);
END;

INSERT INTO permissions(code,description) VALUES
 ('portal_loan_requests.read','View loan requests submitted from the customer portal'),
 ('portal_loan_requests.manage','Convert or decline customer portal loan requests');
-- Every role that can already create loan applications can work the portal request queue.
INSERT INTO role_permissions(role_id,permission_id)
SELECT DISTINCT rp.role_id,n.id FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id AND p.code='loan_applications.create'
CROSS JOIN permissions n WHERE n.code IN ('portal_loan_requests.read','portal_loan_requests.manage');
INSERT OR IGNORE INTO role_permissions(role_id,permission_id) SELECT r.id,n.id FROM roles r CROSS JOIN permissions n WHERE r.code='ADMIN' AND n.code IN ('portal_loan_requests.read','portal_loan_requests.manage');
