-- Loan accounts: paying out an approved sanction and collecting repayments. Forward-only.
-- A disbursement is requested by one staff member and decided by another (maker-checker). Approval
-- opens exactly one loan account for the sanction with a fixed repayment schedule. Repayments are
-- receipts allocated to installments; a receipt is never edited, only reversed by a second person.
-- Every table here is append-only: balances are always derived from the rows, never stored.
-- Amounts are decimal text with exactly two places; triggers compare them as whole paise.

CREATE TABLE loan_disbursement_requests (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  sanction_id INTEGER NOT NULL REFERENCES approved_sanctions(id),
  application_id INTEGER NOT NULL REFERENCES loan_applications(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  amount TEXT NOT NULL CHECK(amount GLOB '[0-9]*.[0-9][0-9]' AND amount NOT GLOB '*[^0-9.]*' AND length(amount)-length(replace(amount,'.',''))=1 AND CAST(amount AS REAL)>0),
  method TEXT NOT NULL CHECK(method IN ('CASH','BANK_TRANSFER','CHEQUE')),
  instrument_reference TEXT NOT NULL DEFAULT '' CHECK(length(instrument_reference)<=80),
  remarks TEXT NOT NULL CHECK(length(trim(remarks)) BETWEEN 3 AND 500),
  maker_id INTEGER NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 64),
  audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(maker_id,idempotency_key)
);
CREATE INDEX ix_loan_disbursement_requests_branch ON loan_disbursement_requests(company_id,branch_id,id DESC);
CREATE INDEX ix_loan_disbursement_requests_sanction ON loan_disbursement_requests(sanction_id,id DESC);

CREATE TABLE loan_disbursement_decisions (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL UNIQUE REFERENCES loan_disbursement_requests(id),
  decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED','WITHDRAWN')),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  remarks TEXT NOT NULL DEFAULT '' CHECK(length(remarks)<=500),
  audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK(decision<>'REJECTED' OR length(trim(remarks))>=3)
);

CREATE TABLE loan_account_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id), last_value INTEGER NOT NULL DEFAULT 0 CHECK(last_value>=0));
CREATE TABLE loan_receipt_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id), last_value INTEGER NOT NULL DEFAULT 0 CHECK(last_value>=0));

CREATE TABLE loan_accounts (
  id INTEGER PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  application_id INTEGER NOT NULL UNIQUE REFERENCES loan_applications(id),
  sanction_id INTEGER NOT NULL UNIQUE REFERENCES approved_sanctions(id),
  disbursement_request_id INTEGER NOT NULL UNIQUE REFERENCES loan_disbursement_requests(id),
  decision_id INTEGER NOT NULL UNIQUE REFERENCES loan_disbursement_decisions(id),
  account_no TEXT NOT NULL,
  principal TEXT NOT NULL CHECK(principal GLOB '[0-9]*.[0-9][0-9]' AND principal NOT GLOB '*[^0-9.]*' AND length(principal)-length(replace(principal,'.',''))=1 AND CAST(principal AS REAL)>0),
  total_interest TEXT NOT NULL CHECK(total_interest GLOB '[0-9]*.[0-9][0-9]' AND total_interest NOT GLOB '*[^0-9.]*' AND length(total_interest)-length(replace(total_interest,'.',''))=1),
  installment_count INTEGER NOT NULL CHECK(installment_count BETWEEN 1 AND 360),
  disbursed_on TEXT NOT NULL CHECK(disbursed_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(disbursed_on)=disbursed_on),
  method TEXT NOT NULL CHECK(method IN ('CASH','BANK_TRANSFER','CHEQUE')),
  instrument_reference TEXT NOT NULL DEFAULT '',
  terms_json TEXT NOT NULL CHECK(json_valid(terms_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,account_no)
);
CREATE INDEX ix_loan_accounts_branch ON loan_accounts(company_id,branch_id,id DESC);
CREATE INDEX ix_loan_accounts_customer ON loan_accounts(customer_id,id DESC);

CREATE TABLE loan_account_installments (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES loan_accounts(id),
  installment_no INTEGER NOT NULL CHECK(installment_no>=1),
  due_date TEXT NOT NULL CHECK(due_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(due_date)=due_date),
  principal_due TEXT NOT NULL CHECK(principal_due GLOB '[0-9]*.[0-9][0-9]' AND principal_due NOT GLOB '*[^0-9.]*' AND length(principal_due)-length(replace(principal_due,'.',''))=1),
  interest_due TEXT NOT NULL CHECK(interest_due GLOB '[0-9]*.[0-9][0-9]' AND interest_due NOT GLOB '*[^0-9.]*' AND length(interest_due)-length(replace(interest_due,'.',''))=1),
  UNIQUE(account_id,installment_no)
);

CREATE TABLE loan_repayments (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES loan_accounts(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  receipt_no TEXT NOT NULL,
  amount TEXT NOT NULL CHECK(amount GLOB '[0-9]*.[0-9][0-9]' AND amount NOT GLOB '*[^0-9.]*' AND length(amount)-length(replace(amount,'.',''))=1 AND CAST(amount AS REAL)>0),
  received_on TEXT NOT NULL CHECK(received_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(received_on)=received_on),
  method TEXT NOT NULL CHECK(method IN ('CASH','BANK_TRANSFER','CHEQUE','UPI')),
  instrument_reference TEXT NOT NULL DEFAULT '' CHECK(length(instrument_reference)<=80),
  remarks TEXT NOT NULL DEFAULT '' CHECK(length(remarks)<=300),
  posted_by INTEGER NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 64),
  audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,receipt_no),
  UNIQUE(posted_by,idempotency_key)
);
CREATE INDEX ix_loan_repayments_account ON loan_repayments(account_id,id DESC);

