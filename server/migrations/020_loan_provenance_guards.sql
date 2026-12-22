-- Add guards independently of migration 019; preserve existing rows.
CREATE TRIGGER loan_revision_proposed_status_immutable BEFORE UPDATE OF proposed_status ON loan_product_revisions
BEGIN SELECT RAISE(ABORT,'Loan revision proposed status is immutable'); END;

CREATE TRIGGER loan_provenance_validate_insert BEFORE INSERT ON loan_revision_provenance
WHEN NOT EXISTS (
 SELECT 1 FROM loan_product_revisions r
 JOIN loan_product_audit_history a ON a.id=NEW.audit_id AND a.product_id=r.product_id
 JOIN loan_products p ON p.id=r.product_id
 JOIN users u ON u.id=NEW.decided_by AND u.company_id=p.company_id
 WHERE r.id=NEW.revision_id AND a.actor_id=NEW.decided_by AND a.created_at=NEW.decided_at
 AND json_extract(a.new_json,'$.revisionId')=r.id AND json_extract(a.new_json,'$.decision')=NEW.decision
 AND json_extract(a.new_json,'$.method')=NEW.method
 AND json_extract(a.new_json,'$.previousApprovedRevisionId') IS NEW.previous_approved_revision_id
 AND ((NEW.decision='APPROVED' AND r.state='APPROVED' AND ((NEW.method='MANUAL' AND a.action='REVISION_APPROVED' AND r.reviewed_by=NEW.decided_by AND r.reviewed_at IS NOT NULL AND r.created_by<>NEW.decided_by) OR (NEW.method='AUTOMATIC' AND a.action='REVISION_AUTO_APPROVED' AND r.created_by=NEW.decided_by AND json_extract(r.configuration_json,'$.approval.makerChecker')=0))) OR (NEW.decision='REJECTED' AND NEW.method='MANUAL' AND a.action='REVISION_REJECTED' AND r.state='SUPERSEDED' AND r.reviewed_by=NEW.decided_by AND r.reviewed_at IS NOT NULL AND r.created_by<>NEW.decided_by))
 AND (NEW.previous_approved_revision_id IS NULL OR EXISTS (SELECT 1 FROM loan_product_revisions prev JOIN loan_revision_provenance pp ON pp.revision_id=prev.id WHERE prev.id=NEW.previous_approved_revision_id AND prev.product_id=r.product_id AND pp.decision='APPROVED'))
)
BEGIN SELECT RAISE(ABORT,'Invalid loan revision provenance'); END;
