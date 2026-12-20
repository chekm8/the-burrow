import { useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  isRefusal,
  type AdminPerson,
  type CalendarAdminState,
  type CalendarSaveInput,
  type CalendarFeed,
  type CalendarEvent,
  type CalendarFeedId,
  type CalendarManagedCalendar,
  type CalendarState,
  type PanelColorMode,
  type Person,
} from '../api.ts';
import { kept } from '../kept.ts';
import { Icon } from '../icons.tsx';
import { Masthead } from '../ui.tsx';
import { agoLabel, clockLabel } from './Calendar.tsx';

/**
 * THE CALENDAR — the Keeper's desk.
 *
 * Two feeds, their state, and the three things a Keeper can do about it.
 * The page never prints a credential: the only fields it renders are the
 * feed's label, the person it is bound to, the account address, the sync
 * times and the last error the server reported. The credentials themselves
 * live in an env drop-in on the VM and are never sent to the browser.
 */

/** The env drop-in that holds the Google credentials. Named, never read. */
export const CALENDAR_DROP_IN = 'burrow.service.d/calendar.conf';

const ROWS: CalendarFeedId[] = ['family', 'work'];

export function canOpenCalendarKeeper(role: Person['role']): boolean {
  return role === 'admin';
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The calendar desk did not answer.';
}

export function feedStateWord(feed: CalendarFeed): string {
  if (feed.state === 'connected') return feed.stale ? 'connected · may be out of date' : 'connected';
  if (feed.state === 'paused') return 'paused';
  if (feed.state === 'disconnected') return 'disconnected';
  return 'not connected';
}

export function lastSyncedWord(feed: CalendarFeed, now: Date, tz?: string | null): string {
  if (!feed.last_synced_at) return 'never synced';
  return `${clockLabel(feed.last_synced_at, tz)} · ${agoLabel(feed.last_synced_at, now)}`;
}

export function applyFeed(state: CalendarState, feed: CalendarFeed): CalendarState {
  return {
    ...state,
    feeds: state.feeds.map((row) => (row.id === feed.id ? feed : row)),
  };
}

export function nothingConfigured(state: CalendarState): boolean {
  return state.feeds.every((feed) => feed.state === 'not_connected');
}

export type CalendarFeedAction = 'sync' | 'pause' | 'resume';

export function actionsFor(feed: CalendarFeed): CalendarFeedAction[] {
  if (feed.state === 'not_connected') return [];
  if (feed.state === 'paused') return ['resume'];
  return ['sync', 'pause'];
}

const ACTION_LABEL: Record<CalendarFeedAction, string> = {
  sync: 'Sync now',
  pause: 'Pause',
  resume: 'Resume',
};

