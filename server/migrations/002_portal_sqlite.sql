-- Development portal accounts are separate from the incomplete institution/customer schema.
CREATE TABLE portal_users (
 id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
 password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE portal_sessions (
 id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES portal_users(id),
 expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_portal_sessions_user ON portal_sessions(user_id);
CREATE TABLE portal_tickets (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES portal_users(id),
 subject TEXT NOT NULL, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_portal_tickets_user ON portal_tickets(user_id,created_at);
