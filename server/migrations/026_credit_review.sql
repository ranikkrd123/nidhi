-- Append-only recommendations are not sanctions and do not alter application status.
CREATE TABLE credit_review_revisions (
 id INTEGER PRIMARY KEY,application_id INTEGER NOT NULL REFERENCES loan_applications(id),revision INTEGER NOT NULL,
 assessment_id INTEGER NOT NULL REFERENCES credit_assessment_revisions(id),recommendation TEXT NOT NULL CHECK(recommendation IN ('RECOMMEND_CONSIDERATION','RECOMMEND_DECLINE','REQUEST_INFORMATION')),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 3 AND 500),actor_id INTEGER NOT NULL REFERENCES users(id),
 audit_id INTEGER NOT NULL UNIQUE REFERENCES loan_application_audit(id),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(application_id,revision)
);
CREATE INDEX ix_credit_review_history ON credit_review_revisions(application_id,revision DESC);
CREATE TRIGGER credit_reviews_no_update BEFORE UPDATE ON credit_review_revisions BEGIN SELECT RAISE(ABORT,'Credit review history is immutable'); END;
CREATE TRIGGER credit_reviews_no_delete BEFORE DELETE ON credit_review_revisions BEGIN SELECT RAISE(ABORT,'Credit review history is immutable'); END;
