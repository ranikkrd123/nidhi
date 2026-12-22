# Sanction engine — last gaps continuation

**PARTIAL — NOT ACCEPTED.** Replacement reassignment and the continuous UI-only journey were not implemented. Deterministic two-order race/rollback coverage remains incomplete. No production-readiness claim is made.

## Replacement reassignment — NOT IMPLEMENTED
No new migration or replacement endpoint was introduced in this continuation. Existing v37 withdrawal behavior and historical data remain intact. The technical obstacle is concrete: migration 035 makes the original request's source sanction and original target unconditionally unique; migration 036 requires the approved replacement link to match that original request and target; migration 037 forbids linking a withdrawn request. Simply inserting a new target into the old table, rewriting the old request, or linking a different target to the withdrawn request would violate these constraints or history.

A **possible, unimplemented design** would introduce forward-only immutable reassignment revisions, explicit active-target selection and separately guarded reassigned links, with cross-table duplicate/active-target/cycle checks and migration-preservation tests. It would also need the draft snapshot, approval transaction, cancellation, withdrawal, history APIs and UI to distinguish original requests from reassigned revisions. This has not been built or validated; it is not evidence that reassignment is impossible, only that no safe implementation is delivered here. Existing source/target uniqueness and validation triggers were not bypassed or weakened. Withdrawn original sanctions remain cancelled. Existing second-generation replacement and withdrawal evidence is documented in `SANCTION-FINAL-STABILIZATION-REPORT.md`.

| Requirement | Status |
|---|---|
| History-preserving forward-only reassignment | NOT IMPLEMENTED |
| Reassignment only after withdrawal and before target draft/workflow | NOT TESTED — operation unavailable |
| Immutable old targets/new revision, single active source, duplicate/cycle/scope guards | NOT TESTED for reassignment |
| Concurrent reassignment and withdrawal vs reassignment | NOT TESTED — operation unavailable |
| Existing withdrawal and replacement | PARTIAL — prior tests remain, not complete reassignment evidence |

## Return, correction and resubmission — PASS for tested API path
New, separately registered and individually executed test: `independently returns corrects resubmits and freshly approves an immutable draft` in `server/src/sanction-authorization-independent.test.ts`. It performs SUBMITTED → RETURNED → corrected draft revision → new workflow → two independent approvers → APPROVED. It checks old draft/event equality, denial of same-draft resubmission and old-workflow approval, new workflow's exact draft binding, immutable new draft, fresh approval events, snapshot IDs and linked audit events. Nested isolated savepoints demonstrate 409 denial for stale policy, inactive product and newer assessment before final approvals. The stale-product check uses product deactivation, while a separate existing independent test checks a changed approved product revision. Tests use a temporary database, fictional fixtures and HTTP handlers, not a browser journey.

Existing independently executed tests `rejected workflow denies duplicate and later approval without changing terminal history` and `cancelled workflow denies duplicate and later approval without changing terminal history` remain passing in the full suite. Cancellation is terminal for the particular workflow; a new workflow may be submitted after cancellation under the existing design.

## Populated multi-tenant queue — PARTIAL
New separately registered and individually executed test: `independently isolates populated keyset pages across two companies and four branches`. It creates authenticated users, real scoped products and applications for four scopes, then inserts **520 synthetic pending workflow rows**, 130 per scope, with per-scope policy activation and audit fixtures. It traverses every page for all four scopes and asserts exactly 130 unique scope-specific workflow IDs and application IDs; a cursor from one company/branch is reused by another user against a nonempty target scope, with only the target scope returned. The same registered case also checks malformed cursors, permission revocation and staff suspension between pages and higher-ID insertion behavior. Existing separately registered cases cover empty eligible page with a next cursor and policy deactivation between pages. The queue is a **live keyset view**, not a snapshot.

**Important limitation:** these are synthetic database-inserted queue workflows, including reused draft references; the workflow population is not 520 independently valid application/draft/approval journeys. The test is useful for query isolation, but does not satisfy the stronger requirement for fully realistic populated workflow fixtures and does not prove acceptance of all queue edge cases. Multiple checks in this case are not counted as separate independently registered tests.

