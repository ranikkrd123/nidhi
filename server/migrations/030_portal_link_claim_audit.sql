CREATE TABLE portal_link_claim_audit (
 id INTEGER PRIMARY KEY,request_id INTEGER NOT NULL REFERENCES portal_link_requests(id),event_id INTEGER NOT NULL UNIQUE REFERENCES portal_link_request_events(id),
 portal_actor_id INTEGER NOT NULL REFERENCES portal_users(id),action TEXT NOT NULL CHECK(action='CLAIMED'),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER portal_link_claim_audit_no_update BEFORE UPDATE ON portal_link_claim_audit BEGIN SELECT RAISE(ABORT,'Portal link claim audit is immutable'); END;
CREATE TRIGGER portal_link_claim_audit_no_delete BEFORE DELETE ON portal_link_claim_audit BEGIN SELECT RAISE(ABORT,'Portal link claim audit is immutable'); END;
