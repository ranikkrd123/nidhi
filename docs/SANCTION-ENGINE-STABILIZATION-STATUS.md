# Sanction approval engine stabilization — PARTIAL, NOT ACCEPTED

## Acceptance criteria
| Criterion | Status | Evidence / gap |
|---|---|---|
| A. Cancellation and replacement | PARTIAL | Cancelled source may be linked to a distinct same-customer application before its first draft; fresh policy and approvals produce a new sanction. A permanent request cannot be withdrawn/reassigned if the target application becomes unusable. |
| B. Immutable linked history | PASS for tested path | Source/cancellation remain; new record and immutable link created atomically. Scope checks, unique constraints and ascending sanction IDs prevent duplicate/cyclic links on this path. |
| C. Distinct approver concurrency | PARTIAL | Two independently running servers raced two different eligible staff on a one-level final decision: 201/409, one approved replacement and one link. Policy-deactivation/permission-revocation vs final approval not tested. |
| D. 15 independent authorization scenarios | FAIL | Five newly registered denial cases pass; several prior cases contain multiple assertions, and remaining independent scenarios are not demonstrated. See matrix. |
| E. Return/correction/resubmission | PARTIAL | Existing return and draft creation functionality remains; complete returned workflow → corrected revision → new approval and rejection terminal behavior not independently demonstrated here. |
| F. Queue isolation and pagination | PARTIAL | Prior 510 synthetic workflow traversal passes in the backend suite. Multi-company/branch pagination, live insertion and permission changes between pages not tested. Live keyset view, not a snapshot. |
| G. Full UI-only journey | FAIL | Browser performs policy activation, original approval, cancellation, replacement request and new approvals; original and replacement applications, credit and drafts were prepared by real API calls. Customer/KYC/product setup also was not UI-only. |
| H. Regression and preservation | PARTIAL | Backend/browser/process/exposure tests and representative migration fixture pass, no reset; full development DB before/after comparison and all customer/product e2e suites not run. |

## Files and schema
Created `server/migrations/035_sanction_replacements.sql`, `server/migrations/036_sanction_replacement_guards.sql`, this report. Modified `server/src/database.ts`, `server/src/sanction-approvals.ts`, `server/src/sanction-drafts.ts`, `client/src/SanctionApprovals.tsx`, `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-gate.spec.mjs`, `server/tests/loan-application-multiprocess.mjs`, `server/tests/loan-provenance-multiprocess.mjs` (version expectation), `server/tests/loan-application-exposure.mjs`, `docs/API.md`.

Migration 035 adds immutable `sanction_replacement_requests` and `sanction_replacement_links` and `sanctions.replace` (ADMIN by default). Migration 036 adds cross-record validation triggers. 036 was added forward-only because 035 had already auto-applied to the development DB before the additional guards were introduced; no applied migration was relied upon to retrofit them. Read-only observation: schema v36, zero foreign-key violations and both validation triggers present. No reset. The isolated migration test compares representative v34 customer, application, draft, review, policy, activation, approved sanction and cancellation rows before/after 035 and checks foreign keys through 036. A full before/after live data comparison was not made.

## Replacement design and endpoint
`POST /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement` with `{approvedSanctionId,replacementApplicationId,reason}` requires authenticated same-company/same-branch writable scope, common sanction read permissions, `sanctions.propose` and `sanctions.replace`. The source must be cancelled. The target must be a different open application for the same customer and branch, with no prior draft, approval workflow or approved sanction. Link it before creating the first target draft. The immutable request binds original sanction to target application; the new draft snapshot binds request ID, original sanction ID and reference. A new approval workflow revalidates current policy and draft; final approval atomically creates a fresh approved record, application audit and immutable link to the original. Original and replacement records remain separate; original IDs must be less than replacement IDs, avoiding cycles in linked sanction IDs. Unique constraints prevent duplicates. The UI links the applications and shows source/target references. Replacement request cannot be cancelled or switched to another target, which is a functional limitation.

## Tests and evidence
- `npm test`: 124/124 registered Vitest cases passed. One new registered replacement case exercises request/audit failure rollback, duplicate request, new draft binding, two-level fresh approval, injected link failure rollback, new reference, immutable request/link, active-source denial and duplicate source cancellation. Multiple assertions are one case, not independent tests. Five separately registered denial tests were added below. One initial run used a nonexistent `INACTIVE` status and failed; corrected to the actual `SUSPENDED` status, then passed.
- `npm run test:application-multiprocess -w server`: independent processes raced duplicate replacement request (one 201, one 409) and different eligible final approvers (one 201, one 409), resulting in one replacement link and approved record. Existing tests also cover final approval vs maker workflow cancellation and exact same-actor duplicate retry. The different-approver race uses a one-level fictional policy; it is not policy-deactivation or permission-revocation concurrency.
- `npm run test:application-gate -w server`: 14/14 browser cases passed. The extended final case uses real React controls for activation, original approval, cancellation, replacement link, submission, three independent replacement approvals and checks linked database records. Application/credit/draft setup uses real API calls, and a server restart during this extended test resets the existing request rate limit; it is not the requested UI-only journey. An earlier run failed with a generic service error during the extended sequence; rerun with the restart passed.
- `npm run test:application-exposure -w server`: passed, including unauthenticated development and production/unset checks for the replacement endpoint. `npm run test:loan-multiprocess -w server`: passed existing product/policy/identity races, not new approval-vs-policy or approval-vs-permission races.
- Both builds passed. Client retains existing Zod annotation and large-bundle warnings.

## Authorization matrix (actual independent test evidence)
| Requested scenario | Result |
|---|---|
| Wrong company | PASS — `denies final approval to an otherwise authorized checker in a different company`, isolated synthetic pending workflow. |
| Wrong branch | PASS — `denies final approval to an otherwise authorized checker in a different branch`, isolated synthetic pending workflow. |
| Inactive staff | PASS — `denies final approval when staff becomes inactive` uses SUSPENDED status. |
| Disabled session | PARTIAL — `denies final approval when the staff session is expired` tests expiry, not explicit session revocation. |
| Missing sanctions.approve | PASS — `denies final approval after sanctions.approve permission is revoked`. |
| Wrong configured role | NOT independently tested. |
| Maker self-approval | Asserted in existing multi-assertion case, not independently registered. |
| Repeated approver | Asserted in existing multi-assertion case, not independently registered. |
| Missing approval level | Partial count assertions exist; not independently registered. |
| Inactive policy | Asserted in existing multi-assertion case, not independently registered. |
| Policy changed during workflow | Deactivation conflict asserted in existing multi-assertion case; revision-change race not independently tested. |
| Application changed | NOT independently tested for final decision. |
| Assessment changed | NOT independently tested for final decision. |
| Evidence changed | NOT independently tested for final decision. |
| Product revision changed | NOT independently tested for final decision. |

## NOT TESTED / blockers
Full UI-only customer/KYC/application-to-replacement journey; all 15 independent authorization cases; return/correct/resubmit and rejected/cancelled workflow terminal paths; policy-deactivation vs approval, permission-revocation vs approval and approved-sanction-cancellation vs replacement races; queue multi-tenant isolation and pagination mutation/permission changes; replacement request withdrawal/reassignment; multi-generation chain in browser; complete customer/KYC/product e2e regression and accessibility certification. No customer identity verification, offer, acceptance, PDF, disbursement, repayment, settlement or accounting was added. No production readiness claim.
