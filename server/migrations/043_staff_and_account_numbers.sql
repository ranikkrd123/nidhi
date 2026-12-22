-- Automatic identifiers. Every staff account gets a Staff ID (EMP-0001, numbered per institution)
-- and every customer portal account gets an Account ID (ACC-000001). The database assigns them
-- in the same statement that creates the account, so no account can exist without one, however it
-- was created. An identifier never changes and is never reused. Existing accounts are numbered in
-- the order they were created. Forward-only.
-- (Customer records created by staff already receive CUS- numbers; that is unchanged.)

CREATE TABLE staff_number_sequences (company_id INTEGER PRIMARY KEY REFERENCES companies(id), last_value INTEGER NOT NULL DEFAULT 0 CHECK(last_value>=0));
CREATE TABLE staff_numbers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  staff_no TEXT NOT NULL CHECK(staff_no GLOB 'EMP-[0-9][0-9][0-9][0-9]*'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(company_id,staff_no)
);
INSERT INTO staff_numbers(user_id,company_id,staff_no)
  SELECT u.id,u.company_id,'EMP-'||printf('%04d',row_number() OVER (PARTITION BY u.company_id ORDER BY u.id))
  FROM users u JOIN staff_profiles p ON p.user_id=u.id;
INSERT INTO staff_number_sequences(company_id,last_value) SELECT company_id,count(*) FROM staff_numbers GROUP BY company_id;

CREATE TRIGGER staff_numbers_guard BEFORE INSERT ON staff_numbers BEGIN
  SELECT RAISE(ABORT,'Staff ID must belong to the staff member''s institution') WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=NEW.user_id AND u.company_id=NEW.company_id);
END;
CREATE TRIGGER staff_numbers_no_update BEFORE UPDATE ON staff_numbers BEGIN SELECT RAISE(ABORT,'Staff IDs are immutable'); END;
CREATE TRIGGER staff_numbers_no_delete BEFORE DELETE ON staff_numbers BEGIN SELECT RAISE(ABORT,'Staff IDs are immutable'); END;
CREATE TRIGGER staff_profiles_assign_number AFTER INSERT ON staff_profiles BEGIN
  INSERT OR IGNORE INTO staff_number_sequences(company_id,last_value) SELECT u.company_id,0 FROM users u WHERE u.id=NEW.user_id;
  UPDATE staff_number_sequences SET last_value=last_value+1 WHERE company_id=(SELECT u.company_id FROM users u WHERE u.id=NEW.user_id);
  INSERT INTO staff_numbers(user_id,company_id,staff_no)
    SELECT u.id,u.company_id,'EMP-'||printf('%04d',s.last_value) FROM users u JOIN staff_number_sequences s ON s.company_id=u.company_id WHERE u.id=NEW.user_id;
END;

CREATE TABLE portal_account_sequence (id INTEGER PRIMARY KEY CHECK(id=1), last_value INTEGER NOT NULL DEFAULT 0 CHECK(last_value>=0));
CREATE TABLE portal_account_numbers (
  portal_user_id INTEGER PRIMARY KEY REFERENCES portal_users(id),
  account_no TEXT NOT NULL UNIQUE CHECK(account_no GLOB 'ACC-[0-9][0-9][0-9][0-9][0-9][0-9]*'),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO portal_account_numbers(portal_user_id,account_no) SELECT id,'ACC-'||printf('%06d',row_number() OVER (ORDER BY id)) FROM portal_users;
INSERT INTO portal_account_sequence(id,last_value) SELECT 1,count(*) FROM portal_account_numbers;

CREATE TRIGGER portal_account_numbers_no_update BEFORE UPDATE ON portal_account_numbers BEGIN SELECT RAISE(ABORT,'Account IDs are immutable'); END;
CREATE TRIGGER portal_account_numbers_no_delete BEFORE DELETE ON portal_account_numbers BEGIN SELECT RAISE(ABORT,'Account IDs are immutable'); END;
CREATE TRIGGER portal_users_assign_number AFTER INSERT ON portal_users BEGIN
  UPDATE portal_account_sequence SET last_value=last_value+1 WHERE id=1;
  INSERT INTO portal_account_numbers(portal_user_id,account_no) SELECT NEW.id,'ACC-'||printf('%06d',last_value) FROM portal_account_sequence WHERE id=1;
END;
