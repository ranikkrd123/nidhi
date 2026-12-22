# Latest update

The user permitted another database. Local development now uses SQLite, automatically initialized from a separate SQLite migration. See [DATABASE.md](DATABASE.md). This supersedes the MySQL-only assumption below. No production financial operations or data are implemented.

# Development progress

## Environment inspection
Empty workspace; Node 20 and npm available. MySQL client/server and Docker unavailable in the development environment. Database migration and live integration have NOT been tested here.

## Implemented / checked
- Workspace shell and responsive design; no fabricated KPIs. Unbuilt modules show an explicit unavailable state.
- Indicative EMI tool with form validation and live API; three unit tests for reducing balance, zero rate and invalid input.
- MySQL connectivity health check; initial SQL foundation (not verified against a server).
- Architecture, partial ERD, documentation and phased roadmap.
- Build and unit tests pass. No end-to-end, accessibility, security or MySQL integration test executed.

## Roadmap (not implemented)
1. Install/provision MySQL; versioned migrations and seeders; integration tests; complete database design and tenant/branch consistency.
2. Authentication, refresh rotation, RBAC, sessions, customer ownership and branch scope; authorization tests.
3. Company/branch/customer APIs and screens; KYC workflows, secure storage and audit.
4. Product authorization gates and independently reviewed decimal financial engine; schedules and extensive test vectors.
5. Double-entry journal, posting, approvals, reversal and idempotency; transaction and concurrency testing.
6. Loan lifecycle; FD/RD accounts and accrual; microfinance and collection; verified payment integration.
7. Customer and staff portals; reporting, exports, receipts, notification outbox and CMS/public website.
8. Operational hardening, accessibility, security assessment, compliance review, backup/restore and production deployment.

Every module requires database, backend, UI, permissions, tests and documented operating procedures before it can be called complete. UI shell and calculator are not an operational ERP.

## Financial tools update
Added a redesigned calculator hub with FD and RD estimators, API input validation and explicit calculation assumptions. Six new unit tests cover zero-rate, compounding, month-end timing and invalid inputs. EMI remains available. Build and all nine unit tests pass; FD/RD API calls were verified through the running preview. These are estimates only, not deposits or posted financial records.

## Public frontend update
Added responsive public homepage with navigation, informational solution sections, working calculator links, FAQ accordions, and a customer portal entry page that explicitly indicates login is not available. The public page is `/`; the existing dashboard shell moved to `/workspace`. The image is AI-generated and the brand is a placeholder. Product applications, customer authentication and customer records remain unimplemented. Build and existing nine calculation tests pass; page routes and image were checked via HTTP. No browser, accessibility or end-to-end tests were performed.

## Customer portal development slice
Implemented SQLite-backed development registration/login, Argon2id password hashing, JWT HttpOnly SameSite=Strict cookie, database-backed revocable sessions, `/me`, logout, and customer-owned support tickets. Added a customer portal UI and migration 002. Financial accounts and payments remain unavailable. Staff replies are not implemented. No real personal data should be used.

Verification: build and nine existing financial-calculator unit tests pass. Manually exercised registration for two test accounts, ticket creation, cross-user ticket isolation, unauthenticated rejection and logout revocation through the preview proxy; test records removed. Portal integration checks have not yet been made into automated tests, and browser, penetration and compliance testing have not been done. Email verification, password recovery, refresh rotation, hardened deployment, full audit and staff support workflows remain open. Do not deploy publicly or use for real customers.

## Demo workspace update
Migration 003 adds synthetic customer, branch, employee, group and task records. The separate repository and client service implement demo CRUD, search/filter in UI, CSV export, derived dashboard metrics, chart, and transactional demo activity history. Three repository tests plus nine calculator tests pass; HTTP create/update/list/delete and resulting counts checked. Demo data persisted across process restart. Explicitly a shared unauthenticated non-production sandbox; do not enter real personal or financial data. See COMPLETION-REPORT.md for remaining modules and test limitations.

## Staff access and customer foundation
Inspected the existing SQLite schema and preserved prior portal/demo functionality. Added migrations 004–006, staff JWT sessions, RBAC, branch-scoped staff and customer APIs, admin staff provisioning/access controls, customer CRUD subset, transactional access/customer change events, and a responsive staff portal at `/staff`. Development-only bootstrap creates publicly known fictional demo accounts. Automated tests cover authentication, authorization, branch isolation, session revocation, customer isolation and reading persisted customer data from a fresh SQLite connection. Total 16 tests pass. Detailed scoped statuses and limitations are in COMPLETION-REPORT.md. The staff portal is not production-ready; `/workspace` demo APIs remain unauthenticated.

## Task 07 — partial customer/KYC work
Inspected current staff customer directory, SQLite migrations 004–006, role checks and customer audit. Added migrations 007–008, automatic customer numbers, private encrypted document storage, branch-scoped upload/download, internal reviewer-only workflow and history, and a detail modal with overview, documents and activity. Aadhaar is not supported. Uploaded document approval is an internal review, not official identity verification. The module remains **IN PROGRESS**, not complete: no extended personal/address/nominee/bank profile, lifecycle archival/reasons, duplicate-person detection, pagination/export, provider verification, malware scanning or full production controls.

Build and 18 automated tests pass. New API test cases exercise permissions, branch isolation, MIME/size validation, encrypted-at-rest bytes, reference masking, review/rejection, audit history and numbering. Manually created a fictional customer and encrypted document, restarted the process, retrieved both, compared bytes and removed the test data. UI has not been browser end-to-end or accessibility tested. Do not upload real documents.

## Task 07A update — IN PROGRESS / malware scanning BLOCKED
Preserved the existing encrypted document store and migrated to version 12. Implemented encrypted extended profiles (personal, addresses, same-address and nominee), encrypted restricted bank records, masked account return, archive/restore and histories, status-change reasons, branch-scoped duplicate matching/decision audit, paginated search/filter/CSV, Aadhaar metadata and fail-closed ClamAV socket scanning. Added staff customer forms and tabs, an isolated Playwright customer workflow and scoped axe checks. Fixed the dev proxy Host handling uncovered by browser tests. Search terms now use POST bodies to reduce URL logging. Customer data here is separate from the legacy unauthenticated demo directory and customer-portal accounts.

Verification: 26 automated Vitest/Supertest tests pass. One isolated Chromium/Playwright scenario passes onboarding, profile/address/nominee, masked banking, quarantined Aadhaar, archive/restore, search, CSV and server restart persistence; scoped axe checks found no serious/critical violations in tested onboarding/customer-detail states. ClamAV parsing is exercised against a test socket and API tests stub a scanner; no real ClamAV service or live malware scan is available. The scan adapter fails closed.

Not closed: real ClamAV integration and signatures untested; legal review and reliable proof that uploaded Aadhaar file contents are masked are missing; no official KYC provider; no complete automatic EXPIRED/NOT_SUBMITTED KYC lifecycle, no explicit document revision linkage, key management/rotation and production auditing/security review incomplete. The old compatibility customer-creation endpoints can create a record without first collecting duplicate indicators. Role assignments are fixed rather than a complete admin-configurable permissions system. Browser coverage is a single development scenario, and axe checks are scoped—not a full accessibility audit. Dependency audit on this date reports 1 moderate and 2 high production dependency findings. Do not mark Task 07 TESTED or use real data.

Migration 013 subsequently added an independently tracked inactive lifecycle state, with status-change history and filtering; the 26-test suite passes with an inactive-state assertion.
