# Task 09A.4.2 — Final acceptance gate

**Decision: PARTIAL — NOT ACCEPTED.** Mandatory browser, security, lifecycle and accessibility scenarios remain unverified. A passing backend test is not counted as browser coverage. No production-readiness claim is made.

## Files changed in this task
- `server/src/loan-applications.ts`: fix verified staff-name scope disclosure in application listing.
- `server/src/loan-applications.test.ts`: regression for the staff-name restriction.
- `client/src/loan-applications.css`: application-scoped contrast fixes.
- `server/tests/loan-applications-browser.mjs`: expanded browser path, pagination, date validation and accessibility scans.
- `server/tests/loan-application-multiprocess.mjs`: asserts no application was inserted when independent locked branch, permission or suspension changes cause denial.
- `server/tests/loan-application-exposure.mjs`: adds an actual unset-`NODE_ENV` server case.
- This report. No migrations or application router mount changes.

## Security finding and repair
The list exposed `assignedEmployeeName` to application readers even if they lacked `staff.read` or could not read that employee's present branch. It now returns null unless `staff.read` is present and the employee's current branch is the actor's branch, or the actor also has `staff.read.all`. The existing assigned employee ID remains for backward compatibility. The company join remains constrained. A backend test verifies missing staff permission; a real browser, after live permission removal, verifies both staff and product names become null and the product-name fallback is rendered. Cross-branch and cross-company staff-name behavior still needs specific browser coverage.

The list and creation axe scans initially found contrast violations; scoped color changes fixed the reported violations. Earlier failed test runs are not omitted: the first two browser runs failed on contrast, before the CSS fix; the subsequently expanded browser suite passed.

## Exact browser accounting
**One application-specific Playwright script, one end-to-end journey, PASS.** It is not organized as individually registered test cases; therefore there is no meaningful framework-generated case count. For transparent accounting, the following **20 explicitly defined checks** passed in that journey (several contain multiple assertions):
1. Admin login and application listing opens.
2. Empty listing automated axe scan.
3. Creation-dialog automated axe scan and reverse-Tab stays inside dialog.
4. Active fictional customer selection and approved-product resolution.
5. Admin creates a draft with real API.
6. DRAFT → SUBMITTED.
7. SUBMITTED → UNDER_REVIEW.
8. Missing remarks blocks DOCUMENTS_REQUIRED.
9. UNDER_REVIEW → DOCUMENTS_REQUIRED with remarks.
10. DOCUMENTS_REQUIRED → DOCUMENTS_SUBMITTED.
11. Direct DOCUMENTS_SUBMITTED → READY_FOR_REVIEW control is absent.
12. DOCUMENTS_SUBMITTED → UNDER_REVIEW.
13. UNDER_REVIEW → READY_FOR_REVIEW.
14. READY_FOR_REVIEW → UNDER_REVIEW and timeline includes remarks.
15. Status/search/date filters and empty-search/date results.
16. Authorized product, branch and assigned employee name display.
17. Tablet viewport visibility; mobile detail automated axe scan; Escape and focus restoration.
18. Non-manager creates an application; restricted historical snapshot message is visible.
19. Live removal of product/staff read produces null names in the API and product ID fallback in UI.
20. First, middle and last pagination via UI; empty out-of-range page, invalid page/date, reversed date and inclusive date boundary through browser-origin API requests; after selecting an eligible revision, product deactivation causes real 409 without opening a success detail.

The combined check 20 is intentionally described explicitly; it is **not** 20 independent browser test cases. The total number of Playwright test cases is one script/journey. Browser-origin API assertions are distinguished from UI interactions.

## Acceptance scenario register
Statuses below refer to the requested level of verification; **NOT TESTED** means this gate did not verify it even if older backend suites cover related behavior.

### 1. Listing and scoped data
| Scenario | Status |
|---|---|
| First, middle, last pages | PASS — UI, 23 fictional applications |
| Empty page and out-of-range page | PASS — empty filters in UI; out-of-range via browser-origin API |
| Invalid pagination | PASS — page zero via browser-origin API only; other malformed permutations NOT TESTED |
| Inclusive date boundary | PASS — browser-origin API for one matching day |
| Invalid/reversed dates | PASS — browser-origin API, not UI |
| Product and branch filtering | NOT TESTED |
| Authorized/unauthorized branch visibility | NOT TESTED in application browser |
| Cross-company application visibility | NOT TESTED in application browser |
| Restricted product and staff names null | PASS for revoked read permissions via browser-origin API; product fallback verified in UI |
| Cross-branch/cross-company joined-name leakage | NOT TESTED at browser level |

### 2. Creation
| Scenario | Status |
|---|---|
| Eligible customer and product; with and without product manage | PASS — real browser |
| Invalid, archived, other-branch and other-company customers | NOT TESTED in browser |
| Missing, pending and rejected KYC | NOT TESTED in browser |
| Inactive, archived, ineligible or unauthorized product before selection | NOT TESTED in browser |
| Approved revision changed after selection | NOT TESTED in browser |
| Product deactivated after selection; no false success | PASS — real browser |
| All validation/conflict false-success paths | NOT TESTED |

