# Sanction approval engine v37+ — continuation acceptance report

**Overall: PARTIAL — NOT ACCEPTED.** Critical independent-process race coverage, independently executable queue coverage, replacement chain verification and the genuine continuous UI-only journey remain incomplete. No production readiness is claimed.

## Changes in this continuation
- Prevented resubmission of any draft previously returned by final sanction approval, even if another later workflow was cancelled. A corrected immutable draft revision is required. Validation runs inside the existing immediate transaction. No historical records were rewritten.
- Extended an existing combined API test to exercise return → reject same-draft resubmission → corrected draft revision → new workflow → two fresh approvals, including stale old-workflow denial and preservation of old draft and events. This is not a separate UI-only test.
- Added 15 separately registered authorization cases in `server/src/sanction-authorization-independent.test.ts`. Each was also run individually with Vitest's `-t` filter; fixture setup is in `beforeAll`, per-case changes are isolated by SQLite savepoint. They use a temporary test database and real HTTP handlers; one fictional CLEAN document is seeded for automated testing, not a real malware scan.

## Authorization matrix
Each named test below is in `server/src/sanction-authorization-independent.test.ts`. All compare workflow, event, application audit and approved-sanction rows immediately before and after the attempted denial. They return the indicated HTTP status and assert no approved sanction. Fixture mutations before the attempted denial are intentional and test-only.

| Scenario | Status | Exact independently executed test name / qualification |
|---|---|---|
| Wrong company | PASS | `wrong company denies without changing workflow, events, audit or approvals` — 404 |
| Wrong branch | PASS | `wrong branch denies without changing workflow, events, audit or approvals` — 404 |
| Suspended staff | PASS | `suspended staff denies without changing workflow, events, audit or approvals` — 401 |
| Explicitly revoked session | PASS | `explicitly revoked staff session denies without changing workflow, events, audit or approvals` — logout then replay of the original cookie, 401 |
| Missing approval permission | PASS | `missing sanctions.approve denies without changing workflow, events, audit or approvals` — 403 |
| Wrong configured role | PASS | `wrong configured role denies without changing workflow, events, audit or approvals` — 403, alternate role granted required permissions in isolated fixture |
| Maker self-approval | PASS | `maker self-approval denies without changing workflow, events, audit or approvals` — 403 |
| Same approver across levels | PASS | `same approver at a second level denies without changing workflow, events, audit or approvals` — first level recorded, second denied 403 |
| Missing approval level | PARTIAL | `missing first approval level cannot be skipped without changing workflow, events, audit or approvals` — expected sequence 2 while current sequence is 1 returns 409. The API does not accept a requested level, so this verifies stale-sequence denial, not an independently selectable level-bypass path. |
| Inactive policy | PASS | `inactive policy denies without changing workflow, events, audit or approvals` — 409 |
| Changed policy revision | PASS | `changed policy revision denies without changing workflow, events, audit or approvals` — deactivate old, create and activate newer revision, 409 |
| Changed application | PASS | `changed application status denies without changing workflow, events, audit or approvals` — transition out of READY_FOR_REVIEW, 409; not every possible application edit |
| Changed assessment | PASS | `changed credit assessment denies without changing workflow, events, audit or approvals` — new assessment revision, 409 |
| Changed document/evidence state | PASS | `changed evidence scan state denies without changing workflow, events, audit or approvals` — fictional CLEAN evidence changed to INFECTED, 409; not a real scanning test |
| Changed or invalidated approved product | PARTIAL | `invalidated approved product denies without changing workflow, events, audit or approvals` — product status set inactive, 409. Does not separately demonstrate approved product-revision replacement/provenance invalidation. |

## Independent-process concurrency
Commands `npm run test:application-multiprocess -w server` and `npm run test:loan-multiprocess -w server` passed in this continuation. They use independent server processes and temporary databases. Where only a subset of the requested checks is established, the overall row remains partial.

