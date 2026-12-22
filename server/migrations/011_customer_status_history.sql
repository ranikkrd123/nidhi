CREATE TABLE customer_status_history (
 id INTEGER PRIMARY KEY,
 customer_id INTEGER NOT NULL REFERENCES customers(id),
 previous_status TEXT,
 new_status TEXT NOT NULL,
 reason TEXT NOT NULL,
 actor_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_customer_status_history ON customer_status_history(customer_id,id DESC);
