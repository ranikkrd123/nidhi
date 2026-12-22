# Task 08C — approved revision integrity and provenance

## Decision: PARTIAL

New revision decisions have explicit, revision-linked provenance, and an authorized resolver fails closed unless the exact current revision of an ACTIVE product has valid approval evidence and branch/institution scope. Historical revisions without reliable evidence remain **HISTORICAL_UNKNOWN**, not retroactively approved. This is a development foundation only: historical remediation, full operational validation, crash/fault testing and production financial controls remain outstanding. No application, loan transaction or financial posting was implemented. No financial, actuarial, tax, regulatory or production approval is claimed.

## 1. Lifecycle audit

See `docs/TASK-08C-LIFECYCLE-AUDIT.md`. Before this task, a product had a current revision and a product status; revisions used PENDING, APPROVED and SUPERSEDED. Both an old approved revision and a rejected revision could be SUPERSEDED. Legacy reviewer/timestamp fields and old approval audit payloads do not consistently identify the exact decision and revision; they cannot safely establish universal approval provenance. Initial drafts can point to PENDING; rejection can leave the initial draft's current revision SUPERSEDED. A previously approved current revision remains unchanged when a later pending proposal is rejected.

## 2. Explicit provenance design

A separate `loan_revision_provenance` row records the exact revision, APPROVED or REJECTED decision, MANUAL or AUTOMATIC method, decision actor and timestamp, prior explicitly proven approved revision if known, and a unique exact audit reference. MANUAL means a separate reviewer; AUTOMATIC means maker-checker was disabled under the existing product policy and is **not** represented as independent review. Product detail and revision comparison expose decision, method and relevant timestamps/actor/reference. A PENDING revision is labeled PENDING; any old non-pending revision lacking a provenance record is labeled HISTORICAL_UNKNOWN.

Approval and rejection produce revision-ID-bearing audit events and provenance atomically with the state/pointer changes. Provenance insertion guards verify the revision, decision, actor, company, audit event, timestamp, decision method and prior-reference relationship. Revision configuration/identity and proposed status, provenance rows and loan audit rows have SQLite guards against ordinary update/delete. These constraints do not protect against a privileged database operator altering the schema or fabricating database records; **audit is not tamper-proof** and no external integrity certification is claimed.

## 3. Migrations and historical data

- `019_loan_revision_provenance.sql` adds the provenance table and immutable-row guards.
- `020_loan_provenance_guards.sql` adds proposed-status immutability and validates provenance inserts. This is a separate additive migration because 019 had already been applied in the development workspace before these extra guards were added.
- The migration runner now takes an immediate lock and re-reads `user_version` before each migration, with a 10-second busy timeout. It does not rewrite historical rows or populate inferred decisions. Schema version is 20.
- An isolated migration test verifies historical revision ID, all columns and exact JSON bytes remain unchanged, that no approval is backfilled, and that update/delete and forged-provenance guards reject invalid operations. Old ACTIVE products with unproven revisions cannot resolve until an explicitly recorded new revision is approved under the product's existing policy. No financial terms are silently rewritten.

## 4. Approved revision resolver

`resolveApprovedLoanRevision` and `GET /api/staff/loan-products/:productId/approved-revisions/:revisionId?branchId=...` require authenticated, active staff with `loan_products.read` and `loan_products.manage`; cross-branch access also requires `loan_products.read.all`. The service checks safe IDs, staff/company scope, active branch, requested product and exact revision association, ACTIVE/non-archived product, equality with the product's **current** revision, APPROVED state, explicit APPROVED provenance, matching decision actor/company and exact audit event/reference, method consistency, prior-provenance relationship and branch configuration. A pending proposal does not replace the current approved revision. Pending, rejected, historical unknown, superseded, wrong-product, wrong-company, wrong-branch, inactive/archived and manipulated revision requests fail closed.

A successful result includes exact revision identity, review decision/method/actor information, approval timestamp, previous proven approved revision, audit ID and approved configuration. The endpoint is a no-store **point-in-time read**, not a reservation or loan application. A future financial operation must re-resolve and persist the exact revision inside its own properly locked transaction; an earlier read alone cannot prevent a subsequent product change.

## 5. Security, compatibility and concurrency verification

- Tests cover unauthenticated and unprivileged staff, branch and institution restrictions, mismatched product/revision, unknown historic provenance, pending/rejected revisions, archived products, stale review IDs, explicit manual/automatic decisions, previous-approved links, audit references and revision configuration immutability. A test directly manipulates a rejected test revision's state/current pointer and confirms its REJECTED provenance still prevents resolution; this is not a claim that arbitrary privileged database tampering is prevented.
- Existing financial preview tests for legacy monthly, actual-day and charge rules continue to pass. No financial calculation convention was changed.
- Same-process integration tests and an isolated **two-API-process, one-SQLite-file** script cover simultaneous approval requests (one success/one conflict), simultaneous proposals (one pending/one conflict), a status-change request racing approval, stale IDs, normal server restart with a pending revision, and subsequent exact revision resolution. Two independent migration processes also successfully initialized a shared empty database in the test. The multiprocess check is repeatable with `npm run test:loan-multiprocess -w server`.
- These tests do not simulate abrupt power loss, disk corruption, arbitrary process termination inside a commit, all scheduling interleavings, or production load; SQLite locking/WAL and 10-second busy timeout are not a production-grade concurrency guarantee.

## 6. Results

- Backend: **61 tests passed, 0 failed, 0 skipped**, across 7 files, including 25 staff/API integration tests and one isolated migration test (included in the total).
- Existing browser suites: **3 of 3 scripts passed**, including the loan workflow, scoped desktop/mobile axe checks, review, persistence and new approved-revision endpoint/provenance checks. Expected negative-test 400/401 and customer missing-photo 404 responses were logged. The scanner fixture is test-only and is not real malware scanning.
- Separate multiprocess script: **passed** as described above.
- Full server/client build: passed; existing Vite large-bundle and Zod annotation warnings remain. Full and production npm audits: **0 vulnerabilities** at time of run.
- The last backend-only change was an additional rejected-provenance manipulation regression test; backend tests were rerun afterward and passed. It did not change runtime or browser code.

## 7. Files and remaining blockers

New: migrations `019_loan_revision_provenance.sql`, `020_loan_provenance_guards.sql`; `server/src/loan-revision-resolver.ts`; `server/src/loan-migration.test.ts`; `server/tests/loan-provenance-multiprocess.mjs`; lifecycle audit and this report. Modified: `server/src/database.ts`, `server/src/loan-products.ts`, `server/src/staff.test.ts`, `client/src/LoanProducts.tsx`, `server/tests/loan-products-browser.mjs`, `server/package.json`, `docs/API.md`.

Before any actual loan workflow, a future task must define how unresolved historical products are formally reviewed, bind the exact eligible revision and decision evidence transactionally, independently validate financial/tax/regulatory conventions, and establish production-grade authorization, transaction, audit integrity, deployment, key custody and operational controls. Existing KYC/legal and real scanner blockers remain. No production or lending readiness claim is made.
