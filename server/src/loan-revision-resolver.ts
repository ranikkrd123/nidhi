import {db} from './database.js';
import type {StaffIdentity} from './staff-repository.js';

/** Read snapshot only. Future transaction creation must call this inside its own locking transaction. */
export function resolveApprovedLoanRevision(actor:StaffIdentity,productId:number,revisionId:number,branchId:number,capability:'product-management'|'application-create'='product-management'){
 if(actor.status!=='ACTIVE'||!actor.permissions.includes('loan_products.read')||!(capability==='product-management'?actor.permissions.includes('loan_products.manage'):actor.permissions.includes('loan_applications.create')))return null;
 if(![actor.companyId,productId,revisionId,branchId].every(x=>Number.isSafeInteger(x)&&x>0))return null;
 if(!actor.permissions.includes('loan_products.read.all')&&actor.branchId!==branchId)return null;
 return db.transaction(()=>{
  const row=db.prepare(`SELECT p.id AS productId,p.company_id AS companyId,p.status AS productStatus,p.current_revision_id AS currentRevisionId,
    r.id AS revisionId,r.revision_no AS revisionNo,r.state AS revisionState,r.created_by AS createdBy,r.reviewed_by AS reviewedBy,r.reviewed_at AS reviewedAt,r.configuration_json AS configJson,
    pr.decision,pr.method,pr.decided_by AS decidedBy,pr.decided_at AS decidedAt,pr.previous_approved_revision_id AS previousApprovedRevisionId,pr.audit_id AS auditId,
    a.product_id AS auditProductId,a.actor_id AS auditActorId,a.action AS auditAction,a.created_at AS auditAt,a.new_json AS auditJson
   FROM loan_products p JOIN loan_product_revisions r ON r.product_id=p.id AND r.id=?
   JOIN loan_revision_provenance pr ON pr.revision_id=r.id JOIN loan_product_audit_history a ON a.id=pr.audit_id
   JOIN users approver ON approver.id=pr.decided_by AND approver.company_id=p.company_id
   JOIN users creator ON creator.id=r.created_by AND creator.company_id=p.company_id
   JOIN branches b ON b.id=? AND b.company_id=p.company_id AND b.status='ACTIVE'
   WHERE p.id=? AND p.company_id=?`).get(revisionId,branchId,productId,actor.companyId) as {productId:number;companyId:number;productStatus:string;currentRevisionId:number;revisionId:number;revisionNo:number;revisionState:string;createdBy:number;reviewedBy:number|null;reviewedAt:string|null;configJson:string;decision:string;method:string;decidedBy:number;decidedAt:string;previousApprovedRevisionId:number|null;auditId:number;auditProductId:number;auditActorId:number;auditAction:string;auditAt:string;auditJson:string}|undefined;
  if(!row||row.productStatus!=='ACTIVE'||row.currentRevisionId!==revisionId||row.revisionState!=='APPROVED'||row.decision!=='APPROVED'||row.auditProductId!==productId||row.auditActorId!==row.decidedBy||row.decidedAt!==row.auditAt)return null;
  if(row.method==='MANUAL'&&(row.auditAction!=='REVISION_APPROVED'||row.reviewedBy!==row.decidedBy||!row.reviewedAt||row.createdBy===row.decidedBy))return null;
  if(row.method==='AUTOMATIC'&&(row.auditAction!=='REVISION_AUTO_APPROVED'||row.createdBy!==row.decidedBy))return null;
  if(!['MANUAL','AUTOMATIC'].includes(row.method))return null;
  try{const event=JSON.parse(row.auditJson),config=JSON.parse(row.configJson);if(row.method==='AUTOMATIC'&&config.approval?.makerChecker!==false)return null;if(event.revisionId!==revisionId||event.decision!=='APPROVED'||event.method!==row.method||event.previousApprovedRevisionId!==row.previousApprovedRevisionId||!Array.isArray(config.branchIds)||!config.branchIds.includes(branchId))return null;
   if(row.previousApprovedRevisionId!==null){const previous=db.prepare("SELECT 1 FROM loan_product_revisions r JOIN loan_revision_provenance p ON p.revision_id=r.id JOIN loan_product_audit_history a ON a.id=p.audit_id WHERE r.id=? AND r.product_id=? AND p.decision='APPROVED' AND a.product_id=r.product_id AND a.actor_id=p.decided_by AND a.created_at=p.decided_at AND json_extract(a.new_json,'$.revisionId')=r.id AND json_extract(a.new_json,'$.decision')='APPROVED' AND json_extract(a.new_json,'$.method')=p.method AND ((p.method='MANUAL' AND a.action='REVISION_APPROVED') OR (p.method='AUTOMATIC' AND a.action='REVISION_AUTO_APPROVED'))").get(row.previousApprovedRevisionId,productId);if(!previous)return null}
   if(!actor.permissions.includes('loan_products.read.all')&&!config.branchIds.every((id:unknown)=>id===actor.branchId))return null;
   return {productId:row.productId,companyId:row.companyId,branchId,revisionId:row.revisionId,revisionNo:row.revisionNo,revisionState:row.revisionState,createdBy:row.createdBy,reviewedBy:row.method==='MANUAL'?row.reviewedBy:null,reviewDecision:row.decision,approvalMethod:row.method,approvalActorId:row.decidedBy,approvedAt:row.decidedAt,previousApprovedRevisionId:row.previousApprovedRevisionId,approvalAuditId:row.auditId,configuration:config};
  }catch{return null}
 })();
}