CREATE TABLE loan_repayment_allocations (
  id INTEGER PRIMARY KEY,
  repayment_id INTEGER NOT NULL REFERENCES loan_repayments(id),
  account_id INTEGER NOT NULL,
  installment_no INTEGER NOT NULL,
  principal_part TEXT NOT NULL CHECK(principal_part GLOB '[0-9]*.[0-9][0-9]' AND principal_part NOT GLOB '*[^0-9.]*' AND length(principal_part)-length(replace(principal_part,'.',''))=1),
  interest_part TEXT NOT NULL CHECK(interest_part GLOB '[0-9]*.[0-9][0-9]' AND interest_part NOT GLOB '*[^0-9.]*' AND length(interest_part)-length(replace(interest_part,'.',''))=1),
  UNIQUE(repayment_id,installment_no),
  FOREIGN KEY(account_id,installment_no) REFERENCES loan_account_installments(account_id,installment_no),
  CHECK(CAST(principal_part AS REAL)+CAST(interest_part AS REAL)>0)
);
CREATE INDEX ix_loan_repayment_allocations_installment ON loan_repayment_allocations(account_id,installment_no);

CREATE TABLE loan_repayment_reversals (
  id INTEGER PRIMARY KEY,
  repayment_id INTEGER NOT NULL UNIQUE REFERENCES loan_repayments(id),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),
  audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Append-only: nothing recorded here is ever changed or removed.
CREATE TRIGGER loan_disbursement_requests_no_update BEFORE UPDATE ON loan_disbursement_requests BEGIN SELECT RAISE(ABORT,'Disbursement requests are immutable'); END;
CREATE TRIGGER loan_disbursement_requests_no_delete BEFORE DELETE ON loan_disbursement_requests BEGIN SELECT RAISE(ABORT,'Disbursement requests are immutable'); END;
CREATE TRIGGER loan_disbursement_decisions_no_update BEFORE UPDATE ON loan_disbursement_decisions BEGIN SELECT RAISE(ABORT,'Disbursement decisions are immutable'); END;
CREATE TRIGGER loan_disbursement_decisions_no_delete BEFORE DELETE ON loan_disbursement_decisions BEGIN SELECT RAISE(ABORT,'Disbursement decisions are immutable'); END;
CREATE TRIGGER loan_accounts_no_update BEFORE UPDATE ON loan_accounts BEGIN SELECT RAISE(ABORT,'Loan accounts are immutable'); END;
CREATE TRIGGER loan_accounts_no_delete BEFORE DELETE ON loan_accounts BEGIN SELECT RAISE(ABORT,'Loan accounts are immutable'); END;
CREATE TRIGGER loan_account_installments_no_update BEFORE UPDATE ON loan_account_installments BEGIN SELECT RAISE(ABORT,'Repayment schedules are immutable'); END;
CREATE TRIGGER loan_account_installments_no_delete BEFORE DELETE ON loan_account_installments BEGIN SELECT RAISE(ABORT,'Repayment schedules are immutable'); END;
CREATE TRIGGER loan_repayments_no_update BEFORE UPDATE ON loan_repayments BEGIN SELECT RAISE(ABORT,'Repayment receipts are immutable'); END;
CREATE TRIGGER loan_repayments_no_delete BEFORE DELETE ON loan_repayments BEGIN SELECT RAISE(ABORT,'Repayment receipts are immutable'); END;
CREATE TRIGGER loan_repayment_allocations_no_update BEFORE UPDATE ON loan_repayment_allocations BEGIN SELECT RAISE(ABORT,'Repayment allocations are immutable'); END;
CREATE TRIGGER loan_repayment_allocations_no_delete BEFORE DELETE ON loan_repayment_allocations BEGIN SELECT RAISE(ABORT,'Repayment allocations are immutable'); END;
CREATE TRIGGER loan_repayment_reversals_no_update BEFORE UPDATE ON loan_repayment_reversals BEGIN SELECT RAISE(ABORT,'Repayment reversals are immutable'); END;
CREATE TRIGGER loan_repayment_reversals_no_delete BEFORE DELETE ON loan_repayment_reversals BEGIN SELECT RAISE(ABORT,'Repayment reversals are immutable'); END;

