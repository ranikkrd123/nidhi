# Current Task 07A changes

The document section below describes the earlier Task 07 implementation and is superseded by the latest Task 07A section at the end of this file, particularly for Aadhaar and scan requirements.

# API (implemented)
All endpoints under `/api`. No authentication is implemented. Do not expose publicly.

## GET /api/health
200 `{ "status":"ok", "database":"connected" }` if a real SQLite query succeeds. 503 `{ "status":"not_ready", "database":"not_configured" | "unavailable" }` otherwise. Also returns `engine` and `schemaVersion`; this is not a production-readiness check.

## POST /api/calculators/emi
JSON `{ "principal":100000, "annualPercent":12, "months":12 }`. Positive principal up to 1,000,000,000, annual rate 0–100, integer months 1–600. Returns rounded numeric `monthlyPayment`, `totalPayment`, `totalInterest` and a disclaimer. Invalid requests return 400. Formula assumes equal monthly periods and fixed nominal annual rate. Informational only; no persistence or posted schedule. All financial domain endpoints remain unimplemented.

## POST /api/calculators/fd and /api/calculators/rd
JSON `{ "amount":100000, "annualPercent":7, "months":12 }`. Amount is positive and at most 1,000,000,000, annual percentage 0–100 and months a whole number from 1–600. Returns `principal`, `interest`, `maturity`, `assumptions` and `disclaimer`. FD assumes monthly compounding on a lump sum; RD assumes equal contributions at each month end and monthly compounding. There are no taxes, fees, missed contributions or withdrawals. Amounts are rounded only for display; no data is persisted. Invalid inputs return 400. These use floating point and are indicative only, not suitable for accounting or customer contracts.

## Development customer portal (`/api/portal`)
- `POST /register`: `{fullName,email,password}`; creates a local development user and signs in. Password is at least 10 characters. Returns 201 and sets an HttpOnly SameSite=Strict JWT cookie.
- `POST /login`: `{email,password}`; verifies Argon2id hash and sets the session cookie.
- `GET /me`: returns the authenticated account; 401 without a valid session.
- `POST /logout`: JSON `{}`; revokes the current database-backed session and clears the cookie.
- `GET /tickets`: lists only the signed-in user's tickets, capped at 100.
- `POST /tickets`: `{subject,message}`; creates a ticket belonging to the signed-in user. No staff responses or notifications yet.

Mutation endpoints require JSON and reject a mismatched `Origin` when supplied. Session tokens are validated against a revocable database row. Authentication attempts are rate-limited per process. This development implementation lacks email verification, password recovery, refresh rotation, complete audit/monitoring, hardened distributed rate limiting and production security review; it is not production-ready. Do not use real personal information.

## Demo workspace (removed)
The `/api/demo` routes were removed together with the `/workspace` pages; every `/api/demo/...` request returns 404. The `workspace.*` permissions remain in the database but grant nothing and are no longer offered in role settings.

## Staff and branch-scoped customer APIs (development)
`POST /api/staff/login` accepts `{email,password}`; `GET /api/staff/me` returns current roles and permissions; `POST /api/staff/logout` revokes the session. `GET /api/staff/users` and `/users/:id` require `staff.read` and limit visibility to the assigned branch unless `staff.read.all` is granted. `GET /api/staff/configuration`, `POST /api/staff/users`, and `PATCH /api/staff/users/:id/access` require `staff.manage`. The latter revokes target sessions after role, status or branch changes. An administrator cannot modify their own access through this API. Development-only staff users are seeded at startup; never use these accounts in production.

`GET /api/staff/customers` and `/customers/:id` require `customers.read` and enforce company/branch scope. `POST /api/staff/customers` and `PUT /api/staff/customers/:id` require `customers.manage`, and accept `{customerNo,fullName,branchId,status}`. Allowed status values are LEAD, REGISTERED, KYC_PENDING, UNDER_REVIEW, ACTIVE and SUSPENDED. The endpoints reject VERIFIED because there is no verification workflow. Mutations create audit rows transactionally. Customer data here is distinct from the existing customer-portal user records and the unauthenticated demo directories. No real personal data should be entered.

## Customer document review slice (development only)
`POST /api/staff/customers/auto` creates a branch-scoped customer with an automatically generated company-unique number; body `{fullName,branchId,status}`. Existing create/edit endpoints remain available. `GET /api/staff/customers/:id/activity` returns branch-scoped customer change events and, for staff with document-read permission, document access/review events.

Document endpoints require staff login, `kyc.documents.read`, `kyc.documents.upload`, or `kyc.documents.review` as appropriate, and customer company/branch authorization. `GET /api/staff/customers/:id/documents` lists metadata; `POST` to the same URL accepts multipart `file`, `documentType`, optional `reference` and `expiryDate`, with `X-Finora-Upload: 1`. Supported types are PAN, PASSPORT, VOTER_ID, DRIVING_LICENCE, ADDRESS_PROOF, PHOTOGRAPH and OTHER. Aadhaar is not implemented and must not be uploaded. Only the last four reference characters are stored. Upload is limited to one PDF, PNG or JPEG of at most 5 MB; declared MIME is checked against file signatures. `GET /api/staff/documents/:id/file` returns an authorized attachment, never a public static URL. `GET /api/staff/documents/:id/reviews` returns internal history. `POST /api/staff/documents/:id/reviews` accepts `{action,reason}` where action is UNDER_REVIEW, VERIFIED or REJECTED; rejection needs a reason. VERIFIED means internal review only, never official identity verification. Expired documents cannot be approved. New uploads can serve as new revisions, but are not linked to prior versions.

Documents are AES-256-GCM encrypted with random file names under `server/data/private-documents`, outside the public directory; access events are recorded. Development key is stored under ignored `server/data/document-encryption-key`; production requires `DOCUMENT_ENCRYPTION_KEY` (64 hex characters) and a proper managed-key/backup/rotation design. Signature checks do not constitute antivirus or complete file-format validation. These controls are unreviewed and not production-ready; use fictional data only.

