-- A replacement uses a separate application; original approved rows are never modified.
CREATE TABLE sanction_replacement_requests (
 id INTEGER PRIMARY KEY,
 original_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 replacement_application_id INTEGER NOT NULL UNIQUE REFERENCES loan_applications(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE sanction_replacement_links (
 id INTEGER PRIMARY KEY,
 request_id INTEGER NOT NULL UNIQUE REFERENCES sanction_replacement_requests(id),
 original_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 replacement_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(original_sanction_id < replacement_sanction_id)
);
CREATE TRIGGER sanction_replacement_requests_no_update BEFORE UPDATE ON sanction_replacement_requests BEGIN SELECT RAISE(ABORT,'Replacement request is immutable'); END;
CREATE TRIGGER sanction_replacement_requests_no_delete BEFORE DELETE ON sanction_replacement_requests BEGIN SELECT RAISE(ABORT,'Replacement request is immutable'); END;
CREATE TRIGGER sanction_replacement_links_no_update BEFORE UPDATE ON sanction_replacement_links BEGIN SELECT RAISE(ABORT,'Replacement link is immutable'); END;
CREATE TRIGGER sanction_replacement_links_no_delete BEFORE DELETE ON sanction_replacement_links BEGIN SELECT RAISE(ABORT,'Replacement link is immutable'); END;
INSERT INTO permissions(code,description) VALUES('sanctions.replace','Request replacement of a cancelled sanction');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.replace';
