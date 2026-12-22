# Task 09A.4.5 — Loan application UI acceptance

**Decision: PARTIAL — NOT ACCEPTED.** All lifecycle edges and the requested product-held-lock orderings now have new evidence, but mandatory permission combinations, comprehensive joined-data isolation, document UI cases and manual accessibility checks remain unverified. This is not a production-readiness or accessibility certification.

## Files changed
- `server/tests/loan-application-gate.spec.mjs` — **new** registered Playwright Test suite: lifecycle UI/API matrix, clean historical-document authorization, and duplicate/malformed/remarks-redaction checks.
- `server/tests/loan-applications-browser.mjs` — extends existing standalone journey with cross-branch application-read-all but restricted joined-name assertions and a restricted-detail axe scan.
- `server/tests/loan-application-test-server.mjs` — isolated-test-only, opt-in SQLite UDF and request-arrival marker for deterministic held-lock testing. The harness refuses to run without `NODE_ENV=test` and `FINORA_ISOLATED_TEST_ONLY=1`; this is not imported by the real server.
- `server/tests/loan-application-multiprocess.mjs` — installs an isolated trigger/barrier to hold a real product approval transaction's write lock while a create request arrives at a second server, and checks rollback for revision change and deactivation.
- `server/package.json` — adds `test:application-gate`.
- This report. No application UI, production code, API contract, migration or persistent-preview configuration was changed.

## Evidence accounting
1. **Registered Playwright Test cases: 4 passed / 4 total**, run with one worker. One case loops over the 15 UI edges; another loops over 49 API-forbidden edges. Those loops are assertions/scenarios, not 64 independent registered cases.
2. **Standalone application browser: 1 script / 1 journey passed.** Existing customer/product browser regression: **3 standalone scripts passed**.
3. Browser-origin API assertions include forbidden transitions, history visibility and clean historical-file authorization. They are distinguished below from UI interactions.
4. Backend: **92 registered Vitest tests passed** in 10 files.
5. Independent-process concurrency: one standalone multiprocess script passed; it is not counted as a registered browser test.
6. Real and simulated errors are labeled separately below.
7. Automated axe is separate from manual keyboard/screen-reader evidence; no manual screen-reader session was available.

## Scenario-by-scenario register

### 1. Lifecycle
| Scenario | Status / scope |
|---|---|
| Every permitted edge through UI | **PASS** — 15/15 edges from the actual backend matrix exercised through real UI actions with fictional applications. Setup paths use real API calls. |
| Every forbidden edge by API | **PASS** — 49/49 state-pair edges denied with 409 and application/audit/history counts unchanged, using Playwright request API, not UI clicks. |
| Each successful edge status/history/audit | **PASS** — each has one added history record, expected status, actor ID, timestamp format, remarks and matching status-change audit ID. |
| Role-based remarks visibility | **PASS** for tested officer read vs administrator on a submitted application; all role/transition combinations **NOT TESTED**. |
| Cancellation/rejection under all applicable permission combinations | **NOT TESTED** — all edges exercised as administrator, and one cancellation as a scoped officer in the standalone journey; not every permission combination. |
| Duplicate submission / stale expected status | **PASS** for duplicate API request (409, no new records) and real stale transition in standalone UI. Concurrent rapid double-click UI **NOT TESTED**. |
| Oversized/malformed remarks | **PASS** for browser-origin API: 501 characters, null, number and object return 400 without writes; standalone UI limits input to 500. All malformed variants are not enumerated. |
| Permission revoked immediately before transition / session expiry | **PASS** for tested real cancellation UI scenarios from standalone journey; all permission variants **NOT TESTED**. |

### 2. Held-lock product concurrency
| Scenario | Status / scope |
|---|---|
| A. Approval gets write lock before creation | **PASS** — product approval on server B enters an isolated UDF while holding its SQLite write transaction. Server A receives the old-revision create request before barrier release; approval commits, create returns 409, and application/audit/history/sequence counts do not change. |
| B. Deactivation gets write lock before creation | **PASS** — same explicit barrier on approval of the pending deactivation revision; stale create denied and all four counts unchanged. |
| C. Creation commits before approval | **PASS** — existing deterministic commit-order check across two independent servers; original revision and snapshot remain bound. It is a commit-order test, not a held-lock-creation barrier. |
| D. Creation commits before deactivation | **PASS** — existing deterministic commit-order check across two independent servers; original revision and snapshot remain bound. It is a commit-order test, not a held-lock-creation barrier. |
| Failed-create rollback | **PASS** for A/B and held-lock permission/suspension/branch tests; application, audit, history and sequence counts checked. |

The harness writes a lock-held marker from inside the product UPDATE transaction and a request-arrival marker in the other server before release. It verifies creation has not completed while the lock is held. The only timing delay is used after the arrival marker to assert non-completion. The trigger/UDF exist only in the isolated test database and test harness.

