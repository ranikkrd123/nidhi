# Sanction Replacement Reassignment — Implementation Report

Date: 22 December 2026. Schema version after this work: 38 (was 37).

This is a development build using fictional data. It is not production-ready and this report does not claim otherwise. The limitations are listed at the end.

## What was built

An open replacement request (the request that lets a cancelled approved sanction be replaced by a new one on another application) can now be moved to a different eligible application. Each move is a new, permanent revision. Nothing is overwritten: the original target and every earlier target stay on record with who moved it, when and why.

Sanction drafts are tied to the exact revision that was active when they were written. After a reassignment, drafts and pending approvals on the released application can no longer be submitted or approved; a fresh draft on the new target is required. The final approval re-checks this inside its own transaction and links the new approved sanction to the correct target.

The staff portal also has a left sidebar for navigation.

## Rules enforced

| Rule | Enforced in the API | Enforced by database trigger |
|---|---|---|
| Reason is mandatory (3–500 characters) | Yes | Yes |
| New target is in the same institution, branch and customer as the cancelled sanction | Yes | Yes |
| New target is open (not cancelled or rejected) and has no draft, workflow or approved sanction | Yes | Yes |
| An application can be a replacement target only once, ever (blocks duplicates and cycles) | Yes | Yes (plus a unique index) |
| Request must be open: not withdrawn, no approved replacement | Yes | Yes |
| Revisions are gapless and the "previous target" must be the active one | Yes (`expectedRevision`) | Yes |
| Actor belongs to the branch and holds `sanctions.replace` and `sanctions.propose` | Yes, re-read inside the write transaction | Branch membership and audit ownership |
| Reassignment rows and their links cannot be updated or deleted | n/a | Yes |
| A draft, workflow or approved sanction must match the active revision | Yes, at submission, at every approval step and at final approval | Yes |

An identical retry by the same person (same target, reason and expected revision) returns the existing result and writes nothing.

## Changed files

New:

- `server/migrations/038_sanction_replacement_reassignments.sql`
- `server/src/sanction-reassignments.ts`
- `server/src/sanction-reassignment.test.ts`
- `server/src/sanction-reassignment-concurrency.test.ts`
- `server/tests/sanction-reassignment-ui.spec.mjs`
- `client/src/ReplacementReassignment.tsx`
- `server/scripts/db-snapshot.mjs` (read-only evidence snapshot)
- `docs/stabilization-evidence/reassignment-before.json`, `reassignment-after.json`

Modified:

- `server/src/database.ts` — registers migration 038.
- `server/src/sanction-approvals.ts` — submission, approval steps, final approval, replacement creation, withdrawal and the approvals read model use the active revision.
- `server/src/sanction-drafts.ts` — a new draft records the active request and revision.
- `server/src/loan-applications.ts` — mounts the new routes.
- `server/src/loan-application-migration.test.ts`, `server/tests/loan-application-multiprocess.mjs`, `server/tests/loan-provenance-multiprocess.mjs` — expected schema version 37 → 38.
- `client/src/SanctionApprovals.tsx` — reassignment panel, active/original target display, revised withdrawal wording.
- `client/src/StaffPortal.tsx`, `client/src/staff.css` — left sidebar.
- `client/src/loan-applications.css` — reassignment panel styles.
- `docs/API.md` — new "Replacement reassignment" section.

## Migration

`038_sanction_replacement_reassignments.sql`, forward-only. Migrations 001–037 were not edited and their constraints and triggers are unchanged.

- Table `sanction_replacement_reassignments`: one row per revision; unique per request and revision; the new target is globally unique; foreign keys to the request, both applications, the actor and the audit row.
- Table `sanction_reassignment_links`: links a cancelled sanction to its replacement when the request was reassigned; one per request, per original and per replacement.
- View `sanction_replacement_active_targets`: the current target and revision of every non-withdrawn request.
- Triggers: block update and delete on both tables; validate every reassignment; stop a reassigned-to application from becoming the target of another request; stop the older link table being used for a reassigned request; validate the new link table; require the active target to be free of sanction work before withdrawal; require drafts, workflows and approved sanctions to match the active revision.

## API endpoints

All under `/api/staff/loan-applications`, development-only like the rest of that router. `:id` is the application that holds the cancelled sanction.

| Method and path | Purpose | Permissions beyond the read set |
|---|---|---|
| `POST /:id/approved-sanction/replacement/reassign` | Reassign. Body: `requestId`, `expectedRevision`, `newApplicationId`, `reason`. Returns 201, or 200 with `replayed: true` for an identical retry. | `sanctions.replace`, `sanctions.propose` |
| `GET /:id/approved-sanction/replacement/:requestId/reassignment-candidates` | Eligible target applications and the current revision. | `sanctions.replace`, `sanctions.propose` |
| `GET /:id/approved-sanction/replacement/:requestId/reassignments` | Full history: revision, previous and new target, actor, reason, time, status. | none |