| Requested race | Status | Evidence / gap |
|---|---|---|
| Two different eligible final approvers | PARTIAL | Existing replacement process test reports one 201 and one 409 and one replacement approval/link; complete requested audit/history matrix for all paths is not established. |
| Approval vs policy deactivation | NOT TESTED | Existing product/policy races are not this sanction-decision race. |
| Approval vs permission revocation | NOT TESTED | No requested process barrier/outcome test. |
| Approval vs staff suspension | NOT TESTED | No requested process barrier/outcome test. |
| Approved sanction cancellation vs replacement | NOT TESTED | Workflow approval vs maker workflow cancellation is a different race. |
| Duplicate replacement requests | PARTIAL | Existing process test reports one 201/one 409; exhaustive audit/rollback assertions for the specified race remain incomplete. |
| Duplicate final-approval retries | PARTIAL | Existing process test reports exact same-actor retry and one event/one sanction; full requested race matrix remains incomplete. |
| Replacement approval vs competing replacement attempt | NOT TESTED | Existing duplicate-request and final-approver races do not establish this exact case. |

## Lifecycle and replacement
| Scenario | Status | Evidence / limitation |
|---|---|---|
| Return, correct new draft, resubmit, fresh approval | PARTIAL | Combined test `enforces two distinct approval levels and persists a separate immutable approved sanction` now performs the full API path with new draft revision, two new approvals, old event/draft equality, old-workflow denial and policy/product snapshot checks. It is not separately registered, independently executable or exercised through the complete UI journey. |
| Reject terminality | PARTIAL | Some existing API/process checks; complete independent duplicate/invalid-transition proof not established. |
| Workflow cancellation terminality | PARTIAL | Individual workflow cancellation and approval-vs-cancellation are tested; full requested terminal matrix not established. Existing application permits a new workflow after a cancelled workflow. |
| Withdrawal | PARTIAL | Previously implemented in migration 037, with immutable audit, pre-draft restriction, duplicate denial, injected rollback and browser control. Withdrawal race and complete boundary matrix remain unverified. |
| Reassignment | NOT SUPPORTED | Existing unconditional request uniqueness prevents source reassignment or target reuse after withdrawal. No uniqueness control was bypassed. Original sanction remains cancelled. |
| Duplicate/circular/invalid chains | PARTIAL | Existing uniqueness and increasing sanction IDs constrain duplicates/cycles; full requested adversarial matrix not verified. |
| Second generation | PARTIAL | A second-generation request was created in the prior API/browser suite; second-generation final approval has not been demonstrated. |
| Source/cancellation/replacement history | PARTIAL | First-generation preservation and immutable links checked; complete chain and race evidence incomplete. |

## Queue and pagination
Queue is a **live keyset view**, not a snapshot. Existing tests include traversal of 510 fictional workflows, malformed cursor rejection, branch/company scope changes, permission revocation, staff suspension and a higher-ID insertion. They are registered cases but rely on earlier shared fixtures and were not demonstrated independently executable. Cross-company/branch reuse tests target empty scopes, not populated tenants on every page.

| Requested queue case | Status |
|---|---|
| More than 500 | PARTIAL — 510 traversed in shared-fixture test. |
| Multiple companies and branches | PARTIAL — scope changes tested, not fully populated independent tenant pagination. |
| Isolation on every page | NOT TESTED — full populated cross-tenant page matrix missing. |
| Tampered/invalid cursors | PARTIAL — malformed and out-of-range strings tested in shared fixture. |
| Cursor reused by another user/branch | PARTIAL — branch/company user-scope changes tested, not full independent cross-user populated case. |
| Permission revocation between pages | PARTIAL — shared-fixture case. |
| Staff suspension between pages | PARTIAL — shared-fixture case. |
| New workflow insertion | PARTIAL — higher-ID insertion tested as live-view refresh, shared fixture. |
| Policy changes during pagination | NOT TESTED. |
| Empty eligible page with valid next cursor | NOT TESTED. |

