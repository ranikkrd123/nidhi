# Task 09A progress report

**Decision: PARTIAL — not ready for use.** The application router has deliberately not been mounted: the new workflow has not received its required security, transaction, concurrency or browser tests. No user-facing application UI exists yet. Do not treat this as completed loan application management.

## Audit and design

The pre-implementation audit and proposed lifecycle are in `docs/TASK-09A-IMPLEMENTATION-PLAN.md`. Existing customer access, KYC, product provenance and branch constraints must remain authoritative. No customer/product history was intentionally rewritten.

## Work in progress

- Additive SQLite migration `021_loan_applications.sql` adds application, status history, audit, existing-document linkage and company sequence tables, indices, explicit permissions and immutability triggers. The running development API has applied this migration; it is not a production deployment.
- `server/src/loan-applications.ts` contains an **unexposed, unvalidated draft** for scoped listing, creation, state changes, KYC display and existing-document linking. It must be reviewed and tested before mounting. Its `BEGIN IMMEDIATE` creation path attempts to resolve the current exact approved revision, validate customer and branch, and insert snapshots and creation audit in one transaction. This is a design in progress, not a verified guarantee.
- The product revision resolver has a separate application-creation capability path; its branch and permission behavior must be tested carefully without weakening the existing product-management path.
- The proposed lifecycle is DRAFT → SUBMITTED → UNDER_REVIEW, with DOCUMENTS_REQUIRED / DOCUMENTS_SUBMITTED / READY_FOR_REVIEW and terminal REJECTED or CANCELLED paths. Enforcement in the draft is not yet validated.

## Verification performed

- Existing backend suite: **61/61 passed**. These are existing tests, not acceptance tests for the new application workflow.
- Full client/server build passed before the draft router was unmounted. Existing Vite bundle-size and Zod annotation warnings remain.
- Full and production dependency audits: **0 vulnerabilities** at time of run.
- Existing browser regression scripts: **3/3 passed**; these do not cover the new application module. Scanner fixture is not a real malware scanner.

## Required before completion

1. Review migration and draft endpoint behavior, customer status/archive and tenant/branch enforcement, KYC and document permissions, event completeness, exact immutable evidence, concurrency and stale revision handling; fix defects found.
2. Implement accessible responsive listing, filters, creation, details, KYC, historical product snapshot and audit timeline.
3. Add independent application tests for all specified customer/product/provenance/status/permissions cases, revision or status races, concurrent creates and snapshot persistence. Add browser and migration regression coverage.
4. Re-run complete builds, backend and browser suites, concurrency tests and audits after final changes; document actual results and limitations.

This work does not implement loan sanction, disbursement, repayment, collections, payments or ledger posting. No production, legal, regulatory, actuarial, real identity verification or malware-scanner readiness is claimed.
