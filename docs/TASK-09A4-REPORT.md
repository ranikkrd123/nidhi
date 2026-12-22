# Task 09A.4 — Loan application management UI

**Status: PARTIAL.** A real-API development staff workflow is implemented, but the requested acceptance criteria are not all met. The gaps below require contract and test work before this task can be considered complete.

## Files
- Added `client/src/LoanApplications.tsx` and `client/src/loan-applications.css`: register, draft creation, detail, document linking and permitted transitions.
- Modified `client/src/StaffPortal.tsx` and `client/src/main.tsx`: staff entry point and `/staff/loan-applications` screen.
- Added `server/tests/loan-applications-browser.mjs` and a `test:application-browser` script in `server/package.json`.
- `docs/TASK-09A4-UI-AUDIT.md` records the initial contract inspection.

## What is implemented
The screen searches and filters through the actual scoped API with server pagination. Creation searches active unarchived customers in the staff member's branch, displays internal KYC when authorized, uses the existing approved-revision resolver, submits the exact revision ID and relies on transactional server revalidation. Detail displays the actual terms, application date, staff ID, timeline, permitted historical product snapshot and current document metadata; linking and downloads use existing endpoints and quarantine checks. Lifecycle controls use the backend's transition matrix, permission names, expected status, required remarks and destructive confirmations. Error responses are shown rather than treated as success. Document and product controls remain subject to server-side authorization.

APIs: staff session; customer directory search, KYC status and document metadata/download; loan-product list and approved-revision resolver; loan-application search, create, detail, transition and document-link endpoints. Application visibility requires `loan_applications.read` and `customers.read`; actions additionally require their respective create, submit, review, cancel or manage permissions and product/document permissions enforced by the existing backend. Read-all never grants write authority.

## Tests executed
- `npm test`: **89/89 backend tests passed** (10 files), including the existing backend transition, isolation, revocation and migration tests.
- `npm run test:application-browser -w server`: **passed** against a real isolated development API and fictional records. Covers login, application creation with approved revision, list status filtering, DRAFT → SUBMITTED → UNDER_REVIEW, and mobile detail. The first run failed on an overly strict test locator; the corrected test passed twice.
- `npm run test:e2e -w server`: **3/3 existing customer/product browser scripts passed**. Expected negative-path HTTP messages were logged.
- `npm run build`: server and client succeeded. Existing Rollup Zod annotation and large-bundle warnings remain.
- `npm audit` and `npm audit --omit=dev`: **0 vulnerabilities** each.
- No separate frontend unit-test suite exists. The new application UI browser test does **not** cover all actions, invalid transitions, permission combinations, customer/branch isolation, stale conflicts, KYC/document security, revoked/expired sessions, pagination boundaries or accessibility; backend coverage is not a substitute for these UI tests. No application-specific axe scan was run.

## Blockers and limitations
1. The strict list contract has no application-date filter, application date, product name or assigned employee in list rows. The UI labels product/branch IDs and creation timestamp accurately and shows application date and assigned staff ID in detail. It does not invent filters or records. An approved additive API change is needed for full requested listing behavior.
2. The approved-revision resolver requires `loan_products.manage`, while the server creation transaction permits certain creators without that permission. The UI explicitly blocks resolver-based creation for those users rather than broadening privileges. An approved scoped resolver contract is needed for parity.
3. Branch and product scope are authoritative on the server; a UI action may receive a scope error if a product's current configuration changed after detail loaded. No permission bypass was added.
4. The existing API preview on port 3002 was started without explicit `NODE_ENV=development`, so the application route returns 404 there. It was not restarted or exposed; the isolated browser test explicitly used development mode. Production and unset-environment mounts were not changed.
5. Dialog focus trapping and complete application-specific keyboard/screen-reader, contrast and tablet accessibility verification remain outstanding. Do not treat responsive styling or the single mobile browser scenario as complete accessibility certification.
6. Internal KYC is not official identity verification. Real malware scanning, key custody, regulatory/legal review, audit integrity assurance and production deployment remain blocked as previously documented.

No sanction, disbursement, repayment, collection, bank transfer, accounting/ledger posting or other financial operation was added. No real customer data, public deployment or production exposure was introduced.
