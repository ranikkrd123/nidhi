# Task 09A.4.3 — Remaining acceptance closure

**Decision: PARTIAL — NOT ACCEPTED.** Mandatory scenarios remain unverified, notably the complete document/isolation, lifecycle, error, held-lock race and manual accessibility matrices. No backend-only result is counted as browser UI coverage. KYC is informational in the existing contract, not a mandatory application-creation gate; this task did not invent one.

## Files changed
- `client/src/LoanApplications.tsx`: refresh detail after document action/download returns 401, 403 or 404, so newly unauthorized KYC/document details are not retained after the server denies access. Draft creation clears customer/product selections and cached choices on 401/403 while preserving entered purpose/amount. Server authorization remains authoritative.
- `client/src/loan-applications.css`: scoped contrast corrections for populated list action and creation validation messages flagged by axe.
- `server/tests/loan-applications-browser.mjs`: adds fictional two-company/multi-branch fixtures, UI and browser-origin API security checks, KYC and document scenarios, permission-loss checks, rejection transition, active-state axe scans and simulated error checks. This is one monolithic script using Playwright's browser library, not `@playwright/test`.
- `server/tests/loan-application-multiprocess.mjs`: checks application, audit, history and sequence counts after independently locked permission revocation, suspension and branch reassignment denials.
- This report. No API contract, migration, router mount or persistent preview change.

## Exact test-case accounting
**Registered Playwright Test runner cases: 0.** The project does not run `@playwright/test`; its application suite consists of **1 standalone Playwright browser script / 1 scripted journey**, which passed. It contains many assertions but they are not independent Playwright Test cases, and they are not reported as such. Customer/product regression consists of 3 separate standalone browser scripts, not Playwright Test runner cases either.

The browser script uses a real isolated development server and fictional records. Test setup inserts fictional customer/document rows directly into an isolated database; separate companies have separately created products and applications through actual APIs. Scan states in the new application test are **fixture database states**, not results produced by the deterministic scanner fixture and not a real malware scanner. The existing customer regression has a separate mock scanner fixture.

## Scenario register
Each entry describes the **specified verification level**. A PASS on a limited subcase is not a PASS for a larger matrix. Prior passing checks remain in `docs/TASK-09A4-2-REPORT.md`.

### 1. Cross-branch and cross-company
| Scenario | Status and evidence |
|---|---|
| Authorized own-branch application | PASS — UI displays application for branch-1 officer. |
| Unauthorized branch listing | PASS for fictional branch-2 customer search in officer UI, which returns no results; browser-origin detail returns 404. |
| Cross-company listing | PASS for fictional company-2 customer search in company-1 admin UI, which returns no results. |
| Cross-branch and cross-company detail | PASS for two tested IDs through browser-origin API (404, no protected name in body); opening a direct application-detail UI route is NOT TESTED because this UI uses a listing modal, not an ID route. |
| Product and branch filter restrictions | PASS for browser-origin restricted-branch filter (403) and foreign-branch product filter (zero rows); actual filter UI for all combinations NOT TESTED. |
| Staff/product joined names across branches/companies | NOT TESTED comprehensively in UI; cross-company product name absent in tested listing and prior 09A.4.2 permission-redaction case remains passing. |
| Restricted historical snapshot | PASS — officer sees restricted snapshot notice in UI. |
| Inaccessible records cannot be modified or inferred in all cases | NOT TESTED — two detail denials and searches do not establish all write/inference paths. |

### 2. Customers, KYC and products
| Scenario | Status and evidence |
|---|---|
| Invalid customer search | PASS — UI search yields no eligible result; forged invalid create body NOT TESTED in browser. |
| Archived, other-branch and other-company customer | PASS for UI customer-search exclusion with fictional fixtures; forged create requests for each NOT TESTED in browser. |
| Missing KYC | NOT TESTED in this browser scenario. |
| Pending KYC | PASS — UI shows SUBMITTED for fictional pending-scanned required documents; a draft is permitted because KYC is informational. |
| Rejected KYC and multiple rejected documents | PASS — UI shows REJECTED and both fictional rejected document types. Denial is not expected under the existing informational KYC contract. |
| Ineligible, inactive, archived, unauthorized product | NOT TESTED in UI for all requested variants. |
| Approved revision changed after selection | NOT TESTED in UI. |
| Product deactivated after selection | PASS — real server returns conflict; no success dialog. |

### 3. Application document security
| Scenario | Status and evidence |
|---|---|
| Link current document | PASS — real UI links a fictional current PENDING document. This does not imply its file is safe to download. |
| Duplicate link | PASS via browser-origin API (409), not UI. |
| Cross-customer / cross-branch link | PASS for one document belonging to a different branch/customer via browser-origin API (404); UI-forged link NOT TESTED. |
| Cross-company link | NOT TESTED. |
| Unauthorized document detail / download | NOT TESTED for distinct unauthorized roles. |
| PENDING, ERROR, UNAVAILABLE, INFECTED | PASS for disabled download controls in UI for four fictional pre-seeded states; actual HTTP quarantine verified only for PENDING (423). No scanner fixture ran in this application test. |
| Superseded revision | PASS for older PAN metadata absent from UI and browser-origin link denied (404); file-history authorization NOT TESTED. |
| Missing document | PASS for browser-origin link request (404), not UI. |
| Permission revoked after detail loaded | PASS — real role permission removed; clicking link receives 403 and refreshed detail removes all document metadata. |
| Storage keys, paths, unauthorized metadata absent | PASS for tested detail response containing no `fictional-private` keys and revoked UI metadata removal; exhaustive paths/roles NOT TESTED. |