-- A request must describe one live sanction exactly, be made by staff of that branch, and be the only open one.
CREATE TRIGGER loan_disbursement_requests_guard BEFORE INSERT ON loan_disbursement_requests BEGIN
  SELECT RAISE(ABORT,'Disbursement request does not match the approved sanction') WHERE NOT EXISTS (
    SELECT 1 FROM approved_sanctions s WHERE s.id=NEW.sanction_id AND s.company_id=NEW.company_id AND s.branch_id=NEW.branch_id
      AND s.application_id=NEW.application_id AND s.customer_id=NEW.customer_id
      AND CAST(round(CAST(json_extract(s.snapshot_json,'$.terms.principal') AS REAL)*100) AS INTEGER)=CAST(round(CAST(NEW.amount AS REAL)*100) AS INTEGER));
  SELECT RAISE(ABORT,'A cancelled sanction cannot be disbursed') WHERE EXISTS (SELECT 1 FROM approved_sanction_cancellations c WHERE c.approved_sanction_id=NEW.sanction_id);
  SELECT RAISE(ABORT,'Disbursement maker must belong to the sanction branch') WHERE NOT EXISTS (
    SELECT 1 FROM users u WHERE u.id=NEW.maker_id AND u.company_id=NEW.company_id AND u.branch_id=NEW.branch_id AND u.status='ACTIVE');
  SELECT RAISE(ABORT,'This sanction already has a loan account') WHERE EXISTS (SELECT 1 FROM loan_accounts a WHERE a.sanction_id=NEW.sanction_id);
  SELECT RAISE(ABORT,'This sanction already has an open disbursement request') WHERE EXISTS (
    SELECT 1 FROM loan_disbursement_requests r WHERE r.sanction_id=NEW.sanction_id AND NOT EXISTS (SELECT 1 FROM loan_disbursement_decisions d WHERE d.request_id=r.id));
END;

-- Maker-checker: the maker may only withdraw; approval or rejection needs a different person of the same branch.
CREATE TRIGGER loan_disbursement_decisions_guard BEFORE INSERT ON loan_disbursement_decisions BEGIN
  SELECT RAISE(ABORT,'Disbursement request not found') WHERE NOT EXISTS (SELECT 1 FROM loan_disbursement_requests r WHERE r.id=NEW.request_id);
  SELECT RAISE(ABORT,'The maker cannot approve or reject their own disbursement request') WHERE NEW.decision IN ('APPROVED','REJECTED')
    AND EXISTS (SELECT 1 FROM loan_disbursement_requests r WHERE r.id=NEW.request_id AND r.maker_id=NEW.actor_id);
  SELECT RAISE(ABORT,'Only the maker can withdraw a disbursement request') WHERE NEW.decision='WITHDRAWN'
    AND NOT EXISTS (SELECT 1 FROM loan_disbursement_requests r WHERE r.id=NEW.request_id AND r.maker_id=NEW.actor_id);
  SELECT RAISE(ABORT,'Disbursement decision must come from staff of the same branch') WHERE NOT EXISTS (
    SELECT 1 FROM loan_disbursement_requests r JOIN users u ON u.id=NEW.actor_id AND u.company_id=r.company_id AND u.branch_id=r.branch_id AND u.status='ACTIVE' WHERE r.id=NEW.request_id);
  SELECT RAISE(ABORT,'A cancelled sanction cannot be disbursed') WHERE NEW.decision='APPROVED' AND EXISTS (
    SELECT 1 FROM loan_disbursement_requests r JOIN approved_sanction_cancellations c ON c.approved_sanction_id=r.sanction_id WHERE r.id=NEW.request_id);
END;

