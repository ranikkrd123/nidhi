# Task 08A.2 — fees, taxes and hypothetical penalties

## Status: PARTIAL

**PASS for the explicitly limited, opt-in preview conventions described below.** Broader institutional conventions, production deployment and independent financial/legal validation remain **BLOCKED**. No loan application, disbursement, collection, real overdue event, payment integration or ledger transaction is created. The preview is experimental and not approved for actual lending or tax compliance.

## Audit and compatibility

The pre-code audit is in `docs/TASK-08A2-AUDIT.md`. Historical `fees` contain name, kind, value, basis, free-text conditions, settlement and a tax percentage, but not executable conditions, jurisdiction, frequency or tax policy. The historical singular penalty lacks trigger/frequency/day-count conventions. Those fields have **not** been reinterpreted or migrated. Legacy monthly previews continue to exclude them; actual-day previews continue to reject nonempty historical fees. New `chargeRulesV1` is opt-in and cannot coexist with historical fees or a non-NONE historical penalty; a new product revision must be explicitly configured and approved under the existing workflow. Historical JSON remains intact.

## Implemented

- Configurable coded and named fixed or principal-percentage fees: active/inactive, mandatory/optional, one-time upfront, with separately paid or deducted settlement. Optional fees apply only when explicitly selected in the preview. Inactive fees are not selected. Invalid combinations and deductions greater than principal are rejected.
- Per-fee, named and coded taxes with explicit jurisdiction and rate; taxable base FEE, non-compounding and HALF_UP rounding are required. Each tax is calculated independently on the rounded fee, separately rounded and itemized. No universal rate or legal compliance is assumed. Tax follows its fee's upfront settlement.
- Separate hypothetical late charge, fixed overdue penalty, percentage overdue penalty and overdue interest rules, each with code/name, method, overdue-amount basis, trigger, frequency, grace, optional cap, rounding and active flag. One-time fixed/percentage charges and simple daily overdue interest are supported. A sample overdue amount and days are required; none is fabricated. When days exceed grace, overdue interest uses **all supplied overdue days**, per the user's explicit decision. Overdue-interest rate is annual nominal with explicitly configured ACT/360 or ACT/365. Zero overdue amount with positive days is rejected.
- Preview keeps the original scheduled `totalPayable` meaning (principal + normal interest). Its separate financial breakdown shows fee/tax components, hypothetical penalties when supplied, gross obligation, deductions, net disbursement, separate payments, cash payable and cost. No scenario is labeled as 'not calculated', not as an actual absence of overdue. A deduction is not counted a second time as cash paid. Revision comparison shows versioned settings.
- Existing authorization, branch scope, visible revision selection, product revision maker-checker and history mechanisms remain; new rules are validated on save and again for preview. A product's historical configuration JSON is not mutated by API operations, although there is no claim of database-level tamper-proofing.

## Formula and agreed assumptions

All monetary math uses Decimal.js; fee, each tax and each penalty are rounded HALF_UP to two decimal places. Fixed fee = configured amount; percentage fee = principal × rate / 100. Tax = rounded fee × tax rate / 100, rounded independently; taxes never compound. Fee and taxes go together into deducted or separate totals.

A penalty triggers only if sample days > grace days. One-time fixed = fixed amount; one-time percentage = supplied overdue amount × rate / 100. Daily overdue interest = supplied overdue amount × annual rate / 100 × **all supplied overdue days** / 360 or 365, once the trigger is met. Each rounded penalty is capped at its configured maximum if present. No scenario means no penalty calculation.

Let P = principal, I = normal interest, F = selected fees, T = their taxes, D = deducted F+T, S = separately paid F+T, H = hypothetical penalties (zero only for aggregate display when no scenario; the response explicitly identifies absence of scenario). Then:

