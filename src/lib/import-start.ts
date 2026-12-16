import { importedRef } from './entries';
import { calendarDate, isStorable } from './formatting';

export interface ImportStart {
  /** Activities that came from elsewhere, such as a CSV. */
  count: number;
  /** The day of the last of them, `YYYY-MM-DD`. */
  last: string;
  /** The day after it, `YYYY-MM-DD`. */
  suggested: string;
}

type Activity = { date: string | Date; sourceRecordId?: string };

const DAY_MS = 86_400_000;

// The host returns a UTC timestamp, and stores a bare date at an instant that falls on that day in UTC
// (`calendar_day_instant`), so the UTC day is the day of the activity.
function dayOf(date: string | Date): string | undefined {
  if (date instanceof Date && Number.isNaN(date.getTime())) return undefined;
  const day = calendarDate(date);
  return isStorable(day) ? day.calendarDate : undefined;
}

/**
 * The day to import a bank account from when it feeds a Wealthfolio account that already holds
 * activities from elsewhere: the day after the last of them, so none is imported twice. The
 * activities of this addon do not count: they are already deduplicated, and starting after them
 * would skip the entries of their last day still to import.
 */
export function importStartSuggestion(activities: readonly Activity[]): ImportStart | undefined {
  let count = 0;
  let last: string | undefined;
  for (const activity of activities) {
    if (importedRef(activity.sourceRecordId) !== undefined) continue;
    const day = dayOf(activity.date);
    if (day === undefined) continue;
    count++;
    if (last === undefined || day > last) last = day;
  }
  if (last === undefined) return undefined;
  const suggested = new Date(Date.parse(`${last}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  return { count, last, suggested };
}
