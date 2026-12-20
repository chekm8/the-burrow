-- The admin chooses which calendars appear and who each one is for.
-- Selection is durable configuration, so unlike the mirror it is exported.
CREATE TABLE calendar_calendars (
  google_calendar_id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  visible_wall INTEGER NOT NULL DEFAULT 1,
  visible_portal INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE calendar_calendar_people (
  calendar_id TEXT NOT NULL REFERENCES calendar_calendars(google_calendar_id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (calendar_id, person_id)
);

CREATE INDEX calendar_calendar_people_person ON calendar_calendar_people(person_id);
