-- Additive: existing assignees are preserved without invented prior history.
CREATE TABLE loan_application_assignment_history (
 id INTEGER PRIMARY KEY,
 application_id INTEGER NOT NULL REFERENCES loan_applications(id),
 previous_employee_id INTEGER NOT NULL REFERENCES users(id),
 new_employee_id INTEGER NOT NULL REFERENCES users(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(previous_employee_id<>new_employee_id)
);
CREATE INDEX ix_loan_app_assignment_history ON loan_application_assignment_history(application_id,id);
CREATE TRIGGER loan_app_assignment_history_validate BEFORE INSERT ON loan_application_assignment_history
WHEN NOT EXISTS (
 SELECT 1 FROM loan_applications a
 JOIN users actor ON actor.id=NEW.actor_id AND actor.company_id=a.company_id AND actor.branch_id=a.branch_id AND actor.status='ACTIVE'
 JOIN users target ON target.id=NEW.new_employee_id AND target.company_id=a.company_id AND target.branch_id=a.branch_id AND target.status='ACTIVE'
 JOIN staff_profiles profile ON profile.user_id=target.id
 JOIN loan_application_audit audit ON audit.id=NEW.audit_id AND audit.application_id=a.id AND audit.actor_id=actor.id AND audit.action='ASSIGNMENT_CHANGED'
 WHERE a.id=NEW.application_id AND a.assigned_employee_id=NEW.previous_employee_id AND a.status NOT IN ('REJECTED','CANCELLED')
 AND NOT EXISTS(SELECT 1 FROM (SELECT 'loan_applications.read' code UNION ALL SELECT 'customers.read' UNION ALL SELECT 'loan_products.read' UNION ALL SELECT 'loan_applications.review') required WHERE NOT EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id JOIN permissions p ON p.id=rp.permission_id WHERE ur.user_id=target.id AND p.code=required.code))
) BEGIN SELECT RAISE(ABORT,'Invalid application assignment history'); END;
CREATE TRIGGER loan_app_assignment_history_required BEFORE UPDATE OF assigned_employee_id ON loan_applications
WHEN NOT EXISTS(SELECT 1 FROM loan_application_assignment_history h JOIN loan_application_audit a ON a.id=h.audit_id
 WHERE h.application_id=OLD.id AND h.id=(SELECT max(id) FROM loan_application_assignment_history WHERE application_id=OLD.id)
 AND h.previous_employee_id=OLD.assigned_employee_id AND h.new_employee_id=NEW.assigned_employee_id AND a.application_id=OLD.id AND a.actor_id=h.actor_id AND a.action='ASSIGNMENT_CHANGED')
BEGIN SELECT RAISE(ABORT,'Application assignment requires history'); END;
CREATE TRIGGER loan_app_assignment_history_updates AFTER INSERT ON loan_application_assignment_history
BEGIN
 UPDATE loan_applications SET assigned_employee_id=NEW.new_employee_id,updated_at=CURRENT_TIMESTAMP WHERE id=NEW.application_id AND assigned_employee_id=NEW.previous_employee_id;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Application assignment changed') END;
END;
CREATE TRIGGER loan_app_assignment_history_no_update BEFORE UPDATE ON loan_application_assignment_history BEGIN SELECT RAISE(ABORT,'Application assignment history is immutable'); END;
CREATE TRIGGER loan_app_assignment_history_no_delete BEFORE DELETE ON loan_application_assignment_history BEGIN SELECT RAISE(ABORT,'Application assignment history is immutable'); END;
