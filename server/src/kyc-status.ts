import {db} from './database.js';
export const kycTypes=['AADHAAR','PAN','PASSPORT','VOTER_ID','DRIVING_LICENCE','ADDRESS_PROOF','PHOTOGRAPH','OTHER'] as const;
type Status='NOT_SUBMITTED'|'SUBMITTED'|'UNDER_REVIEW'|'PARTIALLY_VERIFIED'|'VERIFIED'|'REJECTED'|'EXPIRED'|'RESUBMISSION_REQUIRED';
type Document={id:number;type:string;status:string;scanStatus:string;expiryDate:string|null;rejectionReason:string;resubmission:number};
export function calculateKyc(companyId:number,customerId:number,today=new Date().toISOString().slice(0,10)):{status:Status;reason:string;required:string[];missing:string[]}{
 const required=(db.prepare('SELECT document_type AS type FROM kyc_required_document_rules WHERE company_id=? ORDER BY document_type').all(companyId) as {type:string}[]).map(r=>r.type);
 if(required.length<2)return {status:'NOT_SUBMITTED',reason:'At least two required document types must be configured before internal KYC can be completed.',required,missing:required};
 const rows=db.prepare(`SELECT d.id,COALESCE(d.document_subtype,d.document_type) AS type,d.status,d.scan_status AS scanStatus,d.expiry_date AS expiryDate,d.rejection_reason AS rejectionReason,EXISTS(SELECT 1 FROM customer_kyc_resubmissions r WHERE r.document_id=d.id) AS resubmission FROM customer_kyc_documents d WHERE d.customer_id=? ORDER BY d.id DESC`).all(customerId) as Document[];
 const latest=new Map<string,Document>();for(const doc of rows)if(!latest.has(doc.type))latest.set(doc.type,doc);
 const missing=required.filter(type=>!latest.has(type));const docs=required.map(type=>latest.get(type)).filter((d):d is Document=>!!d);
 const result=(status:Status,reason:string)=>({status,reason,required,missing});
 if(!docs.length)return result('NOT_SUBMITTED','No required documents have been submitted.');
 if(docs.some(d=>d.resubmission))return result('RESUBMISSION_REQUIRED',`Resubmission requested for: ${docs.filter(d=>d.resubmission).map(d=>d.type).join(', ')}.`);
 if(docs.some(d=>d.status==='EXPIRED'||!!d.expiryDate&&d.expiryDate<today))return result('EXPIRED',`Expired required documents: ${docs.filter(d=>d.status==='EXPIRED'||!!d.expiryDate&&d.expiryDate<today).map(d=>d.type).join(', ')}.`);
 if(docs.some(d=>d.status==='REJECTED'))return result('REJECTED',`Rejected: ${docs.filter(d=>d.status==='REJECTED').map(d=>d.type+(d.rejectionReason?` (${d.rejectionReason})`:'')).join(', ')}.`);
 if(docs.some(d=>d.status==='UNDER_REVIEW'))return result('UNDER_REVIEW','A required document is under internal review.');
 const approved=docs.filter(d=>d.status==='VERIFIED'&&d.scanStatus==='CLEAN').length;
 if(approved===required.length&&missing.length===0)return result('VERIFIED','All required documents passed internal review. This is not official identity verification.');
 if(approved>0)return result('PARTIALLY_VERIFIED',missing.length?'Some required documents are internally approved; others are missing.':'Some required documents are internally approved; others remain pending.');
 return result('SUBMITTED',docs.some(d=>d.scanStatus!=='CLEAN')?'Required documents were submitted; one or more scans are pending or unavailable.':'Required documents were submitted and await internal review.');
}
