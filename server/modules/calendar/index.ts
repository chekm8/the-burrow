/**
 * THE CALENDAR — a read-only mirror plus the admin's calendar selection.
 *
 * Machine id `calendar`, family name "The Calendar". The legacy mirror has two
 * feeds: `family` (the shared house calendar) and `work` (Alex's business
 * primary, bound to one person, whom the family calls Dad). Phase 1 adds a
 * selection table: the admin chooses which calendars the read-only Google
 * account can see, labels them, binds family members, and chooses wall/portal
 * visibility. Phase 2 turns those selections into feeds and events. The
 * selection never writes to Google.
 *
 * Work titles are shown as they are — the decision was that a redacted 'Busy'
 * block is less useful to a family than the truth, and the pill is the only
 * place the distinction matters.
 *
 * THE SHAPE OF THIS MODULE, against the house rule that shared content carries
 * per-person interaction: the mirror has NO per-person interaction. Its two
 * feeds only read (`google.ts`), and both mirror tables are named in
 * `NOT_IN_THE_EXPORT` — the mirror is transient by construction, and a durable
 * copy of Alex's work day committed to a git repository nightly would be a
 * genuine harm rather than a durability win.
 *
 * The one write, on Alex's decision of 2026-11-22 (run ISA
 * wall-kit F7): the kitchen wall adds events to the FAMILY
 * calendar through a third key on a wall-only Google account, and only
 * `write/writer.ts` sends it. Which events the wall added is kept by id alone
 * (`wall-events.ts`), the only durable calendar rows, and the only export file
 * besides the countdowns'. The work calendar is never written to.
 *
 * THE SEAMS (run ISA wall-kit, foundation A-R1). Countdowns
 * (`countdowns.ts`), the week (`week.ts`) and the wall's own adds
 * (`wall-events.ts`, `write/`) are lane stubs, each off until its lane sets
 * `READY` (`server/lib/lane-seams.ts`). Off, they add no migration, route,
 * panel field, wall route or export file, and everything above holds as
 * written. The mirror tables stay out of the export whatever the lanes do: the
 * only calendar files an export may ever hold are the ones those lanes name.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import { actorPerson } from '../../actor.ts';
import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { laneFiles, laneList, unclaimedFiles, withLaneFields } from '../../lib/lane-seams.ts';
import type { TextNormalization } from '../../lib/text.ts';
import type { BurrowModule, Ctx, ExportFile, RestorePeople, ViewCtx } from '../../module.ts';
import * as countdowns from './countdowns.ts';
import * as wallEvents from './wall-events.ts';
import { calendarAdminState, saveCalendarSelections, exportCalendarSelections, restoreCalendarSelections, SELECTIONS_FILE } from './management.ts';
import { clearEventColor, setEventColor } from './colors.ts';
import * as wallWrite from './write/index.ts';
import * as panelColors from './write/panel-colors.ts';
import { panelColorMode, setPanelColorMode } from './write/store.ts';
import { ensureFeeds, feedRow, viewFeed, viewFeeds } from './feeds.ts';
import { startCalendar, syncAllFeeds, syncFeed } from './sync.ts';
import { dayOf, daySpan, tz } from './time.ts';
import { FEED_IDS, type CalendarFeed, type CalendarFeedId } from './types.ts';
import {
  MAX_RANGE_DAYS,
  dayView,
  rangeView,
  sortEvents,
  stateView,
  toEvent,
  todayView,
  validDay,
} from './view.ts';
import { calendarPanelApi } from './wall.ts';
import { demoCalendarEventRecords, isCalendarDemo } from '../../demo/index.ts';
import type { CalendarEvent } from './types.ts';

export { STALE_AFTER_MS } from './feeds.ts';
export { MAX_RANGE_DAYS } from './view.ts';
export { calendarAdminState, saveCalendarSelections, exportCalendarSelections, restoreCalendarSelections, SELECTIONS_FILE } from './management.ts';

function feedIdOf(db: DB, value: string | undefined): CalendarFeedId {
  // Phase 2: selected Google calendars are feeds too. The row is the
  // authority; an unknown id is a 404, not a new feed and not an audit.
  if (!value || !feedRow(db, value)) throw notFound('no such calendar feed');
  return value;
}

/** The moment a request is answered. One read, so a handler cannot disagree with itself. */
function nowMs(): number {
  return Date.now();
}

