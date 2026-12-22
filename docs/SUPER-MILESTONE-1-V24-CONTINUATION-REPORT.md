# Super-Milestone 1 — schema v24 continuation report

**Overall: PARTIAL — NOT ACCEPTED.** The requested complete lending and credit operations were not delivered. Safe non-financial work also remains; the lack of a ledger is not the only reason this execution is incomplete. No production-readiness claim is made.

## Baseline and inspection

Reviewed the 09A.4.5 and prior Super-Milestone 1 reports, application routes, UI, tests, migration registration and v21–24 application schemas/triggers, and existing customer, document, product and staff integration points. This was targeted inspection, not a verified exhaustive review of the entire repository. Before modifications the persistent SQLite `PRAGMA user_version` was **24**, migration 024 was registered, assignment history and its triggers existed, and `foreign_key_check` returned zero failures. The database uses `user_version`, not a separate migration-history table; this confirms the schema marker and objects, not an independently signed migration execution history. No real customer or financial records were inspected.

## Results by module

| Module | Status | Evidence / outstanding |
|---|---|---|
| Application management | **PARTIAL** | Existing application lifecycle and assignment preserved. Authorized same-branch managers can now view assignment history for rejected/cancelled applications without a reassignment form; own-branch open workload summaries are available. Synchronous in-flight guards and a live status message were added for tested actions. Complete permission/inference matrix, full history access policy, review notes, document resubmission tracking, accessibility and other requested gaps remain. |
| Credit assessment | **FAIL** | No persistent financial profile, DTI/LTV engine, rule execution, assessment snapshots or reviewer recommendation added. |
| Sanction/approval | **FAIL** | No sanction, letter, maker-checker or acceptance workflow added. Existing product approvals are not sanctions. |
| Accounting foundation | **FAIL** | No loan-event chart mapping, atomic balanced ledger, posting, reversal or reconciliation added. No claim of financial success. |
| Disbursement/provider | **FAIL** | No disbursement/provider-confirmation workflow or transfer implemented. |
| Loan account/servicing | **FAIL** | No operational loan account, schedule, interest accrual, repayment or statement implemented. |
| Collections/overdue | **FAIL** | No operational overdue, payment collection or waivers implemented. |
| Foreclosure/closure | **FAIL** | No settlement, closure reconciliation or certificate implemented. |
| Frontend and security as a complete milestone | **PARTIAL** | Only the application improvements described above are implemented; comprehensive security, isolation and accessibility are not accepted. |

## Changes made in this execution

- Updated `client/src/LoanApplications.tsx`: authorized terminal-status assignment history; workload panel backed by the server; synchronous guards for detail transition, assignment and document-link actions; live announcement for tested transition/assignment outcomes.
- Updated `server/src/loan-applications.ts`: `GET /api/staff/loan-applications/workload`, protected by existing application/customer read plus manage and staff read permissions, requires assigned branch and returns only same-company/same-branch open counts. `read.all` does not widen this workload endpoint. Customer and assignee joins also require the same company and branch; rows whose assigned staff/customer moved out of branch are deliberately excluded. Up to 200 reviewer rows are returned with explicit truncation metadata. Counts do not follow register filters.
- Updated `server/src/database.ts`: set SQLite busy timeout before WAL initialization and bounded retry of `SQLITE_BUSY` for concurrent first-time WAL initialization. Other errors remain fatal; no migration is skipped. One initial multiprocess run failed with `SQLITE_BUSY` during competing WAL initialization; after this change the application and product multiprocess scripts passed once each. This is useful regression evidence, not a proof that every startup race is eliminated.
- Updated `server/src/loan-applications.test.ts`: one registered case for workload arithmetic, unauthorized access, no-store, query rejection and terminal exclusion.
- Updated `server/tests/loan-application-gate.spec.mjs`: three registered cases covering history for both terminal statuses, real workload refresh, and rapid duplicate transition clicks with an intentionally delayed real server request. The latter checks one request and one status history entry, plus the live message. The two terminal statuses are scenarios inside one case, not two registered tests.
- Updated `docs/API.md`; created this report. No files intentionally deleted. This workspace is not a Git working tree, so a Git diff-based inventory is unavailable.

No schema migration was created or rerun, and no customer data was deliberately changed. After execution the persistent development SQLite database remained at **user_version 24**, with zero foreign-key-check failures. Existing development processes could normally open that database; no preview configuration was deliberately changed, no public deployment occurred, and application API mounting remains development-only. The v24 change from the prior execution is recorded in the preceding continuation report.

## Verification performed

| Check | Result |
|---|---|
| `npm test` | **95/95 registered Vitest cases**, 10 files passed after code changes. |
| `npm run test:application-gate -w server` | **9/9 registered Playwright cases** passed. |
| `npm run test:application-browser -w server` | **1 standalone journey** passed, including existing axe scans with no reported violations in tested views; it is not an accessibility certification. |
| `npm run test:application-multiprocess -w server` | One initial run failed on SQLite WAL initialization; **one subsequent run passed** after startup fix, including existing independent-process assignment and lifecycle races. |
| `npm run test:loan-multiprocess -w server` | **One standalone run passed** after startup fix. |
| `npm run test:application-exposure -w server` | Passed after changes: application router absent when `NODE_ENV` is production or unset. |
| Server and client builds | Passed separately; existing frontend Rollup/Zod comment and bundle-size warnings remain. |

Tests used isolated fictional data. The existing document test uses seeded CLEAN metadata rather than a real scanner. A delayed actual transition request was used for the double-click browser test; no success response was fabricated. The workload backend test verifies same-branch IDs and permission denial but does not exhaustively exercise cross-institution/branch corruption and every permission combination. Workload's opened panel did not receive its own axe scan. Prior `TASK-09A4-5-REPORT.md` limitations continue unless specifically resolved above.

## Formulas and accounting

The only new calculations are integer counts of open applications by current assigned reviewer, partitioned into draft, review (`SUBMITTED`, `UNDER_REVIEW`, `DOCUMENTS_SUBMITTED`, `READY_FOR_REVIEW`), and `DOCUMENTS_REQUIRED`. Rejected/cancelled applications are excluded. No monetary formula was added. Existing preview tests are not independent validation of operational servicing calculations. There is **no accounting integration, balanced journal, financial posting or reconciliation evidence** in this execution; the requisite work remains unimplemented. No bank transfer or payment success was simulated.

## Explicit NOT TESTED / blockers

- Full workload branch/company inference matrix, changed-permission races, pagination beyond 200, and exhaustive double-click handling for all actions.
- Manual keyboard traversal of all screens, screen-reader announcements, and accessibility of the opened new workload panel.
- Full role matrix, all joined-data isolation, application resubmission and document revision-history UI.
- Credit assessment, DTI/LTV, sanction and approval, acceptance, disbursement/provider results, schedules, payment allocations, servicing, overdue, waivers, foreclosure and closure: **not implemented and not tested**.
- Balanced loan-event journals, idempotent financial posting, atomic rollback and reconciliation: **not implemented and not tested**.
- Customer/product standalone browser regression and dependency audits were not rerun in this execution.
- The legal/operational controls, actual provider integration, real malware scanner, key management and institution-specific authorization needed for production remain unresolved. Audit triggers are not protection against a privileged database administrator.
