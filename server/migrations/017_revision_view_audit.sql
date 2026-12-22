CREATE TABLE customer_revision_view_audit (
 id INTEGER PRIMARY KEY,
 document_id INTEGER NOT NULL REFERENCES customer_kyc_documents(id),
 actor_id INTEGER NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('HISTORY_LIST','REVIEW_HISTORY')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_customer_revision_view_document ON customer_revision_view_audit(document_id,id DESC);