## Task 07A APIs and scanning (supersedes earlier document section)
All routes under `/api/staff` use the existing staff authentication and server-side branch scope. `POST /customer-onboarding` creates a customer and encrypted profile in one SQLite transaction; returns HTTP 409 with authorized possible matches unless `acknowledgeDuplicates` is true. A separate-record decision is audited. `GET /customers/:id/duplicate-reviews` lists reviews whose matched customers remain visible in the caller's scope. The legacy customer-creation endpoints still exist and do not collect enough identity fields for pre-creation matching; use onboarding for that workflow.

`GET/PUT /customers/:id/profile` reads or updates an encrypted profile including personal details, addresses and nominee. PUT requires `customers.manage`; duplicate candidates are scoped. `GET/PUT /customers/:id/bank` requires `customers.bank.read` or `customers.bank.write`; account numbers are encrypted and only the last four are returned. `POST /customers/:id/archive` and `/restore` require `customers.archive` and a reason. `GET /customers/:id/lifecycle` returns archive and status histories. `POST /customer-directory/search` implements branch-scoped pagination and filters with terms in JSON, not URLs. `POST /customer-directory/export` requires `customers.export`; export excludes banking and identity numbers. GET directory endpoints remain for filter-only compatibility and reject `q`.

Aadhaar is now an allowed document type; only a four-digit reference is accepted. Upload fictional *masked copies only*; the server does not inspect image pixels to prove masking. Uploaded files are encrypted and quarantined until a configured ClamAV daemon returns a clean result. `POST /documents/:id/scan` retries scanning. `scanStatus`, `scanAt` and a generic result are returned in document metadata. UNAVAILABLE, INFECTED, PENDING and ERROR files cannot be downloaded or reviewed. `CLAMD_SOCKET` identifies a running ClamAV daemon's Unix socket. No mock-clean fallback exists in the application. ClamAV is absent in the current environment: live malware scanning is BLOCKED. Reviews remain internal only, not UIDAI/provider verification.

`DOCUMENT_ENCRYPTION_KEY` is required for production startup; the local development key in `server/data` is not a managed secret. The same key also protects profile/bank ciphertext and keyed lookup indexes; key rotation, recovery, managed key storage, backups, audit integrity, legal review and independent security testing are not implemented. Never use real personal information or Aadhaar data in this preview.

### Task 07C KYC rules and photo

`GET /api/staff/kyc/rules/history` requires `kyc.rules.manage`, returns institution-scoped actor IDs, timestamps, and before/after required types. Earlier rule changes (before migration 016) do not have reconstructed before/after values. `PUT /api/staff/kyc/rules` saves at least two mandatory types, with all unselected supported types optional; no defaults are installed. KYC status is calculated on read, and is an internal review only.

`GET /api/staff/customers/:id/photo` retrieves a clean associated photograph as private, no-store bytes; `PUT` associates a current clean photograph document and `DELETE` revokes the association, without deleting retained encrypted revisions. Access is staff- and branch-scoped. Upload or replacement uses the normal document endpoint with `documentType=PHOTOGRAPH` and `replaceDocumentId` for replacement. Quarantined files cannot be associated or returned. No real scanner is configured by this application.

Historical document listing/review access is permission restricted; migration 017 records revision metadata-list and review-history access. These logs are not tamper-proof.

### Task 07D verification notes

`PUT /api/staff/customers/:id/profile` returns a generic 409 administrator-review message if normalized profile details potentially match a record outside a branch-scoped caller's permission; it does not expose the other record or permit acknowledgment by the restricted caller. Customer creation and profile-save duplicate checks now acquire an immediate SQLite write transaction before checking. A replaced document upload adds `document.revision_uploaded` or `photo.revision_uploaded` to customer activity; replacing an existing photo association records `photo.replaced`. These are ordinary audit records, not tamper-proof logs. No APIs or migrations were added in 07D.

### Loan product configuration (Task 08, incomplete)

Authenticated, permission-controlled endpoints live under `/api/staff/loan-products`: list/create, categories, branches, metadata, detail/edit, activate/deactivate/archive, approve/reject, audit history, and repayment preview. Maker-checker-enabled initial drafts and changes require independent approval. Product status does not create or enable a customer loan. Amounts and rates are decimal strings; supported preview configuration is limited to nominal annual flat or reducing interest, monthly repayment, half-up rounding, no grace and month-end clamping. Fees, taxes and penalties are excluded. See `TASK-08-REPORT.md` for incomplete requirements and constraints.

### Task 08A.1 — product preview and revision comparison

- `POST /api/staff/loan-products/:id/preview`: authenticated and product/branch scoped. Supply `amount` and `startDate` plus exactly one of `tenureMonths` (legacy), `installmentCount` (ACTUAL_DAYS_V1), or the backwards-compatible `months` field. The latter keeps its historical meaning according to the stored mode; conflicting or wrong-mode fields are rejected. Response includes `revisionId`, `revisionNo`, `revisionState`, schedule and totals. An initial draft can have a pending current revision; its preview is explicitly marked PENDING and is not an approved product.
- `GET /api/staff/loan-products/:id/revisions`: requires both `loan_products.manage` and `loan_products.read.all` and access to the product; returns revision configuration, creator/reviewer IDs, state and timestamps for comparison. Historical configuration JSON is not updated by the product API; state/review metadata changes as revisions are reviewed.
- Actual-day configurations may use `firstRepayment: ON_DATE` with `firstRepaymentDate` and an optional `defaultStartDate` for preview. A first repayment date must follow the chosen preview start. Start dates are illustrative product defaults, not loan disbursements.

### Task 08A.2 — opt-in illustrative charges

Product configuration may include the strict `chargeRulesV1` object with `fees` and `penalties` arrays. It cannot be mixed with historical `fees` entries or a historical penalty other than NONE; no old revisions are converted. Existing previews without this object retain their earlier behavior. `POST /api/staff/loan-products/:id/preview` optionally accepts `chargeScenario: {selectedOptionalFeeCodes: string[], overdue?: {amount: decimal-string, days: integer}}`. Selecting an inactive/mandatory/unknown fee, or providing a scenario without versioned rules, is rejected. The response keeps the original schedule/`totalPayable` (principal plus normal interest) and adds `financialBreakdown` when versioned rules are enabled. The latter identifies whether a hypothetical overdue scenario was supplied. No operational event is created.

