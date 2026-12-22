# Task 07A implementation report

**Status: IN PROGRESS. Live malware scanning is BLOCKED. This is not production-ready.**

## Delivered
- Staff customer onboarding with generated customer numbers and branch-scoped duplicate detection. Normalized phone, email and name/date-of-birth indexes are keyed hashes; separate-record decisions are recorded. Existing compatibility endpoints remain, and do not collect enough data to perform pre-creation duplicate detection.
- Encrypted personal, address and nominee profiles; same-as-permanent support; encrypted bank records with separate read/write permissions and masked account numbers. Customer photograph can be submitted as a private document, subject to scanning.
- Inactive status, reasoned status changes, archive/restore, archived listing and lifecycle history. Profile, bank, KYC and archive changes generate audit events. History is event metadata, not a full historical reconstruction of every profile field.
- Server-side scoped search, filtering, pagination and sorting; protected CSV excludes account and identity numbers. Search terms are sent in POST bodies. Customer detail tabs are available; Accounts explicitly reports that financial accounts are not implemented.
- Fictional Aadhaar document type accepts only the last four reference digits. Existing files remain encrypted and private; internal review is not UIDAI verification. ClamAV INSTREAM adapter stores scan state and fails closed; non-clean documents cannot be downloaded or reviewed. Rescan is available.
- Vite proxy preserves the browser-facing Host for same-origin checks. Browser tests exposed and helped fix this issue.

## Files created
`server/src/customer-profile.ts`, `server/src/customer-search.ts`, `server/src/malware-scanner.ts`, `server/src/malware-scanner.test.ts`, `server/tests/customer-browser.mjs`, `client/src/CustomerProfileSections.tsx`, `client/src/CustomerOnboarding.tsx`, and migrations 009–013.

## Major files updated
`server/src/private-documents.ts`, `staff.ts`, `customer-repository.ts`, `database.ts`, `staff.test.ts`; `client/src/CustomerDocuments.tsx`, `StaffCustomers.tsx`, `staff.css`, `vite.config.ts`; package files; README and API/progress/completion documentation.

## Migrations
- 009: encrypted profiles and banking, archive history, scan metadata and permissions.
- 010: customer export permission.
- 011: customer status history.
- 012: duplicate-review decisions.
- 013: inactive lifecycle state.

## Principal API additions
- `POST /api/staff/customer-onboarding`; `GET /api/staff/customers/:id/duplicate-reviews`.
- `GET/PUT /api/staff/customers/:id/profile`; `GET/PUT /api/staff/customers/:id/bank`.
- `POST /api/staff/customers/:id/archive`, `/restore`; `GET /api/staff/customers/:id/lifecycle`.
- `POST /api/staff/customer-directory/search`, `/export`.
- `POST /api/staff/documents/:id/scan`; existing document upload/review/download routes now enforce scan state and Aadhaar last-four metadata.

## Evidence
- `npm test`: 26 passing Vitest/Supertest cases, including all previous tests. Includes mocked scanner integration and a simulated ClamAV protocol socket, branch and role restrictions, encrypted profile/bank storage, duplicates, audit, archive/restore, pagination/CSV and quarantine tests.
- `npm run build`: passes; Vite reports a large-chunk warning.
- `npm run test:e2e -w server`: one isolated Chromium workflow passes onboarding, profile, address, nominee, masked bank, quarantined fictional Aadhaar, archive/restore, search, CSV and application restart persistence. Axe checks found no serious/critical violations in the tested onboarding and customer-detail form states; this is not a full accessibility assessment. Chromium was installed for testing and must be reinstalled with `npx playwright install chromium` if its cache is absent.

## Blockers and remaining work
- ClamAV is not installed or configured in this environment. No real scanner signature/database test was run; all uploaded files remain unavailable unless a real scanner returns CLEAN. Configure `CLAMD_SOCKET` and independently validate integration and malware handling.
- No official identity provider or UIDAI verification exists. The server cannot prove that image/PDF contents are masked. Legal review, a compliant process and verified masking are prerequisites before any real Aadhaar processing. Use fictional data only.
- Full automatic KYC NOT_SUBMITTED/EXPIRED aggregation and explicit document-revision linkage are incomplete; photograph display is not a full profile-photo workflow. Duplicate detection cannot inspect legacy records that lack indexed profile information; legacy create APIs can bypass onboarding duplicate indicators. Complete system-wide RBAC remains unfinished: the separate demo workspace is unauthenticated.
- Production key management/rotation, tamper-evident audit, backups, retention, incident response, full browser/accessibility/security testing, and regulatory review are incomplete. `npm audit --omit=dev` reports 1 moderate and 2 high findings. The development-only staff credentials are publicly known. Do not process real personal or financial data.
