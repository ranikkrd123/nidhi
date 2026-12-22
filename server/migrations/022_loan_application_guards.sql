-- Additive guards: no existing application, customer, or product rows are rewritten.
CREATE TRIGGER loan_app_binding_validate BEFORE INSERT ON loan_applications
WHEN NEW.status<>'DRAFT' OR NOT EXISTS (
 SELECT 1 FROM customers c JOIN branches b ON b.id=c.branch_id AND b.company_id=c.company_id AND b.status='ACTIVE'
 JOIN loan_products p ON p.id=NEW.product_id AND p.company_id=c.company_id AND p.status='ACTIVE' AND p.current_revision_id=NEW.product_revision_id
 JOIN loan_product_revisions r ON r.id=NEW.product_revision_id AND r.product_id=p.id AND r.state='APPROVED'
 JOIN loan_revision_provenance pr ON pr.revision_id=r.id AND pr.decision='APPROVED' AND pr.audit_id=NEW.approval_audit_id
 JOIN loan_product_audit_history pa ON pa.id=pr.audit_id AND pa.product_id=p.id AND pa.actor_id=pr.decided_by AND pa.created_at=pr.decided_at
 JOIN users creator ON creator.id=NEW.created_by AND creator.company_id=c.company_id AND creator.status='ACTIVE'
 JOIN users assignee ON assignee.id=NEW.assigned_employee_id AND assignee.company_id=c.company_id AND assignee.branch_id=b.id AND assignee.status='ACTIVE'
 WHERE c.id=NEW.customer_id AND c.company_id=NEW.company_id AND c.branch_id=NEW.branch_id
 AND c.status='ACTIVE' AND c.lifecycle_state='ACTIVE' AND NOT EXISTS(SELECT 1 FROM customer_archives ca WHERE ca.customer_id=c.id)
 AND EXISTS(SELECT 1 FROM json_each(r.configuration_json,'$.branchIds') j WHERE j.value=b.id)
 AND json(NEW.product_snapshot_json)=json(r.configuration_json)
 AND json_extract(NEW.approval_snapshot_json,'$.revisionId')=r.id
 AND json_extract(NEW.approval_snapshot_json,'$.revisionNo')=r.revision_no
 AND json_extract(NEW.approval_snapshot_json,'$.decision')=pr.decision
 AND json_extract(NEW.approval_snapshot_json,'$.method')=pr.method
 AND json_extract(NEW.approval_snapshot_json,'$.actorId')=pr.decided_by
 AND json_extract(NEW.approval_snapshot_json,'$.approvedAt')=pr.decided_at
 AND json_extract(NEW.approval_snapshot_json,'$.previousApprovedRevisionId') IS pr.previous_approved_revision_id
 AND json_extract(NEW.approval_snapshot_json,'$.auditId')=pr.audit_id
) BEGIN SELECT RAISE(ABORT,'Invalid application binding'); END;
CREATE TRIGGER loan_app_transition_validate BEFORE UPDATE OF status ON loan_applications
WHEN NOT ((OLD.status='DRAFT' AND NEW.status IN ('SUBMITTED','CANCELLED')) OR
 (OLD.status='SUBMITTED' AND NEW.status IN ('UNDER_REVIEW','CANCELLED')) OR
 (OLD.status='UNDER_REVIEW' AND NEW.status IN ('DOCUMENTS_REQUIRED','READY_FOR_REVIEW','REJECTED','CANCELLED')) OR
 (OLD.status='DOCUMENTS_REQUIRED' AND NEW.status IN ('DOCUMENTS_SUBMITTED','CANCELLED')) OR
 (OLD.status='DOCUMENTS_SUBMITTED' AND NEW.status IN ('UNDER_REVIEW','CANCELLED')) OR
 (OLD.status='READY_FOR_REVIEW' AND NEW.status IN ('UNDER_REVIEW','REJECTED','CANCELLED')))
BEGIN SELECT RAISE(ABORT,'Invalid application transition'); END;
CREATE TRIGGER loan_app_history_validate BEFORE INSERT ON loan_application_status_history
WHEN NOT EXISTS (SELECT 1 FROM loan_applications a JOIN loan_application_audit u ON u.id=NEW.audit_id AND u.application_id=a.id AND u.actor_id=NEW.actor_id
 JOIN users actor ON actor.id=NEW.actor_id AND actor.company_id=a.company_id
 WHERE a.id=NEW.application_id AND a.status=NEW.new_status AND
 ((NEW.previous_status IS NULL AND NEW.new_status='DRAFT' AND u.action='APPLICATION_CREATED' AND NOT EXISTS(SELECT 1 FROM loan_application_status_history h WHERE h.application_id=a.id)) OR
 (NEW.previous_status IS NOT NULL AND u.action='STATUS_CHANGED' AND NEW.previous_status=(SELECT h.new_status FROM loan_application_status_history h WHERE h.application_id=a.id ORDER BY h.id DESC) AND
 ((NEW.previous_status='DRAFT' AND NEW.new_status IN ('SUBMITTED','CANCELLED')) OR (NEW.previous_status='SUBMITTED' AND NEW.new_status IN ('UNDER_REVIEW','CANCELLED')) OR (NEW.previous_status='UNDER_REVIEW' AND NEW.new_status IN ('DOCUMENTS_REQUIRED','READY_FOR_REVIEW','REJECTED','CANCELLED')) OR (NEW.previous_status='DOCUMENTS_REQUIRED' AND NEW.new_status IN ('DOCUMENTS_SUBMITTED','CANCELLED')) OR (NEW.previous_status='DOCUMENTS_SUBMITTED' AND NEW.new_status IN ('UNDER_REVIEW','CANCELLED')) OR (NEW.previous_status='READY_FOR_REVIEW' AND NEW.new_status IN ('UNDER_REVIEW','REJECTED','CANCELLED'))))))
BEGIN SELECT RAISE(ABORT,'Invalid application history'); END;
CREATE TRIGGER loan_app_document_validate BEFORE INSERT ON loan_application_documents
WHEN NOT EXISTS(SELECT 1 FROM loan_applications a JOIN customer_kyc_documents d ON d.id=NEW.document_id AND d.customer_id=a.customer_id JOIN loan_application_audit u ON u.id=NEW.audit_id AND u.application_id=a.id AND u.actor_id=NEW.linked_by AND u.action='DOCUMENT_LINKED' JOIN users actor ON actor.id=NEW.linked_by AND actor.company_id=a.company_id WHERE a.id=NEW.application_id AND a.status NOT IN ('REJECTED','CANCELLED'))
BEGIN SELECT RAISE(ABORT,'Invalid application document link'); END;
CREATE TRIGGER loan_app_document_no_update BEFORE UPDATE ON loan_application_documents BEGIN SELECT RAISE(ABORT,'Application document links are immutable'); END;
CREATE TRIGGER loan_app_document_no_delete BEFORE DELETE ON loan_application_documents BEGIN SELECT RAISE(ABORT,'Application document links are immutable'); END;
