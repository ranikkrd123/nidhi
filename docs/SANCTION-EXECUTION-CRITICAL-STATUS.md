# Critical sanction execution — PARTIAL, NOT ACCEPTED

## Results against the directive
| Feature | Status | What actually works / does not |
|---|---|---|
| Policy governance activation | PARTIALLY IMPLEMENTED | Authorized independent staff may explicitly select or deselect a policy revision through persisted immutable events, with optimistic concurrency and UI. **No approval engine consumes the selected policy.** Governance activation does not enforce thresholds, enable sanction approval, or meet acceptance gate A. |
| Internal multi-level sanction approval | NOT IMPLEMENTED | No final decision, threshold selection, distinct approver enforcement, approval queue, approved sanction, cancellation/supersession of approved records or approval races. Existing internal return/reject/cancel is not final approval. |
| Verified ownership | PARTIALLY IMPLEMENTED, EXTERNALLY BLOCKED | Existing unverified invitation/claim and unavailable adapter only. No persisted provider verification lifecycle, authenticated callback, evidence or verified relationship. No verification has been fabricated. |
| Offers and decisions | NOT IMPLEMENTED | No customer offer issuance, access, acceptance or decline. |
| Private sanction PDF | NOT IMPLEMENTED | No PDF generation, private storage or authorization for approved sanctions. |
| Frontend | PARTIAL | Policy governance controls are functional. Final approval, verified ownership, offers, decisions and PDF screens are absent. |
| Full fictional browser journey | NOT TESTED | Impossible with missing workflows. No production readiness claim. |

## Actual implementation
Migration `server/migrations/032_sanction_policy_activation.sql` creates `sanction_policy_activation_events` and permission `sanctions.policy.activate` (initially ADMIN). Events hold company, branch, monotonic sequence, policy revision, action, actor, reason and timestamp, with immutable update/delete triggers. The event is itself the governance audit record; there is no separate audit event table. No approval or financial posting is created.

`server/src/sanction-policies.ts` provides:
- `GET /api/staff/loan-applications/sanction-approval-policy/activations`: up to 100 scoped events.
- `POST` same path with `policyRevisionId`, `expectedSequence`, `action` (`ACTIVATED` or `DEACTIVATED`) and `reason`: append an event under an immediate SQLite transaction. Requires authenticated staff with `loan_applications.read`, `customers.read`, `sanctions.read`, `sanctions.policy.manage`, and `sanctions.policy.activate`. The activating staff must differ from the revision author. It validates active staff/session/current branch, latest revision, current role/permission membership and prior state. Deactivation refers to the current selection. Stale requests conflict. Existing activated selection is not silently replaced by a new revision; it must be deactivated before the latest can be selected.

Crucial limitation: there is no final approval path to enforce this selection. The `ACTIVATED` event means governance selection only, **not an active, functioning sanction approval control**. API and frontend state this. This is not the complete business workflow the user requested.

Created: `server/migrations/032_sanction_policy_activation.sql`, `docs/SANCTION-EXECUTION-CRITICAL-STATUS.md`. Modified: `server/src/database.ts`, `server/src/sanction-policies.ts`, `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-provenance-multiprocess.mjs`, `server/tests/loan-application-multiprocess.mjs` (schema expectation), `server/tests/loan-application-exposure.mjs`, `server/tests/loan-application-gate.spec.mjs`, `client/src/SanctionPolicies.tsx`, `client/src/LoanApplications.tsx`, `docs/API.md`. Routes remain under the existing development-only router. No disbursement, repayment, settlement or accounting was added.

## Evidence and distinctions
- **112/112 registered Vitest cases** passed. One new case tests session/role denial, self-activation denial, independent activation/deactivation, stale request, immutable history and injected insert failure. It does not test sanction approval. Multiple assertions are not separate test cases.
- **13/13 Playwright cases** passed, including a new real browser journey where another staff user activates and deactivates the persisted fictional policy. This is not an approval-to-customer journey.
- `npm run test:loan-multiprocess -w server` passed independent-process policy activation race (one 201, one 409 and one persisted event), earlier policy revision and invitation-claim races, product concurrency and migrations. No sanction approval race was run.
- `npm run test:application-exposure -w server` passed: activation GET requires authentication in development and is absent in production/unset environment. It does not establish every security/isolation property.
- Both builds passed. Client emits existing Zod annotation and large bundle warnings. Server was rebuilt following the final notice-only change.
- Migration fixture snapshots representative v31 rows including a policy revision, applies migration 032 and verifies representative rows and foreign keys. A read-only check of the development database observed `user_version=32`, zero foreign-key violations after automatic migration. Database was not reset; full before/after live data comparison not performed.

## Explicitly NOT TESTED and blockers
Threshold enforcement, policy snapshot pinning during actual approval, all distinct multi-level approvals, maker/checker sanction approval, company/branch approval denial, final revalidation, duplicate and cancellation races, immutable approved sanction, provider verification success, customer ownership and revocation, offers, cross-customer offer isolation, customer decisions and races, PDF authorization/content/rollback, full end-to-end browser journey and most requested security cases are not implemented or tested. Policy activation cross-company and cross-branch with independently privileged actors has not been separately tested. External identity verification and secure delivery providers are absent; the internal provider integration state machine is also incomplete. The absence of a provider does not explain or excuse the unimplemented independent approval engine. No production, legal or regulatory readiness is claimed.