- Net illustrative disbursement = P − D.
- Scheduled payable = P + I; separately paid upfront = S.
- Total cash paid = P + I + S + H.
- Total cost relative to net proceeds = I + F + T + H.
- Gross obligation/cost-comparison figure = P + I + F + T + H; it includes D and is **not** an extra cash payment. The separate schedule is unchanged and does not include fees or penalties.

## Hand-calculated reference examples

These arithmetic checks were worked from the stated formulas independently of invoking the engine, not by an external professional and not as proof of legal or institutional validity.

1. P ₹1,000; normal interest ₹120; mandatory deducted fee 2% = ₹20; independent 18% tax = ₹3.60; optional separate fixed fee ₹10, selected; hypothetical late fixed charge ₹30 capped at ₹20 after grace. D = ₹23.60, net proceeds = ₹976.40, S = ₹10, total fees ₹30, tax ₹3.60, penalty ₹20, scheduled payable ₹1,120, cash paid ₹1,150, total cost ₹173.60, gross comparison figure ₹1,173.60. Reconciliation: cash paid ₹1,150 − net proceeds ₹976.40 = ₹173.60.
2. Rounded fee ₹0.05 with two independent 10% taxes: each raw ₹0.005 → ₹0.01 HALF_UP, total tax ₹0.02. Reversing their order does not change the total; there is no tax-on-tax.
3. Sample overdue ₹1,000, 10 days, grace 3 days, annual nominal overdue rate 36%, ACT/360: trigger met, all 10 days used; ₹1,000 × 0.36 × 10 / 360 = ₹10.00 before any cap. At 3 days the trigger is not met.

## Files, APIs and migrations

- New: `server/src/loan-charges.ts`, `server/src/loan-charges.test.ts`, `docs/TASK-08A2-AUDIT.md`, this report.
- Modified: `server/src/loan-product-schema.ts`, `server/src/loan-products.ts`, `server/src/staff.test.ts`, `client/src/LoanProducts.tsx`, `server/tests/loan-products-browser.mjs`, `docs/API.md`.
- No database migration and no data reset. Existing product configuration and preview endpoints extended; optional `chargeScenario` and additive `financialBreakdown` are documented in `docs/API.md`.

## Verification

- Backend: **54 tests passed**. Includes fixed/percentage/multiple fees, optional selection, independent multiple taxes and order, tax rounding, deduction/separate reconciliation, invalid rules, zero/boundary cases, grace/caps, all-days overdue interest, both schedule modes and inherited regression coverage. Integration tests verify unauthorized access, branch restrictions, revision controls and persistence. The fee-specific branch restriction relies on the same product-scoped preview handler and existing branch tests rather than a separate fee-only branch fixture.
- All three browser regression suites passed. The loan workflow covers actual-day product creation with fee/tax and penalty configuration, useful error for an invalid 101% tax, saved/reopened values, sample penalty preview and invalid sample error, independent approvals, revised fee comparison, mobile form/detail/preview and restart persistence. The final loan suite was rerun after the no-scenario disclosure change; customer suites passed immediately before that isolated display/API addition. Missing-photo 404s and explicit negative-test 400s were expected; the deterministic scanner fixture is not a real scanner. Mobile is functional viewport coverage, not exhaustive visual or accessibility validation.
- Full build passed; existing large-bundle and Zod annotation warnings remain. Full and production npm audits each reported 0 vulnerabilities. Server rebuilt and backend tests reran after the final preview revalidation change.

## Unsupported / blocked

Capitalized/INCLUDED fees, recurring fees, conditional free-text execution, percentage bases other than principal, different fee/tax settlement, tax-on-tax or other tax bases/rounding, recurring fixed penalties, overdue-interest compounding, allocation across multiple overdue installments, automatic detection of overdue and real collections are not supported. User-approved conventions are only an experimental illustration and do not establish institution policy or legal tax compliance. Independent financial, actuarial, tax, regulatory and operational validation is still required. Existing scanner, KYC/legal, key custody, audit-integrity and deployment blockers remain. No production-readiness claim is made.
