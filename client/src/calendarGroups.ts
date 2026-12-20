import type { CalendarEvent, CalendarFeed } from './api.ts';

/**
 * The day grouped by calendar, in feed order.
 *
 * Grouping is presentation only: it never dedups, filters, or rewrites an
 * event. Two calendars with the same appointment produce two groups and two
 * rows, each carrying its own feed's label. The feed list from the server is
 * the order; a feed with events but no feed row is still shown under its id
 * rather than silently dropped.
 */
export type CalendarDayGroup = {
  id: string;
  label: string;
  events: CalendarEvent[];
};

function feedLabel(feed: CalendarFeed): string {
  if (feed.label) return feed.label;
  if (feed.id === 'family') return 'Family';
  if (feed.id === 'work') return 'Work';
  return feed.id;
}

function groupEvents(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((left, right) => {
    if (left.all_day !== right.all_day) return left.all_day ? -1 : 1;
    const leftKey = left.all_day ? left.start_date ?? '' : left.start ?? '';
    const rightKey = right.all_day ? right.start_date ?? '' : right.start ?? '';
    if (leftKey !== rightKey) return leftKey < rightKey ? -1 : 1;
    if (left.title !== right.title) return left.title < right.title ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

export function calendarDayGroups(
  events: readonly CalendarEvent[],
  feeds: readonly CalendarFeed[],
): CalendarDayGroup[] {
  const byFeed = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const bucket = byFeed.get(event.feed);
    if (bucket) bucket.push(event);
    else byFeed.set(event.feed, [event]);
  }

  const known = new Set(feeds.map((feed) => feed.id));
  const orderedFeeds = feeds.filter((feed) => byFeed.has(feed.id));
  const orphanFeeds = [...byFeed.keys()].filter((id) => !known.has(id));
  const entries = [
    ...orderedFeeds.map((feed) => ({ id: feed.id, label: feedLabel(feed) })),
    ...orphanFeeds.map((id) => ({ id, label: id })),
  ];

  return entries.map(({ id, label }) => ({
    id,
    label,
    events: groupEvents(byFeed.get(id) ?? []),
  }));
}