### 3. Independent-process authorization and product races
| Scenario | Status |
|---|---|
| Permission revocation before creation acquires write lock | PASS — independent worker holds write lock, commits revocation; server denies and application count unchanged |
| Staff suspension before creation acquires write lock | PASS — same barrier pattern; 401 and count unchanged |
| Branch reassignment before creation acquires write lock | PASS — same barrier pattern; 404 and count unchanged |
| Product deactivation before creation | PASS for deactivation-first committed workflow and pre-existing concurrent race; deterministic held-lock barrier specifically around deactivation NOT TESTED |
| Revision approval before creation | PASS for committed-order and pre-existing concurrent race; deterministic held-lock barrier specifically around approval NOT TESTED |
| Rollback and exact historical evidence under above security changes | Application non-insertion verified for revocation/suspension/reassignment; full per-table rollback assertion under each race NOT TESTED |

### 4. Lifecycle
| Scenario | Status |
|---|---|
| DRAFT → SUBMITTED; SUBMITTED → UNDER_REVIEW | PASS — UI |
| UNDER_REVIEW → DOCUMENTS_REQUIRED; DOCUMENTS_REQUIRED → DOCUMENTS_SUBMITTED | PASS — UI |
| DOCUMENTS_SUBMITTED → READY_FOR_REVIEW | Direct transition is **not supported** by the backend matrix; UI correctly hides it. The tested supported path is DOCUMENTS_SUBMITTED → UNDER_REVIEW → READY_FOR_REVIEW. No transition was invented. |
| DOCUMENTS_SUBMITTED → UNDER_REVIEW → READY_FOR_REVIEW; READY_FOR_REVIEW → UNDER_REVIEW | PASS — UI |
| Rejection, cancellation and remaining allowed edges | NOT TESTED in this browser journey |
| Every forbidden edge, missing/oversized remarks | Missing remarks PASS in UI; complete forbidden matrix and oversized remarks NOT TESTED in UI |
| Stale status, double submit, revocation, expired session or network failure during action | NOT TESTED in browser |
| Timeline remarks | PASS; actor and timestamp correctness NOT TESTED in browser |

### 5. Document and KYC browser security
| Scenario | Status |
|---|---|
| Valid/duplicate/cross-customer/cross-branch/cross-company document linking | NOT TESTED in application browser |
| Unauthorized document access or download | NOT TESTED in application browser |
| Pending/error/unavailable/infected scan quarantine | NOT TESTED in application browser |
| Superseded or missing document | NOT TESTED in application browser |
| Permission revoked after detail loads | NOT TESTED in application browser |
| Private storage keys/paths excluded for all these cases | NOT TESTED in application browser |

The older customer browser suite uses an isolated scanner fixture; it is not a real scanner and is not counted as these application-browser cases.

### 6. UI errors
| Scenario | Status |
|---|---|
| 409 product revision/deactivation conflict | PASS — real browser; no success detail |
| 401, 403, 404, 422, network and server-error UI states | NOT TESTED in this task's browser suite |
| Input preservation across all safe error states | NOT TESTED |

### 7. Accessibility and responsive
| Scenario | Status |
|---|---|
| Listing axe scan | PASS — zero automated violations in initially empty/loading state |
| Creation dialog axe scan | PASS — zero automated violations in initial state |
| Mobile detail dialog axe scan | PASS — zero automated violations in exercised state |
| Separate document-linking/status-transition dialogs | NOT TESTED — these are inline sections, not separate dialogs; their active states were not independently scanned |
| Reverse Tab containment and Escape focus restoration | PASS for tested states; full forward/reverse traversal and dynamic controls NOT TESTED |
| Form-error announcements, screen-reader relationships and labels | NOT TESTED with assistive technology |
| Visible focus and contrast | Axe contrast PASS for scanned states; complete manual visual verification NOT TESTED |
| Tablet/mobile | Tablet listing visibility and mobile detail PASS; full responsive verification NOT TESTED |
| Manual screen-reader check | NOT TESTED — no manual screen-reader session was performed |

Zero axe violations in limited states is not accessibility certification.

## Separate regression results
- **Full backend:** `npm test` — **92/92 passed**, 10 files, including 28 application-router tests.
- **Application browser:** `npm run test:application-browser -w server` — **1 script / 1 journey passed**, 20 defined checks above; not complete acceptance.
- **Customer/product browser regression:** `npm run test:e2e -w server` — **3/3 scripts passed**; expected negative-path HTTP 400/401/404 logging occurred.
- **Application multiprocess:** `npm run test:application-multiprocess -w server` — passed existing deterministic and concurrency scenarios, plus new non-insertion assertions.
- **Exposure:** `npm run test:application-exposure -w server` — development router reachable with authentication; production and **unset** NODE_ENV return 404. No persistent preview environment was changed.
- **Build:** `npm run build` — server and client succeeded; existing Zod Rollup-comment and >500 kB bundle warnings remain.
- **Dependencies:** `npm audit` and `npm audit --omit=dev` — 0 vulnerabilities each.

No sanction, disbursement, repayment, collection, payment gateway, bank transfer, overdue processing, accounting, ledger posting, production deployment or persistent-preview enablement was added. Real malware scanning, key custody and regulatory/legal readiness remain blocked.
