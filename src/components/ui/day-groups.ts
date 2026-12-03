/**
 * Long logs (Audit, a company's History) are grouped by day: one heading per day, newest first
 * as given ("Today, 2 Dec 2026", "Yesterday, 1 Dec 2026", "28 Nov 2026"). Days are Kuala Lumpur
 * calendar days. Pure, so it can be tested without a browser.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const klDay = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const klTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** The Kuala Lumpur calendar day of a timestamp as "YYYY-MM-DD"; a bare date passes through. */
export function dayKey(value: string | Date): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(klDay.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** "14:30" in Kuala Lumpur time: the only time a row inside a day group shows. */
export function timeOfDay(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? '' : klTime.format(date);
}

function shiftDay(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** A day group's heading: "Today, 2 Dec 2026", "Yesterday, 1 Dec 2026" or "28 Nov 2026". */
export function dayHeading(key: string, now: Date = new Date()): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = `${d} ${MONTHS[m - 1]} ${y}`;
  const today = dayKey(now);
  if (key === today) return `Today, ${date}`;
  if (key === shiftDay(today, -1)) return `Yesterday, ${date}`;
  return date;
}

export type DayGroup<T> = { key: string; heading: string; items: T[] };

/**
 * Splits a list into day groups, keeping the list's own order (so a newest-first list gives
 * newest-first days). Entries with no readable time go in a final group headed "No date".
 */
export function groupByDay<T>(
  items: readonly T[],
  when: (item: T) => string | Date | null | undefined,
  now: Date = new Date(),
): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  const byKey = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const value = when(item);
    const key = value ? dayKey(value) : '';
    let group = byKey.get(key);
    if (!group) {
      group = { key, heading: key ? dayHeading(key, now) : 'No date', items: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  const undated = byKey.get('');
  return undated ? [...groups.filter((g) => g !== undated), undated] : groups;
}
