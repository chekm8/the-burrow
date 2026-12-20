import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { seedUsers } from '../server/seed.ts';
import { seedFeeds } from '../server/modules/calendar/feeds.ts';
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
  'BURROW_CAL_WORK_LABEL',
] as const;

function clearEnv(): void {
  for (const name of ENV) delete process.env[name];
}

function configureFeeds(): void {
  process.env.BURROW_CAL_CLIENT_ID = 'client-id';
  process.env.BURROW_CAL_CLIENT_SECRET = 'client-secret';
  process.env.BURROW_CAL_FAMILY_CLIENT_ID = 'family-client-id';
  process.env.BURROW_CAL_FAMILY_CLIENT_SECRET = 'family-client-secret';
  process.env.BURROW_CAL_FAMILY_REFRESH_TOKEN = 'family-refresh';
  process.env.BURROW_CAL_FAMILY_CALENDAR_ID = 'family@group.calendar.google.com';
  process.env.BURROW_CAL_WORK_CLIENT_ID = 'work-client-id';
  process.env.BURROW_CAL_WORK_CLIENT_SECRET = 'work-client-secret';
  process.env.BURROW_CAL_WORK_REFRESH_TOKEN = 'work-refresh';
  process.env.BURROW_CAL_WORK_CALENDAR_ID = 'work@group.calendar.google.com';
  process.env.BURROW_CAL_WORK_LABEL = 'Dad';
}

let tmp: string;

function freshApp() {
  const app = createApp(join(tmp, `${crypto.randomUUID()}.sqlite`));
  seedUsers(app.db);
  seedFeeds(app.db, NOW);
  return app;
}

function markConnected(app: ReturnType<typeof createApp>, feedId: string): void {
  app.db
    .query(
      `UPDATE calendar_feeds
          SET state = 'connected', last_synced_at = ?, last_error = NULL
        WHERE id = ?`,
    )
    .run(new Date(NOW).toISOString(), feedId);
}

function addEvent(
  app: ReturnType<typeof createApp>,
  feedId: string,
  id: string,
  title: string,
  start: string,
  end: string,
): void {
  app.db
    .query(
      `INSERT INTO calendar_events
        (id, feed_id, title, location, all_day, start_at, end_at, start_date, end_date, updated_at)
       VALUES (?, ?, ?, NULL, 0, ?, ?, NULL, NULL, ?)`,
    )
    .run(id, feedId, title, Date.parse(start), Date.parse(end), new Date(NOW).toISOString());
}

beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-pill-phase4-'));
});

afterEach(() => {
  clearEnv();
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('The Calendar — one pill per usable feed (phase 4)', () => {
  test('dayView returns one pill per feed, including work, and does not aggregate', () => {
    clearEnv();
    configureFeeds();
    const app = freshApp();
    markConnected(app, 'family');
    markConnected(app, 'work');
    addEvent(app, 'work', 'work:deploy', 'Deploy', '2026-08-29T18:00:00.000Z', '2026-08-29T19:30:00.000Z');

    const view = dayView(app.db, DAY, NOW);

    expect(view.pills?.map((pill) => [pill.label, pill.kind])).toEqual([
      ['Family', 'free'],
      ['Dad · work', 'busy'],
    ]);
    // `pill` is the legacy work sentence and uses the person's name; `pills`
    // carries the feed label so the UI can show one row per calendar.
    expect(view.pill.label).toBe('Dad');
    expect(view.pill.kind).toBe('busy');
    expect(view.pill.text).toContain('Dad is busy until');
    expect(view.pills!.find((pill) => pill.label === 'Dad · work')?.text).toContain(
      'Dad · work is busy until',
    );
    app.db.close();
  });

  test('a busy feed and a stale feed stay separate instead of collapsing to one answer', () => {
    clearEnv();
    configureFeeds();
    const app = freshApp();
    markConnected(app, 'family');
    app.db
      .query(
        `UPDATE calendar_feeds
            SET state = 'connected', last_synced_at = ?
          WHERE id = 'work'`,
      )
      .run('2026-08-29T15:00:00.000Z');
    addEvent(app, 'family', 'family:mom', 'Mom call', '2026-08-29T18:00:00.000Z', '2026-08-29T19:30:00.000Z');

    const view = dayView(app.db, DAY, NOW);

    expect(view.pills?.map((pill) => [pill.label, pill.kind])).toEqual([
      ['Family', 'busy'],
      ['Dad · work', 'unknown'],
    ]);
    expect(view.pill.kind).toBe('unknown');
    app.db.close();
  });

  test('two busy calendars keep their own until times instead of merging', () => {
    clearEnv();
    configureFeeds();
    const app = freshApp();
    markConnected(app, 'family');
    markConnected(app, 'work');
    addEvent(app, 'family', 'family:appointment', 'Appointment', '2026-08-29T17:30:00.000Z', '2026-08-29T19:30:00.000Z');
    addEvent(app, 'work', 'work:deploy', 'Deploy', '2026-08-29T18:30:00.000Z', '2026-08-29T20:00:00.000Z');

    const view = dayView(app.db, DAY, NOW);

    expect(view.pills?.map((pill) => [pill.label, pill.kind])).toEqual([
      ['Family', 'busy'],
      ['Dad · work', 'busy'],
    ]);
    expect(view.pills!.find((pill) => pill.label === 'Family')?.until).toBe('2026-08-29T19:30:00.000Z');
    expect(view.pills!.find((pill) => pill.label === 'Dad · work')?.until).toBe('2026-08-29T20:00:00.000Z');
    app.db.close();
  });

  test('a not_connected feed is a setup state, not a day pill', () => {
    clearEnv();
    configureFeeds();
    const app = freshApp();
    markConnected(app, 'family');
    app.db
      .query(
        `UPDATE calendar_feeds
            SET state = 'not_connected', last_synced_at = NULL
          WHERE id = 'work'`,
      )
      .run();

    const view = dayView(app.db, DAY, NOW);

    expect(view.pills?.map((pill) => [pill.label, pill.kind])).toEqual([['Family', 'free']]);
    app.db.close();
  });
});
