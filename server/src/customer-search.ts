import {db} from './database.js';
import {privateIndex} from './private-documents.js';
import {StaffIdentity} from './staff-repository.js';
import {normalizePhone} from './customer-profile.js';
export type SearchOptions={q:string;page:number;pageSize:number;status:string;branch:number|null;archive:string;kyc:string;sort:string;direction:'asc'|'desc'};
export function searchCustomers(actor:StaffIdentity,o:SearchOptions,unlimited=false){
 const where=['c.company_id=?'];const params:(string|number)[]=[actor.companyId];
 if(!actor.permissions.includes('customers.read.all')){where.push('c.branch_id=?');params.push(actor.branchId||0)}
 if(o.branch){where.push('c.branch_id=?');params.push(o.branch)}
 if(o.status){where.push("(CASE WHEN c.lifecycle_state='INACTIVE' THEN 'INACTIVE' ELSE c.status END)=?");params.push(o.status)}
 if(o.archive==='archived')where.push('EXISTS(SELECT 1 FROM customer_archives a WHERE a.customer_id=c.id)');else if(o.archive==='active')where.push('NOT EXISTS(SELECT 1 FROM customer_archives a WHERE a.customer_id=c.id)');
 if(o.kyc){where.push('EXISTS(SELECT 1 FROM customer_kyc_documents d WHERE d.customer_id=c.id AND d.status=?)');params.push(o.kyc)}
 if(o.q){const escaped=o.q.replace(/[\\%_]/g,'\\$&');where.push("(c.full_name LIKE ? ESCAPE '\\' OR c.customer_no LIKE ? ESCAPE '\\' OR p.mobile_hash=? OR p.email_hash=?)");params.push('%'+escaped+'%','%'+escaped+'%',privateIndex('phone',normalizePhone(o.q)),privateIndex('email',o.q.trim().toLowerCase()))}
 const from=' FROM customers c LEFT JOIN customer_extended_profiles p ON p.customer_id=c.id WHERE '+where.join(' AND ');
 const total=(db.prepare('SELECT COUNT(*) AS n'+from).get(...params) as {n:number}).n;
 const order=o.sort==='number'?'c.customer_no':o.sort==='created'?'c.created_at':'c.full_name';const limit=unlimited?10000:o.pageSize;const offset=unlimited?0:(o.page-1)*o.pageSize;
 const rows=db.prepare(`SELECT c.id,c.customer_no AS customerNo,c.full_name AS fullName,c.branch_id AS branchId,CASE WHEN c.lifecycle_state='INACTIVE' THEN 'INACTIVE' ELSE c.status END AS status,c.created_at AS createdAt,EXISTS(SELECT 1 FROM customer_archives a WHERE a.customer_id=c.id) AS archived${from} ORDER BY ${order} ${o.direction==='desc'?'DESC':'ASC'},c.id ASC LIMIT ? OFFSET ?`).all(...params,limit,offset);
 return {customers:rows,total,page:o.page,pageSize:o.pageSize,truncated:unlimited&&total>limit};
}
