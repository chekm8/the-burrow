/** Display-only event colors. The provider owns the calendar default; this
 * table owns an explicit Keeper override and never writes back to Google. */
import type { DB } from '../../db.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import { badRequest } from '../../lib/http.ts';

export const CALENDAR_EVENT_FALLBACK_COLOR = '#5b6472';

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeColorHex(value: unknown): string {
  if (typeof value !== 'string') throw badRequest('color must be a hex value like #2f6feb');
  const color = value.trim();
  if (!HEX.test(color)) throw badRequest('color must be #rgb or #rrggbb');
  return color.toLowerCase();
}

type EventColorRow = {
  id: string;
  feed_id: string;
  calendar_color_hex: string | null;
  override_color_hex: string | null;
};

function eventColorRow(db: DB, eventId: string): EventColorRow | null {
  return db
    .query<EventColorRow, [string]>(
      `SELECT e.id, e.feed_id, c.color_hex AS calendar_color_hex, o.color_hex AS override_color_hex
         FROM calendar_events e
         LEFT JOIN calendar_calendars c ON c.google_calendar_id = e.feed_id
         LEFT JOIN calendar_event_colors o ON o.event_id = e.id
        WHERE e.id = ?`,
    )
    .get(eventId) ?? null;
}

export type EventColorState = {
  event_id: string;
  color: string;
  color_source: 'override' | 'calendar' | 'fallback';
  default_color: string;
  color_overridden: boolean;
};

export function eventColorState(db: DB, eventId: string): EventColorState | null {
  const row = eventColorRow(db, eventId);
  if (!row) return null;
  const color = row.override_color_hex ?? row.calendar_color_hex ?? CALENDAR_EVENT_FALLBACK_COLOR;
  const source = row.override_color_hex
    ? 'override'
    : row.calendar_color_hex
      ? 'calendar'
      : 'fallback';
  return {
    event_id: row.id,
    color,
    color_source: source,
    default_color: row.calendar_color_hex ?? CALENDAR_EVENT_FALLBACK_COLOR,
    color_overridden: row.override_color_hex !== null,
  };
}

export function setEventColor(
  db: DB,
  eventId: string,
  value: unknown,
  actor: Actor,
): EventColorState {
  const color = normalizeColorHex(value);
  db.transaction(() => {
    if (!eventColorRow(db, eventId)) throw badRequest('no such calendar event');
    db.query(
      `INSERT INTO calendar_event_colors (event_id, color_hex, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(event_id) DO UPDATE SET color_hex = excluded.color_hex, updated_at = excluded.updated_at`,
    ).run(eventId, color, new Date().toISOString());
    audit(db, actor, 'calendar.event.color.set', eventId, { color });
  }).immediate();
  const state = eventColorState(db, eventId);
  if (!state) throw badRequest('no such calendar event');
  return state;
}

export function clearEventColor(db: DB, eventId: string, actor: Actor): EventColorState | null {
  const removed = db.query('DELETE FROM calendar_event_colors WHERE event_id = ?').run(eventId);
  if (removed.changes > 0) audit(db, actor, 'calendar.event.color.clear', eventId, {});
  return eventColorState(db, eventId);
}
