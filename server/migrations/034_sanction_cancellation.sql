-- Cancellation is appended; approved financial snapshot remains immutable.
CREATE TABLE approved_sanction_cancellations (
 id INTEGER PRIMARY KEY,approved_sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER approved_sanction_cancellations_no_update BEFORE UPDATE ON approved_sanction_cancellations BEGIN SELECT RAISE(ABORT,'Sanction cancellation history is immutable'); END;
CREATE TRIGGER approved_sanction_cancellations_no_delete BEFORE DELETE ON approved_sanction_cancellations BEGIN SELECT RAISE(ABORT,'Sanction cancellation history is immutable'); END;
INSERT INTO permissions(code,description) VALUES('sanctions.cancel','Cancel an approved sanction');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code='sanctions.cancel';
