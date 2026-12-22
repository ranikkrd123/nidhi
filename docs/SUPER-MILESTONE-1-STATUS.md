# Super-milestone 1 — status: PARTIAL, NOT ACCEPTED

## Acceptance status
| Module | Status | Evidence / limitation |
|---|---|---|
| Existing immutable draft, submission and internal review | PARTIAL | Preserved; assigned checker can return/reject/cancel. Final approval is deliberately unavailable. |
| Configured multi-level independent approval | FAIL | No final approval operation or enforcement of configured sanction approval levels. Product approvals tested elsewhere are not sanction approvals. |
| Separate immutable approved sanction | FAIL | Not implemented. |
| Portal identity ownership | PARTIAL | Invitation request/claim/revoke only, with no verified relationship or access. Independent proof and secure invitation delivery not implemented. |
| Authenticated offer, accept/decline | FAIL | No customer offer or acceptance/decline endpoint or UI. No staff action is represented as customer acceptance. |
| Private PDF from approved record | FAIL | Not implemented; no approved record exists. |
| End-to-end fictional sanction journey | FAIL | Not attempted because required functionality does not exist. |
| Migration and builds | PASS for checks described below | SQLite only; not a production-readiness claim. |

## Implemented in this continuation
Forward-only `server/migrations/029_portal_identity_link_requests.sql` and `030_portal_link_claim_audit.sql`, registered in `server/src/database.ts`, add append-only unverified invitation requests, events and separate portal-claim audit. Session, branch and company authorization and event/audit writes run within immediate SQLite transactions. The issued random token is stored only as a digest and expires after 15 minutes; possession is not proof of identity. Claims reveal no customer details and grant no access. Revocation checks an expected sequence. API implementation and development-only mounts: `server/src/portal-link-requests.ts`, `server/src/staff.ts`, `server/src/portal.ts`; contract and permissions are in `docs/API.md`. The `portal_links.manage` permission is seeded by migration; `customers.read` is also required, and cross-branch read-all does not allow these operations. Real secure invitation delivery is absent. Claim processing failures are generic 500 rather than being masked as invalid tokens.

Connected interfaces: `client/src/PortalLinkRequests.tsx`, `client/src/LoanApplications.tsx`, `client/src/Portal.tsx`; `client/src/vite-env.d.ts` supplies Vite TypeScript declarations. Customer link panel is compiled into Vite development mode only. The server guard remains authoritative and unchanged: routes are absent in production or when NODE_ENV is unset. No sensitive invitation is put in localStorage, IndexedDB or a URL by these components.

## Verification performed
- Both server and client builds passed. Client build emits existing Zod annotation and bundle-size warnings.
- `npm test`: 107/107 registered Vitest tests passed, including 3 new request-level identity tests for one-use claim, unauthorized/cross-branch access, redaction, revoke, immutable records and injected claim-audit failure/transaction rollback. Tests use isolated routers and fixture accounts. Migration test now also checks representative v28 records survive 029/030 and foreign keys remain valid.
- `npm run test:application-gate -w server`: 11/11 Playwright cases passed, including one real browser interaction for staff issue, authenticated portal claim, staff revoke, and revoked status. This uses a test-only server/router and fictional fixtures; it is not proof of verified ownership. Scoped automated axe checks of both new panels passed; no accessibility certification or full manual accessibility review.
- `npm run test:application-exposure -w server`: real application development router requires authentication and both identity routes return 404 in production and unset NODE_ENV. Other authorization details above were checked in isolated request tests, not all in the production entry point.
- `npm run test:loan-multiprocess -w server`: independent real development server processes race two claims against one invitation; exactly one claim event and claim audit result. Also passed existing product concurrency and concurrent migrations. This is not a sanction approval race.
- `npm run test:application-multiprocess -w server`: passed existing internal submission and return/reject race and application/product concurrency tests; no sanction approval attempted.
- Read-only check of existing development database after auto-migration: `user_version=30`, zero `foreign_key_check` violations. Database was not reset. No claim that a complete before/after data comparison of this live database was made; representative preservation was tested separately in a fixture.

Changed test files: `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-gate.spec.mjs`, `server/tests/loan-application-exposure.mjs`, `server/tests/loan-provenance-multiprocess.mjs`, `server/tests/loan-application-multiprocess.mjs` (schema expectation). Tests do not establish tamper-proof storage.

## NOT TESTED / blockers
Final sanction approval, configured-level enforcement, approved snapshot immutability, stale approval and approval-vs-cancellation races, verified identity proof, customer offer isolation/acceptance, PDF generation/private download and their rollback/audit properties are not implemented or tested. No real secure invitation delivery, identity verification provider, or legal identity-verification process exists. Expiry/revocation races, real-world delivery and comprehensive accessibility remain unverified for the new foundation. Existing draft restrictions still block unsupported fee/charge conventions, nonmonthly products, required KYC/documents and unsupported eligibility; do not infer approval eligibility. No disbursement, repayment, settlement or accounting was added. Real ClamAV remains unavailable; test scanner fixtures do not establish a real scan. No production, legal, tax, actuarial or regulatory compliance claim.