-- An account exists only as the result of an approved request, and repeats that request exactly.
CREATE TRIGGER loan_accounts_guard BEFORE INSERT ON loan_accounts BEGIN
  SELECT RAISE(ABORT,'A loan account requires an approved disbursement request') WHERE NOT EXISTS (
    SELECT 1 FROM loan_disbursement_requests r JOIN loan_disbursement_decisions d ON d.request_id=r.id AND d.decision='APPROVED' AND d.id=NEW.decision_id
    WHERE r.id=NEW.disbursement_request_id AND r.company_id=NEW.company_id AND r.branch_id=NEW.branch_id AND r.sanction_id=NEW.sanction_id
      AND r.application_id=NEW.application_id AND r.customer_id=NEW.customer_id AND r.method=NEW.method
      AND CAST(round(CAST(r.amount AS REAL)*100) AS INTEGER)=CAST(round(CAST(NEW.principal AS REAL)*100) AS INTEGER));
  SELECT RAISE(ABORT,'A cancelled sanction cannot be disbursed') WHERE EXISTS (SELECT 1 FROM approved_sanction_cancellations c WHERE c.approved_sanction_id=NEW.sanction_id);
END;

-- The schedule is written once, with the account, before any money is received.
CREATE TRIGGER loan_account_installments_guard BEFORE INSERT ON loan_account_installments BEGIN
  SELECT RAISE(ABORT,'Installment is outside the account schedule') WHERE NOT EXISTS (
    SELECT 1 FROM loan_accounts a WHERE a.id=NEW.account_id AND NEW.installment_no<=a.installment_count AND NEW.due_date>a.disbursed_on);
  SELECT RAISE(ABORT,'The schedule cannot change after repayments') WHERE EXISTS (SELECT 1 FROM loan_repayments p WHERE p.account_id=NEW.account_id);
  SELECT RAISE(ABORT,'Schedule principal exceeds the loan principal') WHERE
    (SELECT COALESCE(SUM(CAST(round(CAST(i.principal_due AS REAL)*100) AS INTEGER)),0) FROM loan_account_installments i WHERE i.account_id=NEW.account_id)
      + CAST(round(CAST(NEW.principal_due AS REAL)*100) AS INTEGER)
    > (SELECT CAST(round(CAST(a.principal AS REAL)*100) AS INTEGER) FROM loan_accounts a WHERE a.id=NEW.account_id);
END;

CREATE TRIGGER loan_repayments_guard BEFORE INSERT ON loan_repayments BEGIN
  SELECT RAISE(ABORT,'Repayment does not match the loan account') WHERE NOT EXISTS (
    SELECT 1 FROM loan_accounts a WHERE a.id=NEW.account_id AND a.company_id=NEW.company_id AND a.branch_id=NEW.branch_id AND NEW.received_on>=a.disbursed_on);
  SELECT RAISE(ABORT,'Repayments are posted by staff of the account branch') WHERE NOT EXISTS (
    SELECT 1 FROM users u WHERE u.id=NEW.posted_by AND u.company_id=NEW.company_id AND u.branch_id=NEW.branch_id AND u.status='ACTIVE');
END;

-- Money can never be allocated beyond a receipt's amount or beyond what an installment still owes.
CREATE TRIGGER loan_repayment_allocations_guard BEFORE INSERT ON loan_repayment_allocations BEGIN
  SELECT RAISE(ABORT,'Allocation does not belong to the receipt account') WHERE NOT EXISTS (SELECT 1 FROM loan_repayments p WHERE p.id=NEW.repayment_id AND p.account_id=NEW.account_id);
  SELECT RAISE(ABORT,'A reversed receipt cannot be allocated') WHERE EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=NEW.repayment_id);
  SELECT RAISE(ABORT,'Allocations exceed the receipt amount') WHERE
    (SELECT COALESCE(SUM(CAST(round(CAST(l.principal_part AS REAL)*100) AS INTEGER)+CAST(round(CAST(l.interest_part AS REAL)*100) AS INTEGER)),0) FROM loan_repayment_allocations l WHERE l.repayment_id=NEW.repayment_id)
      + CAST(round(CAST(NEW.principal_part AS REAL)*100) AS INTEGER)+CAST(round(CAST(NEW.interest_part AS REAL)*100) AS INTEGER)
    > (SELECT CAST(round(CAST(p.amount AS REAL)*100) AS INTEGER) FROM loan_repayments p WHERE p.id=NEW.repayment_id);
  SELECT RAISE(ABORT,'Allocation exceeds the installment principal') WHERE
    (SELECT COALESCE(SUM(CAST(round(CAST(l.principal_part AS REAL)*100) AS INTEGER)),0) FROM loan_repayment_allocations l
       WHERE l.account_id=NEW.account_id AND l.installment_no=NEW.installment_no AND NOT EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=l.repayment_id))
      + CAST(round(CAST(NEW.principal_part AS REAL)*100) AS INTEGER)
    > (SELECT CAST(round(CAST(i.principal_due AS REAL)*100) AS INTEGER) FROM loan_account_installments i WHERE i.account_id=NEW.account_id AND i.installment_no=NEW.installment_no);
  SELECT RAISE(ABORT,'Allocation exceeds the installment interest') WHERE
    (SELECT COALESCE(SUM(CAST(round(CAST(l.interest_part AS REAL)*100) AS INTEGER)),0) FROM loan_repayment_allocations l
       WHERE l.account_id=NEW.account_id AND l.installment_no=NEW.installment_no AND NOT EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=l.repayment_id))
      + CAST(round(CAST(NEW.interest_part AS REAL)*100) AS INTEGER)
    > (SELECT CAST(round(CAST(i.interest_due AS REAL)*100) AS INTEGER) FROM loan_account_installments i WHERE i.account_id=NEW.account_id AND i.installment_no=NEW.installment_no);
