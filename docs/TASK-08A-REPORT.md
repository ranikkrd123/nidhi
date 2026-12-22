# Task 08A — progress report (incomplete)

## Status

**Incomplete; not approved for lending, accounting, regulatory or production use.** The existing monthly calculation and product revision controls remain in place. This increment adds a narrowly defined actual-day preview mode to the backend, but the requested financial configuration and repayment engine are not complete. No customer loan, disbursement, repayment, ledger posting or overdue event is created.

## Implemented backend subset

`ACTUAL_DAYS_V1` accepts flat or daily-reducing simple daily accrual, annual or monthly nominal input, ACT/360 or ACT/365, daily/weekly/fortnightly/monthly/quarterly repayment intervals, explicit first-repayment days or one interval, interest-only grace periods, a list of holiday dates and NONE/PREVIOUS/NEXT adjustment. No compounding is supported. In this mode the existing API field `months` represents the **number of installments**, not elapsed calendar months; min/max tenure likewise bound installment count. Existing legacy revisions continue to interpret it as months. The API still references the exact stored visible revision, with the existing product maker-checker and access controls.

Calculation conventions in this experimental subset:

- Convert a monthly nominal input to an annual nominal rate by multiplying by 12; annual input is unchanged. Rates are percentages.
- Each installment's interest is the original principal (flat) or opening outstanding principal (daily reducing) × annual rate / 100 × actual elapsed days / 360 or 365. The elapsed interval runs from the previous adjusted due date (or start date) to the current adjusted due date. Interest is rounded half-up to 2 decimals per installment.
- Grace installments pay interest only. Remaining installments use equal principal rounded half-up to 2 decimals, with the final installment settling the exact principal residual. Invalid rounded schedules and grace periods greater than or equal to installment count are rejected.
- Due dates are anchored to the original start or explicit first repayment; monthly/quarterly dates clamp the day to the end of each month. Only dates in the supplied holiday list are holidays; weekends are not implicitly holidays. Adjusted dates must be strictly increasing and no later than 2100-12-31. Conflicting adjustments are rejected, not silently repaired.
- Configurations with fees are rejected by the actual-day preview. Its totals include principal and interest only. Penalties are not applied; no overdue events are manufactured. Legacy previews continue to explicitly disclose exclusion of fees, taxes and penalties.

These are implemented conventions, **not independently validated institutional, actuarial or regulatory standards**. Date and rounding edge cases and independent financial benchmarks still need further coverage.

## Remaining / blocked

- The product form still exposes only the legacy monthly configuration; the new mode is currently configurable via the existing authenticated product API, not through a finished UI. Readable detail and full comparison of revisions remain incomplete. Editing an API-created actual-day configuration through the legacy form is not a complete configuration workflow.
- Fee/tax calculation, conditional rules, included/deducted/separate settlement, net disbursement and fee component reconciliation are not implemented. Actual-day previews with fees fail explicitly. Unclear fee conditions and settlement conventions require institution-approved specifications.
- Distinct overdue-charge configuration and application, broader compounding options and other interest/EMI conventions are not implemented. No inference or fake overdue events is performed. More independent benchmark, property, authorization and persistence tests are needed for the new mode specifically.
- User-interface labels were adjusted to distinguish actual-day installment counts and rate conventions, but full UI implementation and browser coverage for new mode remain outstanding.
- No independent actuarial, legal, regulatory or operational validation has been performed. SQLite remains a development/demo choice, not a production-readiness assertion. Existing real malware scanning, key custody, audit integrity and KYC/legal blockers remain.

## Changes and checks

- `server/src/loan-product-schema.ts`: additive actual-day fields and combination validation.
- `server/src/loan-preview.ts`: separate actual-day decimal engine; legacy monthly path retained.
- `server/src/loan-preview.test.ts`: four additional tests for actual-day calculations, leap/month-end dates, grace/holiday behavior, all five intervals and explicit rejections.
- `client/src/LoanProducts.tsx`: actual-day installment and rate labels; no complete new configuration form.
- No migration, new API endpoint, actual financial transaction or customer/KYC change.
- Backend tests: 43 passed. Full build passed (existing large-bundle and Zod annotation warnings); client rebuilt successfully after label changes. Full npm audit: 0 vulnerabilities at time of run.
- All three existing browser suites passed before the final label-only UI adjustment. The customer browser emitted expected missing-photo 404 log messages; the isolated clean-scanner fixture is not a real scanner. The new actual-day UI workflow has not been browser-tested.
