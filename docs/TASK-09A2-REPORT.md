# Task 09A.2 — backend security closure and multi-process verification

**Decision: PARTIAL. Actual staff API router: UNMOUNTED.** Significant hardening and tests were completed, but the full mandatory acceptance matrix has not been demonstrated. The isolated test harness mounts the router only on a separate test application. No application UI or financial operations were added.

## 1. Cross-branch security

`loan_applications.read.all` is now used only by the read scope. Creation requires the employee's assigned branch to equal the application/customer branch. Status and document writes require that same branch, the customer to remain in it, a matching historical product branch, and current product configuration to still allow it; existing product-read branch scoping is retained. Required operation-specific permissions remain in force. Write transactions re-read the session, staff status, branch assignment and permissions under the SQLite write lock, so stale request identity cannot authorize a write after a committed change.

Tests exercised cross-branch read with both application and customer cross-branch read permissions, denial without customer cross-branch read, cross-branch create/status/cancel/document write denial, a non-existent edit endpoint, and cross-company customer and application denial. The module currently has **no application edit endpoint**; requests to edit return 404. There is no separate multi-branch write grant: writes are limited to the employee's assigned branch.

## 2. Snapshot and response authorization

- Application/customer read permissions are both required for listing or detail; requested principal and term are application fields, not a product snapshot.
- KYC and document metadata require `kyc.documents.read`; document file access remains in the existing private-document module.
- Full historical product snapshot, product revision/provenance/audit references and approval evidence require **all three** `loan_products.read`, `loan_products.manage` and `loan_products.read.all`, in addition to application/customer read. This conservative policy matches the sensitivity of historical product revisions. Eight combinations of those three product permissions were tested.
- Status remarks are returned only to application reviewers or managers. Product internal notes are included only with the protected full snapshot. Storage keys and file paths are not returned.
- List responses no longer return product revision IDs. The application reference, customer name/number, product ID, branch, status, amount and requested term remain visible to an authorized scoped application/customer reader.

## 3. Real product workflow integration

An isolated integration test creates a complete fictional product via the real product API, rejects maker self-approval, uses a second reviewer to approve creation and activation, and creates the application with the isolated application router. It verifies exact revision/provenance/audit references and complete configuration snapshot. It then approves a later product revision and verifies that the old application retains the original snapshot. Pending, rejected, inactive and archived cases are also exercised via the real product workflow. Separate application tests cover an unproven historical revision, wrong product and invalid provenance reference at the database boundary.

A deliberately corrupted pre-guard provenance record has **not** yet been exercised end-to-end through the application API, and cross-company product-ID combinations need additional application-specific tests.

## 4. Multi-process and transaction results

`npm run test:application-multiprocess -w server` passed using two separate Node server processes and SQLite connections against one isolated test database. It covers simultaneous migrations, simultaneous creates with distinct references, competing status transitions, product revision approval versus application creation, deactivation approval versus creation, product branch reassignment approval versus creation, staff-branch reassignment while creation waits on a write lock, and process restart/persistence including a subsequent reference allocation. Successful creation in the approval/deactivation race is checked against the bound historical revision/provenance/snapshot; conflicts fail safely. The script uses actual product APIs and a test-only router entry point.

The product multiprocess regression also passed. Concurrent `Promise.all` unit requests are not counted as multi-process evidence. Race scheduling does not guarantee that every possible ordering was observed, and forced both-order tests plus a multi-process failure/rollback-and-restart test remain outstanding. SQLite's single-writer lock and busy timeout limit throughput and do not constitute a production deployment or high-availability guarantee.

## 5. Permission and session tests

Application-specific tests exercise read, create, manage/document linking, submit, review, cancel and read.all; denial when product read, customer cross-branch read or document read is missing; revoked role permission; suspended staff; expired session; unauthenticated access; cross-branch and cross-company access. Snapshot permissions were tested across all eight relevant product-permission combinations. These are not an exhaustive Cartesian product of every role, permission, session state, branch and endpoint. In particular, further independently constructed permission/session-revocation race tests are required before exposure.

## 6. KYC and documents

Application tests exercise authoritative KYC missing, pending, internally verified and multiple-rejected results; no official identity verification is claimed. Tests check cross-customer link denial, cross-branch private file denial, duplicate link denial, existing-document linkage, superseded revision exclusion, link immutability, document permission denial and storage-key omission. The repository represents older document versions as superseded revisions; no separate document-archive concept was introduced. More combinations of historical-document permissions, scanning states and unauthorized download paths should be tested. No files are duplicated by the link operation.

## 7. Status, migration and integrity

The complete 8×8 permitted/forbidden transition matrix was exercised, checking persisted status, history actor/timestamp/audit and successful-transition details. Cancellation, rejection and document requests require reasons. An injected history failure verified rollback of the status and audit; an independent multi-process test exercised conflicting updates.

Migrations 021 and 022 remain unchanged. Additive migration **023** moves the application status update into an `AFTER INSERT` status-history trigger and rejects direct updates without the matching latest history/audit record. The API writes history and audit inside the same immediate transaction. Migration regression creates a fictional v22 application, upgrades to v23 and verifies unchanged application/history and historical customer/product records; direct unaudited status update is denied. The running development database reports schema 23 with zero application rows and therefore zero existing status/history mismatches. Migration 023 does not retroactively repair or certify arbitrary existing databases; pre-upgrade integrity checks would be needed where application rows exist. No protection against privileged database/file tampering is claimed.

## 8. Input audit

Application IDs and pagination are strictly validated; unexpected query parameters on mutation/detail routes and unknown body fields are rejected. Search uses parameters and escaped LIKE input. Tests include invalid IDs, pagination/status, oversized remarks, unexpected fields and an SQL-injection-shaped search. This is not yet an exhaustive malformed-input matrix for every endpoint and parameter.

## 9. Test counts and regression

- **24 application-specific Vitest tests passed:** 22 router tests, one real product workflow integration test and one migration test. Of these, **10 test cases are new in 09A.2**; the previous migration test was also expanded. One matrix test covers 64 source/destination pairs.
- **61 existing non-application backend tests passed; 85/85 total.**
- Application multi-process script: passed, reported separately from Vitest counts. Existing product multi-process script: passed.
- Existing customer/workflow/product browser regressions: **3/3 passed**; these are not application UI tests. A deterministic scanner fixture is not real malware scanning.
- Full server/client build passed. Full and production dependency audits each reported **0 vulnerabilities**. Existing Vite bundle-size and Zod annotation warnings remain.
- One earlier full-suite run, executed simultaneously with build, browser and multiprocess tests, timed out in the application setup hook under load; 21 cases were skipped in that run. An isolated full rerun completed **85/85** without changing test assertions or timeouts.

## 10. Remaining blockers and exposure decision

The router remains unmounted until the remaining mandatory acceptance coverage is complete: end-to-end corrupted-provenance and cross-company product tests; exhaustive authorization and malformed-input combinations; deterministic coverage of both orderings and rollback/restart across independent writers; and additional document/history/scan authorization cases. A review of pre-existing application/history consistency is required before applying the migration to any database containing applications. Tests and security review must be rerun after any further changes.

No sanction, disbursement, repayment, collection, payments, bank integration, overdue processing or accounting was implemented. Production key custody, real malware scanning, legal/regulatory review and production lending readiness remain outside this work.
