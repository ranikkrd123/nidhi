CREATE TABLE kyc_rule_change_audit (
 id INTEGER PRIMARY KEY,
 company_id INTEGER NOT NULL REFERENCES companies(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 previous_required TEXT NOT NULL,
 new_required TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_kyc_rule_audit_company ON kyc_rule_change_audit(company_id,id DESC);