### 4. Lifecycle
| Scenario | Status and evidence |
|---|---|
| Previously tested submit/review/documents-required/documents-submitted/review/ready/review chain | PASS in current real UI journey. |
| Rejection | PASS — UI requires remarks, confirms, and displays UNDER REVIEW → REJECTED and fictional remarks after server response. |
| Cancellation and all other permitted edges | NOT TESTED in this browser suite. |
| Forbidden transitions | PASS only for absence of direct DOCUMENTS_SUBMITTED → READY_FOR_REVIEW control; full matrix NOT TESTED in UI. |
| Missing remarks | PASS for DOCUMENTS_REQUIRED; oversized remarks NOT TESTED in browser. |
| Stale expected status / double submission | NOT TESTED in UI. |
| Revocation, session expiry, network failure during transition | NOT TESTED in UI. |
| Timeline status, actor, time, remarks | PASS for transition/remarks and presence of staff label; exact actor and timestamp correctness NOT TESTED in UI. |

### 5. UI errors
| Scenario | Status and evidence |
|---|---|
| 401 expired session | NOT TESTED in UI. |
| 403 | PASS — real creation permission revocation; error shown, selected customer removed, purpose preserved. Separate document permission revocation also tested. |
| 404 | NOT TESTED as UI error; scope denials exercised through browser-origin API. |
| 409 | PASS — real product-deactivation conflict; no success dialog. |
| 422, server error, network failure | PASS for UI rendering and purpose preservation using Playwright-intercepted 422/500 responses and aborted request; these are simulated errors, not real server-generated failures. |
| All retry, preservation and sensitive-data-loss cases | NOT TESTED; tested 403 and simulated errors are not exhaustive. |

### 6. Independent-process races
| Scenario | Status and evidence |
|---|---|
| Revision approval before / after creation | PASS for existing committed-order barriers and concurrent backend race; held-write-lock approval barrier NOT TESTED. |
| Product deactivation before creation | PASS for existing committed-order and concurrent backend race; specific independent held-write-lock deactivation barrier NOT TESTED. |
| Permission revocation during lock contention | PASS — independent connection holds a write lock, commits revocation; creation denied and application/audit/history/sequence unchanged. |
| Branch reassignment during creation | PASS — independent held-lock change, denial and same rollback counts. |
| Suspension during creation | PASS — independent held-lock change, denial and same rollback counts. |
| All rollback tables in every revision/deactivation race | NOT TESTED. These are backend-process tests, not UI coverage. |

### 7. Accessibility and responsive
| Scenario | Status and evidence |
|---|---|
| Populated application listing | PASS — axe 0 violations in tested populated desktop state. |
| Creation form with errors | PASS — axe 0 violations in tested error state; principal field points to error via `aria-describedby`. |
| Document linking and status controls | PASS — axe 0 violations in a combined populated detail state before linking; not a complete independently scanned state matrix. |
| Detail / restricted-permission state | PASS for detail axe, 0 violations; restricted-permission axe NOT TESTED. |
| Keyboard traversal, dynamic focus, restoration | Existing reverse-Tab containment and Escape restoration checks PASS; full forward/reverse and dynamic traversal NOT TESTED. |
| Form-error screen-reader announcements / manual screen-reader | NOT TESTED — no suitable manual screen-reader environment was available. |
| Visible focus, contrast, tablet and mobile | Axe found zero violations in scanned states; basic tablet visibility and mobile detail tested. Full manual visual, keyboard and responsive assessment NOT TESTED. |

Axe is not accessibility certification. Initial expanded scan failed on validation-message contrast, and the next run found a populated-list action contrast issue; both were fixed before the final successful scan.

## Regression results
- `npm test`: **92/92 backend tests passed**, 10 files.
- `npm run test:application-browser -w server`: **one standalone browser script passed**, 0 registered Playwright Test runner cases. The final version passed after the UI changes. One intermediate run hit normal rate limiting; the isolated test now restarts its test API between heavy phases without changing the limiter. Another intermediate count expected 21 dated records but the new second-branch fixture correctly made 22; expectation was corrected to reflect actual scoped data.
- `npm run test:e2e -w server`: **3/3 existing customer/product browser scripts passed**; expected negative-path HTTP errors logged.
- `npm run test:application-multiprocess -w server`: passed independently connected backend races and new rollback-count checks.
- `npm run test:application-exposure -w server`: passed explicit development, production and unset-environment cases. Production and unset application routes return 404.
- `npm run build`: server and client passed after final UI code change; existing Rollup Zod-comment and large-bundle warnings remain.
- `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities each.

No application API enabled in production or an unset environment; no persistent preview configuration was changed. No sanction, disbursement, repayment, collection, payment, bank transfer, overdue processing, accounting, ledger posting or public deployment was added. Real scanning, key custody, legal/regulatory and production-readiness work remain blocked.
