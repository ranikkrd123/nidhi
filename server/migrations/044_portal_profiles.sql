-- Customer portal profile management.
-- portal_profiles holds the optional contact details a customer keeps up to date themselves.
-- portal_profile_events is the permanent history of every change to the account (details, email,
-- password, other devices signed out). History rows can never be changed or removed.
-- These are self-declared details for the portal account only; they are not verified identity (KYC) data.

CREATE TABLE portal_profiles (
  portal_user_id INTEGER PRIMARY KEY REFERENCES portal_users(id),
  phone TEXT CHECK(phone IS NULL OR length(phone) BETWEEN 7 AND 20),
  date_of_birth TEXT CHECK(date_of_birth IS NULL OR (date_of_birth GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(date_of_birth) IS date_of_birth)),
  address_line1 TEXT CHECK(address_line1 IS NULL OR length(address_line1) BETWEEN 1 AND 120),
  address_line2 TEXT CHECK(address_line2 IS NULL OR length(address_line2) BETWEEN 1 AND 120),
  city TEXT CHECK(city IS NULL OR length(city) BETWEEN 1 AND 80),
  state TEXT CHECK(state IS NULL OR length(state) BETWEEN 1 AND 80),
  postal_code TEXT CHECK(postal_code IS NULL OR postal_code GLOB '[1-9][0-9][0-9][0-9][0-9][0-9]'),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER portal_profiles_no_delete BEFORE DELETE ON portal_profiles BEGIN SELECT RAISE(ABORT,'Portal profiles cannot be deleted'); END;
CREATE TRIGGER portal_profiles_owner_fixed BEFORE UPDATE OF portal_user_id ON portal_profiles BEGIN SELECT RAISE(ABORT,'Portal profile owner is immutable'); END;

CREATE TABLE portal_profile_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  portal_user_id INTEGER NOT NULL REFERENCES portal_users(id),
  action TEXT NOT NULL CHECK(action IN ('DETAILS_UPDATED','EMAIL_CHANGED','PASSWORD_CHANGED','SESSIONS_SIGNED_OUT')),
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(detail_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_portal_profile_events_user ON portal_profile_events(portal_user_id,id);
CREATE TRIGGER portal_profile_events_no_update BEFORE UPDATE ON portal_profile_events BEGIN SELECT RAISE(ABORT,'Portal profile history is immutable'); END;
CREATE TRIGGER portal_profile_events_no_delete BEFORE DELETE ON portal_profile_events BEGIN SELECT RAISE(ABORT,'Portal profile history is immutable'); END;
