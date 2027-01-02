// Dates and times for rides.
//
// Accra uses GMT (UTC+0) all year, with no summer time. So Accra clock time
// is the same as UTC, and the app can work in UTC without a time-zone
// library. Everything shown to people is Accra time, wherever the phone is.

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** 1 = Monday ... 7 = Sunday, the same numbers the database uses. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const ALL_WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];
export const SCHOOL_DAYS: readonly Weekday[] = [1, 2, 3, 4, 5];

export function weekdayName(day: Weekday): string {
  return WEEKDAY_NAMES[day - 1] ?? '';
}

/**
 * "6:30", "06:30", "0630" or "18.05" → "06:30". Null if it is not a time on
 * a 24-hour clock.
 */
export function parseTime(input: string): string | null {
  const match = /^(\d{1,2})[:.h]?(\d{2})$/.exec(input.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** "2027-01-04" for a Date, in Accra. */
export function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today and the next days in Accra, as "YYYY-MM-DD", for date buttons. */
export function nextDays(count: number, now: Date = new Date()): string[] {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: count }, (_, i) => toDateKey(new Date(start + i * 86_400_000)));
}

/** "Today", "Tomorrow" or "Mon 4 Jan" for a "YYYY-MM-DD" day. */
export function dayLabel(dateKey: string, now: Date = new Date()): string {
  const [today, tomorrow] = nextDays(2, now);
  if (dateKey === today) return 'Today';
  if (dateKey === tomorrow) return 'Tomorrow';
  const date = new Date(`${dateKey}T00:00:00Z`);
  return `${weekdayName(isoWeekday(date))} ${date.getUTCDate()} ${MONTH_NAMES[date.getUTCMonth()]}`;
}

export function isoWeekday(date: Date): Weekday {
  const day = date.getUTCDay();
  return (day === 0 ? 7 : day) as Weekday;
}

/** The moment a ride leaves, from an Accra day and "HH:MM" time. */
export function departsAt(dateKey: string, time: string): Date {
  return new Date(`${dateKey}T${time}:00Z`);
}

/** "Tomorrow, 06:30" for the moment a ride leaves. */
export function formatDeparture(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  return `${dayLabel(toDateKey(date), now)}, ${date.toISOString().slice(11, 16)}`;
}

/** "Mon to Fri", "Every day", or "Mon, Wed, Fri". */
export function formatWeekdays(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b) as Weekday[];
  if (sorted.length === 7) return 'Every day';
  const isRun = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === sorted[i - 1]! + 1);
  if (isRun) return `${weekdayName(sorted[0]!)} to ${weekdayName(sorted[sorted.length - 1]!)}`;
  return sorted.map(weekdayName).join(', ');
}
