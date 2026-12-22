-- Institution-defined staff roles with their own permission sets.
-- Forward-only. Built-in roles (ADMIN, BRANCH_OFFICER, VIEWER) keep company_id NULL and are shared by
-- every institution; a custom role belongs to exactly one institution and can only be assigned there.
ALTER TABLE roles ADD COLUMN company_id INTEGER REFERENCES companies(id);
ALTER TABLE roles ADD COLUMN name TEXT;
ALTER TABLE roles ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
CREATE INDEX ix_roles_company ON roles(company_id);
CREATE UNIQUE INDEX ux_roles_company_name ON roles(company_id, lower(name)) WHERE company_id IS NOT NULL;

INSERT INTO permissions(code,description) VALUES ('roles.manage','Create roles and change their permissions');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='roles.manage';

-- Append-only record of every role change. role_id is not a foreign key so the record survives deletion of the role.
CREATE TABLE role_change_audit (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  actor_user_id INTEGER NOT NULL REFERENCES users(id),
  role_id INTEGER NOT NULL,
  role_code TEXT NOT NULL,
  role_name TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('role.created','role.updated','role.deleted')),
  revision INTEGER NOT NULL CHECK(revision>0),
  detail TEXT NOT NULL CHECK(json_valid(detail)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_role_change_audit_company ON role_change_audit(company_id,id DESC);
CREATE TRIGGER role_change_audit_no_update BEFORE UPDATE ON role_change_audit BEGIN SELECT RAISE(ABORT,'role change audit is immutable'); END;
CREATE TRIGGER role_change_audit_no_delete BEFORE DELETE ON role_change_audit BEGIN SELECT RAISE(ABORT,'role change audit is immutable'); END;
CREATE TRIGGER role_change_audit_actor_scope BEFORE INSERT ON role_change_audit
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.actor_user_id AND u.company_id=NEW.company_id)
BEGIN SELECT RAISE(ABORT,'role change actor is outside the institution'); END;

-- A role's identity and owner never change, and built-in roles are never removed.
CREATE TRIGGER roles_identity_immutable BEFORE UPDATE OF code,company_id ON roles
WHEN NEW.code IS NOT OLD.code OR NEW.company_id IS NOT OLD.company_id
BEGIN SELECT RAISE(ABORT,'role code and institution are immutable'); END;
CREATE TRIGGER roles_builtin_no_delete BEFORE DELETE ON roles WHEN OLD.company_id IS NULL
BEGIN SELECT RAISE(ABORT,'built-in roles cannot be deleted'); END;
CREATE TRIGGER roles_in_use_no_delete BEFORE DELETE ON roles WHEN EXISTS(SELECT 1 FROM user_roles ur WHERE ur.role_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'role is assigned to staff'); END;
CREATE TRIGGER roles_custom_requires_name BEFORE INSERT ON roles
WHEN NEW.company_id IS NOT NULL AND (NEW.name IS NULL OR length(trim(NEW.name))<2)
BEGIN SELECT RAISE(ABORT,'custom role requires a name'); END;

-- Strict institution isolation: a custom role can only be given to a user of the institution that owns it.
CREATE TRIGGER user_roles_same_institution BEFORE INSERT ON user_roles
WHEN EXISTS(SELECT 1 FROM roles r JOIN users u ON u.id=NEW.user_id WHERE r.id=NEW.role_id AND r.company_id IS NOT NULL AND r.company_id<>u.company_id)
BEGIN SELECT RAISE(ABORT,'role belongs to another institution'); END;
