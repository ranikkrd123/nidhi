# Sanction approval engine — final stabilization evidence

**PARTIAL — NOT ACCEPTED.** Critical gaps remain in target reassignment, independently verified multi-tenant pagination, complete deterministic concurrency/rollback coverage and the continuous UI-only journey. No production readiness is claimed. This report supersedes status claims in the earlier continuation report where explicitly updated below; prior details remain in `SANCTION-ENGINE-V37-CONTINUATION-REPORT.md`.

## Scope, changes and preservation
- Existing schema was 37 before this continuation and remains **37**. No new migration was created; migration 037 was implemented in an earlier continuation. No applied migration was edited and the persistent database was not reset.
- Captured read-only `stabilization-evidence/final-stabilization-before.json` and `final-stabilization-after.json`: all **63 existing tables** retained identical row counts and sorted-row SHA-256 digests; **0 foreign-key violations** before and after. This checks table row contents, not all schema metadata and is not a backup. No historical financial record was intentionally modified or deleted.
- Reviewed relevant sanction/replacement code, previous reports, migration inventory and live database. A complete line-by-line inspection of the entire codebase and every migration 001–036 is **not demonstrated**.
- `staff-repository.ts` access updates now use an immediate SQLite transaction, obtaining the writer lock before reading target state. This addressed an observed HTTP 400 under concurrent approval and suspension; it is not a proof of every concurrency schedule.
- Added process evidence for cancellation vs replacement, competing replacement during approval, policy deactivation, permission revocation, staff suspension and an approved second-generation replacement. Added isolated tests for ordered approval levels, product revision change, rejection/cancellation terminal paths and three queue scenarios.

## Independent authorization tests
All 15 requested scenarios have separately registered tests in `server/src/sanction-authorization-independent.test.ts`. All compare workflow, events, application audit and approved-sanction records before/after denial, and assert no approved sanction. All were run individually using Vitest `-t`; the revised missing-level and product-revision cases were rerun individually this continuation, and the other names were individually executed in the immediately preceding continuation. The whole file also passed in this continuation. Each operates on an isolated temporary DB and uses savepoints between cases. The fictional CLEAN document fixture is not a real malware scan.

| Scenario | Status | Exact test name and response |
|---|---|---|
| Wrong company | PASS | `wrong company denies without changing workflow, events, audit or approvals` — 404 |
| Wrong branch | PASS | `wrong branch denies without changing workflow, events, audit or approvals` — 404 |
| Suspended staff | PASS | `suspended staff denies without changing workflow, events, audit or approvals` — 401 |
| Revoked session | PASS | `explicitly revoked staff session denies without changing workflow, events, audit or approvals` — 401 after replaying the pre-logout cookie |
| Missing sanctions.approve | PASS | `missing sanctions.approve denies without changing workflow, events, audit or approvals` — 403 |
| Wrong configured role | PASS | `wrong configured role denies without changing workflow, events, audit or approvals` — 403 |
| Maker self-approval | PASS | `maker self-approval denies without changing workflow, events, audit or approvals` — 403 |
| Repeated approver | PASS | `same approver at a second level denies without changing workflow, events, audit or approvals` — 403 after first approval |
| Missing first approval level | PASS | `missing first approval level cannot be skipped without changing workflow, events, audit or approvals` — 403 for an actor eligible only at the second configured role, while the first level is pending |
| Inactive policy | PASS | `inactive policy denies without changing workflow, events, audit or approvals` — 409 |
| Changed policy revision | PASS | `changed policy revision denies without changing workflow, events, audit or approvals` — 409 after newer policy activation |
| Application changed | PASS | `changed application status denies without changing workflow, events, audit or approvals` — 409 after transition out of ready state; not an exhaustive test of every possible application edit |
| Assessment changed | PASS | `changed credit assessment denies without changing workflow, events, audit or approvals` — 409 after new assessment |
| Evidence changed | PASS | `changed evidence scan state denies without changing workflow, events, audit or approvals` — 409 for fictional CLEAN→INFECTED evidence |
| Product revision changed | PASS | `changed approved product revision denies without changing workflow, events, audit or approvals` — 409 after an actual new approved revision becomes current in the isolated DB |

A 16th authorization test, `invalidated approved product denies without changing workflow, events, audit or approvals`, checks inactive product separately. Assertions within tests are not counted as separate cases.

