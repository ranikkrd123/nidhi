CREATE TABLE sanction_approval_workflows (
 id INTEGER PRIMARY KEY,application_id INTEGER NOT NULL REFERENCES loan_applications(id),draft_id INTEGER NOT NULL REFERENCES sanction_draft_revisions(id),
 company_id INTEGER NOT NULL REFERENCES companies(id),branch_id INTEGER NOT NULL REFERENCES branches(id),maker_id INTEGER NOT NULL REFERENCES users(id),
 policy_revision_id INTEGER NOT NULL REFERENCES sanction_approval_policy_revisions(id),activation_event_id INTEGER NOT NULL REFERENCES sanction_policy_activation_events(id),
 policy_snapshot_json TEXT NOT NULL CHECK(json_valid(policy_snapshot_json)),band_json TEXT NOT NULL CHECK(json_valid(band_json)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_sanction_approval_app ON sanction_approval_workflows(application_id,id DESC);
CREATE TABLE sanction_approval_events (
 id INTEGER PRIMARY KEY,workflow_id INTEGER NOT NULL REFERENCES sanction_approval_workflows(id),sequence INTEGER NOT NULL CHECK(sequence>0),
 status TEXT NOT NULL CHECK(status IN ('SUBMITTED','PARTIALLY_APPROVED','APPROVED','RETURNED','REJECTED','CANCELLED')),
 level INTEGER NOT NULL CHECK(level>=0),actor_id INTEGER NOT NULL REFERENCES users(id),remarks TEXT NOT NULL CHECK(length(remarks)<=500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(workflow_id,sequence)
);
CREATE UNIQUE INDEX ix_sanction_distinct_approvers ON sanction_approval_events(workflow_id,actor_id) WHERE status IN ('PARTIALLY_APPROVED','APPROVED');
CREATE TABLE sanction_approved_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id),last_value INTEGER NOT NULL CHECK(last_value>=0));
CREATE TABLE approved_sanctions (
 id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id),branch_id INTEGER NOT NULL REFERENCES branches(id),
 customer_id INTEGER NOT NULL REFERENCES customers(id),application_id INTEGER NOT NULL UNIQUE REFERENCES loan_applications(id),
 workflow_id INTEGER NOT NULL UNIQUE REFERENCES sanction_approval_workflows(id),draft_id INTEGER NOT NULL REFERENCES sanction_draft_revisions(id),
 assessment_id INTEGER NOT NULL REFERENCES credit_assessment_revisions(id),product_revision_id INTEGER NOT NULL REFERENCES loan_product_revisions(id),
 policy_revision_id INTEGER NOT NULL REFERENCES sanction_approval_policy_revisions(id),activation_event_id INTEGER NOT NULL REFERENCES sanction_policy_activation_events(id),
 reference TEXT NOT NULL,snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(company_id,reference)
);
CREATE TRIGGER sanction_approval_workflows_no_update BEFORE UPDATE ON sanction_approval_workflows BEGIN SELECT RAISE(ABORT,'Approval workflow is immutable'); END;
CREATE TRIGGER sanction_approval_workflows_no_delete BEFORE DELETE ON sanction_approval_workflows BEGIN SELECT RAISE(ABORT,'Approval workflow is immutable'); END;
CREATE TRIGGER sanction_approval_events_no_update BEFORE UPDATE ON sanction_approval_events BEGIN SELECT RAISE(ABORT,'Approval events are immutable'); END;
CREATE TRIGGER sanction_approval_events_no_delete BEFORE DELETE ON sanction_approval_events BEGIN SELECT RAISE(ABORT,'Approval events are immutable'); END;
CREATE TRIGGER approved_sanctions_no_update BEFORE UPDATE ON approved_sanctions BEGIN SELECT RAISE(ABORT,'Approved sanction is immutable'); END;
CREATE TRIGGER approved_sanctions_no_delete BEFORE DELETE ON approved_sanctions BEGIN SELECT RAISE(ABORT,'Approved sanction is immutable'); END;
INSERT INTO permissions(code,description) VALUES('sanctions.approve','Approve final sanction decisions');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.approve';
