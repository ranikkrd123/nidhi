-- Versioned configuration foundation only. It does not authorize sanction approvals.
CREATE TABLE sanction_approval_policy_revisions (
 id INTEGER PRIMARY KEY,
 company_id INTEGER NOT NULL REFERENCES companies(id),
 branch_id INTEGER NOT NULL REFERENCES branches(id),
 revision INTEGER NOT NULL CHECK(revision>0),
 policy_json TEXT NOT NULL CHECK(json_valid(policy_json)),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(company_id,branch_id,revision)
);
CREATE INDEX ix_sanction_policy_branch ON sanction_approval_policy_revisions(company_id,branch_id,revision DESC);
CREATE TRIGGER sanction_policy_no_update BEFORE UPDATE ON sanction_approval_policy_revisions BEGIN SELECT RAISE(ABORT,'Sanction policy history is immutable'); END;
CREATE TRIGGER sanction_policy_no_delete BEFORE DELETE ON sanction_approval_policy_revisions BEGIN SELECT RAISE(ABORT,'Sanction policy history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('sanctions.policy.manage','Manage inactive sanction approval policy foundation');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.policy.manage';
