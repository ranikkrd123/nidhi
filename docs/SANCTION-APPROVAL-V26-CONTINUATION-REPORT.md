# Sanction, approval and customer acceptance — v26 continuation

**Overall: PARTIAL — NOT ACCEPTED.** This execution did not implement the complete sanction lifecycle. It adds an actual internal draft and schedule workflow, but does not provide sanctioned offers, maker-checker approval, verified customer acceptance or PDF letters. The requested credit-assessment strengthening is also not implemented. This is not production ready.

## Module status

| Module | Result | Actual state |
|---|---|---|
| Credit assessment strengthening | **FAIL** | No new structured income sources, per-input verification, collateral/LTV, rule priority, overrides or assessment comparison. Existing `CREDIT_V1` remains a limited two-rule screen and is not complete underwriting. |
| Schedule preview | **PARTIAL** | Reuses existing Decimal.js `previewSchedule` and saves its complete schedule as an immutable draft snapshot. The existing engine supports legacy monthly flat/reducing and supported actual-day products. The new draft endpoint deliberately accepts monthly products only, and rejects any configured legacy fee or versioned charge rule. It is an illustrative preview, not an account schedule or actuarial approval. |
| Sanction proposal | **PARTIAL** | Persistent internal DRAFT revisions with same requested amount/term and exact product/credit/recommendation references, expiry input, conditions and illustrative schedule. No deviations, fee/tax computation or workflow beyond internal drafts. A draft is not a sanction or an offer. |
| Approval / maker-checker | **FAIL** | No submit, approval queue, approver levels, return, rejection, cancellation, expiry processing, approval or maker-checker. A tested attempt to call a nonexistent approval path returns 404. Product maker-checker is separate and is not sanction approval. |
| Customer acceptance | **FAIL** | No customer offer, acceptance, decline, evidence or staff-assisted acceptance. The existing portal has separate portal-user sessions; inspection did not establish a verified portal-user-to-loan-customer identity link. |
| Sanction letter / PDF | **FAIL** | Not implemented or tested. No approved letter is generated. |
| React frontend | **PARTIAL** | Application detail contains real internal draft creation and revision history with a schedule table. No approval, customer offer or acceptance interface. |
| Security and isolation | **PARTIAL** | Scoped permissions, selected cross-branch/company denial, stale versions and append-only tests pass; complete role/inference matrix and sanction-specific multiprocess races remain unverified. |
| Financial safety boundary | **PASS — this increment only** | No bank transfer, operational loan, repayment, receipt or accounting posting added. This is not a complete financial implementation. |

## Files and schema

Created:
- `server/migrations/027_sanction_draft_revisions.sql` — additive `sanction_draft_revisions`, application/revision index, immutable update/delete triggers, `sanctions.read` and `sanctions.propose` permissions initially granted to ADMIN.
- `server/src/sanction-drafts.ts` — scoped internal draft APIs, strict inputs, immutable credit/product bindings, schedule preview and transactional audit.
- `client/src/SanctionDrafts.tsx` — backend-connected internal draft and schedule view.
- This report.

Updated `server/src/database.ts`, `server/src/loan-applications.ts`, `client/src/LoanApplications.tsx`, `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-gate.spec.mjs`, `server/tests/loan-application-multiprocess.mjs`, `server/tests/loan-provenance-multiprocess.mjs`, and `docs/API.md`. No files deliberately deleted. The workspace is not a Git working tree; this list is based on the work performed here, not Git diff.

The persistent development SQLite database was **v26 before** and **v27 after** migration registration. A running development process appears to have applied 027 automatically; the exact process is not established. Zero foreign-key-check errors were observed. No database reset, deliberate real customer/financial-record inspection, public deployment, or preview configuration change occurred. The migration is additive. An isolated v26→v27 scenario within the existing migration test checks representative fictional application, rule, profile and assessment rows unchanged; it is not a complete backup or proof of all persistent data.

## API, eligibility and history

`GET /api/staff/loan-applications/:id/sanction-drafts` reads scoped historical draft snapshots. `POST` to the same path creates an internal draft with `expectedRevision`, `expectedAssessmentRevision`, `expectedReviewRevision`, `startDate`, `expiryDate`, and `conditions`. Read requires application/customer access plus `sanctions.read`, `credit.read`, `kyc.documents.read`, and `loan_products.read`; write also requires `sanctions.propose` and `loan_applications.create`. Session, permissions and same-branch scope are rechecked under the SQLite immediate write transaction.

