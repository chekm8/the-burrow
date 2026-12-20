import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import {
  READONLY_SCOPE,
  TOKEN_URL,
  resetCalendarFetch,
  setCalendarFetch,
} from '../server/modules/calendar/google.ts';
import { seedFeeds } from '../server/modules/calendar/feeds.ts';
import { exportCalendarSelections, restoreCalendarSelections } from '../server/modules/calendar/management.ts';
import { seedUsers } from '../server/seed.ts';

const NOW = Date.parse('2026-08-29T19:00:00Z');

const ENV = [
  'BURROW_CAL_CLIENT_ID',
  'BURROW_CAL_CLIENT_SECRET',
  'BURROW_CAL_FAMILY_CLIENT_ID',
  'BURROW_CAL_FAMILY_CLIENT_SECRET',
  'BURROW_CAL_WORK_CLIENT_ID',
  'BURROW_CAL_WORK_CLIENT_SECRET',
  'BURROW_CAL_FAMILY_REFRESH_TOKEN',
  'BURROW_CAL_FAMILY_CALENDAR_ID',
  'BURROW_CAL_WORK_REFRESH_TOKEN',
  'BURROW_CAL_WORK_CALENDAR_ID',
  'BURROW_CAL_WORK_PERSON',
  'BURROW_CAL_WORK_LABEL',
] as const;

function clearEnv(): void {
  for (const name of ENV) delete process.env[name];
}

function configureBoth(): void {
  process.env.BURROW_CAL_CLIENT_ID = 'client-id';
  process.env.BURROW_CAL_CLIENT_SECRET = 'client-secret';
  process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN = 'family-refresh';
  process.env.BURROW_CAL_FAMILY_CALENDAR_ID = 'family@group.calendar.google.com';
  process.env.BURROW_CAL_WORK_REFRESH_TOKEN = 'work-refresh';
  process.env.BURROW_CAL_WORK_LABEL = 'Dad';
}

let tmp: string;
type App = ReturnType<typeof createApp>;

function freshApp(): App {
  const app = createApp(join(tmp, `${rid('calendar-admin')}.sqlite`));
  seedUsers(app.db);
  seedFeeds(app.db, NOW);
  return app;
}