For the deliberately limited supported rule vocabulary, see `docs/TASK-08A2-REPORT.md` and `server/src/loan-charges.ts`. Product creation and revision approval still use existing permissions, scope and maker-checker controls.

### Task 08B — product listing and optimistic concurrency

`GET /api/staff/loan-products` now applies authorization and branch scope before server-side filtering/counting/pagination. Query: `search`, `category`, `status`, `branchId`, `mode` (LEGACY_MONTHLY or ACTUAL_DAYS_V1), `sort` (name/code/created/updated), `direction` (asc/desc), `page` (positive integer), `pageSize` (1–100). Response has `products` and `pagination: {page,pageSize,total,totalPages}`. Default is page 1, size 10, name ascending. Search treats SQL wildcard characters literally.

**Breaking safety change for API clients:** product `PUT /:id` requires `{config, baseRevisionId}`; `POST /:id/activate`, `/deactivate`, `/archive` require `{baseRevisionId}`. `POST /:id/approve` requires `{revisionId}` and `/reject` requires `{revisionId,reason}`. IDs must be obtained from the product's current revision or visible pending revision respectively. Missing/unexpected fields are rejected; a stale revision returns 409. The UI supplies these IDs. Rejected initial draft configurations cannot be activated; they must be revised and approved. Historical product data and preview calculation paths are unchanged.

### Task 08C — exact approved-revision resolution

`GET /api/staff/loan-products/:productId/approved-revisions/:revisionId?branchId=...` requires authenticated staff with `loan_products.read` and `loan_products.manage`; cross-branch access additionally requires `loan_products.read.all`. It returns a no-store read snapshot only if the product belongs to the staff company, is ACTIVE, the requested revision is its exact current APPROVED revision, the requested active branch is permitted, and a new explicit APPROVED provenance record is linked to the correct approval audit event. Unknown, rejected, pending, superseded, archived, wrong-branch, wrong-product and cross-company requests fail closed. Automatic approvals are identified as AUTOMATIC, never as independent reviewer approvals. No transaction or application is created.

Product detail and revision list expose `approvalProvenance`: PENDING, APPROVED, REJECTED or HISTORICAL_UNKNOWN with method, decision actor/timestamps, prior proven approved revision and audit reference where known. Old revisions without explicit revision-linked evidence remain HISTORICAL_UNKNOWN; no historical decisions were inferred. This API is a point-in-time read, not an authorization reservation. A future financial operation must call the resolver and persist the returned exact revision inside its own properly locked transaction; institution-specific validation and production architecture remain outstanding.

### Lending review queue — development only

`POST /api/staff/loan-applications/search` accepts the optional boolean `assignedToMe`; `GET /api/staff/loan-applications` also accepts the literal query values `assignedToMe=true` or `assignedToMe=false`. When true, the database query restricts rows to the **authenticated staff ID**, in addition to the existing company, application-branch and customer-branch restrictions. It combines with supported search, status, branch, product, application-date and pagination filters. False or omission leaves the existing list behavior unchanged. Other values are rejected with 400. The filter does not create or change assignments, and read-all never becomes write authority. Both routes retain the existing `loan_applications.read` and `customers.read` requirements. The application router remains mounted only when `NODE_ENV` is explicitly `development`.

### Development-only application assignment

For a visible, writable same-branch application, `GET /api/staff/loan-applications/:id/assignment-candidates` lists active eligible branch reviewers and `GET /api/staff/loan-applications/:id/assignment-history` returns recorded changes. Both require `loan_applications.manage` and `staff.read`, in addition to scoped application access. `POST /api/staff/loan-applications/:id/assignment` takes `{expectedEmployeeId, newEmployeeId, reason}` and additionally rechecks `loan_products.read`, the session, branch, target permissions and current assignment inside an immediate transaction. A stale assignment or closed application returns 409; ineligible targets return 400. The audit and assignment history are committed together; existing assignment history cannot be reconstructed. These endpoints are not mounted in production or when NODE_ENV is unset.

### Reviewer workload (development only)

`GET /api/staff/loan-applications/workload` requires application and customer read, application manage, staff read, and an assigned branch. It returns open application counts by assigned employee for the caller's own institution and branch only, even with read-all permission. Counts exclude rejected and cancelled applications and assignments whose staff or customer is no longer in that branch; they do not apply register filters. The response is `no-store`, accepts no query parameters and reports truncation beyond 200 reviewer rows.

### Development-only credit screening

All routes are under `/api/staff/loan-applications`. `GET /credit-rules` and `POST /credit-rules` require `credit.rules.manage`; creation takes `effectiveDate`, `maxDti`, `minDisposable`, `expectedRevision`. `GET /:id/credit` returns scoped profile, assessment and review histories. `POST /:id/credit/profile` takes `{expectedRevision,profile}`, and `POST /:id/credit/assess` takes `{expectedRevision,expectedProfileRevision}`. `POST /:id/credit/reviews` takes `{expectedRevision,expectedAssessmentRevision,recommendation,reason}`. Sensitive credit access requires `credit.read`, `kyc.documents.read`, `loan_products.read` and the existing application/customer access; writes also require `credit.manage`. Recommendations additionally require `loan_applications.review`, current assignment and review status. They do not change application status or create a sanction. Writes revalidate permissions and scope inside immediate transactions. Stale revisions return 409. Evidence IDs must already be linked to the same application and customer; internally reviewed evidence must have CLEAN scan metadata. CLEAN is not a claim that real malware scanning occurred. Assessments screen only the two configured rules and do not constitute complete eligibility, LTV, a sanction or a financial transaction.

### Internal sanction draft snapshots (development only)

`GET /api/staff/loan-applications/:id/sanction-drafts` returns up to 100 same-company, same-branch internal draft snapshots for an authorized reviewer. `POST` to the same path takes `{expectedRevision,expectedAssessmentRevision,expectedReviewRevision,startDate,expiryDate,conditions}` and creates an immutable DRAFT plus application audit event in one immediate transaction. It requires `sanctions.read`, `sanctions.propose`, `credit.read`, `kyc.documents.read`, `loan_products.read`, `loan_applications.create`, and the existing application/customer permissions. It checks a READY_FOR_REVIEW application, current profile and two-rule assessment, effective rule, consideration recommendation, exact current approved product revision, and optimistic draft version. Drafts are limited to supported monthly products without configured fees or versioned charge rules; the supplied monthly installment in the assessment must be at least every preview installment. Unsupported configurations fail closed. This is not an approved sanction, customer offer, or financial transaction. No approve, acceptance or letter endpoint is provided.

