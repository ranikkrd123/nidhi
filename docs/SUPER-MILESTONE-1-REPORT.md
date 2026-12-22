# Super-Milestone 1 — lending and credit operations

**Decision: PARTIAL — NOT ACCEPTED.** This execution added and verified an assigned-to-me application review queue, but it did not complete the full lending system or the remaining Task 09A.4.5 acceptance gaps. It did not implement sanction, disbursement, loan accounts, repayment, collections, closure or accounting. Do not use this as an operational lending system or a production-readiness claim.

## Inspection and current state

Inspected the repository inventory, workspace scripts, current SQLite schema metadata, application router/UI, product provenance resolver, application migration preflight, architecture documentation and relevant 08C, 09A3 and 09A4.5 reports. This was a **targeted inspection, not a complete line-by-line review of the entire codebase or every historical report**; the user's complete-inspection requirement remains outstanding. Read-only inspection of the existing development database reported schema version **23** and **0 foreign-key-check violations**. No customer data or secrets were read into this report, and no live data was altered.

The older `docs/ARCHITECTURE.md` describes MySQL and is stale: the current explicitly user-authorized development implementation uses SQLite. `institution_profiles` has type values NIDHI, NBFC, COOPERATIVE and MFI, but a stored type alone is not legal authorization and current operational product-permission controls for these institutions are not complete. Existing company fields continue to protect institution boundaries; this work did not introduce multi-institution SaaS functionality or remove isolation.

## Implemented in this execution

- **Assigned-to-me review queue** in the existing staff loan-application register. A checkbox combines with the existing server-side search, filters and pagination. It applies to the authenticated staff member, not a caller-supplied user ID; changing it resets pagination.
- The list query applies the assignee predicate **in addition to** existing company, application-branch, customer-branch and RBAC restrictions. It does not change assignments or grant review/write authority. The application remains a non-financial request.
- Existing routes are extended additively: `POST /api/staff/loan-applications/search` accepts optional `assignedToMe: boolean`; `GET /api/staff/loan-applications` also accepts literal `assignedToMe=true|false`. Omission/false preserves prior results; malformed values fail validation. Existing `loan_applications.read` and `customers.read` permissions remain required.
- No schema migration, new permission, financial calculation, payment, loan account, journal or financial record was added. Existing application creation can assign an eligible same-branch staff member; **assignment change, assignment history and management UI are not implemented**.

## Files changed

- `server/src/loan-applications.ts` — validated self-assignment search filter with server-side scope.
- `client/src/LoanApplications.tsx` and `client/src/loan-applications.css` — functional accessible-label checkbox and styling.
- `server/src/loan-applications.test.ts` — backend scope, malformed filter and branch-denial regression.
- `server/tests/loan-application-gate.spec.mjs` — registered real-browser queue test.
- `docs/API.md` — additive API contract and exposure restrictions.
- This report.

No migration was added; schema version remains 23.

## Verification performed

Runs were separate to reduce resource contention. Only fictional data was used in isolated automated tests.

- **Backend:** `npm test` — **93/93 registered Vitest tests passed** in 10 files. The new queue test verifies self-only matching for two different assignees, literal GET value, malformed input and branch denial.
- **Registered browser:** `npm run test:application-gate -w server` — **5/5 registered Playwright cases passed**. The added case creates two differently assigned fictional applications using real development APIs, toggles the UI checkbox, verifies the correct list and restores it; it also checks server filtering and malformed input. The pre-existing cases exercise the lifecycle matrix and historical-document permissions.
- **Standalone application browser:** `npm run test:application-browser -w server` — **1 standalone script / 1 journey passed**, including existing axe scans. It is not counted as a registered test case.
- **Existing customer/product browser regression:** `npm run test:e2e -w server` — **3/3 standalone scripts passed**. Expected negative-path 400/401/404 logging occurred.
- **Concurrency:** `npm run test:application-multiprocess -w server` passed held-lock and independent-process regressions; `npm run test:loan-multiprocess -w server` passed. These are backend scripts, not browser cases. They do not verify new financial transactions, because none were implemented.
- **Exposure:** `npm run test:application-exposure -w server` passed authenticated development and unmounted production/unset-environment cases. The persistent preview environment was not changed.
- **Build:** `npm run build` passed server and client; existing Rollup Zod-comment and bundle-size warnings remain.
- **Audits:** `npm audit` and `npm audit --omit=dev` — **0 vulnerabilities** each.

Financial calculation evidence: **not applicable to this change**. Existing product preview tests passed in the backend suite; those previews are not independently validated operational lending calculations or proof of ledger reconciliation.

## Reused features and limitations

Reused the existing authenticated staff portal, real application search/listing/detail/lifecycle, immutable product-revision binding, product preview, customer KYC and document quarantine controls. KYC is internal information, not external identity verification. The scanner test fixture is not a real scanner. Existing audit protections are not a claim of tamper-proof operation against database administrators.

Task 09A.4.5 remains **PARTIAL**: see its report for incomplete permission combinations, joined-data/inference coverage, document UI cases and manual accessibility. The queue itself is not a complete assignment workflow or an independently verified credit-review process. Income/financial assessment, configurable credit rules, review notes, resubmission tracking at application level, sanction/acceptance/revisions, disbursement, loan servicing, repayment, collections and closure remain unimplemented.

A functioning financial lifecycle requires, before any real posting, an approved institution-specific product/authority and accounting-event policy; independently verified decimal calculations, rounding and schedules; atomic balanced journal integration with idempotency and reversal; and security, legal, regulatory and operational review. The requested sequencing places the genuine ledger in Super-Milestone 3, while Super-Milestone 1 requires reconciled financial operations. That dependency remains unresolved; this execution did not create non-ledger-backed financial transactions or simulate successful external movement. No claim is made that all financial design questions are answered.

## Program status

| Super-milestone | Decision | Status |
|---|---|---|
| 1 — Lending and credit | **PARTIAL** | Review queue added; major application acceptance and all operational lending stages outstanding. |
| 2 — Deposits, savings and microfinance | **PARTIAL — NOT STARTED** | Not executed; product legality/authority must be assessed per institution. |
| 3 — Accounting and ledger | **PARTIAL — NOT STARTED** | No balanced posting engine or reconciliation was implemented. |
| 4 — Organization and portals | **PARTIAL — NOT STARTED** | Existing customer/staff/public components were preserved, not accepted as complete. |
| 5 — Integration and release | **PARTIAL — NOT STARTED** | PostgreSQL migration, security, financial, accessibility, legal and operational release gates remain. |

There was no public deployment, no persistent preview environment change, no production route enablement, and no real customer or financial data used in the tests.
