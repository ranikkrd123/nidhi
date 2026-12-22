-- A claimed invitation is not identity verification and grants no customer/financial access.
CREATE TABLE portal_link_requests (
 id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id),branch_id INTEGER NOT NULL REFERENCES branches(id),
 customer_id INTEGER NOT NULL REFERENCES customers(id),token_hash TEXT NOT NULL UNIQUE,issued_by INTEGER NOT NULL REFERENCES users(id),
 expires_at INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_portal_link_customer ON portal_link_requests(company_id,branch_id,customer_id,id DESC);
CREATE TABLE portal_link_request_events (
 id INTEGER PRIMARY KEY,request_id INTEGER NOT NULL REFERENCES portal_link_requests(id),sequence INTEGER NOT NULL CHECK(sequence>0),
 action TEXT NOT NULL CHECK(action IN ('ISSUED','CLAIMED','REVOKED')),staff_actor_id INTEGER REFERENCES users(id),portal_actor_id INTEGER REFERENCES portal_users(id),
 reason TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(request_id,sequence),
 CHECK((action='CLAIMED' AND portal_actor_id IS NOT NULL AND staff_actor_id IS NULL) OR (action IN ('ISSUED','REVOKED') AND staff_actor_id IS NOT NULL AND portal_actor_id IS NULL))
);
CREATE INDEX ix_portal_link_event_history ON portal_link_request_events(request_id,sequence DESC);
CREATE INDEX ix_portal_link_portal_actor ON portal_link_request_events(portal_actor_id,id DESC);
CREATE TRIGGER portal_link_request_no_update BEFORE UPDATE ON portal_link_requests BEGIN SELECT RAISE(ABORT,'Portal link request is immutable'); END;
CREATE TRIGGER portal_link_request_no_delete BEFORE DELETE ON portal_link_requests BEGIN SELECT RAISE(ABORT,'Portal link request is immutable'); END;
CREATE TRIGGER portal_link_event_no_update BEFORE UPDATE ON portal_link_request_events BEGIN SELECT RAISE(ABORT,'Portal link event is immutable'); END;
CREATE TRIGGER portal_link_event_no_delete BEFORE DELETE ON portal_link_request_events BEGIN SELECT RAISE(ABORT,'Portal link event is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('portal_links.manage','Issue and revoke unverified portal link requests');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='portal_links.manage';