END;

-- A receipt is reversed by someone other than the person who posted it, newest receipt first.
CREATE TRIGGER loan_repayment_reversals_guard BEFORE INSERT ON loan_repayment_reversals BEGIN
  SELECT RAISE(ABORT,'Repayment not found') WHERE NOT EXISTS (SELECT 1 FROM loan_repayments p WHERE p.id=NEW.repayment_id);
  SELECT RAISE(ABORT,'A receipt cannot be reversed by the person who posted it') WHERE EXISTS (SELECT 1 FROM loan_repayments p WHERE p.id=NEW.repayment_id AND p.posted_by=NEW.actor_id);
  SELECT RAISE(ABORT,'Reversal must come from staff of the account branch') WHERE NOT EXISTS (
    SELECT 1 FROM loan_repayments p JOIN users u ON u.id=NEW.actor_id AND u.company_id=p.company_id AND u.branch_id=p.branch_id AND u.status='ACTIVE' WHERE p.id=NEW.repayment_id);
  SELECT RAISE(ABORT,'Only the latest receipt of an account can be reversed') WHERE EXISTS (
    SELECT 1 FROM loan_repayments p JOIN loan_repayments later ON later.account_id=p.account_id AND later.id>p.id
    WHERE p.id=NEW.repayment_id AND NOT EXISTS (SELECT 1 FROM loan_repayment_reversals x WHERE x.repayment_id=later.id));
END;

-- Once money is requested or paid out, the sanction and its application are settled facts.
CREATE TRIGGER approved_sanction_cancellations_disbursement_guard BEFORE INSERT ON approved_sanction_cancellations BEGIN
  SELECT RAISE(ABORT,'A disbursed sanction cannot be cancelled') WHERE EXISTS (SELECT 1 FROM loan_accounts a WHERE a.sanction_id=NEW.approved_sanction_id);
  SELECT RAISE(ABORT,'A sanction with an open disbursement request cannot be cancelled') WHERE EXISTS (
    SELECT 1 FROM loan_disbursement_requests r WHERE r.sanction_id=NEW.approved_sanction_id AND NOT EXISTS (SELECT 1 FROM loan_disbursement_decisions d WHERE d.request_id=r.id));
END;
CREATE TRIGGER loan_application_status_history_disbursement_guard BEFORE INSERT ON loan_application_status_history BEGIN
  SELECT RAISE(ABORT,'A disbursed application cannot change status') WHERE EXISTS (SELECT 1 FROM loan_accounts a WHERE a.application_id=NEW.application_id);
END;

INSERT INTO permissions(code,description) VALUES
 ('loan_accounts.read','View loan accounts, schedules and receipts'),
 ('loan_accounts.disburse.request','Request disbursement of an approved sanction'),
 ('loan_accounts.disburse.approve','Approve or reject a disbursement requested by someone else'),
 ('loan_accounts.collect','Post loan repayment receipts'),
 ('loan_accounts.reverse','Reverse a repayment receipt posted by someone else');
INSERT INTO role_permissions(role_id,permission_id) SELECT r.id,p.id FROM roles r CROSS JOIN permissions p WHERE r.code='ADMIN' AND p.code LIKE 'loan\_accounts.%' ESCAPE '\';
