# Database change (latest)

The running app now uses **SQLite for local development**, following the user’s permission to use another database. The MySQL-only instructions below describe the earlier plan and are superseded by [the current database guide](docs/DATABASE.md). No customer or financial workflows are implemented.

To run: `npm install`, then `npm run dev`. SQLite and its initial development schema are created automatically in `server/data/finora.sqlite`. Check `/api/health`. Run `npm run build` and `npm test`.

---

# Finora — financial institution management foundation

An early, non-production foundation for a MySQL-only financial ERP. The UI is an unauthenticated development shell, not an admin portal. No customer data or financial transactions are stored or simulated.

## Available now
- Responsive React/TypeScript workspace shell and setup guide.
- Indicative monthly reducing-balance EMI calculator: validated React form → Express API → separately tested calculation function. This uses floating point and is **not suitable for accounting, posted schedules, or product pricing**. Total is based on unrounded payment; rounding conventions will affect real schedules.
- Express health endpoint with real MySQL connection check. It returns 503 when `DATABASE_URL` is not configured or database is unreachable.
- Initial MySQL foundation migration for company, institution, branch, RBAC and customer entities. This is not a complete schema or implemented customer API.

## Run locally
Requires Node 20+ and MySQL 8.0+. Install with `npm install`. Create an empty database, e.g. `CREATE DATABASE finora CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`, create a restricted MySQL user, and apply `mysql -u <user> -p finora < server/migrations/001_foundation.sql`. Copy `server/.env.example` to `server/.env` and configure `DATABASE_URL`. Run `npm run dev`, open the Vite URL (normally port 5173). The calculator also works without MySQL; the health indicator will correctly report unavailable. Run `npm run build` and `npm test`.

The SQL is a single initial, manually applied migration, not a versioned migration runner; do not rerun it over existing tables. No seeder or default accounts are provided.

## Important security warning
Not production ready: no login, sessions, authorization, customer isolation, CSRF protection, audit, secure uploads, accounting, payments, regulatory rules or backup system are implemented. Never expose this shell to sensitive data or real users. Consult qualified legal and regulatory professionals before enabling products. See [progress](docs/PROGRESS.md), [architecture](docs/ARCHITECTURE.md), [ERD](docs/ERD.md), and [API](docs/API.md).

### Financial tools
The preview includes indicative EMI, FD and RD calculators. FD and RD assume monthly compounding; RD contributions occur at the end of each month. These are not customer accounts or contract quotes. See `docs/API.md` for limits and assumptions.

### Public frontend
The development preview now opens the public homepage at `/`. The internal dashboard shell is at `/workspace`, and the portal information page is at `/portal`. The portal does not yet provide login or customer account access. Finora is a placeholder brand and the homepage image is AI-generated. Configure real company information and obtain regulatory review before launch.

### Customer portal update
`/portal` now supports development account registration, login, logout, profile viewing, and customer-scoped support tickets using SQLite. Use **test information only**. This is not production-ready and does not include email verification, password recovery, customer financial accounts, payments or staff replies. See the progress and API documentation for details.

### Demo workspace
`/workspace` now includes fictional, SQLite-backed customer, branch, employee, group and task directories. Records can be added, edited, deleted, searched, filtered and exported as CSV. Dashboard figures derive from those demo records. This sandbox is unauthenticated: **do not enter real customer, identity or financial data**. It is not a complete financial ERP. See `docs/COMPLETION-REPORT.md`.

### Development staff portal
Open `/staff`. Fictional admin: `admin@finora.test` / `DemoAdmin!2026`. A branch-limited account is `officer@finora.test` with the same demo password. These are publicly known **development-only** accounts; use test information only. This adds a staff directory and branch-scoped basic customer directory, not a complete ERP. The separate `/workspace` demo remains unauthenticated. See `docs/COMPLETION-REPORT.md`.

### Customer document development slice
Staff with document permissions can open a customer, upload fictional PDF/PNG/JPEG documents and perform internal reviews. Files are encrypted in private local storage and are never served by a public static path. Fictional masked Aadhaar copies are supported, but scanning is fail-closed until a real ClamAV service is configured. This is an incomplete, unreviewed KYC development feature—not official identity verification. Never use real personal information or documents. See `docs/API.md` and `docs/COMPLETION-REPORT.md`.

### Task 07A customer development
The staff portal has encrypted extended personal/address/nominee profiles and restricted masked bank details, archive/restore, duplicate review, search/pagination and scoped CSV export. Aadhaar references accept only the last four digits; document files are quarantined unless a real ClamAV scan succeeds. Install and configure ClamAV via `CLAMD_SOCKET` to use document downloads/reviews. The current environment has no ClamAV, so scanning is BLOCKED; never enter real data. To run the isolated browser scenario, install Playwright Chromium (`npx playwright install chromium`) then `npm run test:e2e -w server`. See `docs/COMPLETION-REPORT.md` for remaining limitations.
