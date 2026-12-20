/**
 * The two feeds: where their credentials come from, and how a row becomes the
 * `CalendarFeed` every surface shows.
 *
 * Credentials live in the ENVIRONMENT and nowhere else — a systemd drop-in
 * `burrow.service.d/calendar.conf` carries them. Nothing is written to the
 * repository, nothing reaches the export, and a refresh token never leaves
 * this process.
 *
 * A feed is CONFIGURED when it has BOTH a refresh token and a calendar id.
 * Anything less is dormant: one honest line at start, `not_connected` on every
 * surface, no retries, no crash.
 */

import type { DB } from '../../db.ts';
import { guestVisible, maskGuest, nameFor } from '../../lib/guests.ts';
import { getUser } from '../../actor.ts';
import type { OAuthClient } from './google.ts';
import { FEED_IDS, type CalendarFeed, type CalendarFeedId, type CalendarFeedState } from './types.ts';

/** A feed whose newest successful sync is older than this is `stale`. */
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/** Google's own guidance is not to poll harder than this, and neither do we. */
export const MIN_POLL_MS = 300_000;

export { FEED_IDS };

export type FeedConfig = {
  id: CalendarFeedId;
  refreshToken: string | null;
  calendarId: string | null;
  /**
   * Both halves of THIS FEED's own credentials — its refresh token and its
   * calendar id. Deliberately says nothing about the OAuth client: a feed can
   * be configured and still have nowhere to exchange its token, and conflating
   * the two would make one missing setting look like the other.
   */
  configured: boolean;
  /** The OAuth client this feed refreshes with: its own pair, else the shared one. */
  client: OAuthClient | null;
  /** Work only: the username the feed is bound to. */
  username: string | null;
  /** Work only: the label the family uses for that person, e.g. 'Dad'. */
  labelOverride: string | null;
};

const DEFAULT_WORK_USERNAME = 'alex';

function envValue(name: string): string | null {
  const raw = process.env[name];
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value === '' ? null : value;
}

/** The env names of a feed's own client pair, and of the shared fallback. */
export function clientEnvNames(id: CalendarFeedId): {
  own: [string, string];
  shared: [string, string];
} {
  const feed = id.toUpperCase();
  return {
    own: [`BURROW_CAL_${feed}_CLIENT_ID`, `BURROW_CAL_${feed}_CLIENT_SECRET`],
    shared: ['BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET'],
  };
}