## Browser evidence and requested UI-only journey
`npm run test:application-gate -w server` eventually passed 14/14, but the final approval/replacement test prepares applications, profiles, assessments and drafts using HTTP API calls and restarts its test server. It is **not** the required UI-only journey. The separate customer/KYC, product and application browser suites passed, but do not form one continuous journey. No unauthorized company/branch UI-only end-to-end journey was established.

| UI-only steps | Status |
|---|---|
| Staff login | PARTIAL — real UI in separate tests. |
| Customer creation; KYC document upload and review | PARTIAL — separate browser tests and fictional fixture scanner; no continuous journey. |
| Product configuration and approval | PARTIAL — separate browser suite. |
| Application creation, review and assignment | PARTIAL — separate browser suite and gate cases. |
| Financial profile, assessment and recommendation | PARTIAL — profile/assessment UI case; final-approval gate uses API preparation. |
| Draft creation | NOT TESTED as part of the requested continuous UI-only journey. |
| Policy activation, submission, multi-level approval, final sanction | PARTIAL — real UI controls in gate with API-created prerequisites. |
| Cancellation, replacement request and fresh draft | PARTIAL — real cancellation and request controls; replacement draft prepared by API. |
| Fresh replacement multi-level approval and original/replacement audit | PARTIAL — real UI approvals and selected DB verification; not a complete UI-only history audit. |
| Unauthorized branch/company access through UI | NOT TESTED for the requested full journey. |

## Regression, schema and preservation
- `npm test`: 146/146 cases across 12 files, including customer/staff, credit, loan products, draft, sanction and migration tests. Each of the 15 new tests also passed separately. Both client and server builds passed.
- Current continuation: customer/KYC/product browser e2e completed and passed; application browser passed after a narrowed rerun; application gate passed 14/14 after rerun. Application/loan multiprocess and API exposure suites passed. These passes do not imply the missing scenario coverage above.
- Persistent database before and after: schema **37**, **63 tables**, **zero foreign-key violations**, all existing table row counts and sorted-row SHA-256 digests unchanged. See `stabilization-evidence/v37-continuation-before.json` and `v37-continuation-after.json`; comparison does not prove preservation of all schema metadata or replace a backup. Previous v36→v37 comparison is in `SANCTION-ENGINE-V37-ACCEPTANCE-STATUS.md`. No reset/recreation or financial record deletion occurred.
- No new migration in this continuation; existing forward-only `037_replacement_withdrawals.sql` remains latest. The migration registry lists 001–037; relevant sanction implementation and migration inventory were inspected, but complete line-by-line inspection of 001–036 is not demonstrated.

## Exact files
Created: `server/src/sanction-authorization-independent.test.ts`; `docs/stabilization-evidence/v37-continuation-before.json`; `docs/stabilization-evidence/v37-continuation-after.json`; this report.

Modified: `server/src/sanction-approvals.ts`; `server/src/loan-applications.test.ts`. No migration was edited or created in this continuation. The preceding v37 report lists files changed in the prior continuation. Workspace is not a Git repository; this list is based on recorded actions, not a Git diff.

## Failures and warnings
- First new revoked-session test returned HTTP 415 because the logout request lacked a JSON body. Fixed it, then replayed the pre-logout cookie to verify actual server-side session revocation; suite and individual run passed.
- Two initial commands used an incorrect working-directory-relative path and failed to create/edit the intended test file; subsequent correctly located runs passed. A test run after one of those errors ran the earlier unchanged test file, so it was not counted as evidence for the intended change.
- Concurrent browser suites: first application-gate run timed out waiting for a row (1 failed, 13 did not run); the parallel combined e2e/application-browser command timed out after e2e passed and left a browser test process running. The cause of the missing row is not proven. Stopped that test's lingering processes and reran the gate and application browser sequentially; both passed. No rate limit was weakened.
- Client build retains Zod PURE-annotation and >500 kB chunk warnings. Browser logs contained expected 404/401/400 scenarios. Scoped axe checks are not accessibility certification. CLEAN scanner fixture is automated-test-only; no real ClamAV result is claimed.
- No identity-provider integration, offers, acceptance, PDF, disbursement, repayment, transfer, settlement or ledger work was added.
