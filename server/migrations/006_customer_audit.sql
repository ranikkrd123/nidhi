CREATE TABLE customer_change_audit (id INTEGER PRIMARY KEY, actor_user_id INTEGER NOT NULL REFERENCES users(id), customer_id INTEGER NOT NULL REFERENCES customers(id), branch_id INTEGER NOT NULL REFERENCES branches(id), action TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ix_customer_change_audit_customer ON customer_change_audit(customer_id,id);
