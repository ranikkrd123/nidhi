-- Explicit policy governance events; not an approval or authority to issue sanctions.
CREATE TABLE sanction_policy_activation_events (
 id INTEGER PRIMARY KEY,
 company_id INTEGER NOT NULL REFERENCES companies(id),
 branch_id INTEGER NOT NULL REFERENCES branches(id),
 sequence INTEGER NOT NULL CHECK(sequence>0),
 policy_revision_id INTEGER NOT NULL REFERENCES sanction_approval_policy_revisions(id),
 action TEXT NOT NULL CHECK(action IN ('ACTIVATED','DEACTIVATED')),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(company_id,branch_id,sequence)
);
CREATE INDEX ix_sanction_policy_activation ON sanction_policy_activation_events(company_id,branch_id,sequence DESC);
CREATE TRIGGER sanction_policy_activation_no_update BEFORE UPDATE ON sanction_policy_activation_events BEGIN SELECT RAISE(ABORT,'Sanction policy activation history is immutable'); END;
CREATE TRIGGER sanction_policy_activation_no_delete BEFORE DELETE ON sanction_policy_activation_events BEGIN SELECT RAISE(ABORT,'Sanction policy activation history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('sanctions.policy.activate','Activate or deactivate sanction approval policy revisions');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.policy.activate';