### Internal sanction submission and review (development only)

These endpoints implement **internal submission/return/rejection/cancellation**, not sanction approval or a customer offer. All are under `/api/staff/loan-applications`:

- `GET /sanction-queue`: currently assigned checker's same-branch pending items, limited to 100 with truncation metadata.
- `GET /:id/sanction-review`: immutable review-event history for a scoped application.
- `GET /:id/sanction-review-candidates`: eligible active same-branch checkers; additionally requires `sanctions.propose` and `staff.read`.
- `POST /:id/sanction-review/submit`: `{draftId,expectedRevision,approverId}`; only the draft maker may submit to a different eligible checker.
- `POST /:id/sanction-review/decision`: `{draftId,expectedSequence,decision,reason}`; decision is `RETURNED_FOR_REVISION`, `REJECTED`, or `CANCELLED`. Assigned checker may return/reject; maker may cancel.

Reads require `sanctions.read`, `credit.read`, `kyc.documents.read`, `loan_products.read`, and existing application/customer authorization. Checker operations require `sanctions.review`; submission/cancellation require `sanctions.propose`. Writes revalidate the live session, permission and scope inside an immediate transaction. Submission revalidates the latest immutable draft, current product approval, current assessment/profile/rule/recommendation, schedule, dates and clean linked evidence. Unsupported KYC, required documents, score and other product eligibility policies fail closed. A pending submission blocks creation of a new draft until return/reject/cancel. Approval, verified portal identity linking, acceptance, and PDF generation do not exist.

### Development-only unverified portal link requests (schema 29–30)
These endpoints do **not** verify identity, link an account for authorization, expose customer records or enable offers. Staff require both `customers.read` and `portal_links.manage`, same company and same branch (read-all does not widen writes or this list). The active, unarchived customer must be in the staff member's current branch. Portal endpoints require a portal session. The router is absent unless `NODE_ENV=development`.

* `GET /api/staff/identity-link-requests/customer/:id` lists scoped requests and latest event.
* `POST /api/staff/identity-link-requests/customer/:id` with `{}` issues a 15-minute, one-time bearer invitation. The response is `no-store` and shows the secret once; only its SHA-256 digest is stored. Secure independent delivery is not implemented. Do not put the invitation in a URL or persistent browser storage.
* `POST /api/staff/identity-link-requests/:id/revoke` with `{ "expectedSequence": number, "reason": string }` revokes an issued or claimed request; stale sequences return 409.
* `POST /api/portal/identity-link-requests/claim` with `{ "invitation": "…" }` claims the invitation, recording an unverified request only. Invalid, expired, already claimed or revoked invitations return a generic 404. Unexpected processing failures return generic 500. Authenticated claims and staff writes recheck sessions inside transactions.
* `GET /api/portal/identity-link-requests` lists only the current portal user's claims without customer details.

Issue, claim and revocation each atomically append their event and corresponding staff or portal audit record. These SQLite/application controls are not tamper-proof. Invitation possession is not independent identity proof; secure delivery and a verification workflow remain blockers.

### Inactive branch sanction-policy foundation (schema 31)
Development-only routes mounted in the loan-applications router, requiring a current staff session, `loan_applications.read`, `customers.read`, `sanctions.read` and `sanctions.policy.manage`. Both operations use the staff member's own institution and assigned branch; read-all permissions do not select another branch. Permission `sanctions.policy.manage` is initially assigned to ADMIN by migration.

- `GET /api/staff/loan-applications/sanction-approval-policy` returns up to 100 latest revisions plus available role and permission codes, with no-store.
- `POST /api/staff/loan-applications/sanction-approval-policy` accepts `{expectedRevision,reason,bands:[{minimumPrincipal,levels:[{role,permission,requiredApprovers}]}]}`. Thresholds start at zero and strictly increase; each role and permission must exist and the role must currently hold that permission. Required approver counts are 1–10. Revision 0 means no existing policy; stale writes return 409. An immediate transaction inserts one immutable row containing actor, reason, branch, policy and revision. The stored snapshot always specifies `makerChecker: true`.

These are **inactive configuration records**. The existing sanction review workflow does not consume or enforce them and still cannot approve a sanction. Institution-level defaults, policy authorization/approval, effective dates, independent approver allocation and enforcement remain unimplemented. No endpoint or UI implies that saving configuration activates approval.

### Ownership verification capability
`GET /api/portal/identity-link-requests/verification-capability` is development-only and requires an authenticated portal session. It returns `available: false` and a notice because no independent verifier is integrated. It neither starts a verification nor creates a relationship. This status is controlled by the server, not the request. The TypeScript provider interface is a design boundary only: result authentication, evidence persistence, subject binding, lifecycle transitions and real provider integration are not implemented. No provider is currently selectable.

### Sanction policy governance events (schema 32)
`GET /api/staff/loan-applications/sanction-approval-policy/activations` returns the latest 100 same-company, same-branch events. `POST` to the same URL accepts `{policyRevisionId,expectedSequence,action:"ACTIVATED"|"DEACTIVATED",reason}` and appends an immutable event in an immediate transaction. Both require `loan_applications.read`, `customers.read`, `sanctions.read`, `sanctions.policy.manage` and `sanctions.policy.activate`; activation requires an actor different from the policy revision author. Activation only permits the latest revision and checks stored role/permission combinations again. Deactivation must reference the currently selected revision. Stale sequences return 409; other branches are unavailable. A newer saved policy does not silently change a previously selected revision.

**Important: activation records policy governance selection only. The sanction approval engine does not consume or enforce this policy and is not implemented. No sanction approval or offer is enabled.** The `ACTIVATED` label is not evidence that financial approval controls are operating. Staff UI and API explicitly warn of this limitation.

### Development sanction approval engine (schema 33)
This section supersedes earlier statements that no sanction approval engine exists. It does not implement offers, customer acceptance, settlement, cancellation/supersession of an approved sanction, or production readiness.

