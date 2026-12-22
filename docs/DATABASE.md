# Development database update

The user authorized using another database after originally requesting MySQL only. The application now uses **SQLite for local development**. On API startup it creates `server/data/finora.sqlite` and applies `001_development_sqlite.sql` atomically, using SQLite `user_version` to avoid rerunning it. SQLite foreign-key enforcement and WAL are enabled on the connection. The file is persistent in the workspace and excluded from Git. `/api/health` performs an actual query and reports the engine and schema version.

The existing MySQL migration remains in the project as a separate, untested reference; it is not executed by the application. SQLite and MySQL have different types, concurrency and operational characteristics. SQLite's numeric affinity does not provide MySQL DECIMAL(20,2) guarantees; no financial tables or posting logic have been added. For the production ERP, select the database explicitly and implement exact decimal handling, concurrency controls, security, auditing, migrations and independent tests appropriate to that choice. SQLite here is not an endorsement for production financial operations.

No customers, user accounts, or financial records have been seeded. No customer, loan, accounting or authentication APIs are implemented. Never put sensitive data into this development database.

## Development customer portal
Migration `002_portal_sqlite.sql` adds development-only `portal_users`, `portal_sessions` and `portal_tickets`. Passwords are Argon2id hashes; sessions are revocable and tickets are filtered by the authenticated user. JWT signing key is generated locally under the ignored `server/data` directory; production needs a managed secret and additional security controls. Accounts in this slice are independent of the planned institution customer/KYC records. There are no actual loan, deposit, payment, accounting, or staff-reply records. Do not store real customer information in this preview.
