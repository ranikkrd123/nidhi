# Task 08B — loan product acceptance and hardening

## Decision: PARTIAL — conditionally suitable as a development foundation

The module is suitable as a **development-only foundation for designing the next phase**, subject to the controls below. It is **not yet a production-ready lending foundation**. In particular, a future application must explicitly bind an authorized ACTIVE product to the exact approved revision and preserve its financial terms; that integration does not exist or get implicitly enabled here. Further concurrency, accessibility, financial and institutional validation remain required. This is not financial, actuarial, tax, regulatory or production approval. No loan application, actual disbursement, payment, collection, overdue event or accounting posting was added.

## Endpoint audit

All loan routes pass through staff authentication and `loan_products.read`; the following additional controls apply:

| Operation | Additional controls / result |
|---|---|
| List, branches, category and metadata | Company scoped; list and branches apply branch permissions. List now filters and paginates on the server. |
| Create | `loan_products.manage`; strict configuration, branch, role and permission validation; transactional insert and audit. |
| Detail and preview | Visible current revision and branch scope; preview uses returned revision ID/state; strict inputs and no financial posting. An initial draft may have a PENDING current revision and is labeled as such, not as approved. |
| Update / submit revision | `loan_products.manage`; strict configuration and `baseRevisionId`, scope and archived/pending checks; transactional compare and append. |
| Activate / deactivate / archive | `loan_products.manage`; strict `baseRevisionId`, approved current revision, archived and pending checks; maker-checker as configured. |
| Approve | `loan_products.approve`; strict `revisionId`, visible current/pending scope, independent maker/checker, validation, immediate transaction and recheck. |
| Reject | `loan_products.approve`; strict `revisionId` and reason, scope, independent reviewer and conditional transactional update. |
| History / revision comparison | `loan_products.manage` **and** `loan_products.read.all` plus product scope. Configuration and audit records are displayed readably; raw audit data remains an optional expandable detail. |

Unknown request fields are rejected on create, update, preview, review, status actions and list filters. Authorization and company/branch filters execute server-side. SQL values are parameterized, sort columns are allowlisted, and search wildcards are escaped. Internal notes are withheld from users without manage permission. Pending-revision existence is no longer disclosed in list results when the user lacks scope to that pending configuration.

## Defects fixed

1. Listing had browser-only filtering/pagination. It now performs scoped SQL search, exact category, status, branch and mode filtering, allowlisted name/code/created/updated sorting with direction, validated page/page size and total metadata before returning a page. UI exposes the filters and pagination; category supports custom categories. Default page size is 10, maximum 100.
2. Review actions previously selected whichever revision happened to be pending when the request arrived. Approval/rejection now require the specific pending `revisionId`, recheck it transactionally, and return 409 for a stale revision. A maker cannot approve or reject their own pending revision.
3. A rejected initial draft could have its rejected current configuration submitted through a status action. Status changes now require a currently APPROVED revision; rejected drafts may be explicitly revised and independently reviewed, but cannot be activated as-is.
4. A stale edit/status action could use a product changed after the screen was opened. PUT and status mutations now require `baseRevisionId`; stale bases return 409. **This is a breaking API safety change**: existing external clients must supply the IDs. Approve and reject also now require the pending revision ID. See `docs/API.md`. Existing UI was updated; historical data was not modified.
5. Product-list contrast and font sizes were inadequate. Scoped styles improve readability. Dialog keyboard handling now supports focus containment, Escape and focus restoration; form heading order was corrected. Revision history now says 'reviewed by' rather than incorrectly calling every reviewer an approver.

## Revision consistency and limitations

The unique pending index and immediate SQLite transactions prevent a second pending revision and protect approval/proposal transitions. Tests cover concurrent same-process review requests, stale review IDs, stale base revisions, rejection with reason, immutable historical configuration through API calls, approved configuration remaining unchanged while a proposal is pending, and persistence after restart. This is not a cross-process stress or fault-injection proof of all possible races. Audit entries record changes and rejection reasons, but audit storage is **not independently verified or tamper-proof**.

The legacy revision state `SUPERSEDED` is used both for older approved revisions and rejected revisions; the existing audit history distinguishes actions, but state alone does not prove prior approval. The UI now labels the actor as reviewer. A future application must not infer historical approval solely from `SUPERSEDED`; explicit approval provenance and a durable exact revision reference must be designed and verified before use.

## Financial regression

Existing LEGACY_MONTHLY, ACTUAL_DAYS_V1 and ACTUAL_DAYS_V1 plus `chargeRulesV1` calculation paths were retained; no new financial conventions were introduced. Automated tests cover legacy and actual-day schedules, individual fees and taxes, hypothetical penalties, rounding, caps, reconciliation and validation. Versioned charge rules are opt-in and are not silently applied to historical fees. Preview is read-only in the reviewed route; regression assertions also verify product, revision and audit row counts are unchanged by a legacy preview. All monetary calculations remain Decimal.js-based. Reference arithmetic and unsupported cases remain documented in `docs/TASK-08A1-REPORT.md` and `docs/TASK-08A2-REPORT.md`.

## Accessibility and UI

Automated axe checks passed for the loan listing, populated product form and desktop/mobile product-detail dialog. Browser tests exercise Tab focus, Escape close and focus restoration, desktop/mobile views, creation, validation, preview, independent review, revision comparison, filters and restart persistence. These are scoped automated checks and basic keyboard tests, **not exhaustive accessibility, assistive-technology, visual or usability certification**. Loading, empty and server error messaging are present; the primary product and revision workflows do not require raw JSON.

## Verification and exact results

- Backend: **57 tests passed, 0 failed, 0 skipped**, across 6 test files. The 22 `staff.test.ts` tests are API/integration tests across the wider staff module; four of them directly cover loan product security, workflow or pagination. Separate loan-preview (13) and loan-charge (6) tests cover financial logic. These counts are included in the total, not additional tests.
- Browser: **3 of 3 existing browser scripts passed**: customer browser, customer workflow and loan product workflow. They are end-to-end scripts rather than individually counted test cases. Expected missing-photo 404s and deliberate negative-test 400s were logged. The customer test scanner is a deterministic test fixture, not a real malware scanner. Full suite passed before the final 'reviewed by' wording-only adjustment; client build passed afterward.
- Full build passed. Existing Vite large-bundle and Zod PURE-annotation warnings remain; after the final wording-only change the client build passed again.
- `npm audit` and `npm audit --omit=dev`: **0 vulnerabilities** at time of run.
- Tests did not alter historical product records to pass; tests use isolated fictional-data databases. No migration was needed.

## Files changed

`server/src/loan-products.ts`; `server/src/staff.test.ts`; `client/src/LoanProducts.tsx`; `client/src/staff.css`; `server/tests/loan-products-browser.mjs`; `docs/API.md`; this report. No database migration.

## Remaining blockers / cautions

- Exact approved-revision binding and proof of approval provenance for future applications must be designed and independently tested. A PENDING/SUPERSEDED draft is not an approved product; ACTIVE alone must not bypass revision validation.
- SQLite demo configuration is not an audited production transaction architecture. More multi-process concurrency and failure recovery tests are needed before financial operations; audit integrity is not tamper-proof.
- Existing financial conventions and fee/tax/penalty limitations remain experimental and require independent institutional, actuarial, tax and regulatory review. No approval is implied by successful tests.
- Full manual accessibility and assistive-technology review, production security assessment, real malware scanning, KYC/legal review and key custody/deployment controls remain outstanding. Existing large bundle warning remains.