Errors: 404 (not found or outside the caller's institution or branch), 409 with code `STALE`, `CLOSED`, `INELIGIBLE` or `DUPLICATE`, 403, 401, 400.

`GET /:id/sanction-approvals` now also returns the revision and the assignment history for each replacement request.

Two audit actions are written per reassignment: `SANCTION_REPLACEMENT_REASSIGNED_TO` on the new target and `SANCTION_REPLACEMENT_REASSIGNED_AWAY` on the previous one.

## UI changes

- **Sanction approvals panel** (application detail → Final sanction approval → Open approval): each replacement request shows its active target and, if moved, the original target; an assignment history table (revision, from, to, reason, by, when, status); and a "Reassign target" action with a target picker, mandatory reason, confirmation step and server validation messages. The action is shown only to staff with both required permissions and only while the request is open.
- **Left sidebar** for signed-in staff: Dashboard, Staff & access, Customers & KYC, Loan products, Loan applications, Sanction approvals, Demo workspace, Public website, the signed-in user and Sign out. Entries follow the user's permissions. On narrow screens it becomes a slide-in menu. The login page is unchanged.

## Test results

Run on Windows 11, Node 24.

| Check | Result |
|---|---|
| Type check, server and client | Clean |
| Production build, server and client | Passes |
| `sanction-reassignment.test.ts` | 16 of 16 pass |
| `sanction-reassignment-concurrency.test.ts` (two real server processes, four rounds per race) | 3 of 3 pass |
| Full `npm test` | 171 of 173 pass |
| Browser journey `sanction-reassignment-ui.spec.mjs` (Edge) | Passes |
| Existing gate `loan-application-gate.spec.mjs` | 14 test bodies pass; the run is reported as 13 passed, 1 failed because the shutdown hook times out on Windows |
| Existing browser scripts: customer, loan products, loan applications | All print PASS |
| Existing scripts: exposure, provenance multi-process, application multi-process | All print PASS |

The two failing tests in `npm test` are in `malware-scanner.test.ts`. They open a Unix socket, which fails on Windows with `EACCES`. They failed the same way before this work (152 of 154 at baseline).

Required scenarios and where they are covered:

| Scenario | Covered by |
|---|---|
| Successful reassignment | in-process test, browser journey |
| Invalid customer, branch, institution | in-process tests |
| Ineligible target | in-process test |
| Duplicate assignment, cycles | in-process tests |
| Unauthorized access | in-process test, browser journey (hidden action and 403) |
| Revision immutability | in-process test (direct SQL update and delete refused) |
| Reassignment after draft creation; stale draft approval rejected | in-process tests, browser journey |
| Reassignment after workflow submission | in-process test |
| Withdrawal vs reassignment | concurrency test |
| Competing reassignments | concurrency test |
| Concurrent final approval vs reassignment | concurrency test |
| Injected database failure and rollback | in-process test |
| Fresh draft and approval on the new revision | in-process test, browser journey |

Concurrency outcomes observed (first request / second request): competing reassignments 201/409 three times and 409/201 once; final approval vs reassignment 409/201 twice and 201/409 twice; withdrawal vs reassignment 201/409 four times. In every round exactly one side won and the database was consistent afterwards.

## Database preservation

The development database was migrated in place, not reset. A copy taken beforehand is at `server/data/finora.backup-2026-12-22.sqlite`.

| | Before | After |
|---|---|---|
| Schema version | 37 | 38 |
| Tables | 63 | 65 |
| Foreign key violations | 0 | 0 |

The two added tables are empty. No table was removed. Every one of the 63 existing tables has the same row count and the same SHA-256 content hash before and after. The snapshots are in `docs/stabilization-evidence/reassignment-before.json` and `reassignment-after.json`.

## Remaining limitations

- **Withdrawal after reassignment can be blocked.** The existing rule from migration 037 still refuses withdrawal when the original target ever had a draft or workflow. That rule was preserved rather than weakened, so such a request can be reassigned or completed but not withdrawn.
- **Stale workflows are not closed automatically.** A pending workflow on a released application can no longer be approved, but it stays pending until its maker cancels it.
- **No dedicated permission.** Reassignment requires the existing `sanctions.replace` and `sanctions.propose` together. There is no separate reviewer step for a reassignment itself.
- **Concurrency order is not forced.** Races are run with real parallel requests; both orders were observed for two of the three races. For withdrawal vs reassignment only "withdrawal first" occurred under race; "reassignment first" is covered by a sequential test.
- **Direct SQL violations surface as HTTP 500.** The API checks every rule first, so this is reachable only if a trigger catches something the API missed.
- **Browser journey sets up its prerequisites through the API** (customer, applications, the cancelled sanction, drafts). The reassignment, history and approvals are driven through the real UI.
- **Windows test tooling.** The older `npm run test:*` browser and multi-process scripts check for a `/server` path and fail to start from `server/` on Windows; they run from the project root, and several then exit non-zero during process cleanup after printing PASS. The full suite also showed occasional timeouts under parallel load that passed on re-run.
- **The MySQL copy (`nidhi_db`) is a data export only.** Triggers, CHECK constraints and views are not converted, so none of the rules above are enforced there. The application runs on SQLite.
- **Not addressed here:** no live malware scanner in this environment, the loan and sanction routes remain development-only, and the build has had no security review or load testing.
