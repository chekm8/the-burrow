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
import { seedUsers } from '../server/seed.ts';
import { dayView } from '../server/modules/calendar/view.ts';

const NOW = Date.parse('2026-08-29T19:00:00Z');
const DAY = '2026-08-29';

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
  const app = createApp(join(tmp, `${rid('calendar-sync')}.sqlite`));
  seedUsers(app.db);
  seedFeeds(app.db, NOW);
  return app;
}

function sessionFor(app: App, userId: string): string {
  const raw = `${rid('calsync')}${crypto.randomUUID().replaceAll('-', '')}`;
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
      'calendar-sync-test',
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
let eventsByCalendar: Record<string, unknown[]>;

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-calendar-sync-'));
});

beforeEach(() => {
  clearEnv();
  configureBoth();
  calendars = [
    { id: 'primary', summary: 'Home', primary: true, accessRole: 'owner' },
    { id: 'shared', summary: 'Mom', accessRole: 'reader' },
  ];
  eventsByCalendar = {
    primary: [
      {
        id: 'evt_home',
        summary: 'Home appointment',
        start: { dateTime: '2026-08-29T10:00:00-05:00', timeZone: 'America/Chicago' },
        end: { dateTime: '2026-08-29T11:00:00-05:00', timeZone: 'America/Chicago' },
      },
    ],
    shared: [
      {
        id: 'evt_mom',
        summary: 'Mom call',
        start: { dateTime: '2026-08-29T12:00:00-05:00', timeZone: 'America/Chicago' },
        end: { dateTime: '2026-08-29T13:00:00-05:00', timeZone: 'America/Chicago' },
      },
    ],
  };
  setCalendarFetch(async (input) => {
    const url = String(input);
    if (url === TOKEN_URL) {
      return Response.json({ access_token: 'at', scope: READONLY_SCOPE, expires_in: 3599 });
    }
    if (url.includes('/calendarList')) return Response.json({ items: calendars });
    if (url.endsWith('/calendars/primary')) return Response.json({ id: 'alex@example.com' });
    const match = url.match(/\/calendars\/([^/]+)\/events/);
    if (match) {
      const id = decodeURIComponent(match[1]!);
      return Response.json({ items: eventsByCalendar[id] ?? [] });
    }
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

describe('selected calendars are live feeds (phase 2)', () => {
  test('saving a selection mirrors both calendars and labels them by feed', async () => {
    const app = freshApp();
    const admin = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get()!;
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, admin.id);

    const saved = await post(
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
            visible_portal: true,
            position: 0,
          },
          {
            google_calendar_id: 'shared',
            label: 'Mom',
            person_ids: [member.id],
            visible_wall: true,
            visible_portal: true,
            position: 1,
          },
        ],
      },
    );
    expect(saved.status).toBe(200);

    const eventsResponse = await get(
      app,
      `/api/m/calendar/events?from=${DAY}&to=${DAY}`,
      cookie,
    );
    expect(eventsResponse.status).toBe(200);
    const events = await eventsResponse.json();
    expect(events.events.map((event: { feed: string; title: string }) => [event.feed, event.title])).toEqual([
      ['primary', 'Home appointment'],
      ['shared', 'Mom call'],
    ]);
    expect(events.feeds.map((feed: { id: string; label: string }) => [feed.id, feed.label])).toEqual(
      expect.arrayContaining([
        ['primary', 'Home'],
        ['shared', 'Mom'],
      ]),
    );

    const feedRows = app.db
      .query<{ id: string; label: string; state: string }, [string, string]>(
        'SELECT id, label, state FROM calendar_feeds WHERE id IN (?, ?) ORDER BY id',
      )
      .all('primary', 'shared');
    expect(feedRows).toEqual([
      { id: 'primary', label: 'Home', state: 'connected' },
      { id: 'shared', label: 'Mom', state: 'connected' },
    ]);
    const links = app.db
      .query<{ feed_id: string; person_id: string }, []>(
        'SELECT feed_id, person_id FROM calendar_feed_people ORDER BY feed_id, person_id',
      )
      .all();
    expect(links).toEqual(
      expect.arrayContaining([
        { feed_id: 'primary', person_id: admin.id },
        { feed_id: 'primary', person_id: member.id },
        { feed_id: 'shared', person_id: member.id },
      ]),
    );

    const keeper = await (await get(app, '/api/m/calendar/keeper', cookie)).json();
    const sharedFeed = keeper.feeds.find((feed: { id: string }) => feed.id === 'shared');
    expect(sharedFeed?.person?.id).toBe(member.id);
    app.db.close();
  });

  test('duplicates on two calendars stay separate and are labeled by feed', async () => {
    eventsByCalendar.primary.push({
      id: 'dup_home',
      summary: 'Duplicate',
      start: { dateTime: '2026-08-29T14:00:00-05:00', timeZone: 'America/Chicago' },
      end: { dateTime: '2026-08-29T15:00:00-05:00', timeZone: 'America/Chicago' },
    });
    eventsByCalendar.shared.push({
      id: 'dup_mom',
      summary: 'Duplicate',
      start: { dateTime: '2026-08-29T15:00:00-05:00', timeZone: 'America/Chicago' },
      end: { dateTime: '2026-08-29T16:00:00-05:00', timeZone: 'America/Chicago' },
    });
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

    const response = await get(app, `/api/m/calendar/events?from=${DAY}&to=${DAY}`, cookie);
    const body = await response.json();
    const duplicates = body.events.filter((event: { title: string }) => event.title === 'Duplicate');
    expect(duplicates.map((event: { feed: string }) => event.feed).sort()).toEqual(['primary', 'shared']);
    expect(body.feeds.find((feed: { id: string }) => feed.id === 'primary')?.label).toBe('Home');
    expect(body.feeds.find((feed: { id: string }) => feed.id === 'shared')?.label).toBe('Mom');
    app.db.close();
  });

  test('each selected calendar gets its own combined busy pill', async () => {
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

    const view = dayView(app.db, DAY, Date.parse('2026-08-29T17:00:00Z'));
    expect(view.pills?.map((pill) => [pill.label, pill.kind])).toEqual(
      expect.arrayContaining([
        ['Home', 'free'],
        ['Mom', 'busy'],
      ]),
    );
    expect(view.pills?.find((pill) => pill.label === 'Mom')?.text).toContain('busy until');
    // Phase 4 adds work as another row when it is usable; this fixture's
    // work credential is not always usable, so the selected calendars are the
    // stable assertion. The new phase 4 file covers the work row itself.
    expect(view.pills?.map((pill) => pill.label)).toEqual(
      expect.arrayContaining(['Home', 'Mom']),
    );
    expect(view.pill.label).toBe('Dad');
    app.db.close();
  });

  test('unselecting a calendar deletes its mirrored events and feed row', async () => {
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
    expect(
      app.db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM calendar_events WHERE feed_id = ?').get('primary')!.n,
    ).toBe(1);

    const cleared = await post(app, '/api/m/calendar/admin/calendars', cookie, { calendars: [] });
    expect(cleared.status).toBe(200);
    expect(
      app.db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM calendar_events WHERE feed_id = ?').get('primary')!.n,
    ).toBe(0);
    expect(
      app.db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM calendar_feeds WHERE id = ?').get('primary')!.n,
    ).toBe(0);
    expect(
      app.db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM calendar_feed_people WHERE feed_id = ?').get('primary')!.n,
    ).toBe(0);
    app.db.close();
  });

  test('pause, resume and sync work on a selected calendar feed', async () => {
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

    const paused = await post(app, '/api/m/calendar/feeds/shared/pause', cookie);
    expect(paused.status).toBe(200);
    const pausedFeed = (await paused.json()) as { state: string };
    expect(pausedFeed.state).toBe('paused');
    expect(
      app.db.query<{ n: number }, [string]>(
        'SELECT COUNT(*) AS n FROM calendar_events WHERE feed_id = ?',
      ).get('shared')!.n,
    ).toBe(0);
    expect(
      app.db.query<{ n: number }, [string]>(
        'SELECT COUNT(*) AS n FROM calendar_events WHERE feed_id = ?',
      ).get('primary')!.n,
    ).toBe(1);

    const resumed = await post(app, '/api/m/calendar/feeds/shared/resume', cookie);
    expect(resumed.status).toBe(200);
    expect(((await resumed.json()) as { state: string }).state).toBe('connected');
    expect(
      app.db.query<{ n: number }, [string]>(
        'SELECT COUNT(*) AS n FROM calendar_events WHERE feed_id = ?',
      ).get('shared')!.n,
    ).toBe(1);

    const synced = await post(app, '/api/m/calendar/feeds/shared/sync', cookie);
    expect(synced.status).toBe(200);
    expect(((await synced.json()) as { state: string }).state).toBe('connected');
    app.db.close();
  });

  test('a member cannot save a selection into live feeds', async () => {
    const app = freshApp();
    const member = app.db.query<{ id: string }, []>("SELECT id FROM users WHERE role = 'member' LIMIT 1").get()!;
    const cookie = sessionFor(app, member.id);
    const response = await post(app, '/api/m/calendar/admin/calendars', cookie, {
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
    });
    expect(response.status).toBe(403);
    expect(
      app.db.query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM calendar_feeds WHERE id = ?').get('primary')!.n,
    ).toBe(0);
    app.db.close();
  });
});
