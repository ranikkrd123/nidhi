-- Fictional operational records for a non-financial development sandbox only.
CREATE TABLE demo_records (
 id INTEGER PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('customers','branches','employees','groups','tasks')),
 name TEXT NOT NULL,
 reference TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'Active',
 note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_demo_records_kind_status ON demo_records(kind,status);
CREATE TABLE demo_audit (
 id INTEGER PRIMARY KEY,
 record_id INTEGER NOT NULL,
 kind TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('created','updated','deleted')),
 name_snapshot TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_demo_audit_created ON demo_audit(id DESC);
INSERT INTO demo_records(kind,name,reference,status,note) VALUES
('branches','North Demo Branch','BR-001','Active','Illustrative branch'),
('branches','Central Demo Branch','BR-002','Active','Illustrative branch'),
('customers','Aarav Example','C-1001','Active','Synthetic record for demonstration'),
('customers','Meera Example','C-1002','KYC pending','Synthetic record for demonstration'),
('customers','Riya Example','C-1003','Under review','Synthetic record for demonstration'),
('employees','Anika Example','EMP-001','Active','Demo field officer'),
('employees','Kabir Example','EMP-002','Active','Demo branch officer'),
('groups','Sunrise Demo Group','GRP-001','Active','Example group'),
('groups','New Leaf Demo Group','GRP-002','Active','Example group'),
('tasks','Review demo customer files','TASK-001','Open','Illustrative task'),
('tasks','Prepare branch meeting','TASK-002','In progress','Illustrative task');
