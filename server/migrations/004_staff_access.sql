-- Staff accounts use the existing organization, user, role and permission tables.
CREATE TABLE staff_profiles (user_id INTEGER PRIMARY KEY REFERENCES users(id), full_name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE staff_sessions (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ix_staff_sessions_user ON staff_sessions(user_id);
CREATE TABLE staff_access_audit (id INTEGER PRIMARY KEY, actor_user_id INTEGER REFERENCES users(id), action TEXT NOT NULL, target_user_id INTEGER REFERENCES users(id), branch_id INTEGER REFERENCES branches(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ix_staff_access_audit_created ON staff_access_audit(id DESC);
INSERT INTO roles(code,description) VALUES ('ADMIN','Institution administrator'),('BRANCH_OFFICER','Branch-scoped staff member'),('VIEWER','Branch-scoped read-only staff member');
INSERT INTO permissions(code,description) VALUES ('staff.read','View staff in the assigned branch'),('staff.read.all','View staff across the institution'),('staff.manage','Create and manage staff access'),('roles.read','View roles and permissions');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN';
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code IN ('BRANCH_OFFICER','VIEWER') AND p.code='staff.read';
