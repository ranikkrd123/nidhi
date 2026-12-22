# Task 09A.3 — backend acceptance and exposure gate

**Decision: PASS for the specified development-only backend gate. Production lending readiness: NOT CLAIMED.** The existing router is mounted in the actual staff API only when `NODE_ENV` is explicitly `development`; it is not mounted for production, tests, or an unset environment. The current port-3001 preview's API process has `NODE_ENV` unset, so its application route remains unmounted. No public deployment, real customer data, application UI, loan sanction, disbursement, repayment, collection, payments or ledger functionality was added.

## 1. Corrupted provenance

Nine fictional, independently corrupted fixtures were exercised through the isolated application API: wrong decision actor, actor from another company, wrong audit reference, mismatched revision ID, wrong method, invalid prior revision, rejected decision attached to an apparently approved revision, missing provenance and modified audit JSON. Each returned a safe conflict; application, application-audit, status-history and sequence counts were unchanged. Fixtures temporarily remove guards **inside a rolled-back isolated test savepoint** to represent already-corrupted historical data; actual migrations and live guards were not changed. This tests fail-closed application behavior, not resistance to an administrator who can alter SQLite files or triggers.

## 2. Cross-company security

A separate integration test creates products for two fictional institutions through the real product APIs. It rejects mixed customer/branch/product/revision combinations, an unexpected caller-supplied provenance ID, and a fictional corrupted company-B provenance attached to a company-A revision. Cross-company application list, search, detail, transition and document-link requests do not expose or modify the other institution's data. References are unique **within** a company, not globally; search tests use a distinct fictional customer name rather than assuming references differ across companies.

## 3. Deterministic concurrency, rollback and restart

`npm run test:application-multiprocess -w server` uses independent Node processes and independent connections to one isolated SQLite database. Explicit response/commit barriers exercise:

| Scenario | Observed result |
|---|---|
| A: deactivation first | Later application creation returned conflict. |
| B: application first | Creation succeeded; after deactivation its original revision and snapshot remained. |
| C: revision approval first | Later application bound the newly approved current revision. |
| D: application first | Later approval did not alter the application's earlier revision or snapshot. |
| E: failure after sequence allocation | Injected audit failure rolled back application, audit, history and sequence; the next successful create advanced the sequence once. |
| F: restart | One server restarted while the other remained online; reference, history, revision, provenance, audit reference, evidence and configuration persisted. |

The same script also exercises simultaneous creates and status changes, concurrent migration initialization, application/product status and branch races, and staff branch reassignment, permission revocation and suspension while a create waits on an independent write lock. SQLite serializes writers and is not a high-availability architecture. Race tests cannot prove behavior against arbitrary system failures or privileged tampering.

One later repeated race run initially failed because the test still expected the original rate after its deterministic scenario had changed the product. The router was immediately unmounted. The assertion was corrected to compare against the exact bound revision, and the multi-process test then passed repeatedly, including three consecutive runs, before remounting.

## 4. Migration 023 preflight

Migrations 021, 022 and 023 were preserved. The migration runner now invokes a read-only preflight **inside the same immediate transaction before upgrading schema 22 to 23**. It checks latest application status/history, history/audit association, customer/product/branch/company relationships, product revision/provenance/audit/configuration evidence, reference/sequence consistency, and document/link/audit relationships. On inconsistency it aborts migration with category counts and directs explicit remediation; it does not repair data. A customer moved to a different branch is conservatively flagged for review rather than silently reinterpreted.

A fictional v22 database with an existing application passed the preflight and upgraded without rewriting historical rows. Six separately corrupted categories were detected. A separate process proved that an inconsistent file remains at v22 and unchanged when automatic migration fails, while a clean file upgrades to v23. Databases already at v23 are not retroactively certified by this hook; independently run the preflight against a backup and investigate any reported counts before any further migration or operational use. The current development database was already on v23 and had zero applications at the previous check.

## 5. Authorization and input

Tests cover permission revocation, staff reassignment and suspension during lock contention; missing customer, product and document read; cross-company endpoints; restricted historical snapshots; malformed IDs; pagination limits; unexpected query/body fields; oversized inputs; invalid documents; and parameterized SQL-injection-shaped search. Application write access is limited to the staff member's own assigned branch, independently of `loan_applications.read.all`; both historical and current product branch eligibility are checked.

Historical product configuration and approval evidence require application/customer read plus `loan_products.read`, `loan_products.manage` and `loan_products.read.all`. KYC/document metadata require `kyc.documents.read`; history remarks require application manage or review. No private storage keys or file paths are returned. Permission and branch controls remain server-side.

## 6. KYC and document security

Application-specific tests cover missing, pending, internally verified and rejected KYC; multiple rejected documents; superseded document revisions; scan statuses PENDING, ERROR, UNAVAILABLE and INFECTED; denial of null scan status by the existing schema; unauthorized/cross-branch file access; cross-customer and duplicate link denial; link immutability; and history permission combinations. Non-clean documents remain quarantined by the existing file endpoint. KYC is an internal status, not official identity verification. The automated scanner fixture is not a real malware scanner.

## 7. Tests and builds

All runs below were performed separately rather than running all heavy suites together:

- Full backend: **89 passed, 0 skipped**: 28 application-specific and 61 existing non-application tests.
- Application-specific suite: **28 passed, 0 skipped** (25 router tests, two real-workflow integration tests, one migration/preflight test). Four test cases were added in 09A.3; the existing migration test was expanded. The corruption and status-matrix cases each contain multiple scenarios.
- Customer/KYC/staff regression: **25/25 passed**; this suite also includes loan-product tests and is already included in the full backend count.
- Loan preview/charges/product migration: **20/20 passed**, overlapping the full backend count; migration-specific subset **2/2 passed**.
- Application and product multi-process scripts: **passed**, separately from Vitest counts.
- Existing customer, customer-workflow and product browser scripts: **3/3 passed** after the development-only mount; these are not application UI tests.
- Full client/server build: **passed**, with existing Vite bundle-size and Zod annotation warnings. Full and production dependency audits: **0 vulnerabilities**.
- Exposure-gate script: **passed** using the real server entry point, real staff login/RBAC and real product workflow in isolated databases. An unauthenticated request was denied, an unauthorized officer was denied, a fictional application could be created by an authorized admin, the real server did not expose `/test-only/applications`, and the production-mode server did not mount the application router.

## 8. Exposure and limitations

The tested router uses the same `loanApplicationRouter(requireStaff, requirePermission)` service and real middleware in the development staff API. The conditional mount is explicit; setting `NODE_ENV=development` is required. The test-only server is under `server/tests` and is not imported by the actual entry point. The current preview remains unmounted because its API process does not set that environment variable. No public deployment was performed.

This pass is limited to the requested development backend gate. Real malware scanning, production key custody, deployment hardening, privacy/legal review and lending/regulatory approval remain separate blockers. Audit records are not claimed to be tamper-proof. The application UI is intentionally not implemented.