Creation checks application READY_FOR_REVIEW, latest profile and assessment, currently effective rule, latest reviewer recommendation for consideration, current exact approved product revision and approval provenance, and expected draft revision. The supplied assessment installment must cover each preview installment. Current monthly no-fee product configuration is required. The snapshot records application/company/branch/customer identifiers, profile, assessment, reviewer recommendation, exact product revision, requested principal and term, rate/method/frequency, dates, conditions, penalty configuration and a full versioned illustrative schedule. The new draft and `SANCTION_DRAFT_CREATED` application audit event are atomic. Immutable triggers do not protect against privileged database administrators.

No approval, customer offer/acceptance or PDF route exists. A draft has no independent sanction reference or automated expiry processing. Existing product conditions and eligibility are not a complete underwriting check; `WITHIN_RULES` is only the current two-rule screen.

## Existing schedule formulas and limitations

No schedule formula was newly invented. `LEGACY_MONTHLY` uses monthly nominal rate r = annual rate / 1200; flat interest is original principal × r each period with equal principal, while reducing-balance uses rounded EMI `P × r / (1 − (1+r)^−n)` (or P/n at zero rate), with interest on remaining balance. Amounts use Decimal.js and half-up two-decimal rounding; final principal is adjusted to settle the remaining balance. Month-end dates clamp to the last day.

Existing `ACTUAL_DAYS_V1` uses equal principal after any supported interest-only grace and simple interest = relevant principal × annualized rate × elapsed days / 360 or 365, with configured explicit holiday adjustments and final principal adjustment. The draft endpoint excludes nonmonthly frequency even though the underlying preview supports additional frequencies. Fees/taxes/charges are not calculated by this draft endpoint; configurations with fees or versioned charge rules are rejected, not silently omitted. The schedule is illustrative and does not imply a disbursement date or actual payment.

A fictional test for ₹1,000, 12 months, 12% annual flat rate produced ₹120.00 interest, ₹1,120.00 total, with first period ₹83.33 principal and ₹10.00 interest. Existing preview tests also cover reducing balance, actual-day behavior, rounding and date boundaries. These tests are not independent actuarial or regulatory certification.

## Verification

- `npm test`: **103/103 registered Vitest cases in 10 files passed**. One new registered backend case covers draft binding/schedule, expired date rejection, same-process competing revisions, stale effective rule, append-only triggers, tested foreign branch/institution denials, and a nonexistent approval route. Multiple assertions within it are not separate cases. Existing migration test was expanded with an isolated v26→v27 preservation scenario, not a new registered case.
- `npm run test:application-gate -w server`: **10/10 registered Playwright cases passed**. The existing credit UI case was extended to create and inspect a real internal draft and verify stale retry; it is not a new registered case.
- `npm run test:application-browser -w server`: **one standalone journey passed**, including existing axe scans, not a dedicated opened-draft accessibility audit.
- `test:application-exposure`, `test:application-multiprocess`, `test:loan-multiprocess`: passed. The two multiprocess scripts test existing migrations/application/product scenarios, **not** concurrent sanction draft creation or approval.
- Server and client builds passed separately, with existing Rollup/Zod comment and bundle-size warnings.

## Explicit NOT TESTED / remaining blockers

- Sanction maker-checker, concurrent/duplicate approval, authorized approver, rejection/return, automatic expiry and cancellation: not implemented, not tested.
- Customer identity binding, acceptance/decline evidence, offer presentation and PDF generation: not implemented, not tested.
- Structured credit-source verification, collateral/LTV, eligibility overrides and full assessment comparison: not implemented, not tested.
- Independent-process races for draft requests, injection rollback for draft audit, complete role/branch/company permission matrix, charged/nonmonthly product negative cases, latest product/credit races and all output-redaction cases: not comprehensively tested.
- Opened new draft panel accessibility, manual keyboard and screen-reader operation, full mobile interactions, customer/product browser regressions, and dependency audits were not rerun for this increment.
- Real malware scanning, key custody, legal and institution authorization, complete underwriting, accounting/ledger integration and operational settlement remain outside this increment. No production readiness or tamper-proof history claim is made.