All routes are under `/api/staff/loan-applications`, only mounted when `NODE_ENV=development`, and require `loan_applications.read`, `customers.read`, `sanctions.read`, `credit.read`, `kyc.documents.read`, `loan_products.read`; scope is current staff company and branch, and product scope is revalidated. `sanctions.approve` is a new permission initially granted to ADMIN.
- `GET /sanction-approval-queue`: `sanctions.approve`, returns currently eligible workflows (scans the latest 500 branch workflows, returns at most 100).
- `GET /:id/sanction-approvals`: workflow, event and approved snapshot history for a scoped application.
- `POST /:id/sanction-approvals`: `sanctions.propose` and `loan_applications.create`; `{draftId,expectedDraftRevision}` by maker. Pins current activation, revision, whole policy and threshold band. No active legacy internal review or approved sanction may exist.
- `POST /:id/sanction-approvals/decision`: `{workflowId,expectedSequence,decision,remarks}`, where decision is `APPROVE`, `RETURN`, `REJECT` or `CANCEL`. Maker may cancel with `sanctions.propose`; decisions require `sanctions.approve`, current level's role and permission and an independent unused actor. Every non-cancellation decision revalidates current activation, policy, draft, assessment, recommendation, product and supported evidence. Stale or conflicting changes return 409. Completion inserts the final approval event, audit and approved record atomically; duplicates return 409 rather than replaying the original success.

Policy changes or deactivation after submission make the workflow stale; cancel and submit again under the intended current activation. The final snapshot includes the original draft snapshot (whose internal status/warning remains historical provenance), exact product, band, policy and approval events. Unsupported KYC/documents and fee conventions remain blocked. Approved sanctions are immutable, but cancellation/supersession is **not implemented**. This limitation and incomplete security/concurrency test coverage prevent acceptance.

### Sanction approval finalization changes (schema 34)
This section supersedes earlier statements that final approval retries always return 409 or that approved-sanction cancellation does not exist.

- `GET /api/staff/loan-applications/sanction-approval-queue?cursor=<id>` uses descending workflow-ID keyset pages. Each request scans up to 100 pending workflows in the caller's company/branch and filters for current eligibility; it returns `items` and `nextCursor` (or null). An empty page can have a next cursor. The item count is the number eligible in that page, not an institution-wide total. Newly created higher IDs do not appear on subsequent older pages; refresh to see them. Concurrent state/permission/policy changes can alter eligibility between pages.
- An exact final `APPROVE` retry by the original currently authorized actor, with the same workflow, expected prior sequence and remarks, returns the persisted sanction with `replayed:true`; altered requests and other actors do not replay. A cancelled sanction is not replayed as active approval. No client-provided idempotency key is stored; the immutable decision event is the retry identity.
- `POST /api/staff/loan-applications/:id/approved-sanction/cancel` requires the existing read permissions and `sanctions.cancel`; `{approvedSanctionId,reason}` appends an immutable cancellation event and application audit within one immediate transaction. Duplicate cancellation returns 409; original approved terms are never updated or deleted. `GET /:id/sanction-approvals` includes cancellation details. Cancellation is not a replacement workflow: new drafts/approvals remain blocked by the existing approved-record uniqueness rule. Supersession is not implemented.

No customer offers exist. A future offer implementation must treat cancellation/supersession as an authorization and lifecycle boundary, block new decisions/downloads after an invalidating event, and atomically record appropriate offer transitions; no such behavior is currently implemented or tested.

### Replacement of a cancelled sanction (schema 35–36)
This section supersedes the previous statement that replacement is unavailable. A replacement requires a **separate loan application** for the same customer, company and branch, preserving the one-approved-sanction-per-application constraint. `POST /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement` accepts `{approvedSanctionId,replacementApplicationId,reason}`. Requires `loan_applications.read`, `customers.read`, `sanctions.read`, `credit.read`, `kyc.documents.read`, `loan_products.read`, `sanctions.propose` and `sanctions.replace`; only same-branch/company writable applications are allowed. The source must be cancelled; the target must be a different, open application without an existing sanction draft, final approval workflow or approved sanction. One request is permitted for each source sanction and target application. Create the link **before** the target's first sanction draft. The target draft snapshot records original reference and request ID; submission and final approval revalidate that binding and the current policy.

The final approval transaction creates a new immutable approved sanction and an immutable `sanction_replacement_links` row linking source and replacement; source and replacement IDs are ordered, and unique constraints, foreign keys and scope triggers enforce the recorded chain. A replacement request is permanent: changing to a different target after a request is not yet supported. Rejection/cancellation of a replacement application can therefore strand the request and requires an unimplemented remediation process. No offers or customer access are created.

### Replacement request withdrawal (development staff router, schema 037)
`POST /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement/withdraw` accepts `{requestId, reason}`. It requires the same scoped staff/read/propose/replace authorization as replacement creation. Withdrawal is recorded immutably with an audit event, only while the target has no draft, approval workflow, approved sanction or replacement link. A withdrawn request cannot be linked. The original sanction remains cancelled; the existing unconditional request uniqueness constraints mean neither source reassignment nor target reuse is supported. This is a deliberate current limitation, not an undo of cancellation.

### Replacement reassignment (schema 38)

This section supersedes the sentence above that source reassignment is unsupported. An **open** replacement request (not withdrawn, no approved replacement) can be moved to another application. Target reuse remains impossible: an application can be a replacement target only once, ever, whether as an original or a reassigned target. All three routes are development-only like the rest of the application router and are scoped to the staff member's institution and branch.

