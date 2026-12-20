-- Calendar colors are display metadata. The provider owns the calendar default;
-- this table owns an explicit event override. Neither writes back to Google.
ALTER TABLE calendar_calendars ADD COLUMN color_hex TEXT;

CREATE TABLE calendar_event_colors (
  event_id TEXT PRIMARY KEY,
  color_hex TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX calendar_event_colors_updated ON calendar_event_colors(updated_at);
