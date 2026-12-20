-- @no-transaction
-- Phase 2: selected calendars are feeds again, but the feed id is the Google
-- calendar id, not one of the two legacy names. SQLite cannot widen a CHECK in
-- place, so rebuild the feed table and add the many-to-many bindings.

PRAGMA foreign_keys = OFF;

BEGIN IMMEDIATE;

CREATE TABLE calendar_feeds_new (
  id TEXT PRIMARY KEY,
  person_id TEXT REFERENCES users(id),
  label TEXT NOT NULL,
  account_email TEXT,
  state TEXT NOT NULL
    CHECK (state IN ('not_connected', 'connected', 'disconnected', 'paused')),
  last_synced_at TEXT,
  last_error TEXT,
  paused_at TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  updated_at TEXT NOT NULL
);

INSERT INTO calendar_feeds_new (
  id, person_id, label, account_email, state, last_synced_at,
  last_error, paused_at, attempts, next_attempt_at, updated_at
)
SELECT
  id, person_id, label, account_email, state, last_synced_at,
  last_error, paused_at, attempts, next_attempt_at, updated_at
FROM calendar_feeds;

DROP TABLE calendar_feeds;
ALTER TABLE calendar_feeds_new RENAME TO calendar_feeds;

CREATE TABLE calendar_feed_people (
  feed_id TEXT NOT NULL REFERENCES calendar_feeds(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (feed_id, person_id)
);

CREATE INDEX calendar_feed_people_person ON calendar_feed_people(person_id);

-- The legacy work feed's single binding moves to the join table. The old
-- person_id column stays for the old code path until phase 3 removes it.
INSERT OR IGNORE INTO calendar_feed_people (feed_id, person_id)
SELECT id, person_id FROM calendar_feeds WHERE person_id IS NOT NULL;

COMMIT;

PRAGMA foreign_keys = ON;
