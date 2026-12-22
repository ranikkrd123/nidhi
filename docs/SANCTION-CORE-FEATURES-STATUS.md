# Sanction engine — core features and concurrency status

**PARTIAL — NOT ACCEPTED.** Safe replacement reassignment, the continuous UI-only journey, complete deterministic concurrency and fully valid multi-tenant workflow fixtures are still incomplete. No production-readiness claim is made.

## Work completed in this continuation
Added an injected failure to the existing independent-server replacement-approval test in `server/tests/loan-application-multiprocess.mjs`. The isolated test database installs a trigger that aborts insertion of the replacement link. A final approval sent to the second server returns HTTP 500. The test compares all prior and subsequent target approval events, target application audit records, target approved sanctions, source replacement links and the institution sanction-reference sequence. They are identical, showing rollback for this specific injected failure. It drops the test-only trigger, then the existing final-approver/replacement race proceeds and passes. This is an extension of an existing process script, **not a newly registered Vitest case**, nor a deterministic test of both race orders.

## Acceptance criteria
| Criterion | Status | Evidence / remaining work |
|---|---|---|
| Safe reassignment with immutable history | NOT IMPLEMENTED | Original withdrawal remains supported, but unconditional request uniqueness, original-target link validation and withdrawn-link prohibition in 035–037 prevent an additional target from being represented in the legacy request/link tables. No constraint was bypassed or weakened. A forward-only revision/active-target and separate reassigned-link model must be designed and integrated across draft, submission, final approval, withdrawal, APIs and UI. This is a technical integration constraint, not a claim that implementation is impossible. No partial migration or API was introduced. |
| Continuous UI-only journey | NOT TESTED | No such journey was created. Existing 14-case browser gate uses API-created business prerequisites and server restarts, so it does not satisfy the request. Independent sessions in that gate are not evidence of the requested continuous UI-only flow; unauthorized branch/company access within that flow remains untested. |
| Deterministic concurrency and rollback | PARTIAL | New replacement-link failure rollback test described above passes. Existing process script uses two servers and reports observed race outcomes, but controlled barriers for both relevant orders and rollback for each requested race were not added. |
| Multi-tenant queue | PARTIAL | Existing independently executable test traverses 520 synthetic pending rows in four populated scopes across two companies. Applications and users are scoped, but draft references are reused, so it is not 520 fully valid independent application/draft/workflow journeys. Cross-user cursor reuse, permission/suspension, insertion and malformed cursor cases are exercised as described in `SANCTION-LAST-GAPS-REPORT.md`. Queue is a live keyset view, not a snapshot. No queue test changed this continuation. |
| Return/correction/resubmission | PASS for tested API path | Prior independent test covers immutable corrected draft and fresh two-level approval; this continuation reran the full suite. It is not a UI-only journey. |
| Regression and preservation | PASS for executed suites, PARTIAL as acceptance | 154/154 Vitest cases, both builds, existing browser, process and exposure suites passed. These do not establish missing features above. |

## Independent-process outcomes — not deterministic both-order proofs
- Approval vs policy deactivation: this execution approval **409**, deactivation **201**. Prior execution also saw approval 201/deactivation 201; neither order is forced by a sanction-specific barrier.
- Approval vs permission revocation: independent database writer commits revocation first; approval **403**. Reverse order and an HTTP permission-change race were not demonstrated.
- Approval vs suspension: approval **201**, staff access update **200** in this execution; suspension-first was not forced.
- Cancellation vs replacement: **201/201** in this execution, cancellation committed first; previous execution also saw 201/404. Both orders are not forced.
- Duplicate final approval retry: two exact retries **201/201**, same approved sanction, one event/sanction.
- Competing replacement requests and distinct final approvers: existing script checks one **201** and one **409** in the relevant race, plus one request/audit or sanction/link as applicable; competing target request returns **409**.
- Withdrawal vs reassignment: **NOT TESTED** because reassignment is not implemented.
- Rollback: the new injected replacement-link failure checks 500 and unchanged event/audit/sanction/link/reference-sequence rows. Rollback for every other requested race and both commit orders is **NOT TESTED**.

## Regression
- `npm test`: **154/154** cases in 12 files; unchanged registered count. This includes customer/KYC, product, application, credit, draft, approval/replacement and migration tests.
- Client and server builds passed; client warns about Zod PURE annotations and a minified chunk above 500 kB.
- `test:application-multiprocess`, `test:loan-multiprocess`, `test:application-exposure` passed. Customer/KYC/product browser e2e, application browser, and application gate **14/14** passed sequentially. The gate is API-assisted, as stated above. Browser logs included 404 photo and 401/400 negative scenarios. Automated scanner fixture is not real ClamAV; no accessibility certification is claimed.

## Database preservation
Read-only before and after snapshots: `stabilization-evidence/core-features-before.json` and `core-features-after.json`. Persistent SQLite stayed at **schema 37**, **63 tables**, **zero foreign-key violations**; every existing table has identical row count and sorted-row SHA-256 digest. Row comparisons are not a backup or a complete schema metadata comparison. No persistent database reset or recreation occurred. No migration was added; latest is **037**. Historical financial records were not intentionally modified or deleted.

## Exact files
Modified: `server/tests/loan-application-multiprocess.mjs`.
Created: `docs/stabilization-evidence/core-features-before.json`, `docs/stabilization-evidence/core-features-after.json`, `docs/SANCTION-CORE-FEATURES-STATUS.md`.
No migration, client or production server source was modified in this continuation. Workspace is not a Git repository; this list is based on recorded actions.

## Warnings and boundaries
No initial test failure occurred in this continuation. Earlier failed runs and corrections are documented in previous reports. The development-only application router and no-production/unset exposure checks remain unchanged. No identity-provider integration, offers, acceptance, PDF, disbursement, repayment, transfer, settlement or accounting work was added.
