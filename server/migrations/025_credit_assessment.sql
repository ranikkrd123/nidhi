-- Additive development-only credit evidence. No financial transactions or decisions are created.
CREATE TABLE credit_rule_revisions (
 id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES companies(id), revision INTEGER NOT NULL,
 effective_date TEXT NOT NULL, max_dti TEXT NOT NULL, min_disposable TEXT NOT NULL,
 actor_id INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(company_id, revision)
);
CREATE INDEX ix_credit_rules_effective ON credit_rule_revisions(company_id,effective_date DESC,revision DESC);
CREATE TABLE credit_profile_revisions (
 id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES loan_applications(id), revision INTEGER NOT NULL,
 profile_json TEXT NOT NULL, actor_id INTEGER NOT NULL REFERENCES users(id), audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(application_id,revision)
);
CREATE INDEX ix_credit_profile_history ON credit_profile_revisions(application_id,revision DESC);
CREATE TABLE credit_assessment_revisions (
 id INTEGER PRIMARY KEY, application_id INTEGER NOT NULL REFERENCES loan_applications(id), revision INTEGER NOT NULL,
 profile_id INTEGER NOT NULL REFERENCES credit_profile_revisions(id), rule_id INTEGER REFERENCES credit_rule_revisions(id),
 product_revision_id INTEGER NOT NULL REFERENCES loan_product_revisions(id), result_json TEXT NOT NULL,
 actor_id INTEGER NOT NULL REFERENCES users(id), audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(application_id,revision)
);
CREATE INDEX ix_credit_assessment_history ON credit_assessment_revisions(application_id,revision DESC);
CREATE TRIGGER credit_rules_no_update BEFORE UPDATE ON credit_rule_revisions BEGIN SELECT RAISE(ABORT,'Credit rule history is immutable'); END;
CREATE TRIGGER credit_rules_no_delete BEFORE DELETE ON credit_rule_revisions BEGIN SELECT RAISE(ABORT,'Credit rule history is immutable'); END;
CREATE TRIGGER credit_profiles_no_update BEFORE UPDATE ON credit_profile_revisions BEGIN SELECT RAISE(ABORT,'Credit profile history is immutable'); END;
CREATE TRIGGER credit_profiles_no_delete BEFORE DELETE ON credit_profile_revisions BEGIN SELECT RAISE(ABORT,'Credit profile history is immutable'); END;
CREATE TRIGGER credit_assessments_no_update BEFORE UPDATE ON credit_assessment_revisions BEGIN SELECT RAISE(ABORT,'Credit assessment history is immutable'); END;
CREATE TRIGGER credit_assessments_no_delete BEFORE DELETE ON credit_assessment_revisions BEGIN SELECT RAISE(ABORT,'Credit assessment history is immutable'); END;
INSERT INTO permissions(code,description) VALUES ('credit.read','Read sensitive credit assessments'),('credit.manage','Manage credit profiles and assessments'),('credit.rules.manage','Configure institution credit rules');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code IN ('credit.read','credit.manage','credit.rules.manage');
