# Credit decision and sanction execution report

**Overall result: PARTIAL — NOT ACCEPTED.** Working credit profile, two-rule assessment and recommendation increments were implemented, but the requested full credit engine and sanction module were not completed. Sanction proposals, maker-checker, acceptance and letters are absent. This is not production ready.

## Module status

| Module | Status | Actual scope |
|---|---|---|
| Financial profiles | **PARTIAL** | Persistent application-linked immutable revision snapshots: employment, employer, tenure, monthly/annual income, additional monthly income, expenses, EMI, assets, liabilities, proposed installment, source, remarks and linked evidence IDs. No structured multiple income sources, per-field provenance or full verification workflow. Annual income is informational and not converted into monthly income. |
| Credit assessment | **PARTIAL** | Decimal.js calculations and two configurable effective-dated rules, historical profile/rule snapshots, product revision and actor/audit references. Missing inputs or effective rules yield incomplete. LTV/collateral, generated installment schedules and comprehensive eligibility are absent. `WITHIN_RULES` means these two configured checks only, not complete underwriting or approval. |
| Credit review | **PARTIAL** | Assigned reviewer can append a recommendation tied to the current assessment/profile with reason, optimistic concurrency and audit. This does not change application status, request documents, return for correction, or approve/reject the application. Existing lifecycle APIs remain separate. |
| Sanction, maker-checker, acceptance and letter | **FAIL** | Not implemented or tested. No approval queue, sanctioned terms, letter or customer acceptance. |
| React integration | **PARTIAL** | A real application-detail panel supports profile revisions, rule revisions, calculation, histories and recommendations. Full requested screens, comparison, approval queue and sanction screens are absent. |
| Financial settlement | **PASS — safety boundary only** | This execution added no disbursement, loan payment, ledger posting, receipt or simulated transfer confirmation. It does not prove the entire portal's financial operations are complete or safe. |
| Security and regression | **PARTIAL** | Tested selected same-/cross-branch and institution denial, permission denial, staleness and append-only triggers. Full role matrix, multiprocess credit races, masking and accessibility remain unverified. |

## Files and migrations

Created `server/migrations/025_credit_assessment.sql`, `server/migrations/026_credit_review.sql`, `server/src/credit-assessment.ts`, `client/src/CreditAssessment.tsx`, and this report. Updated `server/src/database.ts`, `server/src/loan-applications.ts`, `client/src/LoanApplications.tsx`, `server/src/loan-applications.test.ts`, `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-gate.spec.mjs`, `server/tests/loan-application-multiprocess.mjs`, `server/tests/loan-provenance-multiprocess.mjs`, and `docs/API.md`. No files deliberately deleted. The repository has no Git metadata, so this list is based on work performed in this execution, not a Git diff.

025 adds `credit_rule_revisions`, `credit_profile_revisions`, `credit_assessment_revisions`, their history/effective-date indexes, immutability triggers, and permissions `credit.read`, `credit.manage`, `credit.rules.manage` initially granted to ADMIN. 026 adds `credit_review_revisions`, its history index and immutability triggers. Profile, assessment and review writes include an application audit event in the same immediate transaction. Rule revisions retain author/time but do not have a separate audit-event reference. History triggers do not defend against a privileged database administrator.

The persistent development SQLite database was **v24 before** and was observed at **v26 after** registering the additive migrations. A running development process appears to have applied them automatically; the exact process is not confirmed. The database was not intentionally recreated or reset; no real customer/financial records were deliberately inspected or used. Foreign-key check returned zero failures. Migration tests exercise upgrades from an isolated v22 fixture, not an independently comprehensive v24 preservation audit. No preview configuration was intentionally changed. API mounting remains development-only and no public deployment was made.

## API and frontend

Development-only routes, all relative to `/api/staff/loan-applications`:

- `GET/POST /credit-rules`: institution rule history / append effective-date rule revision with optimistic version.
- `GET /:id/credit`: scoped profile, assessment and recommendation history.
- `POST /:id/credit/profile`: append profile snapshot with optimistic version and validated linked evidence references.
- `POST /:id/credit/assess`: append assessment bound to the latest expected profile, current effective rule and immutable application product revision.
- `POST /:id/credit/reviews`: append assigned-reviewer recommendation, bound to current profile and assessment; no lifecycle change.

Credit reads additionally require application/customer access, `credit.read`, `kyc.documents.read` and `loan_products.read`; writes require `credit.manage` and revalidate session/permissions and same-branch writable application scope inside the transaction. Review adds `loan_applications.review`, assignment and an under-review/ready-for-review status. Rule changes require `credit.rules.manage`. Historical UI data is no-store; revisions are optimistic and append-only. Evidence must already be linked to the same application/customer; internally reviewed documents require CLEAN scan metadata, not proof of independent verification or actual malware-scanning operation.

The detail panel uses live backend responses for profile form, rule form, assessment calculation/results and history, and reviewer recommendation. The form saves complete new snapshots and does not prefill the last profile; users must explicitly enter values again. It does not implement a sanction screen. Dates use the database server UTC date to choose the highest effective date then revision.

## Calculation and evidence

`CREDIT_V1`, with decimal arithmetic and two-decimal half-up displayed values:

- Total monthly income = supplied primary monthly income + supplied additional monthly income.
- Net disposable = total monthly income − supplied household expenses − supplied existing EMI.
- Post-installment capacity = net disposable − supplied proposed monthly installment.
- DTI = (existing EMI + proposed installment) / total monthly income × 100.
- DTI limit compares exact decimal cross-products, not the rounded displayed percentage. Capacity is compared with the configured minimum.

Blank inputs are null, not zero. Missing primary/additional income, expenses, EMI, installment or effective rule makes the assessment incomplete; zero total income also makes DTI incomplete. Proposed installment is reviewer-supplied and not verified against a generated schedule. LTV remains null and collateral eligibility is not implemented. Asset/liability totals and annual income are recorded but not used in these formulas. Rule inputs, full profile inputs and results are retained with formula version, reviewer, revision and timestamp; input provenance is one profile-level declaration, not individually verified values.

Test fixture: 1000.10 + 99.90 income, 300 expenses, 100 EMI, 200 proposed installment produces 1100.00 income, 700.00 disposable, 500.00 capacity and 27.27% displayed DTI. A 100/300 DTI displayed as 33.33% correctly fails a 33.33% maximum because the unrounded ratio exceeds it. These are fictional automated fixtures, not actuarial or regulatory validation.

## Verification and limitations

- `npm test`: **102/102 registered Vitest cases**, 10 files passed. Seven new registered backend cases cover profile/missing data, decimal/rules, exact DTI boundary, evidence denial, cross-scope access, same-process concurrent revisions and assigned review.
- `npm run test:application-gate -w server`: **10/10 registered Playwright cases passed**. One added case exercises profile, rule, calculation, recommendation and reopening via the real UI and backend. An earlier run failed because two labels matched; the selector was disambiguated and the full suite passed on rerun.
- `npm run test:application-browser -w server`: **one standalone journey passed** with existing axe scans; the opened new credit panel was not included in a dedicated axe scan.
- `test:application-exposure`, `test:application-multiprocess`, `test:loan-multiprocess`: passed. The multiprocess tests cover existing migration/application/product races, **not** independent-process credit assessment or review races.
- Server and client builds passed; existing frontend Rollup/Zod comment and bundle-size warnings remain. The client was rebuilt after the final product-revision display correction.

**NOT TESTED:** complete credit-role matrix; all evidence/revision and scanner combinations; actual independent verification; credit-specific multiprocess races, rollback/fault injection, rule effective-date edge cases and full migration preservation; accessibility and manual screen-reader operation of the new panel; customer/product standalone browser regressions in this execution; all sanction, maker-checker, approval, acceptance, expiry, cancellation and letter scenarios, because those workflows do not exist. Full financial settlement, ledger and real external providers are outside this increment and remain unimplemented.