function feedView(db: DB, id: CalendarFeedId, at: number): CalendarFeed {
  const row = feedRow(db, id);
  if (!row) throw notFound('no such calendar feed');
  return viewFeed(db, row, at);
}

function mergeDemoEvents<T extends { events: CalendarEvent[] }>(
  db: DB,
  view: T,
  from: string,
  to: string,
  at = Date.now(),
): T {
  if (!isCalendarDemo(db)) return view;
  const zone = tz();
  const existingIds = new Set(view.events.map((e) => e.id));
  const demoEvents = demoCalendarEventRecords(at, zone)
    .map((row) => toEvent(row, zone))
    .filter((event) => !existingIds.has(event.id) && event.days.some((d) => d >= from && d <= to));
  if (demoEvents.length === 0) return view;
  return { ...view, events: sortEvents([...view.events, ...demoEvents]) };
}

function rangeHandler(ctx: Ctx) {
  const at = nowMs();
  const from = validDay(ctx.url.searchParams.get('from') ?? undefined, 'from');
  const to = validDay(ctx.url.searchParams.get('to') ?? undefined, 'to');
  if (to < from) throw badRequest('from must not be after to');
  const span = daySpan(from, to);
  if (span > MAX_RANGE_DAYS) {
    throw badRequest(`that is ${span} days; ask for ${MAX_RANGE_DAYS} or fewer`);
  }
  return mergeDemoEvents(ctx.db, rangeView(ctx.db, from, to, at, actorPerson(ctx.actor)), from, to, at);
}

/**
 * Pause is not a soft switch: it CLEARS the feed's events.
 *
 * A paused feed that kept showing yesterday's mirror would be the stale-pill
 * failure with no pill to warn about it, so pausing empties the mirror and
 * every surface honestly reports that it does not know.
 */
function pauseFeed(ctx: Ctx) {
  const at = nowMs();
  const id = feedIdOf(ctx.db, ctx.params.id);
  ensureFeeds(ctx.db, at);
  const stamp = new Date(at).toISOString();
  ctx.db.transaction(() => {
    ctx.db.query('DELETE FROM calendar_events WHERE feed_id = ?').run(id);
    ctx.db.query(
      `UPDATE calendar_feeds
          SET state = 'paused', paused_at = ?, last_synced_at = NULL,
              attempts = 0, next_attempt_at = NULL, updated_at = ?
        WHERE id = ?`,
    ).run(stamp, stamp, id);
    audit(ctx.db, ctx.actor, 'calendar.feed.pause', id, { feed: id });
  }).immediate();
  return feedView(ctx.db, id, at);
}

async function resumeFeed(ctx: Ctx) {
  const at = nowMs();
  const id = feedIdOf(ctx.db, ctx.params.id);
  ensureFeeds(ctx.db, at);
  const stamp = new Date(at).toISOString();
  ctx.db.transaction(() => {
    ctx.db.query(
      `UPDATE calendar_feeds
          SET state = 'not_connected', paused_at = NULL, last_error = NULL,
              attempts = 0, next_attempt_at = NULL, updated_at = ?
        WHERE id = ?`,
    ).run(stamp, id);
    audit(ctx.db, ctx.actor, 'calendar.feed.resume', id, { feed: id });
  }).immediate();
  await syncFeed(ctx.db, id, at);
  return feedView(ctx.db, id, nowMs());
}

async function saveCalendarSelection(ctx: Ctx) {
  const calendars = await ctx.body<unknown>();
  audit(ctx.db, ctx.actor, 'calendar.selection.save', 'calendar', {
    calendars: Array.isArray(calendars) ? calendars.length : 0,
  });
  return saveCalendarSelections(ctx.db, calendars, ctx.actor);
}

async function syncNow(ctx: Ctx) {
  const at = nowMs();
  const id = feedIdOf(ctx.db, ctx.params.id);
  ensureFeeds(ctx.db, at);
  audit(ctx.db, ctx.actor, 'calendar.feed.sync', id, { feed: id });
  // A paused feed is not woken by a sync — pause is the Keeper's word, and
  // `syncFeed` says so rather than quietly overriding it.
  await syncFeed(ctx.db, id, at);
  return feedView(ctx.db, id, nowMs());
}