| Queue criterion | Status |
|---|---|
| Two companies, four branches, >500 populated rows | PARTIAL — synthetic workflows, real scoped users/products/applications |
| Scope isolation on every page | PARTIAL — verified for synthetic rows in the four populated scopes |
| Cross-user cursor reuse against nonempty target | PARTIAL — one cross-company/branch pairing verified |
| Invalid/tampered cursors | PARTIAL — malformed strings tested; numeric cursors are positional, not authenticated tokens |
| Permission revocation and suspension between pages | PARTIAL — exercised in the populated synthetic fixture |
| New insertion between requests | PARTIAL — higher-ID insertion appears after refresh, not on older page |
| Empty eligible page with next cursor | PASS for earlier isolated synthetic fixture |
| Snapshot isolation | NOT IMPLEMENTED; live keyset view documented |

## Deterministic concurrency and rollback — PARTIAL
Existing two-process and exposure suites were rerun successfully. No new barrier implementation was added in this continuation. Results from the rerun and earlier report must not be read as proof of both orders:

| Race | Status | Evidence / missing proof |
|---|---|---|
| Approval vs policy deactivation | PARTIAL | This run approval 409/deactivation 201; prior run also observed 201/201. Neither outcome was forced by controlled sanction-specific commit barriers. |
| Approval vs permission revocation | PARTIAL | Revocation-first DB writer barrier, approval 403; permission change was not a competing HTTP endpoint and reverse order not demonstrated. |
| Approval vs suspension | PARTIAL | Approval 201/access change 200 observed; suspension-first order not forced. |
| Cancellation vs replacement | PARTIAL | Cancellation 201/replacement 404 observed; prior run saw 201/201. Both orders not forced. |
| Duplicate final approval retry | PARTIAL | Prior suite observes same record with 201/201 and one event/sanction; not all deterministic orders/audit invariants. |
| Competing replacement requests | PARTIAL | One 201/one 409 with one request/audit for tested target; no full forced-order and failure matrix. |
| Competing replacement approvals | PARTIAL | Prior process race checks one 201/one 409 and a rejected competing target; not forced both orders or exhaustive rollback. |
| Withdrawal vs reassignment | NOT TESTED — reassignment not implemented. |
| Injected rollback for every race | NOT TESTED — prior isolated failure injections cover selected operations only. |

## Continuous UI-only journey — NOT TESTED / NOT IMPLEMENTED
No new continuous UI-only Playwright journey was created. Existing separate customer/KYC, product and application browser suites pass, and the 14-case approval gate passes. Its final sanction/replacement case uses API setup for business records and restarts the test server, so it is not the requested continuous UI-only journey and cannot be cited as one. Unauthorized branch/company access was not demonstrated within such a journey. No claim is made that all necessary UI screens and steps are complete.

## Regression and preservation
- `npm test`: **154/154** registered cases, 12 files. The increase from 152 is exactly two separately registered tests: the lifecycle and the four-scope queue case; additional assertions within them are not counted separately.
- Both server and client builds passed. Client warnings remain for Zod PURE annotations and a chunk over 500 kB.
- `test:application-multiprocess`, `test:loan-multiprocess` and `test:application-exposure` passed. Customer/KYC/product e2e, application browser and application gate **14/14** passed sequentially. Existing gate is API-assisted, as above. Expected negative-scenario browser logs included 404 photo and 401/400 responses. Automated mock-scanner fixtures are not real ClamAV or identity verification; scoped axe runs are not accessibility certification.
- Persistent dev database: schema **37 before and after**, 63 tables, zero foreign-key violations. All pre-existing table row counts and sorted-row SHA-256 digests matched. Evidence: `stabilization-evidence/last-gaps-before.json`, `last-gaps-after.json`. These comparisons are not a backup or a full schema-metadata comparison. No database reset or recreation, historical record deletion or intentional mutation occurred.

## Exact files and migrations
Modified: `server/src/sanction-authorization-independent.test.ts`.
Created: `docs/stabilization-evidence/last-gaps-before.json`, `docs/stabilization-evidence/last-gaps-after.json`, `docs/SANCTION-LAST-GAPS-REPORT.md`.
Migration: **none in this continuation**; latest remains 037, final schema 37. No prior migration edited. Workspace is not a Git repository, so this list is based on recorded actions. The prior report lists earlier changes.

## Warnings and scope
No failed run occurred in this continuation. Previous failed initial runs and their corrections are recorded in `SANCTION-FINAL-STABILIZATION-REPORT.md`. The existing app remains development-only for the application router, with production/unset exposure tests passing. No offers, acceptance, PDFs, identity-provider integration, disbursement, repayment, transfers, settlement or ledger functionality was added.
