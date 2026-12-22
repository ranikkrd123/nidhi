# Architecture and schema plan

## Boundaries
React/Vite → same-origin `/api` → Express REST → domain services → MySQL 8/InnoDB. UI, calculator domain logic and infrastructure are separated. For production use a reverse proxy, TLS, secure secrets management, a managed private MySQL instance, encrypted and tested backups and external observability. Node processes should be stateless. No alternate database is supported.

## Intended data model (not implemented except where explicitly noted)
The initial migration implements companies, institution_profiles, branches, users, roles, permissions, user_roles, role_permissions and customers. It does not enforce cross-company branch consistency; add composite keys and authorization checks before use. The following are planned entities, not existing database tables:
- Organization: institution_permissions, departments, financial_years.
- Authentication: user_sessions, refresh_token_families.
- Customer: customer_addresses, customer_kyc, customer_nominees, customer_bank_accounts, customer_documents.
- Loan: loan_products, loan_applications, loan_assessments, loan_approvals, loan_accounts, loan_schedules, loan_payments, loan_closures.
- Deposits: deposit_products, fd_accounts, rd_accounts, deposit_schedules, deposit_transactions, deposit_maturities, deposit_renewals.
- Field: villages, centres, borrower_groups, group_members, field_agents, field_assignments, collection_sessions, collection_items.
- Payments: financial_transactions, payments, payment_methods, receipts, refunds, reversals.
- Accounting: chart_of_accounts, journal_entries, journal_lines, bank_accounts, bank_transactions, reconciliations, cashbooks, accounting_periods.
- Compliance: compliance_rules, approvals, audit_logs, grievances, regulatory_reports.
- Communication: notifications, notification_templates, sms_logs, email_logs, outbox.

Schema for these needs detailed design, migrations, referential and isolation constraints, and review. Financial amounts must use DECIMAL(20,2), with explicit precision for rates, UTC timestamps and historical calculation-rule versions. Never convert decimal amounts to JS floating point in the posting engine. The calculator is only an indicative estimate.

## Posting invariants to implement
A service transaction locks relevant records, validates permission, branch, account status, product authority, period and idempotency key; creates immutable business transaction, balanced debit/credit lines and audit event; commits atomically. Enforce balance with a controlled posting procedure/service and restrict direct DB writes; MySQL CHECK cannot enforce cross-row sums. Corrections use linked reversals. Unique idempotency keys must bind to the request payload and scope. Never accept client-reported payment success: verify provider webhook signature, event state, amount and reference before posting. Use outbox delivery after commit. Concurrency and failure tests are mandatory.

## Security and regulatory design (planned)
Argon2id, short-lived access tokens, rotated hashed refresh tokens, revocation and session audit; least-privilege permissions and server-enforced customer ownership/branch assignment; CSRF controls for cookie credentials; restrictive CSP, validation, limits and upload inspection; KMS-managed encryption and minimised sensitive data. Authorizations for accepting deposits and lending are institution- and product-specific and must default to off, with approval evidence. Compliance rules require qualified review and periodic maintenance; configurations are not legal advice.

## Structure
`client/src` React app and design system; `server/src` Express and calculation example; `server/migrations` MySQL SQL; `docs` architecture, roadmap, ERD, API. Future: split client features and server domain, auth, infrastructure, repositories, routes and tests; add versioned migrations and development-only seeders.

## Design system
Deep navy #14243A, slate #64748B, emerald #10B981, background #F5F7FA, surface #FFF, border #E7ECF2. Restrained typography, 8px-based spacing, responsive sidebar, consistent rounded cards and muted borders. Current UI fonts use a Google Fonts import with sans-serif fallback.

## Deployment gates
No production deployment is authorized yet. Before release: implement and independently test auth/authorization, financial engine and journal invariants, migration rollback/forward strategy, backup and restore drills, infrastructure hardening, secret rotation, monitoring, rate limits, incident response, penetration testing, accessibility, compliance/legal review, and operational approval. TLS termination and MySQL private-network access are required; avoid exposing database and development servers publicly.
