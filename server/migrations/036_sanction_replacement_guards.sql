CREATE TRIGGER sanction_replacement_request_validate BEFORE INSERT ON sanction_replacement_requests BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM approved_sanctions s JOIN approved_sanction_cancellations c ON c.approved_sanction_id=s.id
  JOIN loan_applications a ON a.id=NEW.replacement_application_id
  WHERE s.id=NEW.original_sanction_id AND a.id<>s.application_id AND a.company_id=s.company_id
  AND a.branch_id=s.branch_id AND a.customer_id=s.customer_id
  AND NOT EXISTS(SELECT 1 FROM approved_sanctions t WHERE t.application_id=a.id)
 ) THEN RAISE(ABORT,'Invalid replacement request') END;
END;
CREATE TRIGGER sanction_replacement_link_validate BEFORE INSERT ON sanction_replacement_links BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM sanction_replacement_requests r JOIN approved_sanctions old ON old.id=r.original_sanction_id
  JOIN approved_sanction_cancellations c ON c.approved_sanction_id=old.id
  JOIN approved_sanctions replacement ON replacement.id=NEW.replacement_sanction_id
  WHERE r.id=NEW.request_id AND r.original_sanction_id=NEW.original_sanction_id
  AND replacement.application_id=r.replacement_application_id
  AND replacement.company_id=old.company_id AND replacement.branch_id=old.branch_id AND replacement.customer_id=old.customer_id
 ) THEN RAISE(ABORT,'Invalid replacement link') END;
END;
