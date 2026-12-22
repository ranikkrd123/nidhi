import Database from 'better-sqlite3';
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {requireApplicationMigrationPreflight} from './loan-application-preflight.js';

// Local development only. SQLITE_PATH is resolved relative to the server workspace.
const path=resolve(process.env.SQLITE_PATH || 'data/finora.sqlite');
mkdirSync(dirname(path),{recursive:true});
export const db=new Database(path);
db.pragma('busy_timeout = 10000');
db.pragma('foreign_keys = ON');
// Concurrent first-time opens can race while switching the database to WAL.
// Retry only SQLITE_BUSY; other failures remain fatal and no migration is skipped.
for(let attempt=0;;attempt++){try{db.pragma('journal_mode = WAL');break}catch(error){if((error as {code?:string}).code!=='SQLITE_BUSY'||attempt>=9)throw error;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100)}}
const migrations=['001_development_sqlite.sql','002_portal_sqlite.sql','003_demo_workspace.sql','004_staff_access.sql','005_customer_permissions.sql','006_customer_audit.sql','007_private_documents.sql','008_customer_numbering.sql','009_customer_profiles_scanning.sql','010_customer_exports.sql','011_customer_status_history.sql','012_duplicate_review_audit.sql','013_customer_inactive_state.sql','014_workspace_security.sql','015_kyc_revisions_and_rules.sql','016_kyc_rules_audit.sql','017_revision_view_audit.sql','018_loan_products.sql','019_loan_revision_provenance.sql','020_loan_provenance_guards.sql','021_loan_applications.sql','022_loan_application_guards.sql','023_loan_application_atomic_history.sql','024_loan_application_assignment_history.sql','025_credit_assessment.sql','026_credit_review.sql','027_sanction_draft_revisions.sql','028_sanction_review_events.sql','029_portal_identity_link_requests.sql','030_portal_link_claim_audit.sql','031_sanction_approval_policies.sql','032_sanction_policy_activation.sql','033_sanction_approvals.sql','034_sanction_cancellation.sql','035_sanction_replacements.sql','036_sanction_replacement_guards.sql','037_replacement_withdrawals.sql','038_sanction_replacement_reassignments.sql','039_custom_roles.sql','040_portal_loan_requests.sql','041_loan_accounts.sql','042_open_portal_loan_requests.sql','043_staff_and_account_numbers.sql','044_portal_profiles.sql'];
while(true){
 const done=db.transaction(()=>{
  const version=db.pragma('user_version',{simple:true}) as number;
  if(version>migrations.length)throw new Error(`Unsupported SQLite schema version ${version}`);
  if(version===migrations.length)return true;
  if(version===22)requireApplicationMigrationPreflight(db);
  const sql=readFileSync(resolve('migrations',migrations[version]),'utf8');
  db.exec(sql);db.pragma(`user_version = ${version+1}`);return false;
 }).immediate();
 if(done)break;
}
