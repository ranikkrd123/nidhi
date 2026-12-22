# Sanction lifecycle continuation from v27

**Overall: PARTIAL — NOT ACCEPTED.** This execution adds internal draft submission and a real checker review queue with return/reject/cancel, but does not complete sanction approval or customer acceptance. No approved sanction, customer identity link, acceptance or PDF was created. The work is development-only and not production ready.

## Status against requested modules

| Module | Result | Actual scope |
|---|---|---|
| Submission | **PARTIAL** | The existing latest immutable draft can be submitted by its maker to a distinct eligible same-branch checker. Live product, credit, recommendation, evidence, schedule, date and version checks are re-run. Unsupported product eligibility/required-document policies fail closed. This is internal review, not a finding of complete underwriting. |
| Approval queue | **PARTIAL** | Same-branch assigned-checker queue and visible count, with app reference, customer ID, principal, product ID, branch, maker and submitted time. It returns at most 100 visible items and reports truncation; it is not a complete approval queue or total count when truncated. |
| Maker-checker / decision history | **PARTIAL** | Maker cannot be assigned as checker and cannot return/reject; assigned checker may return/reject with reason, maker may cancel. Optimistic sequence, frozen draft, immutable events and atomic app audit are implemented. `APPROVED`, UNDER_REVIEW, approval levels, checker reassignment and automated EXPIRED are not implemented. |
| Approved sanction | **FAIL** | No approved record, sanction reference or approval action exists. Approval input is rejected; no workflow represents a draft as sanctioned. |
| Portal identity linking and customer acceptance | **FAIL** | Existing portal sessions are separate; inspection found no verified portal-user-to-loan-customer link. A secure linking foundation was **not implemented in this execution**. No offer, acceptance, decline or staff-proxy acceptance is enabled. Email similarity is not used. |
| Sanction PDF | **FAIL** | No approved-record PDF or generation history implemented or tested. |
| Frontend | **PARTIAL** | Real UI for submit, assigned checker queue, return/reject/cancel and history; no approval, customer offer, acceptance or PDF screens. |
| Financial safety | **PASS — this increment only** | No disbursement, repayment, bank transfer, receipt or ledger posting was added or simulated. This is not evidence of a complete financial lifecycle. |

## Files and migration

Created `server/migrations/028_sanction_review_events.sql`, `server/src/sanction-workflow.ts`, `client/src/SanctionReview.tsx` and this report. Updated `server/src/database.ts`, `server/src/loan-applications.ts`, `server/src/sanction-drafts.ts`, `client/src/LoanApplications.tsx`, `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-gate.spec.mjs`, `server/tests/loan-application-multiprocess.mjs`, `server/tests/loan-provenance-multiprocess.mjs`, and `docs/API.md`. No files deliberately deleted. Workspace is not a Git working tree; the list reflects edits made in this execution.

Migration 028 adds `sanction_review_events`, two indexes, update/delete immutability triggers, and `sanctions.review` permission initially granted to ADMIN. Each submission or decision inserts a distinct application audit event and review event in the same SQLite immediate transaction. Existing draft snapshots are not mutated. A pending submission blocks a new draft; a returned/rejected/cancelled submission permits a new draft revision, not mutation of the submitted snapshot. Database administrators are not prevented from tampering with triggers or records.

The persistent SQLite database was **v27 before** and was observed at **v28 after** migration registration. A running development process appears to have applied migration 028 automatically; the exact triggering process is unknown. No reset or deliberate real customer/financial-record inspection occurred. Foreign-key check returned zero errors. An isolated test scenario applies 028 to fictional v27 application, profile, assessment, review and draft rows and compares them before/after; this is not proof of all production-data preservation. No preview configuration was intentionally changed and no public deployment occurred.

## Endpoints and controls

All routes remain under the development-only `/api/staff/loan-applications` router:

- `GET /sanction-queue` — current checker's assigned same-branch pending internal submissions.
- `GET /:id/sanction-review` — scoped immutable event history.
- `GET /:id/sanction-review-candidates` — eligible checkers with staff-read and proposal permissions.
- `POST /:id/sanction-review/submit` — existing draft ID/revision and assigned checker.
- `POST /:id/sanction-review/decision` — expected event sequence, decision and mandatory reason; accepts only return, rejection or cancellation.

Authentication, application/customer access, `sanctions.read`, credit, KYC-documents and product-read permissions are required. Submission additionally requires `sanctions.propose` and application-create; the draft maker, assigned checker eligibility and company/branch scope are checked again within the transaction. Checker actions require `sanctions.review` and exact assignment; maker cancellation requires `sanctions.propose`. Submission validates latest product approval/snapshot, assessment/profile, effective credit rule and consideration recommendation; reconstructs the schedule; checks dates, assessed installment and linked evidence scan status. Where configured KYC, required documents, credit-score or custom eligibility cannot be enforced, submission returns 422 rather than assuming compliance. `CREDIT_V1` is still only a two-rule screen and is not complete underwriting. A CLEAN scan status is not a claim that real malware scanning operated.

There is no approve endpoint, approved-record schema, customer acceptance endpoint or PDF endpoint. Required full approval, verified identity and customer workflows remain unfinished, rather than being represented as unavailable only because of an external dependency.

## Test evidence

- `npm test`: **104/104 registered Vitest tests passed** across 10 files. One new registered case covers auth/validation/no writes; an existing registered case was extended to check real submission, self-checker denial, stale product, injected audit failure rollback, duplicate submission, freeze, checker queue, unauthorized maker rejection, unsupported APPROVED input, return, duplicate decision and immutable events. These assertions are not separate registered cases.
- `npm run test:application-gate -w server`: **10/10 registered Playwright cases passed**. An existing case was extended to submit via the actual maker UI, sign in as a separate fictional checker, find the queue item and return it via UI. No new registered Playwright case is claimed.
- `npm run test:application-multiprocess -w server`: passed. Two independent servers raced the same submission and then the same return-versus-reject; each pair produced exactly one success and one conflict, with two review events and two audit events total. This is **not an approval race**; no approval was implemented.
- `test:application-exposure` and `test:loan-multiprocess`: passed. Production and unset-environment application router remained absent in the exposure harness. Existing product approval races are not sanction approvals.
- `test:application-browser`: one standalone application journey passed with existing axe scans; it did not audit the opened new review panel. Server/client builds passed; existing Rollup/Zod and large-bundle warnings remain.
- Isolated migration test includes a v27→v28 representative-data comparison inside an existing registered case; it is not counted as a new test case.

## Explicit NOT TESTED / known limitations

- Full approval, maker-checker approval separation, concurrent/duplicate approval, approved-record persistence, approval levels, EXPIRED processing, customer linking, customer authorization, acceptance/decline and PDF: **not implemented and not tested**.
- Full cross-branch/company matrix for new review endpoints, live permission revocation while a submission waits for a lock, product/config/date/evidence edge-case matrix, all cancellation/rejection UI paths, and all audit rollback points are not comprehensively tested. The prior draft tests include selected cross-branch/company denials; those do not prove the new queue matrix.
- The queue can still show a pending submission after its date passes; no automatic expiry event exists. The user must not interpret pending as a valid offer.
- Submission, queue and return UI are browser-tested; opened-panel dedicated axe, manual keyboard/screen-reader testing, customer/product standalone browser regressions and dependency audits were not rerun in this increment.
- A full institution-specific underwriting and verification policy, verified portal identity relationship, legal authority, real scanner, key custody, accounting foundation and payment-provider confirmation remain unresolved. No production readiness, independent identity verification or tamper-proof audit claim is made.