- `POST /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement/reassign` accepts `{requestId, expectedRevision, newApplicationId, reason}` (reason 3–500 characters). Requires `sanctions.read`, `credit.read`, `kyc.documents.read`, `loan_products.read`, `sanctions.replace` and `sanctions.propose`; session, status, institution and permissions are re-read inside the immediate write transaction. The new target must be a different, open (not cancelled or rejected) application of the same institution, branch and customer as the cancelled sanction, with no sanction draft, approval workflow or approved sanction. Returns `201 {reassignment:{reassignmentId, revision, previousApplicationId, newApplicationId, previousApplicationReference, newApplicationReference, replayed:false}}`. An exact retry by the same actor (same target, reason and `expectedRevision`) returns `200` with `replayed:true` and writes nothing. Errors carry a `code`: `404 NOT_FOUND` (request or application outside scope, including another branch or institution), `409 STALE` (revision changed), `409 CLOSED` (withdrawn or already approved), `409 INELIGIBLE`, `409 DUPLICATE` (application was already a target), `403`, `401`, `400`.
- `GET /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement/:requestId/reassignment-candidates` (same permissions) lists up to 200 eligible applications and the `currentRevision` to send back. Eligibility is rechecked on save.
- `GET /api/staff/loan-applications/:originalApplicationId/approved-sanction/replacement/:requestId/reassignments` (read permissions only) returns `{currentRevision, activeApplicationId, activeApplicationReference, state, assignments[]}`. `state` is `ACTIVE`, `WITHDRAWN` or `COMPLETED`. Each assignment has `revision` (0 is the original target), previous and new application id and reference, `actorId`, `actorName` (only with `staff.read`), `reason`, `createdAt` (UTC) and `status` (`ACTIVE`, `SUPERSEDED`, `WITHDRAWN`, `COMPLETED`). The same fields are embedded in each `replacementTargets` item of `GET /:id/sanction-approvals`, whose `replacementRequest` now also reports `revision` and `reassignmentId`.

Effects on existing operations: a draft created on a reassigned target stores `replaces.reassignmentId` and `replaces.revision`; drafts for never-reassigned targets keep their previous shape. Workflow submission, every approval step and the final approval transaction reject (`409`) a draft whose binding is not the exact active request and revision of its application, so drafts and pending workflows on a released target can no longer be approved (the maker can still cancel such a workflow). Final approval of a reassigned target writes `sanction_reassignment_links`; never-reassigned targets continue to write `sanction_replacement_links`. Withdrawal additionally requires that the active target has no sanction work; the existing rule for the original target is unchanged, so a request whose original target already had a draft cannot be withdrawn after reassignment.

Storage: migration `038_sanction_replacement_reassignments.sql` adds append-only `sanction_replacement_reassignments` (gapless revision per request, globally unique new target) and `sanction_reassignment_links`, the view `sanction_replacement_active_targets`, and triggers that repeat the business rules for direct SQL writes. Reassignments and links cannot be updated or deleted. Migrations 035–037 and their rows are unchanged.

## Roles and permissions (schema 39)

Staff access is decided by the permissions of the role assigned to a staff member; they are read from the database on every request, so a change takes effect immediately. Three built-in roles (`ADMIN`, `BRANCH_OFFICER`, `VIEWER`) are shared by every institution and are read-only through the API. An institution can define up to 50 custom roles, each with its own permission set, visible and assignable only inside that institution.

- `GET /api/staff/roles` (`roles.read`) returns `{roles[], permissions[], groups[], canManage, grantable[], ownRoles[]}`. Each role has `id`, `code`, `name`, `description`, `builtIn`, `revision`, `permissions[]` and `staffCount` (within the caller's institution). Each permission has `code`, `description` and a display `group`.
- `GET /api/staff/roles/history` (`roles.read`) returns the last 100 role changes of the institution: `roleName`, `action` (`role.created`, `role.updated`, `role.deleted`), `revision`, `detail`, `actorId`, `actorName` (only with `staff.read`) and `createdAt` (UTC).
- `POST /api/staff/roles` (`roles.manage`) accepts `{name, description, permissions[]}` and returns `201 {role}`. The role code is derived from the name.
- `PUT /api/staff/roles/:id` (`roles.manage`) accepts `{name, description, permissions[], expectedRevision}`. An unchanged save returns the role without a new revision or audit row.
- `POST /api/staff/roles/:id/delete` (`roles.manage`) accepts `{expectedRevision}`. Only a custom role that is not assigned to anyone can be deleted.

Rules, each rechecked inside the immediate write transaction after re-reading the caller's session, status and permissions: a caller can only grant permissions they hold themselves (`403 ESCALATION`), although a role may keep permissions it already had; a caller cannot change a role assigned to their own account (`409 OWN_ROLE`); built-in roles cannot be changed or deleted (`409 BUILT_IN`); names are unique per institution and cannot repeat a built-in name (`409 DUPLICATE`); a role assigned to staff cannot be deleted (`409 IN_USE`); a wrong `expectedRevision` returns `409 STALE`; a role of another institution is `404`. Every successful write adds one row to the append-only `role_change_audit` table in the same transaction.

`GET /api/staff/configuration` now lists the institution's custom roles after the built-in ones, and `POST /api/staff/users` and `PATCH /api/staff/users/:id/access` accept any role code visible to the caller's institution. The approval-role pickers of loan products and sanction policies list built-in roles only.

Storage: migration `039_custom_roles.sql` adds `company_id`, `name` and `revision` to `roles`, the permission `roles.manage` (granted to `ADMIN`), the table `role_change_audit`, and triggers that keep the audit immutable, keep role code and institution fixed, block deletion of built-in or assigned roles, and stop a custom role being given to a user of another institution.


## Customer portal loan requests (schema 40)

A signed-in portal user can send a loan request to a branch. A portal account is not a verified customer, so a request is only a request for review: it never becomes a loan application on its own. Staff of the chosen branch either convert it into a draft loan application for a customer record they have checked, or decline it with a reason. Like the loan application routes, all of these routes are mounted only when `NODE_ENV` is `development`.

Portal routes (portal session required):

- `GET /api/portal/loan-requests/options` returns `{maxOpenRequests, branches[]}`. Each branch lists the products it currently offers (active, with an approved current revision that includes the branch): `productId`, `revisionId`, `name`, `category`, `description`, `currency`, `minAmount`, `maxAmount`, `minTenure`, `maxTenure`, `termKind`, `annualRate`, `interestMethod`.
- `POST /api/portal/loan-requests` accepts `{branchId, productId, revisionId, principal, termCount, purpose, contactPhone?, consent: true, idempotencyKey}`. `principal` is a decimal string with up to two places; it is compared with the product limits using Decimal arithmetic and stored as fixed two-place text. Returns `201 {request, replayed: false}`. The same `idempotencyKey` with the same details returns `200` with `replayed: true` and writes nothing; with different details it returns `409 CONFLICT`. Other errors: `400 INVALID`, `400 TERMS` (outside product limits), `404 NOT_FOUND` (product not offered at the branch), `409 CHANGED` (the product revision is no longer current), `409 LIMIT` (three open requests per account).
- `GET /api/portal/loan-requests` lists the caller's own requests with `status` (`SUBMITTED`, `WITHDRAWN`, `DECLINED`, `CONVERTED`), `declineReason` and `applicationReference`. No staff identity is included. A converted request also carries `application`: `{reference, stage, step, label, detail, updatedAt}`, the applicant's view of the linked application's progress. `stage` is one of `OPENED`, `IN_REVIEW`, `DOCUMENTS_NEEDED`, `FINAL_REVIEW`, `APPROVED`, `NOT_APPROVED`, `CLOSED`; `step` is 2 to 4 of four. It never includes staff remarks, staff names, sanction amounts or terms. `APPROVED` means an internal sanction exists and is not cancelled; it does not mean money was paid out. The portal "My loan applications" card reads this. Repayments, deposits and statements have no data source and no API.
- `POST /api/portal/loan-requests/:id/withdraw` accepts `{expectedSequence}` and withdraws the caller's own open request (`404` for someone else's, `409 CLOSED` or `409 STALE` otherwise).