function pair(idName: string, secretName: string): OAuthClient | null {
  const clientId = envValue(idName);
  const clientSecret = envValue(secretName);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * The OAuth client ONE feed refreshes with: its own pair, else the shared one.
 *
 * The two feeds may genuinely need different Google OAuth clients. A Workspace
 * admin can block an app for a whole domain — the personal client the family
 * token was minted with can be refused by a work domain ("This app is
 * blocked"), while a client that domain already allows works for the business
 * account. One shared client cannot satisfy both.
 *
 * Half a per-feed pair is not a pair: it falls back to the shared one rather
 * than minting a client that could only fail at the token endpoint.
 */
export function oauthClientFor(id: CalendarFeedId): OAuthClient | null {
  const { own, shared } = clientEnvNames(id);
  return pair(own[0], own[1]) ?? pair(shared[0], shared[1]);
}

/**
 * The Google account every calendar discovery and selection uses.
 *
 * Phase 1 deliberately has one account: the admin sees the calendars visible
 * to the read-only credential, then binds them to family members. The family
 * token is the primary one (it is the one this house uses for its mirror);
 * the work token is only a fallback when no family token exists, and it must
 * still pass the read-only scope check in `accessToken`.
 *
 * No calendar id is needed here: discovery asks Google for the whole list,
 * and selection stores the ids the admin chooses. This is what lets a
 * workspace hold several calendars under one credential.
 */
export function primaryCredential(): { client: OAuthClient; refreshToken: string } | null {
  const refreshToken = envValue('BURROW_CAL_FAMILY_REFRESH_TOKEN') ?? envValue('BURROW_CAL_WORK_REFRESH_TOKEN');
  const client = oauthClientFor('family') ?? oauthClientFor('work');
  return refreshToken && client ? { client, refreshToken } : null;
}

/** Why a feed cannot refresh, naming every setting that would fix it. */
export function missingClientMessage(id: CalendarFeedId): string {
  const { own, shared } = clientEnvNames(id);
  return (
    `this feed has no Google OAuth client: set ${own[0]} and ${own[1]}, ` +
    `or the shared ${shared[0]} and ${shared[1]}`
  );
}

export function pollMs(): number {
  const raw = Number(envValue('BURROW_CAL_POLL_MS'));
  if (!Number.isFinite(raw) || raw <= 0) return MIN_POLL_MS;
  return Math.max(MIN_POLL_MS, Math.floor(raw));
}

export function feedConfig(id: CalendarFeedId): FeedConfig {
  if (id !== 'family' && id !== 'work') {
    // A selected Google calendar is synced with the primary read-only account,
    // not with the legacy family/work pair. `selectedFeedConfig` is the real
    // path; this fallback keeps old callers honest and dormant.
    return {
      id,
      refreshToken: null,
      calendarId: null,
      configured: false,
      client: null,
      username: null,
      labelOverride: null,
    };
  }
  if (id === 'family') {
    const refreshToken = envValue('BURROW_CAL_FAMILY_REFRESH_TOKEN');
    const calendarId = envValue('BURROW_CAL_FAMILY_CALENDAR_ID');
    return {
      id,
      refreshToken,
      calendarId,
      configured: !!refreshToken && !!calendarId,
      client: oauthClientFor(id),
      username: null,
      labelOverride: null,
    };
  }
  const refreshToken = envValue('BURROW_CAL_WORK_REFRESH_TOKEN');
  // The work calendar primary. Unlike the family calendar there is a sensible
  // default here, because 'primary' means "whatever this account's own calendar
  // is" and that is exactly what the work feed wants.
  const calendarId = envValue('BURROW_CAL_WORK_CALENDAR_ID') ?? 'primary';
  return {
    id,
    refreshToken,
    calendarId,
    configured: !!refreshToken && !!calendarId,
    client: oauthClientFor(id),
    username: envValue('BURROW_CAL_WORK_PERSON') ?? DEFAULT_WORK_USERNAME,
    labelOverride: envValue('BURROW_CAL_WORK_LABEL'),
  };
}

/**
 * The credential for one selected calendar: the primary read-only account,
 * with the Google calendar id as both the feed id and the calendar id.
 * This is the phase 2 bridge from the admin's selection to the legacy sync
 * engine; it never uses a write-capable token.
 */
export function selectedFeedConfig(db: DB, googleCalendarId: CalendarFeedId): FeedConfig | null {
  if (googleCalendarId === 'family' || googleCalendarId === 'work') return feedConfig(googleCalendarId);
  const row = feedRow(db, googleCalendarId);
  if (!row) return null;
  const credential = primaryCredential();
  if (!credential) return null;
  return {
    id: googleCalendarId,
    refreshToken: credential.refreshToken,
    calendarId: googleCalendarId,
    configured: true,
    client: credential.client,
    username: null,
    labelOverride: null,
  };
}

/** Selected calendars as configs, in display order. */
export function selectedFeedConfigs(db: DB): FeedConfig[] {
  return feedRows(db)
    .filter((row) => row.id !== 'family' && row.id !== 'work')
    .map((row) => selectedFeedConfig(db, row.id))
    .filter((config): config is FeedConfig => config !== null);
}

/**
 * The wall's OAuth client, in the one order the sign-in tool and the server
 * both read (run ISA wall-kit F7): its own pair, then the
 * family feed's, then the shared one, each only when both halves are set.
 * `names` says which pair was used; the values are never printed.
 */
export const WALL_CLIENT_ORDER: readonly (readonly [string, string])[] = [
  ['BURROW_CAL_WALL_CLIENT_ID', 'BURROW_CAL_WALL_CLIENT_SECRET'],
  ['BURROW_CAL_FAMILY_CLIENT_ID', 'BURROW_CAL_FAMILY_CLIENT_SECRET'],
  ['BURROW_CAL_CLIENT_ID', 'BURROW_CAL_CLIENT_SECRET'],
];

export function wallClientFrom(
  env: Record<string, string | undefined>,
): { client: OAuthClient; names: readonly [string, string] } | null {
  const value = (name: string) => env[name]?.trim() || null;
  for (const names of WALL_CLIENT_ORDER) {
    const clientId = value(names[0]);
    const clientSecret = value(names[1]);
    if (clientId && clientSecret) return { client: { clientId, clientSecret }, names };
  }
  return null;
}

/**
 * The wall's own Google account (F7): a third key that writes, to the family
 * calendar only. It has no calendar id of its own. Unset means the writer is
 * `not_set_up` and Google is never called for a write.
 */
export type WallConfig = {
  refreshToken: string | null;
  /** The wall account's address, compared with `creator.email`; not a secret. */
  account: string | null;
  client: OAuthClient | null;
  familyCalendarId: string | null;
};

export function wallConfig(): WallConfig {
  return {
    refreshToken: envValue('BURROW_CAL_WALL_REFRESH_TOKEN'),
    account: envValue('BURROW_CAL_WALL_ACCOUNT'),
    client: wallClientFrom(process.env)?.client ?? null,
    familyCalendarId: envValue('BURROW_CAL_FAMILY_CALENDAR_ID'),
  };
}

/**
 * The work calendar's real id, so the wall can refuse to write to it: the
 * explicit setting when it is not the alias `primary`, else the address the
 * work sync learned from `calendars/primary`. `unresolved` is a configured
 * work feed whose id is not known yet.
 */
export function resolvedWorkId(db: DB): { id: string | null; unresolved: boolean } {
  const explicit = envValue('BURROW_CAL_WORK_CALENDAR_ID');
  if (explicit && explicit.toLowerCase() !== 'primary') return { id: explicit, unresolved: false };
  if (!feedConfig('work').configured) return { id: null, unresolved: false };
  const learned = feedRow(db, 'work')?.account_email ?? null;
  return { id: learned, unresolved: learned === null };
}

export function feedConfigs(): FeedConfig[] {
  return FEED_IDS.map((id) => feedConfig(id));
}

export function anyConfigured(): boolean {
  return feedConfigs().some(({ configured }) => configured);
}

/**
 * The feeds that can actually sync — their own credentials AND a client to
 * exchange them with. `configured` alone is not enough: a feed can hold a
 * perfectly good refresh token and have nowhere to take it.
 */
export function liveFeeds(): FeedConfig[] {
  return feedConfigs().filter(({ configured, client }) => configured && !!client);
}

type FeedRow = {
  id: CalendarFeedId;
  person_id: string | null;
  label: string;
  account_email: string | null;
  state: CalendarFeedState;
  last_synced_at: string | null;
  last_error: string | null;
  paused_at: string | null;
  attempts: number;
  next_attempt_at: number | null;
};

const FEED_COLUMNS =
  'id, person_id, label, account_email, state, last_synced_at, last_error, paused_at, attempts, next_attempt_at';

export function feedRow(db: DB, id: CalendarFeedId): FeedRow | null {
  return (
    db
      .query<FeedRow, [string]>(`SELECT ${FEED_COLUMNS} FROM calendar_feeds WHERE id = ?`)
      .get(id) ?? null
  );
}

export function feedRows(db: DB): FeedRow[] {
  return db
    .query<FeedRow, []>(
      `SELECT ${FEED_COLUMNS} FROM calendar_feeds
        ORDER BY CASE id WHEN 'family' THEN 0 WHEN 'work' THEN 1 ELSE 2 END, id`,
    )
    .all();
}

/**
 * The label the FAMILY uses for the work feed's person — 'Dad', not a username.
 *
 * `BURROW_CAL_WORK_LABEL` wins when set deliberately; the bound
 * person's own name is the honest fallback. A username is never shown:
 * leaking a login is avoided, so the last resort is the plain
 * word 'Work'.
 */
export function workLabel(db: DB): string {
  const config = feedConfig('work');
  if (config.labelOverride) return config.labelOverride;
  const person = boundPerson(db, config);
  return person?.name ?? 'Work';
}

export function boundPerson(
  db: DB,
  config: FeedConfig,
): { id: string; name: string } | null {
  if (config.id !== 'work' || !config.username) return null;
  const user = db
    // guests: filtered by helper: raw binding is Keeper-only; family response builders mask guest identities
    .query<{ id: string; name: string }, [string]>(
      'SELECT id, name FROM users WHERE username = ?',
    )
    .get(config.username);
  return user ?? null;
}

function labelFor(db: DB, config: FeedConfig): string {
  return config.id === 'family' ? 'Family' : `${workLabel(db)} · work`;
}

function personOf(db: DB, row: FeedRow): { id: string; name: string } | null {
  if (row.person_id) {
    const user = getUser(db, row.person_id);
    if (user) return { id: user.id, name: user.name };
  }
  // Phase 2: a selected calendar's binding lives in calendar_feed_people, not
  // in the legacy person_id column. Show the first binder as the feed's person;
  // multi-person calendars are still labeled by their own feed, so the UI does
  // not need a composite here.
  const link = db
    .query<{ person_id: string }, [string]>(
      'SELECT person_id FROM calendar_feed_people WHERE feed_id = ? ORDER BY person_id LIMIT 1',
    )
    .get(row.id);
  if (!link) return null;
  const user = getUser(db, link.person_id);
  return user ? { id: user.id, name: user.name } : null;
}

/**
 * Every person a feed is bound to, by the names the wall already knows. The
 * admin's binding is the source (`calendar_calendar_people`); the legacy
 * `calendar_feeds.person_id` covers the built-in family/work feeds. The wall
 * uses these names, not internal ids, to decide an event's WHO.
 */
export function calendarPeopleNames(db: DB, feedIds: readonly string[]): Record<string, string[]> {
  if (feedIds.length === 0) return {};
  const placeholders = feedIds.map(() => '?').join(',');
  const rows = db
    // guests: filtered by helper: guest bindings are dropped and names pass
    // through maskGuest, the one name seam, before they leave this function.
    .query<{ feed_id: string; person_id: string; name: string }, string[]>(
      `SELECT f.id AS feed_id, u.id AS person_id, u.name
         FROM calendar_feeds f
         LEFT JOIN calendar_calendar_people p ON p.calendar_id = f.id
         LEFT JOIN users u ON u.id = p.person_id
        WHERE f.id IN (${placeholders}) AND u.id IS NOT NULL AND u.role <> 'guest'
        UNION
       SELECT f.id AS feed_id, u.id AS person_id, u.name
         FROM calendar_feeds f
         JOIN users u ON u.id = f.person_id
        WHERE f.id IN (${placeholders}) AND f.person_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM users u2 WHERE u2.id = f.person_id AND u2.role <> 'guest')`,
    )
    .all(...feedIds, ...feedIds);
  const people = rows
    .filter((row) => guestVisible(db, row.person_id, null))
    .map((row) => ({ feed_id: row.feed_id, id: row.person_id, name: row.name }))
    .map((person) => maskGuest(db, person, null));
  const byFeed = new Map<string, Set<string>>();
  for (const person of people) {
    const names = byFeed.get(person.feed_id) ?? new Set<string>();
    names.add(person.name);
    byFeed.set(person.feed_id, names);
  }
  return Object.fromEntries([...byFeed].map(([id, names]) => [id, [...names].sort()]));
}

export function isStale(lastSyncedAt: string | null, at: number): boolean {
  if (!lastSyncedAt) return true;
  const synced = Date.parse(lastSyncedAt);
  return Number.isNaN(synced) || at - synced > STALE_AFTER_MS;
}

/**
 * One feed as every surface sees it.
 *
 * `secret` is not a word that appears in this shape and never will: a feed
 * carries an account address and a state, and the refresh token that produced
 * them stays in the environment.
 */
export function viewFeed(db: DB, row: FeedRow, at: number): CalendarFeed {
  return {
    id: row.id,
    label: row.label,
    person: personOf(db, row),
    state: row.state,
    account_email: row.account_email,
    last_synced_at: row.last_synced_at,
    last_error: row.last_error,
    stale: row.state !== 'connected' || isStale(row.last_synced_at, at),
  };
}

/**
 * The two feeds, always both, in registry order — even before the worker has
 * ever run. A surface asked about The Calendar on a box with no credentials
 * answers `not_connected` twice, which is the truth, rather than an empty list,
 * which reads as "there is no calendar here".
 */
export function viewFeeds(db: DB, at: number): CalendarFeed[] {
  const feedList = feedRows(db);
  const rows = new Map(feedList.map((row) => [row.id, row] as const));
  const ids: CalendarFeedId[] = [...FEED_IDS];
  for (const row of feedList) {
    if (row.id !== 'family' && row.id !== 'work') ids.push(row.id);
  }
  return ids.map((id) => {
    const row = rows.get(id);
    if (row) return viewFeed(db, row, at);
    const config = id === 'family' || id === 'work' ? feedConfig(id) : null;
    return {
      id,
      label: config ? labelFor(db, config) : id,
      person: config ? boundPerson(db, config) : null,
      state: 'not_connected' as const,
      account_email: null,
      last_synced_at: null,
      last_error: null,
      stale: true,
    };
  });
}

/**
 * The family's copy of the feeds — a NAME, a state, and nothing to identify with.
 *
 * Three things come off here, and all three are the Keeper's business rather
 * than the family's:
 *
 *   `last_error`     — why a feed broke. The family sees `stale`; the pill says
 *                      "not sure". A reason is a Keeper's diagnostic.
 *   `account_email`  — WHICH Google account a feed is. The work address
 *                      and the family's account both landed on `/api/panel`,
 *                      which takes NO LOGIN at all: anyone on house WiFi could
 *                      read them off the kitchen wall.
 *   `person.id`      — the bound person's internal user id, on every surface, to
 *                      say a thing the NAME already says. The name is what "Dad
 *                      is busy" is built from, so the name stays and the
 *                      identifier goes.
 *
 * `person.id` becomes `''` rather than disappearing because the shared contract
 * (`client/src/api.ts` § THE SHARED CONTRACT) types it `{ id: string; name:
 * string } | null` — dropping the field would be a contract change, and an
 * empty id is both inside the contract and unusable as a handle.
 */
export function forFamily(db: DB, feeds: CalendarFeed[], viewerId: string | null = null): CalendarFeed[] {
  // A label derived from the person's name follows the one name seam (a girl
  // reads "Daddy · work"); a label the environment sets is left as written.
  const derived = !feedConfig('work').labelOverride;
  return feeds.map((feed) => {
    const name = feed.person ? maskGuest(db, feed.person, viewerId, 'Work').name : null;
    return {
      ...feed,
      label: feed.person && !guestVisible(db, feed.person.id, viewerId)
        ? 'Work · work'
        : feed.id === 'work' && name && derived ? `${name} · work` : feed.label,
      person: feed.person ? { id: '', name: name! } : null,
      account_email: null,
      last_error: null,
    };
  });
}

export function familyWorkLabel(db: DB, viewerId: string | null): string {
  const person = boundPerson(db, feedConfig('work'));
  if (person && !guestVisible(db, person.id, viewerId)) return 'Work';
  return person && !feedConfig('work').labelOverride ? nameFor(db, person.id, person.name, viewerId) : workLabel(db);
}

/** The oldest successful sync across CONNECTED feeds — the honest "as of". */
export function syncedAt(feeds: CalendarFeed[]): string | null {
  const stamps = feeds
    .filter((feed) => feed.state === 'connected' && feed.last_synced_at)
    .map((feed) => feed.last_synced_at!);
  if (stamps.length === 0) return null;
  return stamps.reduce((oldest, stamp) => (stamp < oldest ? stamp : oldest));
}

/** Anything unsure anywhere makes the whole view unsure. */
export function anyStale(feeds: CalendarFeed[]): boolean {
  return feeds.some((feed) => feed.stale);
}

/**
 * Bring both rows in line with the environment.
 *
 * Called by the worker at start, and again by any route that needs the rows to
 * exist. It never clears a `last_synced_at` or throws away events: a restart
 * with the same credentials keeps the mirror it already had.
 */
export function seedFeeds(db: DB, at: number): void {
  const stamp = new Date(at).toISOString();
  db.transaction(() => {
    for (const config of feedConfigs()) {
      const person = boundPerson(db, config);
      const label = labelFor(db, config);
      const existing = feedRow(db, config.id);

      // A work feed pointed at a username nobody has is a configuration
      // mistake, and saying so on the Keeper's desk is worth more than
      // silently syncing a calendar bound to nobody.
      const unknownPerson =
        config.id === 'work' && config.configured && !!config.username && !person;
      // A feed holding a good refresh token with no OAuth client to exchange it
      // at is the same class of mistake, and it is worth saying at boot rather
      // than after a tick: the Keeper sees WHICH settings are missing without
      // waiting, and the feed is never reached for. It is checked second so a
      // work feed bound to nobody keeps reporting that first — the binding is
      // the more specific error, and a client that is merely absent is named by
      // its own settings anyway.
      const missingClient = config.configured && !config.client;
      // Seeding runs at process start, which is the human act of restarting the
      // service — so it is also the moment a `disconnected` feed gets one more
      // chance. A pause is a deliberate choice and survives; a connection and
      // its clock survive; a break is retried.
      const carried: CalendarFeedState =
        existing?.state === 'disconnected' ? 'not_connected' : existing?.state ?? 'not_connected';
      const nextState: CalendarFeedState = !config.configured
        ? 'not_connected'
        : unknownPerson || missingClient
          ? 'disconnected'
          : carried;
      // The SETTING, never the username in it. `workLabel` above already
      // refuses to print a username on a family surface — a username is a
      // login on the kitchen wall — and this string is the
      // same value arriving by another door. The env var is what the operator
      // has to go and edit anyway; its value is in their own drop-in.
      const nextError = unknownPerson
        ? 'BURROW_CAL_WORK_PERSON names a person who is not in the house'
        : missingClient
          ? missingClientMessage(config.id)
          : null;

      // INSERT OR IGNORE, and then the UPDATE unconditionally.
      //
      // Reading the row and then inserting it is a check-then-act, and this
      // file can be held by more than one writer — which is exactly why the
      // database is opened with a `busy_timeout`. The worker's boot seed and
      // any GET that calls `ensureFeeds` — `/api/panel` included, which takes
      // no login at all — can each find the table empty and each insert
      // `family`. The loser took a UNIQUE violation, and the panel served it as
      // a 500. Now the loser simply falls through to the UPDATE path, which is
      // where every later run was always going to end up anyway.
      db.query(
        `INSERT OR IGNORE INTO calendar_feeds
           (id, person_id, label, account_email, state, last_synced_at,
            last_error, paused_at, attempts, next_attempt_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, NULL, ?, NULL, 0, NULL, ?)`,
      ).run(config.id, person?.id ?? null, label, nextState, nextError, stamp);

      db.query(
        `UPDATE calendar_feeds
            SET person_id = ?, label = ?, state = ?, last_error = ?, updated_at = ?
          WHERE id = ?`,
      ).run(person?.id ?? null, label, nextState, nextError, stamp, config.id);

      // Credentials pulled = the mirror is no longer ours to show.
      if (!config.configured) {
        db.query('DELETE FROM calendar_events WHERE feed_id = ?').run(config.id);
        db.query(
          `UPDATE calendar_feeds
              SET account_email = NULL, last_synced_at = NULL, paused_at = NULL,
                  attempts = 0, next_attempt_at = NULL
            WHERE id = ?`,
        ).run(config.id);
      }
    }
  })();
}

/** Feed rows, seeding them first if the worker has not run in this process. */
export function ensureFeeds(db: DB, at: number = Date.now()): void {
  const missingLegacy = FEED_IDS.some((id) => !feedRow(db, id));
  if (missingLegacy) seedFeeds(db, at);
  seedSelectedFeeds(db, at);
}

type SelectionRow = {
  google_calendar_id: string;
  label: string;
};

/**
 * Phase 2 bridge: every selected calendar has a feed row and the right
 * bindings. Seeding is idempotent and never clears a healthy mirror; it does
 * remove feed rows (and their events) for calendars that are no longer
 * selected, because keeping those copies would violate the unselect rule.
 */
export function seedSelectedFeeds(db: DB, at: number = Date.now()): void {
  const stamp = new Date(at).toISOString();
  const selections = db
    .query<SelectionRow, []>(
      'SELECT google_calendar_id, label FROM calendar_calendars ORDER BY position, google_calendar_id',
    )
    .all();
  const selected = new Set(selections.map((row) => row.google_calendar_id));

  db.transaction(() => {
    for (const selection of selections) {
      const existing = feedRow(db, selection.google_calendar_id);
      if (existing) {
        db.query('UPDATE calendar_feeds SET label = ?, updated_at = ? WHERE id = ?').run(
          selection.label,
          stamp,
          selection.google_calendar_id,
        );
      } else {
        db.query(
          `INSERT INTO calendar_feeds
             (id, person_id, label, account_email, state, last_synced_at,
              last_error, paused_at, attempts, next_attempt_at, updated_at)
           VALUES (?, NULL, ?, NULL, 'not_connected', NULL, NULL, NULL, 0, NULL, ?)`,
        ).run(selection.google_calendar_id, selection.label, stamp);
      }

      // Bindings are the selection's, not the feed row's history.
      db.query('DELETE FROM calendar_feed_people WHERE feed_id = ?').run(selection.google_calendar_id);
      const people = db
        .query<{ person_id: string }, [string]>(
          'SELECT person_id FROM calendar_calendar_people WHERE calendar_id = ? ORDER BY person_id',
        )
        .all(selection.google_calendar_id);
      for (const person of people) {
        db.query('INSERT OR IGNORE INTO calendar_feed_people (feed_id, person_id) VALUES (?, ?)').run(
          selection.google_calendar_id,
          person.person_id,
        );
      }
    }

    const orphans = db
      .query<{ id: string }, []>(
        `SELECT id FROM calendar_feeds
          WHERE id NOT IN (SELECT google_calendar_id FROM calendar_calendars)
            AND id NOT IN ('family', 'work')`,
      )
      .all();
    for (const orphan of orphans) {
      db.query('DELETE FROM calendar_events WHERE feed_id = ?').run(orphan.id);
      db.query('DELETE FROM calendar_feed_people WHERE feed_id = ?').run(orphan.id);
      db.query('DELETE FROM calendar_feeds WHERE id = ?').run(orphan.id);
    }
  })();
}
