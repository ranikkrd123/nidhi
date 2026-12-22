CREATE TABLE customer_duplicate_review_audit (
 id INTEGER PRIMARY KEY,
 customer_id INTEGER NOT NULL REFERENCES customers(id),
 matched_customer_id INTEGER NOT NULL REFERENCES customers(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 decision TEXT NOT NULL CHECK(decision='SEPARATE_RECORD'),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_duplicate_review_customer ON customer_duplicate_review_audit(customer_id,id DESC);
