import { DONT_IMPORT, NEW_ACCOUNT, type AccountSettings } from './account-draft';
import { importedRef } from './record-id';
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

/** Whether an import from `now` brings days that one from `from` left out; no day is the whole history. */
export const isEarlier = (now: string | undefined, from: string | undefined): boolean =>
  from !== undefined && (now === undefined || now < from);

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

/** What reading a Wealthfolio account gave: the start to propose, none, or `'unread'`, which says nothing of it. */
export type StartRead = ImportStart | 'unread' | undefined;

/**
 * The starts the user set and did not save, by the Wealthfolio account, or the choice of the menu, each was set for.
 * Empty for one the user dropped.
 */
export type OwnStarts = Readonly<Record<string, string>>;

/**
 * The start that belongs to `target` without reading anything: the one the user set for it, or the one saved with the
 * account linked. One held without a link belongs to no account yet, so it goes to the one chosen: it keeps out of
 * imports what the user had left out. Undefined when `target` has none of its own.
 */
export function ownStart(saved: AccountSettings, own: OwnStarts, target: string): string | undefined {
  if (own[target] !== undefined) return own[target];
  const held = own[saved.target] ?? saved.importFrom;
  if (target === saved.target) return held;
  const linked = saved.target !== '' && saved.target !== DONT_IMPORT;
  return linked || held === '' ? undefined : held;
}

/** Whether choosing `target` asks for the start to propose: a new account holds nothing yet. */
export const readsStart = (saved: AccountSettings, own: OwnStarts, target: string): boolean =>
  target !== '' && target !== DONT_IMPORT && target !== NEW_ACCOUNT && ownStart(saved, own, target) === undefined;

/**
 * The start of an account without its own, once read. Unread, it keeps `last`, the last one shown that the user set
 * or saved: none would import everything, transactions already there included.
 */
export function startRead(found: StartRead, last: string): { date: string; proposal?: ImportStart } {
  if (found === 'unread') return { date: last };
  return found ? { date: found.suggested, proposal: found } : { date: '' };
}
