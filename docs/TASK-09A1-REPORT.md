# Task 09A.1 — backend hardening and verification

**Decision: PARTIAL. Router: NOT MOUNTED.** Acceptance is not complete. The test suite mounts the draft router only on an isolated test application using real staff authentication; the actual staff API does not expose it. No application UI or financial operations were added.

## 1. Migration audit

Migration 021 was already applied in development, so it was not edited. It defines company-scoped unique application references, foreign keys, scoped indexes, product and provenance IDs, a per-company sequence, seven permissions, append-only audit/status triggers, and immutable application binding fields. Ordinary foreign keys alone did not ensure that customer, branch, product, revision, provenance and audit belonged together, nor did 021 validate history transitions or protect document links from modification.

Added migration **022**, without rewriting existing records. It adds insertion guards for matching company, active customer and branch, current active product, approved revision/provenance and audit reference, snapshot/evidence consistency and assigned employee; transition/history validation; and document-link validation and immutability. These triggers do not retroactively validate any rows created before migration 022. The isolated v20-to-v22 migration test preserved fictional customer, product and historical revision bytes, verified no historical provenance was invented, seven permissions and foreign-key consistency. The running development database reports schema version 22. There is no claim that filesystem/database administrators cannot tamper with SQLite data.

## 2. Backend review and findings

- The draft uses strict schemas for creation, search, transition and link bodies; an invalid-ID guard was added for application detail/transition/document routes. Broader unexpected-query and malformed-input testing remains necessary.
- Creation, audit and initial history run inside an immediate SQLite transaction. Status and link writes also run inside immediate transactions. A deliberately injected audit failure rolled back application insertion and sequence increment in a test.
- **Unresolved authorization design:** `loan_applications.read.all` currently widens the branch predicate used for writes as well as reads. Its interaction with separate customer and product cross-branch permissions needs explicit review and tests before mounting. Application detail exposes a product configuration snapshot under application/customer read permissions, whereas the existing product endpoints have their own product-read policy; whether that is appropriate must be resolved without weakening product access controls.
- The application code writes status, audit and history together, but the database does not force a valid direct status update to be accompanied by a history row at transaction commit. Database guards are defense in depth, not a tamper-proof audit guarantee. Review direct-write and application-level failure scenarios.
- The tests use a deliberately minimal fictional revision fixture inserted directly into an isolated database; an end-to-end application-creation test using a complete product created and approved through the real product API remains necessary.

## 3. Exact revision binding

The draft starts `BEGIN IMMEDIATE`, checks customer, branch and assigned employee, invokes the existing resolver inside that transaction, validates terms, generates the reference, stores the revision ID, provenance revision ID, approval audit ID, configuration and evidence, and inserts audit/history before commit. A previous resolver API response is not used. The resolver checks current ACTIVE product, requested product/revision relationship, company, branch configuration, explicit approved provenance and corresponding audit/maker-checker details.

Tests covered a valid binding, wrong-product revision, inactive/archived product, historical unproven current revision, wrong provenance ID at insertion, stale revision following an edit, and unchanged existing snapshot after a later approved revision. Pending/rejected revision and manipulated provenance scenarios need further application-specific tests. Crucially, actual **multi-process product status/revision versus application creation races** remain untested, so the locking guarantee is not yet accepted.

## 4. Customer, KYC and document security

Application creation tests covered nonexistent, inactive, archived, wrong-branch and wrong-company customers. KYC reads use the existing `calculateKyc` function and are conditional on `kyc.documents.read`; no official identity verification or automatic KYC approval is performed. One test checks a rejected document is visible in authorized application detail and its storage key is not returned. Cross-customer linking is rejected; duplicate links are rejected; links refer to existing document rows rather than copying files. Full missing/rejected KYC combinations, history permissions, private file download denial and independent document permission permutations still need application-specific tests; existing private-document controls remain unchanged.

## 5. Draft transition matrix

| From | Allowed destinations |
|---|---|
| DRAFT | SUBMITTED, CANCELLED |
| SUBMITTED | UNDER_REVIEW, CANCELLED |
| UNDER_REVIEW | DOCUMENTS_REQUIRED, READY_FOR_REVIEW, REJECTED, CANCELLED |
| DOCUMENTS_REQUIRED | DOCUMENTS_SUBMITTED, CANCELLED |
| DOCUMENTS_SUBMITTED | UNDER_REVIEW, CANCELLED |
| READY_FOR_REVIEW | UNDER_REVIEW, REJECTED, CANCELLED |
| REJECTED, CANCELLED | none |

Tests cover representative invalid transitions, reason requirement, history sequence, terminal rejection and an optimistic status conflict. They do **not** cover every permitted and forbidden transition, all actor/timestamp/reason cases, or genuine multi-process status races.

## 6. Permissions

The isolated router tests use real login/session and RBAC. They exercise unauthenticated access, lack of application read/create/manage/submit/review/cancel, conditional grants for create/submit/review/cancel, and a wrong-branch creation attempt. `read.all`, manage's successful path, role revocation during an operation, all document permission combinations and all cross-company API operations are not fully tested. Product-read and customer-read permissions are additionally required in parts of the draft.

## 7. Transactions, references and concurrency

One test submits two creations and another submits conflicting status changes with `Promise.all` against one Node process and one SQLite connection. References differed and the stale status change returned a conflict. These are useful functional checks **not proof of true parallel SQLite writers**. The audit failure injection confirmed rollback of the sequence and application. Application-specific restart, independent connections/processes and product-change race tests are outstanding.

The existing loan-product multiprocess script initially failed because it asserted schema version 20. Its expected version was updated to 22 and it then passed concurrent migrations, product approval/proposal/status conflicts and restart. It does **not** exercise application creation or reference generation.

## 8. Test and build results

- New application-specific tests: **14 passed** (13 isolated router tests and 1 migration test). Several tests each cover multiple cases; they do not cover the full acceptance matrix.
- Existing backend regression tests: **61 passed**; full suite **75/75 passed**.
- Existing product multiprocess regression: **passed** after updating its schema-version assertion; it is not an application concurrency test.
- Full build: **passed**; server build also passed after the hardening changes. Vite still reports bundle-size and Zod annotation warnings.
- Full and production dependency audits: **0 vulnerabilities** at time of run.
- Existing browser suites were not rerun in this backend-only task. Previous-task results do not validate this task.

## 9. Remaining blockers / exposure decision

Before mounting: resolve cross-branch write and snapshot authorization design; review all endpoints and input/query handling; complete full permission, KYC/document and transition matrices; test pending/rejected/invalid provenance cases; run real multi-process concurrent creates, restart/rollback and application-versus-product status/revision races; verify exact snapshot binding using a fully configured product created and approved through the real product workflow; then rerun all regressions and audits. The router remains **unmounted** because these conditions are unmet.

Only fictional fixtures were used. There is no sanction, disbursement, repayment, collection, payment, ledger or production lending readiness claim. Real malware scanning, production key custody, legal/regulatory review and production deployment remain separate outstanding concerns.
