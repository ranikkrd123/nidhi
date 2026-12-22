# Task 08A.2 — pre-implementation audit

## Existing data and behavior

Loan product configurations are strict Zod-validated JSON stored per immutable configuration revision in `loan_product_revisions.configuration_json` (migration 018). Revision state/review metadata can change; configuration JSON is not changed by the product API. An authenticated visible product revision is used for preview. Historical records must not be rewritten or reinterpreted.

Each existing `fees` entry has `name`, `kind` (FIXED/PERCENT), `value`, `basis` (FIXED/LOAN_AMOUNT), free-text `conditions`, `settlement` (INCLUDED/DEDUCTED/SEPARATE), and `taxPercent`. FIXED requires FIXED basis and two or fewer decimals; PERCENT requires LOAN_AMOUNT and a rate up to 100. There is no code, explicit active status, mandatory/optional selection, collection frequency/timing, tax jurisdiction, tax rounding or tax ordering. Free-text conditions have no executable semantics. The meaning of INCLUDED (e.g. capitalized or included in principal), tax settlement and treatment of a deducted fee in total payable are not specified.

The existing singular `penalty` has `kind` (NONE/FIXED/PERCENT), `value`, `basis` (NONE/OVERDUE_AMOUNT), `graceDays` and optional `maximum`. It lacks a distinct penalty type, trigger, frequency, overdue-interest day count, grace boundary and rounding rule. No overdue events or scenarios are currently calculated.

Legacy monthly preview computes principal plus normal interest while explicitly excluding all fees, taxes and penalties. ACTUAL_DAYS_V1 currently rejects any nonempty legacy fee list; otherwise it excludes tax and penalties. Any extension must retain these behaviors for preexisting revisions and introduce an explicit opt-in/version for new calculations, rather than treating historical free-text fields as enforceable rules.

## Decisions required before calculations

1. Define whether total payable includes upfront deductions, and how upfront tax follows settlement, to avoid double counting or ambiguous totals.
2. Define permitted tax ordering/compounding and rounding; jurisdiction/rate are per configuration, not universal defaults.
3. Define explicit hypothetical penalty trigger, grace boundary, frequency and overdue-interest day-count conventions. Multiple defensible conventions exist; none follows from the old stored fields.
4. Whether/how to migrate historical fees/penalties needs a separate explicit revision; no automatic translation will be applied.

The above are blocked pending user decisions. Existing API permissions, branch scoping, maker-checker and immutable configuration history must remain intact. No application, transaction, collection, ledger or real overdue event should be created.
