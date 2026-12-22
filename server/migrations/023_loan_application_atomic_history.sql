-- Append history first; one trigger performs the matching status update in the same statement.
-- This does not protect against privileged changes to triggers or the SQLite file.
DROP TRIGGER loan_app_history_validate;
CREATE TRIGGER loan_app_history_validate BEFORE INSERT ON loan_application_status_history
WHEN NOT EXISTS (
 SELECT 1 FROM loan_applications a
 JOIN loan_application_audit u ON u.id=NEW.audit_id AND u.application_id=a.id AND u.actor_id=NEW.actor_id
 JOIN users actor ON actor.id=NEW.actor_id AND actor.company_id=a.company_id
 WHERE a.id=NEW.application_id AND (
  (NEW.previous_status IS NULL AND NEW.new_status='DRAFT' AND a.status='DRAFT' AND u.action='APPLICATION_CREATED'
   AND NOT EXISTS(SELECT 1 FROM loan_application_status_history h WHERE h.application_id=a.id))
  OR (NEW.previous_status IS NOT NULL AND a.status=NEW.previous_status AND u.action='STATUS_CHANGED'
   AND NEW.previous_status=(SELECT h.new_status FROM loan_application_status_history h WHERE h.application_id=a.id ORDER BY h.id DESC)
   AND ((NEW.previous_status='DRAFT' AND NEW.new_status IN ('SUBMITTED','CANCELLED')) OR (NEW.previous_status='SUBMITTED' AND NEW.new_status IN ('UNDER_REVIEW','CANCELLED')) OR (NEW.previous_status='UNDER_REVIEW' AND NEW.new_status IN ('DOCUMENTS_REQUIRED','READY_FOR_REVIEW','REJECTED','CANCELLED')) OR (NEW.previous_status='DOCUMENTS_REQUIRED' AND NEW.new_status IN ('DOCUMENTS_SUBMITTED','CANCELLED')) OR (NEW.previous_status='DOCUMENTS_SUBMITTED' AND NEW.new_status IN ('UNDER_REVIEW','CANCELLED')) OR (NEW.previous_status='READY_FOR_REVIEW' AND NEW.new_status IN ('UNDER_REVIEW','REJECTED','CANCELLED')))
   AND (NEW.new_status NOT IN ('REJECTED','CANCELLED','DOCUMENTS_REQUIRED') OR length(trim(NEW.remarks))>=3)
  )
 )
) BEGIN SELECT RAISE(ABORT,'Invalid application history'); END;
CREATE TRIGGER loan_app_status_history_required BEFORE UPDATE OF status ON loan_applications
WHEN NOT EXISTS (
 SELECT 1 FROM loan_application_status_history h JOIN loan_application_audit a ON a.id=h.audit_id
 WHERE h.application_id=OLD.id AND h.id=(SELECT max(id) FROM loan_application_status_history WHERE application_id=OLD.id)
 AND h.previous_status=OLD.status AND h.new_status=NEW.status AND a.application_id=OLD.id AND a.actor_id=h.actor_id AND a.action='STATUS_CHANGED'
) BEGIN SELECT RAISE(ABORT,'Application status requires history'); END;
CREATE TRIGGER loan_app_history_updates_status AFTER INSERT ON loan_application_status_history
WHEN NEW.previous_status IS NOT NULL
BEGIN
 UPDATE loan_applications SET status=NEW.new_status,updated_at=CURRENT_TIMESTAMP WHERE id=NEW.application_id AND status=NEW.previous_status;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'Application status changed') END;
END;
