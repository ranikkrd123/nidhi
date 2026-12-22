# Task 07B — customer security hardening (in progress)

This is not final closure or a production-readiness assessment. Only fictional documents and identities should be used. SQLite and the seeded credentials are development facilities.

## Requirement status

| Area | Status | Evidence / remaining work |
|---|---|---|
| Workspace/demo API authentication, permissions and branch scope | IMPLEMENTED, TESTED | Staff session and permission checks on demo routes; branch-scoped repository queries; demo routes disabled in production. Legacy demo records are assigned an explicit development scope. Automated tests cover anonymous, role, branch and production-disabled cases. A complete independent security review remains outstanding. |
| Centralized customer creation and duplicates | IMPLEMENTED, PARTIALLY TESTED | Three creation routes use `server/src/customer-creation.ts` and normalized scoped duplicate checks; decisions require acknowledgement where available. Existing suite passes, but dedicated exhaustive tests for every legacy route and cross-scope information disclosure remain outstanding. No silent merge. |
| Aggregate KYC status and rules | IMPLEMENTED, PARTIALLY TESTED | Migration 015, `kyc-status.ts`, rules and status APIs derive eight statuses from required current document records; a test exercises all eight. Rules need at least two types; no default policy is silently imposed. Internal approvals are not official verification. Rules configuration UI and broader edge-case testing remain outstanding. |
| Explicit document revisions and history | IMPLEMENTED, PARTIALLY TESTED | Replacements explicitly identify the latest document; revisions and per-revision reviews retained. Historical file/review access requires history permission, and download/review/upload are audited. Tests cover replacement, old-review denial and historical download authorization. Additional concurrency, migration and metadata access-audit coverage is needed. |
| Customer photo | PARTIALLY IMPLEMENTED, PARTIALLY TESTED | JPEG/PNG size, decode and pixel limits, private encrypted document storage, scanner gating, scoped association/read/revocation and audit APIs exist; API tests use a mock scanner and exercise authorization and revoke. Dedicated upload/replace/display/revoke UI and additional scanner/invalid-image cases are outstanding. |
| Real ClamAV | BLOCKED | No real `clamd` is available. Scanner adapter fails closed; unavailable/error documents stay quarantined and downloads/reviews cannot proceed. Socket protocol, infected, malformed and timeout tests use a test server, not a real scanner. Real integration requires provisioned infrastructure and verification. |
| Dependencies | BLOCKED / REVIEW REQUIRED | `npm audit --omit=dev`: 1 moderate, 2 high findings in React Router/Zod dependency chains. Suggested fixes require major upgrades; not blindly forced. Runtime exposure, compatible upgrades and regression testing remain to be assessed. Full dev-dependency audit also reports additional issues. |
| Security review | PARTIALLY TESTED | Existing tests cover staff sessions, roles, branch checks, CSRF-origin checks and encrypted document handling. Comprehensive banking, session, logging, key-management, audit-integrity and production configuration review remains outstanding. Audit records are not claimed tamper-proof. |
| Browser, accessibility and persistence | PARTIALLY TESTED | Existing isolated Playwright scenario passed onboarding, profile, masked bank, Aadhaar quarantine, archive/restore, search, CSV and restart persistence, with serious/critical axe checks on the covered forms. It does not cover the new rules/photo workflows or constitute a full accessibility assessment. |
| Financial products | NOT STARTED | No loan, FD/RD or microfinance work was started under Task 07B. |

## Main changed files and APIs

`server/src/demo.ts`, `demo-repository.ts`, `staff.ts`, `customer-creation.ts`, `customer-profile.ts`, `kyc-status.ts`, `private-documents.ts`, `malware-scanner.ts`, `staff.test.ts`, `malware-scanner.test.ts`; client workspace authentication/components and `CustomerDocuments.tsx`; migrations `014_workspace_security.sql` and `015_kyc_revisions_and_rules.sql`; package manifests and lockfile (including image validation dependency).

New or extended staff APIs include `GET/PUT /api/staff/kyc/rules`, `GET /api/staff/customers/:id/kyc-status`, `POST /api/staff/documents/:id/resubmission`, document upload/review/history endpoints, and `GET/PUT/DELETE /api/staff/customers/:id/photo`. Access remains session-, permission- and customer-scope-controlled. Photo association requires a clean scanner result. Rules require administrative permission. The KYC display is an internal document-review outcome, not UIDAI or other official verification.

## Latest verification

- `npm test`: 29/29 passed; scanner protocol tests use mocks, not a real ClamAV instance. API tests run against an isolated temporary SQLite database with a mocked scanner.
- `npm run build`: server and client passed; Vite reports a bundle larger than 500 kB.
- `npm run test:e2e -w server`: passed the existing browser scenario described above, including restart persistence and limited axe checks.
- `npm audit --omit=dev`: 3 reported vulnerabilities (1 moderate, 2 high); unresolved as above. `audit-07b.json` contains the machine-readable result.

## Blockers and next steps

Provision and validate actual ClamAV; complete UI and integration tests for rules, revisions, resubmission and photo lifecycle; expand duplicate/branch/concurrency/security tests and historical access auditing; assess and safely upgrade affected dependencies; perform legal and operational review before any real Aadhaar data, production key management, backups and audit integrity. Do not declare final closure or production readiness based on the passing tests above.
