/**
 * The Calendar admin's choose-your-calendars desk (phase 1).
 *
 * Discovery asks Google for every calendar the read-only account can see; the
 * admin chooses some, labels them, binds family members to them, and chooses
 * where each appears. This file owns the request and the stored selection.
 *
 * It does not sync anything yet. Phase 2 will read the selected rows and turn
 * them into feeds/events. Until then the selection is a plan: saving it is
 * safe, and it never writes to Google.
 */

import type { DB } from '../../db.ts';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import { badRequest } from '../../lib/http.ts';
import type { ExportFile, RestorePeople } from '../../module.ts';
import {
  accessToken,
  listCalendars,
  listCalendarColors,
  type GoogleCalendar,
  type GoogleCalendarColors,
} from './google.ts';
import { primaryCredential, seedSelectedFeeds } from './feeds.ts';
import { syncFeed } from './sync.ts';

export type CalendarSelection = {
  googleCalendarId: string;
  label: string;
  personIds: string[];
  visibleWall: boolean;
  visiblePortal: boolean;
  position: number;
};

export type CalendarManaged = {
  google_calendar_id: string;
  summary: string;
  primary: boolean;
  access_role: string;
  /** False when the account can no longer see the calendar (or Google is down). */
  available: boolean;
  selected: boolean;
  label: string;
  person_ids: string[];
  person_names: string[];
  visible_wall: boolean;
  visible_portal: boolean;
  position: number;
  /** Resolved Google calendar color, or null when the provider gave none. */
  color_hex?: string | null;
};

export type CalendarAdminState = {
  calendars: CalendarManaged[];
  error: string | null;
};

type CalendarRow = {
  google_calendar_id: string;
  label: string;
  visible_wall: number;
  visible_portal: number;
  position: number;
  color_hex: string | null;
};

type CalendarPersonRow = {
  google_calendar_id: string;
  person_id: string;
  name: string;
};

const MAX_LABEL = 120;

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Google did not answer.';
}

type CalendarCatalog = { calendars: GoogleCalendar[]; colors: GoogleCalendarColors };

async function calendarCatalog(): Promise<CalendarCatalog> {
  const credential = primaryCredential();
  if (!credential) {
    throw new Error(
      'Google is not connected. Set the read-only family refresh token and its OAuth client in the Burrow env; this desk needs them to list calendars.',
    );
  }
  const grant = await accessToken(credential.client, credential.refreshToken);
  const [calendars, colors] = await Promise.all([
    listCalendars(grant.token),
    listCalendarColors(grant.token).catch(() => ({})),
  ]);
  return { calendars, colors };
}

async function visibleCalendars(): Promise<GoogleCalendar[]> {
  return (await calendarCatalog()).calendars;
}

function rowsByCalendar(db: DB): Map<string, CalendarRow> {
  const rows = db
    .query<CalendarRow, []>(
      `SELECT google_calendar_id, label, visible_wall, visible_portal, position, color_hex
         FROM calendar_calendars ORDER BY position, google_calendar_id`,
    )
    .all();
  return new Map(rows.map((row) => [row.google_calendar_id, row]));
}

function peopleByCalendar(db: DB): Map<string, CalendarPersonRow[]> {
  const rows = db
    // guests: Keeper-only route: the admin desk is parent-only and shows the
    // selected people's real names.
    .query<CalendarPersonRow, []>(
      `SELECT c.google_calendar_id, p.person_id, u.name
         FROM calendar_calendar_people p
         JOIN calendar_calendars c ON c.google_calendar_id = p.calendar_id
         JOIN users u ON u.id = p.person_id
        ORDER BY u.name, u.id`,
    )
    .all();
  const by = new Map<string, CalendarPersonRow[]>();
  for (const row of rows) {
    const list = by.get(row.google_calendar_id) ?? [];
    list.push(row);
    by.set(row.google_calendar_id, list);
  }
  return by;
}

function colorFor(
  calendar: GoogleCalendar,
  colors: GoogleCalendarColors,
): string | null {
  if (typeof calendar.backgroundColor === 'string' && calendar.backgroundColor.startsWith('#')) {
    return calendar.backgroundColor;
  }
  if (calendar.colorId) return colors[calendar.colorId]?.background ?? null;
  return null;
}

