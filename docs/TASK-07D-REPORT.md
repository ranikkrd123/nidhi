# Task 07D — customer workflow verification

## Result

The two requested acceptance workflows **passed in an isolated automated browser environment using a test-only scanner protocol fixture**. The fixture reports test responses only; it is not ClamAV and does not inspect files. Real malware scanning remains **BLOCKED**. The application is not declared production-ready. All test records and documents were fictional and stored in temporary databases/directories; existing development data was not reset.

**Important scope distinction:** The reviewer and replacement workflows were exercised through the authorized *staff customer-detail UI*, including a branch officer acting on the customer's record. The existing customer self-service portal does not provide a customer-facing KYC rejection/resubmission screen. If “customer sees” requires self-service access by a customer login, that part is **NOT IMPLEMENTED** and was not tested; no such access is implied by the staff UI.

## Requirement matrix

| Requirement | Status | Evidence / limitation |
|---|---|---|
| Isolated test-only scanner fixture | IMPLEMENTED AND TESTED | `server/tests/scanner-fixture.mjs` is imported only by the browser test harness, requires `NODE_ENV=test`, binds a temporary Unix socket, and has no application endpoint, runtime switch or production/development import. It returns controlled ERROR/CLEAN protocol responses without scanning. The application's normal scanner adapter and fail-closed behavior are unchanged. |
| Photo quarantine and pre-clean rejection | IMPLEMENTED AND TESTED | Browser uploaded a fictional PNG with fixture ERROR, observed quarantine and no associated image; API association and download returned 423. This verifies application gating under the fixture, not real malware detection. |
| Photo association, display, scope, replacement and revocation | IMPLEMENTED AND TESTED | Browser retried with fixture CLEAN, associated and displayed exact image bytes, verified a different branch was denied and a different customer could not associate the document, uploaded a replacement, verified the former association was not returned as current, associated the new bytes, revoked, and confirmed 404. Tested response `no-store`; no public photo URL is used. |
| Photo and document audit events | IMPLEMENTED AND TESTED | Browser test checks `document.upload`, `document.download`, `photo.associated`, `photo.revision_uploaded`, `photo.replaced`, `photo.revoked`, `document.review` and `document.revision_uploaded`; it also checks two photo upload records directly in isolated SQLite. These audit records are not claimed tamper-proof. |
| Reviewer rejection, resubmission, revisions and KYC | IMPLEMENTED AND TESTED through staff UI | Browser reviewer approved passport, rejected PAN with a reason and requested resubmission; branch officer saw the reason and uploaded a replacement; it began SUBMITTED. Reviewer saw authorized historical review, approved the new revision and observed aggregate internal KYC VERIFIED. Unauthorized reviewer/history and cross-branch access were denied. This is internal review, not official identity verification. Self-service customer UI is separately NOT IMPLEMENTED as noted above. |
| Customer self-service rejection/resubmission | NOT IMPLEMENTED | Existing customer portal has no customer-facing KYC rejection/resubmission workflow; this task did not introduce one or claim the staff view is a customer login. |
| Duplicate creation and transaction locking | IMPLEMENTED AND TESTED for exercised SQLite cases | Two distinct API processes using the same temporary SQLite database attempted the same name concurrently: one HTTP 201, one 409. A held `BEGIN IMMEDIATE` lock prevented a separate creation request completing until commit, after which it succeeded. Customer creation now takes an immediate transaction before duplicate checks. Existing tests cover both legacy creation routes, onboarding, normalized name/phone/email and explicit separate-record acknowledgments. Not a proof under all crash/load/database scenarios. |
| Cross-branch and profile-edit duplicates | IMPLEMENTED AND TESTED | Profile edits now check other branches before writing and return a generic administrator-review conflict without disclosing hidden matches, even when acknowledgement is supplied. Tests cover normalized out-of-branch phone and email, same-branch matches, explicit separate-record decisions, and no merge of the source record. Save uses an immediate SQLite transaction. |
| Security regression | PARTIALLY TESTED | Suite covers photo and history authorization, KYC rules permissions, cross-branch access, same-origin/JSON checks, masked bank responses, a scoped sensitive-log check and operation audit events. No independent penetration test, comprehensive log review or complete security audit was performed. |
| Browser, restart, responsive, accessibility | PARTIALLY TESTED | Both existing and new browser scripts passed. New test covers the full workflows above and state after API restart, and runs scoped serious/critical axe checks on photo and document views at 1280px and 390px. Existing script covers rules, archive, bank, search and its own restart. These checks are not a complete manual accessibility or responsive audit. |
| Real ClamAV | BLOCKED | `clamd` executable was not found and `CLAMD_SOCKET` was not configured in the environment. No genuine clean/infected scan was run. Deploy a real maintained clamd, configure a restricted Unix socket through `CLAMD_SOCKET`, update signatures, and verify clean, standardized test-signature, outage, timeout and quarantine behavior in the deployment environment. |
| Legal, production key custody, operational assurance | BLOCKED | Aadhaar/legal requirements, production key management and rotation, backups, monitoring, audit integrity and institutional/regulatory approval remain unverified. |

## Files, migrations and APIs

Created: `server/tests/scanner-fixture.mjs`, `server/tests/customer-workflows.mjs`, and this report.

Modified: `server/src/customer-creation.ts` (immediate transaction); `server/src/customer-profile.ts` (scoped duplicate protection on edits and immediate transaction); `server/src/staff.ts` (generic restricted-duplicate response and explicit replacement audit actions); `server/src/staff.test.ts`; `server/package.json` (full browser command now runs both existing and new scripts); `client/src/staff.css` (revision view contrast); `docs/COMPLETION-REPORT.md` and `docs/API.md`.

Migrations added: **none**. Existing migration sequence through 017 and all existing customer records remain intact. Existing profile edit response can now return generic HTTP 409 when a potential duplicate is outside the caller's branch; no hidden match data is returned. No new APIs were added. Existing photo association and replacement upload APIs now emit more explicit audit actions.

## Exact verification results

- `npm test`: **34/34 tests passed**, 4 test files (staff 18, scanner 4, demo repository 3, calculations 9).
- `npm run test:e2e -w server`: **2/2 browser scripts passed** (`customer-browser.mjs` and `customer-workflows.mjs`). Each script executes multiple assertions/workflows rather than a separately counted test framework suite. The older script's expected no-photo 404 messages are not failures.
- The new browser test includes two-process concurrent creation and a separately held SQLite writer-lock wait, and checks KYC revision and photo revocation persistence after a server restart. Its tests use a temporary database, document directory, keys and Unix socket.
- `npm run build`: passed server TypeScript and client production build. Vite reported a large bundle warning and Zod source-comment warnings.
- `npm audit --omit=dev`: **0 vulnerabilities reported**. Full `npm audit`: **0 vulnerabilities reported**. Audit results are a point-in-time dependency check, not a security guarantee. No forced upgrade was performed.
- Scoped axe checks: no serious/critical violations in the exercised photo/document screens on desktop and mobile, or the previously covered customer screens. This does not establish full accessibility compliance.

## Remaining risks

Real scanner deployment and verification; customer self-service KYC workflow if required; full manual accessibility and security review; multiple independent databases or non-SQLite concurrency; lock-timeout/crash recovery under load; production key and secret lifecycle; audit-log integrity and retention; backup/restore and disaster recovery; legal/regulatory review and infrastructure hardening. No loan, FD/RD or microfinance work was started.
