import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const migration=(name:string)=>readFileSync(resolve('migrations',name),'utf8');
it('preserves historical revision bytes and does not infer provenance across additive migrations',()=>{
 const d=new Database(':memory:');d.pragma('foreign_keys=ON');d.exec(migration('001_development_sqlite.sql'));d.exec(migration('018_loan_products.sql'));
 d.exec("INSERT INTO companies(id,legal_name) VALUES(1,'Test');INSERT INTO branches(id,company_id,code,name) VALUES(1,1,'B','Test');INSERT INTO users(id,company_id,branch_id,email,password_hash,status) VALUES(1,1,1,'fixture@example.test','fixture','ACTIVE');INSERT INTO loan_products(id,company_id,code,status,created_by) VALUES(1,1,'HIST','ACTIVE',1)");
 const raw='{ "branchIds" : [1], "legacy_field" : "untouched" }';d.prepare("INSERT INTO loan_product_revisions(id,product_id,revision_no,configuration_json,proposed_status,state,created_by,reviewed_by,reviewed_at) VALUES(7,1,1,?,'ACTIVE','APPROVED',1,1,CURRENT_TIMESTAMP)").run(raw);d.exec('UPDATE loan_products SET current_revision_id=7 WHERE id=1');
 const before=d.prepare('SELECT * FROM loan_product_revisions WHERE id=7').get();d.exec(migration('019_loan_revision_provenance.sql'));d.exec(migration('020_loan_provenance_guards.sql'));
 expect(d.prepare('SELECT * FROM loan_product_revisions WHERE id=7').get()).toEqual(before);expect((d.prepare('SELECT configuration_json AS config FROM loan_product_revisions WHERE id=7').get() as {config:string}).config).toBe(raw);expect((d.prepare('SELECT count(*) AS n FROM loan_revision_provenance').get() as {n:number}).n).toBe(0);
 expect(()=>d.prepare('UPDATE loan_product_revisions SET configuration_json=? WHERE id=7').run('{}')).toThrow(/immutable/);expect(()=>d.prepare("UPDATE loan_product_revisions SET proposed_status='DRAFT' WHERE id=7").run()).toThrow(/immutable/);expect(()=>d.prepare('DELETE FROM loan_product_revisions WHERE id=7').run()).toThrow(/cannot be deleted/);const audit=Number(d.prepare("INSERT INTO loan_product_audit_history(product_id,actor_id,action,new_json) VALUES(1,1,'CREATED','{}')").run().lastInsertRowid);expect(()=>d.prepare("INSERT INTO loan_revision_provenance(revision_id,decision,method,decided_by,decided_at,previous_approved_revision_id,audit_id) SELECT 7,'APPROVED','AUTOMATIC',1,created_at,NULL,id FROM loan_product_audit_history WHERE id=?").run(audit)).toThrow(/Invalid loan revision provenance/);d.close();
});