/**
 * Refresh every connected calendar at once, from the family's own page. This
 * only reads the external calendars and replaces the mirror; it writes nothing
 * to Google. `calendar:read` is enough for that, so a family member can pull
 * the current week instead of waiting for the poll; the Keeper's per-feed
 * actions remain the admin-only controls for pausing, resuming and choosing.
 */
async function refreshCalendars(ctx: Ctx) {
  const at = nowMs();
  ensureFeeds(ctx.db, at);
  const targets = viewFeeds(ctx.db, at)
    .filter((feed) => feed.state === 'connected')
    .map((feed) => feed.id);
  audit(ctx.db, ctx.actor, 'calendar.feed.sync', 'all', { feeds: targets });
  await syncAllFeeds(ctx.db, at);
  return stateView(ctx.db, Date.now(), { viewerId: actorPerson(ctx.actor) });
}

/**
 * Home widget and wall panel are THE SAME BUILDER as `/today`.
 *
 * Three callers, one function: the panel in the kitchen cannot drift from the
 * phone in a pocket, because there is no second implementation to drift.
 */
function todayFor(ctx: ViewCtx, forPanel = false) {
  const at = ctx.today.getTime();
  const day = dayOf(at, tz());
  const view = mergeDemoEvents(ctx.db, dayView(ctx.db, day, at, ctx.userId), day, day, at);
  if (forPanel) return view;
  // The widget and the Calendar's own /today keep the panel's feed colors; the
  // Today block carries colors too, and TodayCard paints them only when the
  // Keeper chose the calendar theme.
  return {
    ...view,
    events: view.events.map(({ color: _color, color_source: _source, default_color: _default, ...event }) => event),
  };
}

/**
 * The wall panel: the same day as the widget and `/today`, plus the fields
 * only the kitchen wall reads. Each is a lane's, and with every lane off the
 * panel is `todayFor` to the byte.
 */
function panelFor(ctx: ViewCtx) {
  return {
    ...withLaneFields(todayFor(ctx, true), [
      ['countdowns', countdowns, () => countdowns.panelCountdowns(ctx)],
      ['adds', wallWrite, () => wallWrite.panelAdds(ctx)],
      ['voice_add', wallWrite, () => wallWrite.panelVoiceAdd(ctx)],
    ]),
    panel_color_mode: panelColorMode(ctx.db),
  };
}

/**
 * The mirror is never written: it is Google's, and Google still has it. The
 * only files are the lanes' own (the wall's events by id, the countdowns), and
 * a house with none of those rows writes none, so no `calendar/` folder.
 */
function exportCalendar(db: DB, text?: TextNormalization): ExportFile[] {
  const selections = exportCalendarSelections(db);
  return [
    ...(wallEvents.READY ? wallEvents.exportWallEvents(db, text) : []),
    ...(countdowns.READY ? countdowns.exportCountdowns(db, text) : []),
    ...(panelColors.READY ? panelColors.exportPanelColors(db, text) : []),
    ...(selections ? [selections] : []),
  ];
}

/**
 * The calendar's one restore: each lane reads exactly the files it names,
 * inside one transaction, and a file no lane names is refused.
 */
function restoreCalendar(db: DB, files: readonly ExportFile[], people: RestorePeople, text: TextNormalization): void {
  const events = laneFiles(files, wallEvents, wallEvents.FILES);
  const counts = laneFiles(files, countdowns, countdowns.FILES);
  const colors = laneFiles(files, panelColors, panelColors.FILES);
  const selections = laneFiles(files, { READY: true }, [SELECTIONS_FILE]);
  const unknown = unclaimedFiles(files, [events, counts, colors, selections]);
  if (unknown.length) throw new Error(`calendar export holds files no reader knows: ${unknown.map(({ path }) => path).join(', ')}`);
  db.transaction(() => {
    if (wallEvents.READY) wallEvents.restoreWallEvents(db, events, people, text);
    if (countdowns.READY) countdowns.restoreCountdowns(db, counts, people, text);
    if (panelColors.READY && colors.length > 0) panelColors.restorePanelColors(db, colors[0]!, people, text);
    if (selections.length > 0) restoreCalendarSelections(db, selections[0]!, people);
  })();
}