function rememberCalendarColors(
  db: DB,
  calendars: GoogleCalendar[],
  colors: GoogleCalendarColors,
): void {
  const update = db.query(
    'UPDATE calendar_calendars SET color_hex = ?, updated_at = ? WHERE google_calendar_id = ?',
  );
  const stamp = new Date().toISOString();
  for (const calendar of calendars) {
    const color = colorFor(calendar, colors);
    if (color) update.run(color, stamp, calendar.id);
  }
}

function fromRows(
  db: DB,
  available: GoogleCalendar[],
  error: string | null,
  colors: GoogleCalendarColors = {},
): CalendarAdminState {
  const saved = rowsByCalendar(db);
  const people = peopleByCalendar(db);
  const known = new Set(available.map((calendar) => calendar.id));
  const calendars: CalendarManaged[] = [];

  for (const google of available) {
    const selected = saved.get(google.id);
    const bound = people.get(google.id) ?? [];
    calendars.push({
      google_calendar_id: google.id,
      summary: google.summary?.trim() || google.id,
      primary: google.primary === true,
      access_role: google.accessRole ?? 'reader',
      available: true,
      selected: selected !== undefined,
      label: selected?.label || google.summary?.trim() || google.id,
      person_ids: bound.map((row) => row.person_id),
      person_names: bound.map((row) => row.name),
      visible_wall: (selected?.visible_wall ?? 1) === 1,
      visible_portal: (selected?.visible_portal ?? 1) === 1,
      position: selected?.position ?? 0,
      color_hex: selected?.color_hex ?? colorFor(google, colors),
    });
  }

  // A saved calendar the account can no longer see is still worth showing:
  // the admin needs to know a selection is stale, not have it vanish silently.
  for (const [id, selected] of saved) {
    if (known.has(id)) continue;
    const bound = people.get(id) ?? [];
    calendars.push({
      google_calendar_id: id,
      summary: selected.label,
      primary: false,
      access_role: 'unknown',
      available: false,
      selected: true,
      label: selected.label,
      person_ids: bound.map((row) => row.person_id),
      person_names: bound.map((row) => row.name),
      visible_wall: selected.visible_wall === 1,
      visible_portal: selected.visible_portal === 1,
      position: selected.position,
    });
  }

  calendars.sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return a.summary.localeCompare(b.summary);
  });
  return { calendars, error };
}

export async function calendarAdminState(db: DB): Promise<CalendarAdminState> {
  try {
    const catalog = await calendarCatalog();
    rememberCalendarColors(db, catalog.calendars, catalog.colors);
    return fromRows(db, catalog.calendars, null, catalog.colors);
  } catch (error) {
    return fromRows(db, [], message(error));
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw badRequest('send { calendars: [...] }');
  }
  return value as Record<string, unknown>;
}

function parseSelections(input: unknown): CalendarSelection[] {
  const root = asRecord(input);
  const raw = root.calendars;
  if (!Array.isArray(raw)) throw badRequest('calendars must be a list');
  const seen = new Set<string>();
  return raw.map((item, index) => {
    const where = `calendar ${index + 1}`;
    const row = asRecord(item);
    const googleCalendarId =
      typeof row.google_calendar_id === 'string' ? row.google_calendar_id.trim() : '';
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    if (!googleCalendarId) throw badRequest(`${where} needs a google_calendar_id`);
    if (!label) throw badRequest(`${where} needs a label`);
    if (label.length > MAX_LABEL) throw badRequest(`${where} label is too long (max ${MAX_LABEL})`);
    if (seen.has(googleCalendarId)) throw badRequest(`${where} repeats calendar ${googleCalendarId}`);
    seen.add(googleCalendarId);
    const people = row.person_ids;
    if (!Array.isArray(people) || people.some((person) => typeof person !== 'string')) {
      throw badRequest(`${where} person_ids must be a list of person ids`);
    }
    const personIds = [...new Set(people.map((person) => person.trim()))].filter(Boolean);
    if (personIds.length > 0 && people.some((person) => typeof person !== 'string' || person.trim() === '')) {
      throw badRequest(`${where} person_ids contains an empty id`);
    }
    const visibleWall = row.visible_wall !== false;
    const visiblePortal = row.visible_portal !== false;
    const position = typeof row.position === 'number' && Number.isFinite(row.position) ? row.position : index;
    return {
      googleCalendarId,
      label,
      personIds,
      visibleWall,
      visiblePortal,
      position,
    };
  });
}

