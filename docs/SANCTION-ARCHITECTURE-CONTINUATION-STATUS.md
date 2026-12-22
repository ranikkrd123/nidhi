# Sanction engine — architecture continuation status

**PARTIAL — NOT ACCEPTED.** The requested reassignment implementation and UI-only journey were not completed. The architecture document is only a proposal; the original constraints and production paths are unchanged. There is no production-readiness claim.

## Work done
- Read the referenced status reports and migrations 035–037 and inspected the dependent approval/draft code. Recorded an unimplemented proposal in `SANCTION-REASSIGNMENT-DESIGN-PROPOSAL.md`: immutable reassignment revisions and withdrawals, conservative target uniqueness, separate reassigned links, draft binding and transactional checks. Its cross-table guards, backward compatibility and safety claims remain to be implemented and verified. The document is not an approved or implemented design.
- Extended `server/tests/loan-application-multiprocess.mjs` with a duplicate-withdrawal race using two HTTP servers on an isolated database. It cancels a second-generation sanction, creates a replacement request, then races two withdrawals. Observed **201/409**, one withdrawal row, one withdrawal audit, no link, and unchanged original approved sanction with one cancellation. This is a naturally scheduled race, not forced both-order concurrency and not a withdrawal-vs-reassignment test. It extends a process script, not a new registered Vitest case.

## Acceptance matrix
| Criterion | Status | Evidence / missing work |
|---|---|---|
| Safe replacement reassignment | NOT IMPLEMENTED | No migration, API, draft binding, approval transaction, history UI or reassignment controls were added. Existing unique constraints and triggers remain in force. The design proposal is not evidence of working behavior. |
| Reassignment matrix | NOT TESTED | All 16 requested reassignment success, denial, concurrency and injected-failure cases remain unimplemented; the existing duplicate-withdrawal race above is not a substitute. |
| Continuous UI-only journey | NOT TESTED | No such continuous Playwright test was built. Existing browser gate uses API-created business prerequisites and restarts its server. Its independent actor sessions therefore do not prove the requested journey or unauthorized UI access. |
| Controlled two-order concurrency | PARTIAL | Existing independent-process suites pass; both orders are not systematically forced for the requested races. New duplicate-withdrawal race uses natural scheduling only. |
| Failure rollback | PARTIAL | Earlier isolated replacement-link insertion failure test remains passing; no reassignment rollback is available and no injected failure matrix was added. |
| Fully valid >500 multi-tenant workflows | NOT TESTED | Existing test covers 520 synthetic workflows across four scopes but reuses draft references. It does not meet the fully valid fixture requirement. Queue remains a live keyset view, not snapshot-isolated. |
| Return/correction/resubmission | PASS for previously tested API path | Prior independent lifecycle test was rerun within the full suite; not the requested UI journey. |
| Regression and data preservation | PARTIAL overall | Executed suites/builds and database comparison pass, but they cannot establish unimplemented requirements. |

## Race and rollback results
This run's existing application multiprocess suite reports: approval vs policy deactivation **201/201**; revocation-first permission case approval **403** (permission change uses separate DB worker); approval vs suspension **201/200**; cancellation vs replacement **201/201**; exact final retry **201/201** with one approval; competing final approvers/duplicate request **201/409**. These are observed schedules, not forced proof of both commit orders. Withdrawal vs reassignment and competing reassignment are **NOT TESTED** because reassignment does not exist. Existing failure-injected link creation returned 500 and rolled back the selected records; no claim of rollback coverage for every race.

## Test and browser evidence
- `npm test`: **154/154** registered Vitest cases in 12 files; no new registered case in this continuation. Both builds passed.
- `test:application-multiprocess`, `test:loan-multiprocess` and `test:application-exposure` passed.
- Customer/KYC/product e2e, application browser and application gate **14/14** passed sequentially. This is regression evidence only, not a UI-only end-to-end journey. The automated mock scanner is not real ClamAV; no identity verification or accessibility certification is claimed.
- Client build retains Zod PURE-annotation and >500 kB chunk warnings. Browser suites logged expected negative 404 photo and 401/400 responses. No test failed during this continuation. Prior failed initial runs are recorded in earlier reports.

## Preservation, migration and exact files
Read-only snapshots `stabilization-evidence/architecture-before.json` and `architecture-after.json`: schema **37**, **63 tables**, **0 foreign-key violations**, identical row counts and sorted-row SHA-256 digests for every existing table. This is not a backup or complete schema metadata comparison. Persistent development DB was not reset or recreated. No historical record was intentionally changed. No migration was added or edited; latest is **037**.

Created: `docs/SANCTION-REASSIGNMENT-DESIGN-PROPOSAL.md`, `docs/stabilization-evidence/architecture-before.json`, `docs/stabilization-evidence/architecture-after.json`, `docs/SANCTION-ARCHITECTURE-CONTINUATION-STATUS.md`.
Modified: `server/tests/loan-application-multiprocess.mjs`. File list is based on recorded actions; workspace is not a Git repository.

No identity-provider integration, offers, acceptance, PDF, disbursement, repayment, transfer, settlement or ledger work was added.