export const calendar: BurrowModule = {
  id: 'calendar',
  title: 'The Calendar',
  nav: { label: 'The Calendar', glyph: '🗓', href: '/calendar', order: 18 },
  migrations: [
    {
      name: 'calendar/001_schema.sql',
      sql: readFileSync(join(import.meta.dir, 'schema.sql'), 'utf8'),
    },
    ...laneList(wallEvents, wallEvents.MIGRATIONS),
    ...laneList(countdowns, countdowns.MIGRATIONS),
    {
      name: 'calendar/004_calendar_selections.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '004_calendar_selections.sql'), 'utf8'),
    },
    {
      name: 'calendar/005_generic_feeds.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '005_generic_feeds.sql'), 'utf8'),
    },
    {
      name: 'calendar/006_calendar_colors.sql',
      sql: readFileSync(join(import.meta.dir, 'migrations', '006_calendar_colors.sql'), 'utf8'),
    },
    ...laneList(panelColors, panelColors.MIGRATIONS),
  ],
  routes: [
    { method: 'GET', path: '/state', scope: 'calendar:read', handler: (ctx) => stateView(ctx.db, nowMs(), { viewerId: actorPerson(ctx.actor) }) },
    { method: 'GET', path: '/events', scope: 'calendar:read', handler: rangeHandler },
    { method: 'GET', path: '/today', scope: 'calendar:read', handler: (ctx) => {
      const at = nowMs();
      const day = dayOf(at, tz());
      return mergeDemoEvents(ctx.db, todayView(ctx.db, at, actorPerson(ctx.actor)), day, day, at);
    } },
    {
      method: 'GET',
      path: '/keeper',
      scope: 'calendar:read',
      admin: true,
      handler: (ctx) => stateView(ctx.db, nowMs(), { keeper: true }),
    },
    { method: 'POST', path: '/refresh', scope: 'calendar:read', handler: refreshCalendars },
    { method: 'POST', path: '/feeds/:id/pause', scope: 'calendar:write', admin: true, handler: pauseFeed },
    { method: 'POST', path: '/feeds/:id/resume', scope: 'calendar:write', admin: true, handler: resumeFeed },
    { method: 'POST', path: '/feeds/:id/sync', scope: 'calendar:write', admin: true, handler: syncNow },
    { method: 'GET', path: '/admin/calendars', scope: 'calendar:read', admin: true, handler: (ctx) => calendarAdminState(ctx.db) },
    { method: 'POST', path: '/admin/calendars', scope: 'calendar:write', admin: true, handler: saveCalendarSelection },
    { method: 'PATCH', path: '/admin/calendar-events/:id/color', scope: 'calendar:write', admin: true, handler: async (ctx) => {
      const body = await ctx.body<{ color?: unknown } | null>();
      return setEventColor(ctx.db, ctx.params.id!, body?.color, ctx.actor);
    } },
    { method: 'DELETE', path: '/admin/calendar-events/:id/color', scope: 'calendar:write', admin: true, handler: (ctx) => clearEventColor(ctx.db, ctx.params.id!, ctx.actor) ?? null },
    { method: 'GET', path: '/panel-colors', scope: 'calendar:read', admin: true, handler: (ctx) => ({ mode: panelColorMode(ctx.db) }) },
    { method: 'POST', path: '/panel-colors', scope: 'calendar:write', admin: true, handler: async (ctx) => {
      const body = await ctx.body<{ mode?: unknown } | null>();
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).join() !== 'mode' || (body.mode !== 'default' && body.mode !== 'calendar')) {
        throw badRequest('the panel colors take { "mode": "default" } or { "mode": "calendar" }');
      }
      setPanelColorMode(ctx.db, body.mode);
      return { mode: body.mode };
    } },
    ...laneList(countdowns, countdowns.ROUTES),
    ...laneList(wallWrite, wallWrite.ROUTES),
  ],
  widget: todayFor,
  panel: panelFor,
  /** The kitchen wall's month behind THE DAY, then the lanes' wall routes (`wall.ts`); LAN only. */
  panelApi: calendarPanelApi,
  exportContent: exportCalendar,
  restore: restoreCalendar,
  start: (db: DB) => startCalendar(db),
};