function validPeople(db: DB, ids: string[]): void {
  if (ids.length === 0) return;
  for (const id of ids) {
    const row = db
      // guests: returns no other person's name: identity lookup returns only an id.
      .query<{ id: string }, [string]>(
        'SELECT id FROM users WHERE id = ? AND disabled_at IS NULL',
      )
      .get(id);
    if (!row) throw badRequest('one or more people no longer exist in the house');
  }
}

export async function saveCalendarSelections(
  db: DB,
  input: unknown,
  actor: Actor,
): Promise<CalendarAdminState> {
  const selections = parseSelections(input);
  const available = await visibleCalendars();
  const known = new Set(available.map((calendar) => calendar.id));
  for (const selection of selections) {
    if (!known.has(selection.googleCalendarId)) {
      throw badRequest(`calendar ${selection.label} is not visible to this Google account`);
    }
  }
  const personIds = [...new Set(selections.flatMap((selection) => selection.personIds))];
  validPeople(db, personIds);

  const beforeIds = [...rowsByCalendar(db).keys()];
  db.transaction(() => {
    db.query('DELETE FROM calendar_calendars').run();
    const insert = db.query(
      `INSERT INTO calendar_calendars
         (google_calendar_id, label, visible_wall, visible_portal, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const link = db.query(
      'INSERT INTO calendar_calendar_people (calendar_id, person_id) VALUES (?, ?)',
    );
    const stamp = new Date().toISOString();
    for (const selection of selections) {
      insert.run(
        selection.googleCalendarId,
        selection.label,
        selection.visibleWall ? 1 : 0,
        selection.visiblePortal ? 1 : 0,
        selection.position,
        stamp,
        stamp,
      );
      for (const personId of selection.personIds) link.run(selection.googleCalendarId, personId);
    }
    audit(
      db,
      actor,
      'calendar.selections',
      null,
      {
        selected: selections.map((selection) => selection.googleCalendarId),
        removed: beforeIds.filter((id) => !selections.some((s) => s.googleCalendarId === id)),
      },
    );
  }).immediate();

  // Phase 2: make the new selection live. Prune any feed row/events left
  // over from an unselected calendar, then sync calendars that are new to the
  // selection. Existing mirrors are left alone; their labels/bindings changed
  // without needing another Google round trip.
  const added = selections
    .map((selection) => selection.googleCalendarId)
    .filter((id) => !beforeIds.includes(id));
  seedSelectedFeeds(db, Date.now());
  await Promise.all(added.map((id) => syncFeed(db, id, Date.now())));

  return calendarAdminState(db);
}


export const SELECTIONS_FILE = 'calendar/selections.json';

type CalendarExport = {
  version: 1;
  calendars: {
    google_calendar_id: string;
    label: string;
    person_names: string[];
    visible_wall: boolean;
    visible_portal: boolean;
    position: number;
  }[];
};

/**
 * The selection is house configuration, not the mirror, so it exports. People
 * are exported by name and remapped on restore; Google ids are stable.
 */
export function exportCalendarSelections(db: DB): ExportFile | null {
  const rows = db
    // guests: export/restore/migration: durable configuration keeps real names;
    // restore remaps them by id.
    .query<
      {
        google_calendar_id: string;
        label: string;
        visible_wall: number;
        visible_portal: number;
        position: number;
        person_id: string | null;
        name: string | null;
      },
      []
    >(
      `SELECT c.google_calendar_id, c.label, c.visible_wall, c.visible_portal, c.position,
              p.person_id, u.name
         FROM calendar_calendars c
         LEFT JOIN calendar_calendar_people p ON p.calendar_id = c.google_calendar_id
         LEFT JOIN users u ON u.id = p.person_id
        ORDER BY c.position, c.google_calendar_id, u.name`,
    )
    .all();
  if (rows.length === 0) return null;

  const byId = new Map<string, CalendarExport['calendars'][number]>();
  for (const row of rows) {
    const existing = byId.get(row.google_calendar_id);
    if (!existing) {
      byId.set(row.google_calendar_id, {
        google_calendar_id: row.google_calendar_id,
        label: row.label,
        person_names: row.name ? [row.name] : [],
        visible_wall: row.visible_wall === 1,
        visible_portal: row.visible_portal === 1,
        position: row.position,
      });
    } else if (row.name) {
      existing.person_names.push(row.name);
    }
  }

  const file: CalendarExport = { version: 1, calendars: [...byId.values()] };
  return {
    path: SELECTIONS_FILE,
    content: `${JSON.stringify(file, null, 2)}\n`,
  };
}

function exactObject(raw: unknown, keys: readonly string[], where: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${SELECTIONS_FILE}: ${where} is not an object`);
  }
  const got = Object.keys(raw as Record<string, unknown>).sort();
  if (got.join(',') !== [...keys].sort().join(',')) {
    throw new Error(`${SELECTIONS_FILE}: ${where} must have exactly ${keys.join(', ')}`);
  }
  return raw as Record<string, unknown>;
}

export function restoreCalendarSelections(
  db: DB,
  file: ExportFile,
  people: RestorePeople,
): void {
  if (typeof file.content !== 'string') throw new Error(`${SELECTIONS_FILE} is not a plain file`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch {
    throw new Error(`${SELECTIONS_FILE} is not JSON`);
  }
  const top = exactObject(parsed, ['version', 'calendars'], 'the file');
  if (top.version !== 1) throw new Error(`${SELECTIONS_FILE}: version must be 1`);
  if (!Array.isArray(top.calendars)) throw new Error(`${SELECTIONS_FILE}: calendars must be a list`);

  const calendars = top.calendars.map((raw, index) => {
    const where = `calendar ${index + 1}`;
    const row = exactObject(
      raw,
      ['google_calendar_id', 'label', 'person_names', 'visible_wall', 'visible_portal', 'position'],
      where,
    );
    const googleCalendarId = row.google_calendar_id;
    const label = row.label;
    const personNames = row.person_names;
    const visibleWall = row.visible_wall;
    const visiblePortal = row.visible_portal;
    const position = row.position;
    if (typeof googleCalendarId !== 'string' || googleCalendarId === '') throw new Error(`${SELECTIONS_FILE}: ${where} has an invalid google_calendar_id`);
    if (typeof label !== 'string' || label.trim() === '') throw new Error(`${SELECTIONS_FILE}: ${where} needs a label`);
    if (!Array.isArray(personNames) || personNames.some((name) => typeof name !== 'string')) {
      throw new Error(`${SELECTIONS_FILE}: ${where} person_names must be a list of names`);
    }
    if (typeof visibleWall !== 'boolean' || typeof visiblePortal !== 'boolean') {
      throw new Error(`${SELECTIONS_FILE}: ${where} visibility must be true/false`);
    }
    if (typeof position !== 'number' || !Number.isFinite(position)) {
      throw new Error(`${SELECTIONS_FILE}: ${where} position must be a number`);
    }
    const personIds = personNames.map((name) => people.byName(name));
    if (personIds.some((id) => typeof id !== 'string')) {
      throw new Error(`${SELECTIONS_FILE}: ${where} names somebody who is not in the house`);
    }
    return {
      googleCalendarId,
      label: label.trim(),
      personIds: personIds as string[],
      visibleWall,
      visiblePortal,
      position,
    };
  });

  db.transaction(() => {
    db.query('DELETE FROM calendar_calendars').run();
    const insert = db.query(
      `INSERT INTO calendar_calendars
         (google_calendar_id, label, visible_wall, visible_portal, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const link = db.query(
      'INSERT INTO calendar_calendar_people (calendar_id, person_id) VALUES (?, ?)',
    );
    const stamp = new Date().toISOString();
    for (const calendar of calendars) {
      insert.run(
        calendar.googleCalendarId,
        calendar.label,
        calendar.visibleWall ? 1 : 0,
        calendar.visiblePortal ? 1 : 0,
        calendar.position,
        stamp,
        stamp,
      );
      for (const personId of calendar.personIds) link.run(calendar.googleCalendarId, personId);
    }
  })();
}
