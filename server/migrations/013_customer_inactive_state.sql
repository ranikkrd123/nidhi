-- Preserve the existing customer status CHECK while tracking an independent inactive state.
ALTER TABLE customers ADD COLUMN lifecycle_state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(lifecycle_state IN ('ACTIVE','INACTIVE'));
CREATE INDEX ix_customer_lifecycle_branch ON customers(company_id,branch_id,lifecycle_state);