Staff routes (under `/api/staff/loan-applications`, which already requires `loan_applications.read` and `customers.read`):

- `GET /portal-requests?status=SUBMITTED|WITHDRAWN|DECLINED|CONVERTED|ALL` (`portal_loan_requests.read`) returns `{requests[], openCount, canManage}` for the caller's institution, limited to the caller's branch unless they hold `loan_applications.read.all`. Each request carries the applicant's portal name and email with `verified: false`, the events, and `canAct`.
- `POST /portal-requests/:id/convert` (`portal_loan_requests.manage`, `loan_applications.create`, `loan_products.read`) accepts `{expectedSequence, customerId, applicationDate}`. Inside one immediate transaction it re-reads the caller's session and permissions, then creates a draft application through the same code path and rules as `POST /api/staff/loan-applications` (customer active and in the branch, product revision provenance, limits), always on the product's current approved revision, and marks the request `CONVERTED`. Returns `201 {request, application: {id, reference}}`.
- `POST /portal-requests/:id/decline` (`portal_loan_requests.manage`) accepts `{expectedSequence, reason}` (3 to 300 characters). The reason is shown to the applicant.

Only staff of the request's own branch can convert or decline (`403 FORBIDDEN` for another branch of the same institution, `404` outside the caller's scope). A closed request returns `409 CLOSED`; a wrong `expectedSequence` returns `409 STALE`. Conversion can also return `404 CUSTOMER`, `409 INACTIVE`, `409 REVISION` or `409 TERMS`, in which case nothing is written.

Storage: migration `040_portal_loan_requests.sql` adds `portal_loan_requests`, the append-only `portal_loan_request_events`, a per-institution reference sequence, and the permissions `portal_loan_requests.read` and `portal_loan_requests.manage` (granted to every role that already holds `loan_applications.create`). Triggers keep what the applicant asked for immutable, allow exactly one outcome per request, require each event to match the request's state and its actor to be the applicant or active staff of the branch, and forbid deletion.

## Loan accounts (schema 41)

Development-only, mounted with the loan-application router under `/api/staff/loan-applications`. Staff session required. All amounts are decimal strings with two places. Fictional data; not production-ready.

Permissions (granted to `ADMIN` by the migration; assign to other roles in Roles & permissions): `loan_accounts.read`, `loan_accounts.disburse.request`, `loan_accounts.disburse.approve`, `loan_accounts.collect`, `loan_accounts.reverse`. Every call also needs `loan_applications.read` and `customers.read`. Reads follow application visibility (institution, branch unless `loan_applications.read.all`, customer scope); writes are limited to staff of the record's own branch.

Disbursement (maker-checker):

- `GET /disbursements` returns `ready` (approved sanctions that are not cancelled, have no account and no open request, each with `plan` for a pay-out today or `blocked: {code, message}`), `pending` requests and the 20 most recent `decided` requests.
- `POST /disbursements` `{sanctionId, method: CASH|BANK_TRANSFER|CHEQUE, instrumentReference, remarks, idempotencyKey}` records a request for the full sanctioned principal. `201` created, `200` replay of the same key. Errors: `400 INVALID`/`REFERENCE` (non-cash needs a reference), `404 NOT_FOUND`, `409 CANCELLED`, `EXPIRED`, `DISBURSED`, `PENDING`, `IDEMPOTENCY`, `422 UNSUPPORTED`/`DATE_DEPENDENT`.
- `POST /disbursements/:id/decision` `{decision: APPROVE|REJECT|WITHDRAW, remarks}`. `APPROVE` and `REJECT` need `loan_accounts.disburse.approve` and a different person from the maker (`403 SELF_APPROVAL`); `REJECT` needs a reason; `WITHDRAW` is for the maker only (`403 NOT_MAKER`). A decided request returns `409 DECIDED`; the same person repeating the same decision gets `200`.
- Approval, in one transaction, records the decision, opens loan account `LN-nnnnnnn` dated today and writes its schedule. The schedule comes from the same engine as the sanction, starting on the pay-out date; each installment's principal and interest must equal the sanctioned figures, so only due dates move. The approved sanction is never modified.
- After a request is open the sanction cannot be cancelled (`409 DISBURSEMENT_PENDING`); after pay-out it cannot be cancelled and the application's status cannot change (`409 DISBURSED`).

Accounts and repayments:

- `GET /accounts?status=ALL|ACTIVE|OVERDUE|CLOSED` lists up to 200 accounts with `outstanding`, `overdue`, `nextDue`, `status` and institution/branch `totals`. `GET /accounts/:id` adds `schedule` (per installment: due, paid, outstanding, status `PAID|OVERDUE|DUE|PARTIAL|UPCOMING`), `repayments` with their `allocations` and any `reversal`, plus `canCollect` and per-receipt `canReverse`.
- Balances and statuses are derived on every read from the schedule and the allocations of receipts that were not reversed. Nothing is stored as a running balance. Dates use the server's UTC date.
- `POST /accounts/:id/repayments` `{amount, method: CASH|UPI|BANK_TRANSFER|CHEQUE, instrumentReference, remarks, idempotencyKey}` posts receipt `RCP-nnnnnnn` dated today and allocates it in schedule order, interest before principal. Errors: `400 INVALID`/`REFERENCE`, `409 EXCEEDS` (more than the outstanding balance), `CLOSED`, `IDEMPOTENCY`.
- `POST /accounts/:id/repayments/:repaymentId/reverse` `{reason}` needs `loan_accounts.reverse` and a different person from the poster (`403 SELF_REVERSAL`). Only the latest unreversed receipt can be reversed (`409 NOT_LATEST`). The receipt and its allocations stay on record.

Limits of this version: one full pay-out per sanction; monthly products without fees or charge rules; no penalties, late fees, prepayment rebate, foreclosure, write-off, rescheduling, back-dated entries or accounting ledger. Paying ahead settles future installments at their scheduled interest.

Customer portal: each item of `GET /api/portal/loan-requests` now also carries `loanAccount` (or `null`): `{accountNo, principal, totalInterest, disbursedOn, status, outstanding, overdue, totalPaid, nextDue, schedule[], payments[]}`. It contains no staff names, remarks or reversal reasons. `application.stage` gains `DISBURSED` and `REPAID`. The link from a portal account to a loan is the staff decision that converted that account's request for a customer record.

Database: tables `loan_disbursement_requests`, `loan_disbursement_decisions`, `loan_accounts`, `loan_account_installments`, `loan_repayments`, `loan_repayment_allocations`, `loan_repayment_reversals` and two sequence tables. All seven record tables refuse UPDATE and DELETE. Triggers also enforce maker-checker, branch membership, one open request and one account per sanction, no over-allocation of a receipt or an installment, and newest-first second-person reversal, independently of the API. Each action appends a `loan_application_audit` row.

## Open portal loan requests (schema 42)

A portal user may ask a branch for any amount without choosing a product.

- `GET /api/portal/loan-requests/options` now lists every active branch, including branches with no products, and adds `openRequests: {name, minTenure: 1, maxTenure: 360, termKind: "MONTHS"}`.
- `POST /api/portal/loan-requests` accepts a body without `productId` and `revisionId` (both or neither). Without them the request is stored with no product, product name "Any suitable loan", any amount above zero (up to 12 digits and 2 decimals) and a term of 1 to 360 months. With them, the product's limits apply as before. Items carry `openRequest: true|false`. The limit of 3 open requests covers both kinds.
- `POST /api/staff/loan-applications/portal-requests/:id/convert` for an open request additionally requires `productId`, `principal` and `termCount`: the product and the amount and term staff agreed with the applicant. The application is created through the normal rules, so they must fit the product (`409 TERMS`); a missing value is `400 PRODUCT`, an unknown product `404 PRODUCT`. The request row keeps what the applicant asked for. For a request that names its product these fields are refused (`400 INVALID`).
- Migration 042 rebuilds `portal_loan_requests` (product columns become optional) and `portal_loan_request_events`, copying every row unchanged and recreating the same indexes and triggers.

## Automatic Staff IDs and Account IDs (schema 43)

- Every staff account has a Staff ID, `EMP-0001` onwards, numbered per institution. Every customer portal account has an Account ID, `ACC-000001` onwards. Database triggers assign them in the statement that creates the account, so accounts created by the API, the seed or any other path all receive one. IDs cannot be changed, deleted or reused; a refused creation consumes no number. Existing accounts were numbered in creation order by the migration.
- Staff objects (`/api/staff/me`, `/api/staff/users`, the `201` body of `POST /api/staff/users`) carry `staffNo`. Portal user objects (`/api/portal/register`, `/login`, `/me`) carry `accountNo`, and the staff queue of portal loan requests shows the applicant's `accountNo`.
- Customer records created by staff keep their existing automatic `CUS-` numbers.
- The Add staff form can generate a 16-character password in the browser (secure random source; upper, lower, digit and symbol). After creation it shows the Staff ID, email and password once, with a copy button. The server stores only the password hash, so the password cannot be shown again. Changing the password at first sign-in is not enforced.

## Portal profile management (schema 44)

Page: `/portal/profile` (signed-in customers). The "Account details" card was removed from the portal dashboard; the sidebar has a "My profile" item.

All routes act only on the signed-in portal account.

| Route | Purpose |
| --- | --- |
| `GET /api/portal/profile` | Profile, completeness, signed-in device count and the latest 20 history entries. |
| `PUT /api/portal/profile` | Save `fullName`, `phone`, `dateOfBirth` (18 or older), `addressLine1`, `addressLine2`, `city`, `state`, `postalCode` (6-digit PIN). Empty text clears a field. `400 INVALID` lists `fields`. |
| `POST /api/portal/profile/password` | `{currentPassword,newPassword}`. `403 PASSWORD` if the current password is wrong, `400 SAME`. Signs out other devices. |
| `POST /api/portal/profile/email` | `{currentPassword,email}`. `403 PASSWORD`, `400 SAME`, `409 EMAIL_TAKEN`. Signs out other devices. |
| `POST /api/portal/profile/sessions/sign-out-others` | Ends every other sign-in for this account. |

Password and email changes are rate limited (15 attempts per 15 minutes). The Account ID cannot be changed.

Tables: `portal_profiles` (one row per account, cannot be deleted) and `portal_profile_events` (history; rows cannot be changed or deleted). History names the fields that changed; it stores old and new values only for a name change, and masked addresses for an email change. Profile details are self-declared and are not identity verification.

## Customer calculators

Page: `/portal/calculators` (signed-in customers; "Calculators" in the portal sidebar) with Loan EMI, Fixed deposit and Recurring deposit tabs.

`POST /api/portal/calculators/emi`, `/fd` and `/rd` take the same bodies and return the same results as the staff routes under `/api/calculators`; both are served by `server/src/calculators.ts`. The portal routes need a customer sign-in (401 otherwise, including for a staff session), and the staff routes still refuse customers. Results are estimates and nothing is stored.