## Concurrency and transaction results
`npm run test:application-multiprocess -w server` passed after fixes. The suite starts two independent HTTP server processes on a shared temporary SQLite DB. A separate write-lock worker is used for permission revocation; it is **not** an HTTP revocation endpoint. Race results below are the observed executions, not proof of every possible ordering.

| Requested race | Status | Evidence and remaining limitations |
|---|---|---|
| Two distinct final approvers | PARTIAL | One 201/one 409, one approved record and link in replacement race. Full immutable-event/audit checks for this precise race and forced both orders remain incomplete. |
| Approval vs policy deactivation | PARTIAL | Both independent HTTP requests: deactivation 201, approval observed 201 in one run and 409 in an earlier run. Test checks workflow events, linked audit actions and approved-record count. Exact commit-order barriers and full rollback matrix not proven. |
| Approval vs permission revocation | PARTIAL | Independent database writer locks and revokes permission; approval on a running server returns 403 with unchanged workflow/event/approved state. Not two competing HTTP operations; approval-first ordering and permission-change audit not established. |
| Approval vs suspension | PARTIAL | Independent HTTP requests observed approval 201 and access change 200, with event/audit and session checks; revocation-first/401 allowed by test but not observed after the fix. |
| Approved sanction cancellation vs replacement | PARTIAL | Observed cancellation 201 with replacement either 201 (cancellation committed first) or 404 (replacement arrived first); source row unchanged, one cancellation/audit and appropriate request counts. Deterministic barriers and rollback injection absent. |
| Duplicate replacement | PASS for exercised case | Two concurrent request HTTP calls for second-generation target returned 201/409, with one request and one corresponding application audit. |
| Duplicate final retry | PARTIAL | Two same-actor exact retries returned 201/201 with same approved record and one event/sanction; complete audit and all retry cases not proven. |
| Competing replacement approval attempt | PARTIAL | Two distinct final approvers race 201/409 while a competing target replacement request returns 409 and creates no request/audit. This does not demonstrate every competing-approval schedule or injected rollback. |

## Replacement governance and lifecycle
| Criterion | Status | Evidence / limitation |
|---|---|---|
| Safe withdrawal | PARTIAL | Prior v37 API/browser tests cover early immutable audited withdrawal, duplicate denial, after-draft denial and injected rollback; independent-process withdrawal race and full boundary matrix not verified. |
| Reassignment before target draft/workflow | NOT SUPPORTED | Migrations 035/036 impose unconditional uniqueness on source/target requests. Current implementation cannot safely reuse them, even after withdrawal; this is documented rather than bypassed. A compatible forward-only history-preserving redesign was not implemented. |
| Immutable prior history; no reactivation | PARTIAL | Existing triggers and tests preserve original records, cancellation rows and replacement links. Full adversarial chain/reassignment matrix incomplete. |
| Duplicate, circular and invalid chains | PARTIAL | Unique constraints, increasing sanction IDs and existing tests provide controls; comprehensive cycle/adversarial cases not demonstrated. |
| Valid second-generation replacement | PASS for exercised API path | In two-process suite, original approved/cancelled → first replacement approved/cancelled → second replacement requested, drafted and approved. Test checks old sanction rows, cancellation counts, original link equality, second link, replacement snapshot and FK integrity. The final approval uses a one-level fictional policy, not the requested full UI journey. |
| Return → corrected draft → resubmit → fresh approval | PARTIAL | Earlier combined API case verifies immutable old draft/events, same-draft denial, new draft and two fresh approvals; no separate executable end-to-end lifecycle case or full UI-only journey. |
| Rejection terminality | PASS for tested workflow | Independently registered/executed `rejected workflow denies duplicate and later approval without changing terminal history`; duplicate, later approval and resubmission denied, history unchanged. |
| Cancellation terminality | PARTIAL | Independently registered/executed `cancelled workflow denies duplicate and later approval without changing terminal history`; cancellation is terminal for that workflow. Existing design allows a new workflow after cancellation; no claim that application cancellation and workflow cancellation are equivalent. |

