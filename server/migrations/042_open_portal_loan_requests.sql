-- Open loan requests: a portal user may ask a branch for any amount without choosing a product.
-- Staff then pick the product, amount and term when they convert the request into an application.
-- SQLite cannot relax NOT NULL in place, so the requests table is rebuilt. Its history table points
-- at it, so that is rebuilt in the same step. Every row of both is copied unchanged, ids included,
-- and every index and trigger is recreated as before. Forward-only.

CREATE TABLE portal_loan_requests_v2 (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  reference TEXT NOT NULL,
  portal_user_id INTEGER NOT NULL REFERENCES portal_users(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  product_id INTEGER REFERENCES loan_products(id),
  product_revision_id INTEGER REFERENCES loan_product_revisions(id),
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
  CHECK((status='CONVERTED')=(application_id IS NOT NULL)),
  CHECK((product_id IS NULL)=(product_revision_id IS NULL))
);
INSERT INTO portal_loan_requests_v2(id,company_id,reference,portal_user_id,branch_id,product_id,product_revision_id,product_name,principal,term_count,purpose,contact_phone,idempotency_key,status,sequence,application_id,created_at,updated_at)
  SELECT id,company_id,reference,portal_user_id,branch_id,product_id,product_revision_id,product_name,principal,term_count,purpose,contact_phone,idempotency_key,status,sequence,application_id,created_at,updated_at FROM portal_loan_requests;

CREATE TABLE portal_loan_request_events_v2 (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES portal_loan_requests_v2(id),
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
INSERT INTO portal_loan_request_events_v2(id,request_id,sequence,action,portal_actor_id,staff_actor_id,reason,created_at)
  SELECT id,request_id,sequence,action,portal_actor_id,staff_actor_id,reason,created_at FROM portal_loan_request_events;
-- The old history goes first, so nothing points at the old requests table when it is dropped.
DROP TABLE portal_loan_request_events;
DROP TABLE portal_loan_requests;
ALTER TABLE portal_loan_requests_v2 RENAME TO portal_loan_requests;
ALTER TABLE portal_loan_request_events_v2 RENAME TO portal_loan_request_events;
CREATE INDEX ix_portal_loan_requests_branch ON portal_loan_requests(company_id,branch_id,status,id DESC);
CREATE INDEX ix_portal_loan_requests_user ON portal_loan_requests(portal_user_id,id DESC);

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
  SELECT RAISE(ABORT,'portal loan request branch is outside the institution')
  WHERE NOT EXISTS(SELECT 1 FROM branches b WHERE b.id=NEW.branch_id AND b.company_id=NEW.company_id AND b.status='ACTIVE');
  SELECT RAISE(ABORT,'portal loan request branch or product is outside the institution')
  WHERE NEW.product_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM loan_products p JOIN loan_product_revisions v ON v.product_id=p.id
                   WHERE p.company_id=NEW.company_id AND p.id=NEW.product_id AND v.id=NEW.product_revision_id);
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
  -- A request for a named product converts to that product; an open request to whichever product staff chose.
  SELECT RAISE(ABORT,'portal loan request application is outside the branch')
  WHERE NEW.application_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM loan_applications a WHERE a.id=NEW.application_id AND a.company_id=NEW.company_id AND a.branch_id=NEW.branch_id AND (OLD.product_id IS NULL OR a.product_id=OLD.product_id));
END;