function sessionFor(app: App, userId: string): string {
  const raw = `${rid('caladmin')}${crypto.randomUUID().replaceAll('-', '')}`;
  const at = new Date();
  app.db
    .query(
      `INSERT INTO sessions (id, user_id, created_at, expires_at, user_agent)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      sha256(raw),
      userId,
      at.toISOString(),
      new Date(at.getTime() + 3_600_000).toISOString(),
      'calendar-admin-test',
    );
  return `${COOKIE}=${raw}`;
}

function post(app: App, path: string, cookie: string, body?: unknown): Promise<Response> {
  return app.fetch(
    new Request(`http://burrow.local${path}`, {
      method: 'POST',
      headers: {
        cookie,
        origin: 'http://burrow.local',
        host: 'burrow.local',
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

function get(app: App, path: string, cookie: string): Promise<Response> {
  return app.fetch(new Request(`http://burrow.local${path}`, { headers: { cookie } }));
}

let calendars: Array<Record<string, unknown>>;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-calendar-admin-'));
});

beforeEach(() => {
  clearEnv();
  configureBoth();
  calendars = [
    { id: 'primary', summary: 'Home', primary: true, accessRole: 'owner' },
    { id: 'shared', summary: 'Mom', accessRole: 'reader' },
  ];
  setCalendarFetch(async (input) => {
    const url = String(input);
    if (url === TOKEN_URL) {
      return Response.json({ access_token: 'at', scope: READONLY_SCOPE, expires_in: 3599 });
    }
    if (url.includes('/calendarList')) return Response.json({ items: calendars });
    if (url.endsWith('/calendars/primary')) return Response.json({ id: 'alex@example.com' });
    return Response.json({ items: [] });
  });
});

afterEach(() => {
  resetCalendarFetch();
  clearEnv();
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

const slowTest = (
  label: string,
  fn: () => Promise<void>,
): void =>
  (test as unknown as (label: string, fn: () => Promise<void>, timeout: number) => void)(
    label,
    fn,
    15_000,
  );

describe('the Calendar admin selection (phase 1)', () => {
  slowTest('lists every calendar the account can see, with none selected yet', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);

    const response = await get(app, '/api/m/calendar/admin/calendars', cookie);
    expect(response.status).toBe(200);
    const state = await response.json();
    expect(state.error).toBeNull();
    expect(state.calendars.map((calendar: { google_calendar_id: string }) => calendar.google_calendar_id)).toEqual([
      'primary',
      'shared',
    ]);
    expect(state.calendars.every((calendar: { selected: boolean }) => calendar.selected === false)).toBe(true);
    app.db.close();
  });

  slowTest('saves labels, bindings, visibility, and prunes the old selection', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);

    const first = await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'primary',
            label: 'Home',
            person_ids: [admin.id, member.id],
            visible_wall: true,
            visible_portal: false,
            position: 0,
          },
          {
            google_calendar_id: 'shared',
            label: 'Mom',
            person_ids: [],
            visible_wall: true,
            visible_portal: true,
            position: 1,
          },
        ],
      },
    );
    expect(first.status).toBe(200);
    const saved = await first.json();
    expect(saved.calendars.find((calendar: { google_calendar_id: string }) => calendar.google_calendar_id === 'primary'))
      .toMatchObject({ selected: true, label: 'Home', visible_portal: false });
    expect([...(saved.calendars.find((calendar: { google_calendar_id: string }) => calendar.google_calendar_id === 'primary') as { person_ids: string[] }).person_ids].sort())
      .toEqual([admin.id, member.id].sort());

    const rows = app.db
      .query<{ google_calendar_id: string; label: string; visible_wall: number; visible_portal: number; position: number }, []>(
        'SELECT google_calendar_id, label, visible_wall, visible_portal, position FROM calendar_calendars ORDER BY position',
      )
      .all();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ google_calendar_id: 'primary', label: 'Home', visible_wall: 1, visible_portal: 0, position: 0 });

    const links = app.db
      .query<{ calendar_id: string; person_id: string }, []>(
        'SELECT calendar_id, person_id FROM calendar_calendar_people ORDER BY calendar_id, person_id',
      )
      .all();
    expect(links).toEqual([
      { calendar_id: 'primary', person_id: admin.id },
      { calendar_id: 'primary', person_id: member.id },
    ]);

    const audits = app.db
      .query<{ action: string }, []>("SELECT action FROM audit_log WHERE action = 'calendar.selections'")
      .all();
    expect(audits).toHaveLength(1);

    // Replacing the selection removes the old row, not just adds to it.
    const replaced = await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'shared',
            label: 'Mom only',
            person_ids: [member.id],
            visible_wall: true,
            visible_portal: true,
            position: 0,
          },
        ],
      },
    );
    expect(replaced.status).toBe(200);
    const remaining = app.db
      .query<{ google_calendar_id: string }, []>('SELECT google_calendar_id FROM calendar_calendars')
      .all();
    expect(remaining.map((row) => row.google_calendar_id)).toEqual(['shared']);
    app.db.close();
  });

  slowTest('a member cannot read or save the selection', async () => {
    const app = freshApp();
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, member.id);

    expect((await get(app, '/api/m/calendar/admin/calendars', cookie)).status).toBe(403);
    expect((await post(app, '/api/m/calendar/admin/calendars', cookie, { calendars: [] })).status).toBe(403);
    app.db.close();
  });

  slowTest('rejects an invisible calendar and an unknown person without writing', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);

    const invisible = await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'not-visible',
            label: 'Ghost',
            person_ids: [],
            visible_wall: true,
            visible_portal: true,
            position: 0,
          },
        ],
      },
    );
    expect(invisible.status).toBe(400);

    const unknownPerson = await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'primary',
            label: 'Home',
            person_ids: [member.id, 'missing-person'],
            visible_wall: true,
            visible_portal: true,
            position: 0,
          },
        ],
      },
    );
    expect(unknownPerson.status).toBe(400);
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM calendar_calendars').get()!.n).toBe(0);
    app.db.close();
  });

  slowTest('exports and restores labels, bindings, and visibility by name', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);
    await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'primary',
            label: 'Home',
            person_ids: [admin.id, member.id],
            visible_wall: true,
            visible_portal: false,
            position: 0,
          },
        ],
      },
    );

    const exported = exportCalendarSelections(app.db);
    expect(exported?.path).toBe('calendar/selections.json');
    expect(exported?.content).toContain('Home');

    app.db.query('DELETE FROM calendar_calendar_people').run();
    app.db.query('DELETE FROM calendar_calendars').run();
    const people = {
      list: app.db
        .query<{ id: string; name: string; username: string | null; role: string }, []>(
          'SELECT id, name, username, role FROM users ORDER BY name',
        )
        .all()
        .map((person) => ({
          id: person.id,
          name: person.name,
          originalName: person.name,
          username: person.username,
          role: person.role as 'admin' | 'member' | 'guest',
        })),
      byName: (name: unknown) =>
        typeof name === 'string' ? app.db.query<{ id: string }, [string]>('SELECT id FROM users WHERE name = ?').get(name)?.id : undefined,
      byUsername: () => undefined,
      hasId: (id: unknown): id is string => typeof id === 'string' && Boolean(app.db.query<{ id: string }, [string]>('SELECT id FROM users WHERE id = ?').get(id)),
    };
    restoreCalendarSelections(app.db, exported!, people);

    const restored = app.db
      .query<{ google_calendar_id: string; label: string; visible_portal: number }, []>(
        'SELECT google_calendar_id, label, visible_portal FROM calendar_calendars',
      )
      .all();
    expect(restored).toEqual([{ google_calendar_id: 'primary', label: 'Home', visible_portal: 0 }]);
    const restoredLinks = app.db
      .query<{ calendar_id: string; person_id: string }, []>(
        'SELECT calendar_id, person_id FROM calendar_calendar_people ORDER BY person_id',
      )
      .all();
    expect(restoredLinks.map((link) => link.person_id).sort()).toEqual(
      [admin.id, member.id].sort(),
    );
    app.db.close();
  });

  slowTest('an empty selection clears the rows', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);
    await post(
      app,
      '/api/m/calendar/admin/calendars',
      cookie,
      {
        calendars: [
          {
            google_calendar_id: 'primary',
            label: 'Home',
            person_ids: [],
            visible_wall: true,
            visible_portal: true,
            position: 0,
          },
        ],
      },
    );
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM calendar_calendars').get()!.n).toBe(1);

    const cleared = await post(app, '/api/m/calendar/admin/calendars', cookie, { calendars: [] });
    expect(cleared.status).toBe(200);
    expect(app.db.query<{ n: number }, []>('SELECT COUNT(*) AS n FROM calendar_calendars').get()!.n).toBe(0);
    app.db.close();
  });
});