## Queue isolation and pagination
The queue is a **live keyset view**, not snapshot-isolated. New independently registered/executed tests:
- `independently paginates over 500 synthetic same-branch workflows without omissions` — 510 synthetic workflow rows plus the original; no omissions or duplicates in this single-scope fixture.
- `independently returns a valid next cursor for an empty ineligible page` — 101 synthetic maker-ineligible workflows produce an empty page and a valid next cursor.
- `independently rechecks policy deactivation between queue pages` — deactivation causes the next page to contain no eligible workflows.

| Required queue scenario | Status |
|---|---|
| >500 across multiple companies and branches | PARTIAL — >500 independently tested only in one company/branch. |
| Isolation on every page | NOT TESTED for populated multiple tenants. |
| Invalid/tampered cursors | PARTIAL — previous shared-fixture malformed/out-of-range test. |
| Cursor reused by another user | PARTIAL — previous branch/company scope-change tests use empty target scope; independently populated user case absent. |
| Permission revoked between pages | PARTIAL — prior shared-fixture case. |
| Staff suspension between pages | PARTIAL — prior shared-fixture case. |
| New workflow inserted between pages | PARTIAL — previous shared-fixture higher-ID insertion test. |
| Policy changes between pages | PASS for tested deactivation case — independently executed synthetic same-branch fixture. |
| Empty eligible page with valid cursor | PASS for tested synthetic same-branch fixture. |

## Browser-only journey
**NOT TESTED as requested.** Existing customer/KYC, loan product and application browser suites pass separately. The 14-case application gate includes real React approval, cancellation, first replacement and withdrawal controls, but business prerequisites (applications, credit and draft) are set up via API and the test restarts its server. It is not the continuous 18-step UI-only journey. Unauthorized branch/company access through the full journey was not demonstrated. No direct-API-assisted test is represented as UI-only.

| UI criterion | Status |
|---|---|
| Login, customer creation, KYC upload/review | PARTIAL — separate browser tests, automated fictional scanner fixture. |
| Product creation/approval | PARTIAL — separate product browser suite. |
| Application creation, assignment, review | PARTIAL — separate application browser and gate cases. |
| Profile, assessment, recommendation, draft | PARTIAL — some UI controls separately; approval gate prepares records with API. |
| Policy, submission, independent approvals, final sanction | PARTIAL — controls exercised with API-prepared prerequisites. |
| Cancellation, replacement application/request/draft, approvals and full audit | PARTIAL — first replacement controls/selected DB checks, not a complete UI-only audit journey. |
| Unauthorized branch/company UI | NOT TESTED for the complete journey. |

## Regression and builds
- `npm test`: **152/152** cases in 12 test files, including customer/staff, loan product, application, credit, draft, approval, replacement and migration tests.
- Client and server builds passed; server build rerun after last test changes. Client retains Zod PURE-annotation and >500 kB chunk warnings.
- Customer/KYC/product e2e, application browser, and application gate **14/14** passed sequentially in this continuation. Automated mock scanner is not real ClamAV; scoped axe checks are not an accessibility certification.
- Application multiprocess, loan multiprocess and development/production/unset API exposure suites passed. Exposure suite verifies the development-only router is absent for production and unset NODE_ENV.

## Exact files in this continuation
Created: `docs/stabilization-evidence/final-stabilization-before.json`, `docs/stabilization-evidence/final-stabilization-after.json`, `docs/SANCTION-FINAL-STABILIZATION-REPORT.md`.
Modified: `server/src/staff-repository.ts`, `server/src/sanction-authorization-independent.test.ts`, `server/tests/loan-application-multiprocess.mjs`. The workspace is not a Git repository; file list is based on recorded actions. Earlier continuation file changes and migration 037 are listed in the previous report.

## Failed initial runs and warnings
- First suspension race returned approval 201 / access update 400 (`Invalid branch or role`), with the access update not completed. Changing `updateAccess` to acquire an immediate write transaction fixed the observed contention; subsequent full process suite passed. Initial edit of that change contained an extra brace, causing an esbuild syntax failure/server startup timeout; corrected before subsequent successful test/build runs.
- Prior continuation initial revoked-session request returned 415 without a JSON body; fixed and old-cookie replay verified revocation. That continuation also had browser timeout/parallel-run failures followed by sequential passes; see prior report.
- Browser regression emitted expected 404 photo and 401/400 API logs in negative scenarios. Client bundle warnings remain. No identity-provider integration, offers, acceptance, PDF, disbursement, repayment, transfers, settlement or accounting were added.