export function FeedRow({
  id,
  feed,
  now,
  tz,
  pending,
  onAction,
}: {
  id: CalendarFeedId;
  feed: CalendarFeed | null;
  now: Date;
  tz: string | null;
  pending: string | null;
  onAction: (feed: CalendarFeed, action: CalendarFeedAction) => void;
}) {
  const fallback = id === 'family' ? 'Family' : 'Work';
  return (
    <li className="card cal-keeper-feed" data-feed={id}>
      <div className="cal-keeper-feed-head">
        <h3>{feed?.label ?? fallback}</h3>
        <span className="cal-keeper-state" data-state={feed?.state ?? 'not_connected'}>
          {feed ? feedStateWord(feed) : 'not connected'}
        </span>
      </div>
      <dl className="cal-keeper-facts">
        <div>
          <dt>Bound to</dt>
          <dd>{feed?.person?.name ?? 'the house'}</dd>
        </div>
        <div>
          <dt>Account</dt>
          <dd>{feed?.account_email ?? 'none on file'}</dd>
        </div>
        <div>
          <dt>Last sync</dt>
          <dd>
            {feed ? lastSyncedWord(feed, now, tz) : 'never synced'}
            {feed?.state === 'connected' ? (
              <button
                className="cal-keeper-refresh"
                type="button"
                onClick={() => onAction(feed, 'sync')}
                disabled={pending !== null}
                aria-busy={pending === `${feed.id}:sync` ? 'true' : 'false'}
                aria-label={`Refresh ${feed.label} now`}
                title={`Refresh ${feed.label} now`}
              >
                <Icon name="refresh" />
              </button>
            ) : null}
          </dd>
        </div>
      </dl>
      {feed?.last_error ? (
        <p className="cal-keeper-error" role="status">Last error: {feed.last_error}</p>
      ) : null}
      {feed && actionsFor(feed).length > 0 ? (
        <div className="cal-keeper-actions">
          {actionsFor(feed).map((action) => (
            <button
              className="cal-keeper-action"
              type="button"
              key={action}
              data-cal-action={`${feed.id}:${action}`}
              disabled={pending !== null}
              onClick={() => onAction(feed, action)}
            >
              {pending === `${feed.id}:${action}` ? 'Working…' : ACTION_LABEL[action]}
            </button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

type CalendarTab = 'feeds' | 'calendars' | 'event-colors';

const EVENT_COLOR_PRESETS = [
  '#2f6feb',
  '#1f8a70',
  '#b7791f',
  '#b3404a',
  '#6b4c9a',
  '#345b7a',
  '#6b7280',
  '#8a5a2b',
];

function localDay(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function eventColor(event: CalendarEvent): string {
  return event.color ?? event.default_color ?? '#5b6472';
}

function eventDefaultColor(event: CalendarEvent): string {
  return event.default_color ?? event.color ?? '#5b6472';
}

/** Event colors live here, with the calendar selection, so the Keeper is the
 * one place that decides how the family's calendar is painted. */
function EventColorsView() {
  const [reloadKey, setReloadKey] = useState(0);
  const [from, to] = useMemo(() => [localDay(-30), localDay(31)] as const, []);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.calendarRange(from, to)
      .then((range) => {
        if (!active) return;
        setEvents(range.events);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : 'The calendar did not answer.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [from, to, reloadKey]);

  async function change(event: CalendarEvent, color: string | null): Promise<void> {
    if (pendingId !== null) return;
    setPendingId(event.id);
    setNotice(null);
    try {
      const next = color ? await api.setCalendarEventColor(event.id, color) : await api.clearCalendarEventColor(event.id);
      setEvents((current) =>
        current.map((row) =>
          row.id === event.id
            ? {
                ...row,
                color: next?.color ?? null,
                color_source: next?.color_source ?? null,
                default_color: next?.default_color ?? null,
              }
            : row,
        ),
      );
      setNotice(color ? `Color set for “${event.title}”.` : `Color restored for “${event.title}”.`);
    } catch (caught: unknown) {
      setNotice(caught instanceof Error ? caught.message : 'The color was not changed.');
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="cal-manage" data-cal-event-colors="true">
      <div className="cal-manage-head">
        <div>
          <h3>Event colors</h3>
          <p>
            Defaults come from each calendar&apos;s color in Google. Choose an
            override for one event, or restore it to the calendar color.
          </p>
        </div>
        <div className="cal-manage-actions">
          <button
            className="cal-keeper-action"
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
          >
            Reload
          </button>
        </div>
      </div>
      {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
      {error ? <p className="cal-keeper-notice" role="alert">{error}</p> : null}
      {loading ? <p className="cal-keeper-notice" role="status">Loading events…</p> : null}
      {!loading && !error && events.length === 0 ? (
        <p className="cal-keeper-empty">No events in the next two months.</p>
      ) : null}
      <div className="cal-event-color-list">
        {events.map((event) => {
          const color = eventColor(event);
          const defaultColor = eventDefaultColor(event);
          const overridden = event.color_source === 'override';
          return (
            <article className="cal-event-color-row" key={event.id} data-cal-event-id={event.id}>
              <span
                className="cal-event-color-swatch"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
              <div className="cal-event-color-copy">
                <strong>{event.title}</strong>
                <span>
                  {event.all_day ? 'All day' : event.start_label ?? 'Timed'} · {event.feed}
                  {overridden ? ' · custom' : ' · calendar color'}
                </span>
              </div>
              <div className="cal-event-color-actions">
                <label className="cal-event-color-pick">
                  <span>Pick</span>
                  <input
                    type="color"
                    value={color}
                    disabled={pendingId === event.id}
                    aria-label={`Pick a color for ${event.title}`}
                    onChange={(event2) => void change(event, event2.currentTarget.value)}
                  />
                </label>
                <div className="cal-event-color-presets" aria-label={`Choose a color for ${event.title}`}>
                  {EVENT_COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="cal-event-color-preset"
                      style={{ backgroundColor: preset }}
                      aria-label={`Set ${event.title} to ${preset}`}
                      disabled={pendingId === event.id}
                      onClick={() => void change(event, preset)}
                    />
                  ))}
                </div>
                <button
                  className="cal-keeper-action"
                  type="button"
                  disabled={pendingId === event.id || !overridden}
                  onClick={() => void change(event, null)}
                >
                  Restore default
                </button>
              </div>
              <span className="cal-event-color-default">
                Default: {defaultColor}
              </span>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/**
 * The Keeper's wall paint choice, next to the calendars it paints. It never
 * changes the calendar data: the wall either keeps its own feed colors or
 * inherits each event's effective calendar color.
 */
function PanelThemeView() {
  const [mode, setMode] = useState<PanelColorMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<PanelColorMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.calendarPanelColorMode()
      .then((answer) => {
        if (active) setMode(answer.mode);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : 'The panel paint did not answer.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function choose(next: PanelColorMode): Promise<void> {
    if (pending !== null || mode === null) return;
    setPending(next);
    setNotice(null);
    setError(null);
    try {
      const answer = await api.setCalendarPanelColorMode(next);
      setMode(answer.mode);
      setNotice(answer.mode === 'calendar' ? 'The wall now uses each calendar event’s color.' : 'The wall is back to its default panel theme.');
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'The panel paint was not changed.');
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="cal-manage" data-cal-panel-theme="true">
      <div className="cal-manage-head">
        <div>
          <h3>Panel calendar colors</h3>
          <p>
            Today, Week and Month on the kitchen wall. Keep the panel’s own feed
            colors, or let each event wear the color its calendar gives it.
          </p>
        </div>
      </div>
      {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
      {error ? <p className="cal-keeper-notice" role="alert">{error}</p> : null}
      {loading ? <p className="cal-keeper-notice" role="status">Loading panel paint…</p> : null}
      {mode === null && !loading ? null : (
        <div className="cal-theme-options" role="group" aria-label="Panel calendar colors">
          <button
            type="button"
            className="cal-theme-option"
            aria-pressed={mode === 'default'}
            disabled={pending !== null || loading}
            onClick={() => void choose('default')}
          >
            <span className="cal-theme-swatch is-default" aria-hidden="true" />
            <span>
              <b>Default panel theme</b>
              <small>The kitchen wall’s own feed colors</small>
            </span>
            {mode === 'default' ? <i className="cal-theme-check" aria-hidden="true">✓</i> : null}
          </button>
          <button
            type="button"
            className="cal-theme-option"
            aria-pressed={mode === 'calendar'}
            disabled={pending !== null || loading}
            onClick={() => void choose('calendar')}
          >
            <span className="cal-theme-swatch is-calendar" aria-hidden="true" />
            <span>
              <b>Calendar colors</b>
              <small>Each event’s color from its calendar</small>
            </span>
            {mode === 'calendar' ? <i className="cal-theme-check" aria-hidden="true">✓</i> : null}
          </button>
        </div>
      )}
      <p className="cal-keeper-foot">
        The choice is stored on the wall. It does not change Google or the Calendar’s event list.
      </p>
    </section>
  );
}


/**
 * The admin's calendar picker. It works from the selection the server returns,
 * not from Google directly: a change is a save, not a hidden sync.
 */
export function CalendarManageView({
  admin,
  people,
  pending,
  notice,
  loaded,
  onSave,
  onRefresh,
}: {
  admin: CalendarAdminState | null;
  people: AdminPerson[];
  pending: boolean;
  notice: string | null;
  loaded: boolean;
  onSave: (calendars: CalendarSaveInput[]) => void;
  onRefresh: () => void;
}) {
  const [draft, setDraft] = useState<CalendarManagedCalendar[] | null>(null);

  useEffect(() => {
    if (admin) setDraft(admin.calendars.map((calendar) => ({ ...calendar })));
  }, [admin]);

  if (!admin) {
    return <p className="cal-keeper-notice" role="status">Opening the calendar list…</p>;
  }
  const base = admin.calendars;
  const rows = draft ?? base;
  const selected = rows.filter((calendar) => calendar.selected);

  function patch(id: string, change: Partial<CalendarManagedCalendar>): void {
    setDraft((current) =>
      (current ?? base).map((calendar) =>
        calendar.google_calendar_id === id ? { ...calendar, ...change } : calendar,
      ),
    );
  }

  function togglePerson(id: string, personId: string): void {
    const row = rows.find((calendar) => calendar.google_calendar_id === id);
    if (!row) return;
    patch(id, {
      person_ids: row.person_ids.includes(personId)
        ? row.person_ids.filter((value) => value !== personId)
        : [...row.person_ids, personId],
    });
  }

  function save(): void {
    onSave(
      selected.map((calendar) => ({
        google_calendar_id: calendar.google_calendar_id,
        label: calendar.label.trim() || calendar.summary,
        person_ids: calendar.person_ids,
        visible_wall: calendar.visible_wall,
        visible_portal: calendar.visible_portal,
        position: calendar.position,
      })),
    );
  }

  return (
    <section className="cal-manage">
      <div className="cal-manage-head">
        <div>
          <h3>Calendars</h3>
          <p>
            Choose the calendars this Google account can see, who is busy for
            each, and where they appear.
          </p>
        </div>
        <div className="cal-manage-actions">
          <button className="cal-keeper-action" type="button" onClick={onRefresh} disabled={pending}>
            Refresh
          </button>
          <button
            className="cal-keeper-action"
            type="button"
            onClick={save}
            disabled={pending || !draft}
          >
            {pending ? 'Saving…' : 'Save calendars'}
          </button>
        </div>
      </div>
      {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
      {admin.error ? <p className="cal-keeper-notice" role="alert">{admin.error}</p> : null}
      {loaded && rows.length === 0 ? (
        <p className="cal-keeper-empty">No calendars are visible to this Google account.</p>
      ) : null}
      <ul className="cal-manage-list">
        {rows.map((row) => (
          <li className="cal-manage-row" key={row.google_calendar_id} data-calendar-id={row.google_calendar_id}>
            <label className="cal-manage-select">
              <input
                type="checkbox"
                checked={row.selected}
                onChange={(event) => patch(row.google_calendar_id, { selected: event.target.checked })}
              />
              <span>{row.summary}</span>
            </label>
            <div className="cal-manage-main">
              <input
                className="cal-manage-label"
                value={row.label}
                aria-label={`Label for ${row.summary}`}
                onChange={(event) => patch(row.google_calendar_id, { label: event.target.value })}
              />
              <div className="cal-manage-meta">
                <span>{row.primary ? 'Primary' : 'Shared'}</span>
                <span>{row.access_role}</span>
                <span className="cal-calendar-color-wrap">
                  <span
                    className="cal-calendar-color"
                    style={{ backgroundColor: row.color_hex ?? 'transparent' }}
                    aria-hidden="true"
                  />
                  Color: {row.color_hex ?? 'none from Google'}
                </span>
                {!row.available ? <span className="cal-manage-warn">Not visible to Google</span> : null}
              </div>
              <div className="cal-manage-people">
                <span className="cal-manage-small">Busy for</span>
                {people.map((person) => (
                  <label className="cal-person-chip" key={person.id}>
                    <input
                      type="checkbox"
                      checked={row.person_ids.includes(person.id)}
                      onChange={() => togglePerson(row.google_calendar_id, person.id)}
                    />
                    {person.name}
                  </label>
                ))}
                {people.length === 0 ? <span className="cal-manage-small">No family members.</span> : null}
              </div>
              <div className="cal-manage-toggles">
                <label>
                  <input
                    type="checkbox"
                    checked={row.visible_wall}
                    onChange={(event) => patch(row.google_calendar_id, { visible_wall: event.target.checked })}
                  />
                  Wall
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={row.visible_portal}
                    onChange={(event) => patch(row.google_calendar_id, { visible_portal: event.target.checked })}
                  />
                  Portal
                </label>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="cal-keeper-foot">
        Saving mirrors the selected calendars into The Calendar. It never writes
        to Google.
      </p>
    </section>
  );
}

export function CalendarKeeperView({
  state,
  now,
  pending,
  notice,
  onAction,
  tab,
  onTab,
  admin,
  people,
  adminPending,
  adminNotice,
  adminLoaded,
  onSaveCalendars,
  onRefreshCalendars,
}: {
  state: CalendarState;
  now: Date;
  pending: string | null;
  notice: string | null;
  onAction: (feed: CalendarFeed, action: CalendarFeedAction) => void;
  tab?: CalendarTab;
  onTab?: (tab: CalendarTab) => void;
  admin?: CalendarAdminState | null;
  people?: AdminPerson[];
  adminPending?: boolean;
  adminNotice?: string | null;
  adminLoaded?: boolean;
  onSaveCalendars?: (calendars: CalendarSaveInput[]) => void;
  onRefreshCalendars?: () => void;
}) {
  const empty = nothingConfigured(state);
  return (
    <main className="cal-keeper">
      <Masthead title="The Calendar" sub="the Keeper's desk — feeds and calendar selection" />
      {tab ? (
        <div className="cal-keeper-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'feeds'}
            className={tab === 'feeds' ? 'is-active' : undefined}
            onClick={() => onTab?.('feeds')}
          >
            Feeds
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'calendars'}
            className={tab === 'calendars' ? 'is-active' : undefined}
            onClick={() => onTab?.('calendars')}
          >
            Calendars
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'event-colors'}
            className={tab === 'event-colors' ? 'is-active' : undefined}
            onClick={() => onTab?.('event-colors')}
          >
            Event colors
          </button>
        </div>
      ) : null}
      <div className="cal-keeper-stack">
        {tab === 'event-colors' ? (
          <EventColorsView />
        ) : tab === 'calendars' ? (
          <>
            <CalendarManageView
              admin={admin ?? null}
              people={people ?? []}
              pending={adminPending ?? false}
              notice={adminNotice ?? null}
              loaded={adminLoaded ?? false}
              onSave={onSaveCalendars ?? (() => {})}
              onRefresh={onRefreshCalendars ?? (() => {})}
            />
            <PanelThemeView />
          </>
        ) : (
          <>
            {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
            {empty ? (
              <p className="cal-keeper-empty" data-cal-state="unconfigured">
                Neither feed is connected yet. The Google credentials live in the env
                drop-in <code>{CALENDAR_DROP_IN}</code> on the Burrow&apos;s own box;
                until they are in place there is nothing here to sync, and nothing is
                wrong.
              </p>
            ) : null}
            <ul className="cal-keeper-feeds">
              {[...state.feeds]
                .sort((a, b) => {
                  const ai = ROWS.indexOf(a.id);
                  const bi = ROWS.indexOf(b.id);
                  return (ai < 0 ? 1_000 : ai) - (bi < 0 ? 1_000 : bi) || a.id.localeCompare(b.id);
                })
                .map((feed) => (
                  <FeedRow
                    id={feed.id}
                    feed={feed}
                    now={now}
                    tz={state.tz}
                    pending={pending}
                    onAction={onAction}
                    key={feed.id}
                  />
                ))}
            </ul>
            <p className="cal-keeper-foot">
              Every selected calendar is a feed here. The Burrow only ever reads
              these calendars. Nothing here writes back to Google.
            </p>
          </>
        )}
      </div>
    </main>
  );
}

export function CalendarKeeperUnavailable({
  loaded,
  notice,
  onRetry,
}: {
  loaded: boolean;
  notice: string | null;
  onRetry: () => void;
}) {
  return (
    <main className="cal-keeper">
      <Masthead title="The Calendar" sub="the Keeper's desk — two feeds, read only" />
      <div className="cal-keeper-stack">
        {loaded ? (
          <>
            <p className="cal-keeper-empty" data-cal-state="unconfigured">
              The Calendar isn&apos;t connected yet. Its Google credentials live in the
              env drop-in <code>{CALENDAR_DROP_IN}</code> on the Burrow&apos;s own box;
              until they are in place there is nothing here to sync.
            </p>
            {notice ? <p className="cal-keeper-notice" role="status">{notice}</p> : null}
            <button className="cal-keeper-action" type="button" onClick={onRetry}>
              Try again
            </button>
          </>
        ) : (
          <p className="cal-keeper-notice" role="status">Opening the calendar desk…</p>
        )}
      </div>
    </main>
  );
}

export function CalendarKeeper() {
  const [state, setState] = useState<CalendarState | null>(() => kept(() => api.calendarKeeper()) ?? null);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<CalendarTab>('feeds');
  const [admin, setAdmin] = useState<CalendarAdminState | null>(null);
  const [people, setPeople] = useState<AdminPerson[]>([]);
  const [adminPending, setAdminPending] = useState(false);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [adminLoaded, setAdminLoaded] = useState(false);

  function load(): void {
    api.calendarKeeper()
      .then((next) => {
        setState(next);
        setNotice(null);
      })
      .catch((error: unknown) => {
        // The routes may not exist yet, or the desk may be refusing. Either
        // way the Keeper sees an honest "not connected", never a crash. A desk
        // already showing from an earlier copy stays up on any failure but a
        // refusal (smooth pass ruling iv, ISC-94, ISC-36); with none showing
        // it is null already.
        setState((current) => (isRefusal(error) ? null : current));
        setNotice(message(error));
      })
      .finally(() => setLoaded(true));
  }

  useEffect(load, []);

  function run(feed: CalendarFeed, action: CalendarFeedAction): void {
    const key = `${feed.id}:${action}`;
    if (pendingRef.current !== null) return;
    pendingRef.current = key;
    setPending(key);
    setNotice(null);
    api.calendarFeedAction(feed.id, action)
      .then((updated) => {
        setState((current) => (current ? applyFeed(current, updated) : current));
        setNotice(`${updated.label} is ${feedStateWord(updated)}.`);
      })
      .catch((error: unknown) => setNotice(message(error)))
      .finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
  }

  function loadCalendars(): void {
    setAdminLoaded(false);
    setAdminNotice(null);
    Promise.all([api.calendarAdmin(), api.adminPeople()])
      .then(([next, nextPeople]) => {
        setAdmin(next);
        setPeople(nextPeople.filter((person) => !person.disabled_at && person.role !== 'guest'));
      })
      .catch((error: unknown) => setAdminNotice(message(error)))
      .finally(() => setAdminLoaded(true));
  }

  useEffect(() => {
    if (tab === 'calendars') loadCalendars();
  }, [tab]);

  async function saveCalendars(calendars: CalendarSaveInput[]): Promise<void> {
    setAdminPending(true);
    setAdminNotice(null);
    try {
      const next = await api.saveCalendarAdmin(calendars);
      setAdmin(next);
      setAdminNotice(`Saved ${next.calendars.filter((calendar) => calendar.selected).length} calendar(s).`);
    } catch (error: unknown) {
      setAdminNotice(message(error));
    } finally {
      setAdminPending(false);
    }
  }

  if (!state) {
    return (
      <CalendarKeeperUnavailable
        loaded={loaded}
        notice={notice}
        onRetry={() => { setLoaded(false); load(); }}
      />
    );
  }

  return (
    <CalendarKeeperView
      state={state}
      now={new Date()}
      pending={pending}
      notice={notice}
      onAction={run}
      tab={tab}
      onTab={setTab}
      admin={admin}
      people={people}
      adminPending={adminPending}
      adminNotice={adminNotice}
      adminLoaded={adminLoaded}
      onSaveCalendars={saveCalendars}
      onRefreshCalendars={loadCalendars}
    />
  );
}
