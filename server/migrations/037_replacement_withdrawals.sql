-- Withdrawal only before any replacement draft or approval workflow exists.
CREATE TABLE sanction_replacement_withdrawals (
 id INTEGER PRIMARY KEY,
 request_id INTEGER NOT NULL UNIQUE REFERENCES sanction_replacement_requests(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 500),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER sanction_replacement_withdrawal_validate BEFORE INSERT ON sanction_replacement_withdrawals BEGIN
 SELECT CASE WHEN NOT EXISTS (
 SELECT 1 FROM sanction_replacement_requests r WHERE r.id=NEW.request_id
 AND NOT EXISTS (SELECT 1 FROM sanction_draft_revisions d WHERE d.application_id=r.replacement_application_id)
 AND NOT EXISTS (SELECT 1 FROM sanction_approval_workflows w WHERE w.application_id=r.replacement_application_id)
 AND NOT EXISTS (SELECT 1 FROM approved_sanctions s WHERE s.application_id=r.replacement_application_id)
 AND NOT EXISTS (SELECT 1 FROM sanction_replacement_links l WHERE l.request_id=r.id)
 ) THEN RAISE(ABORT,'Replacement request cannot be withdrawn') END;
END;
CREATE TRIGGER sanction_replacement_withdrawal_no_update BEFORE UPDATE ON sanction_replacement_withdrawals BEGIN SELECT RAISE(ABORT,'Replacement withdrawal is immutable'); END;
CREATE TRIGGER sanction_replacement_withdrawal_no_delete BEFORE DELETE ON sanction_replacement_withdrawals BEGIN SELECT RAISE(ABORT,'Replacement withdrawal is immutable'); END;
CREATE TRIGGER sanction_replacement_link_not_withdrawn BEFORE INSERT ON sanction_replacement_links BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM sanction_replacement_withdrawals x WHERE x.request_id=NEW.request_id) THEN RAISE(ABORT,'Replacement request withdrawn') END;
END;