### 3. Branch/company isolation
| Scenario | Status / scope |
|---|---|
| Assigned staff and product name across branches | **PASS** for one scoped UI case: application/customer read-all granted, product read-all and staff read-all absent; branch-2 application is visible but product and employee names are null/fallback. Restricted historical snapshot is hidden. |
| Cross-company assigned staff/product/customer | **PASS** for tested company-1 searches and direct application access against a fictional company-2 application; customer/product names do not appear. **NOT TESTED** for every joined-data permission combination or foreign-assignee corruption case. |
| Product metadata, customer metadata, search/filter combinations | **NOT TESTED** exhaustively. Existing scoped search, branch 403 and product-filter empty assertions remain. |
| Inaccessible detail, unauthorized transitions and errors | **PASS** for tested branch/company browser-origin 404s with transition permission and tested UI search absence; complete inference/error matrix **NOT TESTED**. |

### 4. Documents
| Scenario | Status / scope |
|---|---|
| Authorized CLEAN historical file | **PASS** — registered browser-origin API test uploads fictional bytes through the real server, creates a later revision, seeds old/current scan metadata CLEAN in the isolated database, and verifies administrator receives the exact old bytes. The scanner was **not** run or represented as real. |
| Unauthorized historical / history permission | **PASS** for same-branch officer without history (404), other-branch officer (404), and admin after history permission removal (404). |
| Download after document-read revocation | **PASS** for tested current-file officer request (403), browser-origin API. |
| Cross-company/cross-branch/cross-customer/missing/superseded | Prior standalone journey passes tested scope denials, tampered UI links and missing/superseded IDs; all UI combinations and CLEAN cross-company file case **NOT TESTED**. |
| No protected bytes/keys/paths on denied responses | **PASS** for tested clean historical/other-branch responses against actual fictional file bytes, and prior pre-seeded quarantined states. Exhaustive paths/roles **NOT TESTED**. |

### 5. Errors and sensitive data
| Scenario | Status / scope |
|---|---|
| 401 / 403 / 404 / 409 | **PASS** for previously exercised real server UI paths: expired session, revoked action, branch reassignment and stale status/product. Sensitive detail is removed in tested 401/404/document-revocation paths. |
| 422 / 500 / network | **PASS — simulated only** in standalone UI via intercepted responses or request abort; safe fictional purpose input preserved. Real-server 422/500 UI responses **NOT TESTED**. |
| Complete preservation/clearing matrix | **NOT TESTED** for all forms, permissions and timing combinations. |

### 6. Accessibility
| Scenario | Status / scope |
|---|---|
| Restricted detail automated axe | **PASS**, 0 violations for tested read-all/restricted-product branch case. Prior empty/populated list, error form and active/mobile detail scans also passed. |
| Forward/reverse traversal and dynamic focus | **NOT TESTED** comprehensively. Existing reverse-Tab containment and Escape restoration were exercised. |
| Dynamic status/error announcements and accessible relationships | **NOT TESTED** manually with assistive technology. `aria-describedby` for tested principal error exists. |
| Manual screen reader | **NOT TESTED** — no suitable interactive screen-reader environment available. No certification claimed. |

## Commands and results
- `npm test` — **92/92 backend Vitest tests passed**, 10 files.
- `npm run test:application-gate -w server` — **4/4 registered Playwright Test cases passed**, one worker.
- `npm run test:application-browser -w server` — **1 standalone application browser script / 1 journey passed**, including restricted-detail axe 0 violations.
- `npm run test:e2e -w server` — **3/3 standalone customer/product browser scripts passed**; expected negative-path HTTP errors logged.
- `npm run test:application-multiprocess -w server` — passed held-lock approval and deactivation tests and existing multiprocess regression.
- `npm run test:application-exposure -w server` — passed: authenticated explicit development mount; production and unset environment unmounted (404).
- `npm run build` — server and client passed. Existing Zod Rollup-comment and large bundle warnings remain.
- `npm audit` and `npm audit --omit=dev` — zero vulnerabilities each.

## Remaining blockers
Complete permission-specific lifecycle/UI double-submit testing; full joined-data/inference matrix across institutions and roles; CLEAN cross-company and all document authorization UI cases; real server 422/500 UI paths; comprehensive dynamic keyboard and announcement verification; and manual screen-reader testing. Existing held-lock cases C/D establish commit order but do not hold the creation lock during the later product action. Real malware scanning, key custody, legal/regulatory approval and production deployment remain blocked.

No sanction, disbursement, repayment, collections, payment gateway, bank transfer, overdue processing, accounting, ledger posting, public deployment or persistent-preview change was introduced. All test records and file bytes are fictional.
