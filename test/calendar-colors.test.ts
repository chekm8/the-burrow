import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { calendarAdminState } from '../server/modules/calendar/management.ts';
import { READONLY_SCOPE, TOKEN_URL, resetCalendarFetch, setCalendarFetch } from '../server/modules/calendar/google.ts';
import { eventsBetween } from '../server/modules/calendar/view.ts';

const NOW = Date.parse('2026-08-29T12:00:00Z');
const DAY_START = Date.parse('2026-08-29T13:00:00Z');
const DAY_END = Date.parse('2026-08-29T14:00:00Z');

let tmp: string;
type App = ReturnType<typeof createApp>;

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('calendar-colors')}.sqlite`));
  seedUsers(app.db);
  app.db.query(
    `INSERT INTO calendar_feeds (id, label, state, updated_at)
     VALUES ('cal', 'Colors', 'connected', ?)`,
  ).run(new Date(NOW).toISOString());
  app.db.query(
    `INSERT INTO calendar_calendars
       (google_calendar_id, label, visible_wall, visible_portal, position, color_hex, created_at, updated_at)
     VALUES ('cal', 'Colors', 1, 1, 0, '#2f6feb', ?, ?)`,
  ).run(new Date(NOW).toISOString(), new Date(NOW).toISOString());
  app.db.query(
    `INSERT INTO calendar_events
       (id, feed_id, title, location, all_day, start_at, end_at, start_date, end_date, updated_at)
     VALUES (?, 'cal', 'Color test', NULL, 0, ?, ?, NULL, NULL, ?)`,
  ).run('cal:evt', DAY_START, DAY_END, new Date(NOW).toISOString());
  return app;
}

function sessionFor(app: App, name: string): string {
  const raw = `${rid('calsid')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db.query(
    `INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    sha256(raw),
    userId(name),
    at.toISOString(),
    new Date(at.getTime() + 3_600_000).toISOString(),
    'calendar-colors-test',
  );
  return `${COOKIE}=${raw}`;
}

function request(app: App, method: string, path: string, cookie: string, body?: unknown): Promise<Response> {
  return app.fetch(new Request(`http://burrow.local${path}`, {
    method,
    headers: {
      cookie,
      origin: 'http://burrow.local',
      host: 'burrow.local',
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }));
}

beforeAll(() => { tmp = mkdtempSync(join(tmpdir(), 'burrow-calendar-colors-')); });
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
afterEach(() => resetCalendarFetch());

describe('calendar defaults from Google', () => {
  test('the default color is the calendar provider color, not a Burrow fallback', async () => {
    const saved = {
      BURROW_CAL_CLIENT_ID: process.env.BURROW_CAL_CLIENT_ID,
      BURROW_CAL_CLIENT_SECRET: process.env.BURROW_CAL_CLIENT_SECRET,
      BURROW_CAL_FAMILY_REFRESH_TOKEN: process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN,
    };
    process.env.BURROW_CAL_CLIENT_ID = 'client-id';
    process.env.BURROW_CAL_CLIENT_SECRET = 'client-secret';
    process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN = 'family-refresh';
    setCalendarFetch(async (input) => {
      const url = String(input);
      if (url === TOKEN_URL) {
        return Response.json({ access_token: 'at', scope: READONLY_SCOPE, expires_in: 3599 });
      }
      if (url.includes('/calendarList')) {
        return Response.json({
          items: [{
            id: 'primary',
            summary: 'Home',
            primary: true,
            accessRole: 'owner',
            backgroundColor: '#2f6feb',
          }],
        });
      }
      if (url.includes('/colors')) return Response.json({ calendar: {} });
      throw new Error(`unexpected Google URL: ${url}`);
    });

    const app = createApp(join(tmp, `${rid('calendar-admin')}.sqlite`));
    seedUsers(app.db);
    try {
      const admin = await calendarAdminState(app.db);
      expect(admin.error).toBeNull();
      expect(admin.calendars).toHaveLength(1);
      expect(admin.calendars[0]).toMatchObject({
        google_calendar_id: 'primary',
        summary: 'Home',
        selected: false,
        color_hex: '#2f6feb',
      });
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      resetCalendarFetch();
      app.db.close();
    }
  });
});

describe('calendar event colors', () => {
  test('an event starts with its calendar color and restore returns to it', async () => {
    const app = freshApp();
    const admin = sessionFor(app, 'Alex');
    const initial = eventsBetween(app.db, '2026-08-29', '2026-08-29')[0]!;
    expect(initial.color).toBe('#2f6feb');
    expect(initial.color_source).toBe('calendar');
    expect(initial.default_color).toBe('#2f6feb');

    const set = await request(app, 'PATCH', '/api/m/calendar/admin/calendar-events/cal:evt/color', admin, { color: '#b7791f' });
    expect(set.status).toBe(200);
    expect(await set.json()).toMatchObject({
      event_id: 'cal:evt',
      color: '#b7791f',
      color_source: 'override',
      default_color: '#2f6feb',
      color_overridden: true,
    });

    const overridden = eventsBetween(app.db, '2026-08-29', '2026-08-29')[0]!;
    expect(overridden.color).toBe('#b7791f');
    expect(overridden.color_source).toBe('override');

    const clear = await request(app, 'DELETE', '/api/m/calendar/admin/calendar-events/cal:evt/color', admin);
    expect(clear.status).toBe(200);
    expect(await clear.json()).toMatchObject({ color: '#2f6feb', color_source: 'calendar', color_overridden: false });
    app.db.close();
  });

  test('a calendar color change is the new default for un-overridden events', async () => {
    const app = freshApp();
    app.db.query('UPDATE calendar_calendars SET color_hex = ? WHERE google_calendar_id = ?').run('#b7791f', 'cal');
    const event = eventsBetween(app.db, '2026-08-29', '2026-08-29')[0]!;
    expect(event.color).toBe('#b7791f');
    expect(event.default_color).toBe('#b7791f');
    app.db.close();
  });

  test('invalid colors are refused and non-admins cannot change them', async () => {
    const app = freshApp();
    const admin = sessionFor(app, 'Alex');
    const member = sessionFor(app, 'Maya');

    const bad = await request(app, 'PATCH', '/api/m/calendar/admin/calendar-events/cal:evt/color', admin, { color: 'red' });
    expect(bad.status).toBe(400);

    const denied = await request(app, 'PATCH', '/api/m/calendar/admin/calendar-events/cal:evt/color', member, { color: '#b7791f' });
    expect(denied.status).toBeGreaterThanOrEqual(401);
    expect(denied.status).toBeLessThanOrEqual(403);
    expect(eventsBetween(app.db, '2026-08-29', '2026-08-29')[0]!.color).toBe('#2f6feb');
    app.db.close();
  });
});
