import { DONT_IMPORT, NEW_ACCOUNT, type AccountSettings } from './account-draft';
import { importedTransaction, type WithMetadata } from './activity-raw';
import { bookedOn, isReadable } from './bank-transaction';
import { importedRef } from './record-id';
import { calendarDate, isStorable } from './formatting';

export interface ImportStart {
  /** Activities that came from elsewhere, such as a CSV, before the first day of this addon's own. */
  count: number;
  /** The day of the last of them, `YYYY-MM-DD`. */
  last: string;
  /** The day after it, `YYYY-MM-DD`. */
  suggested: string;
}

type Activity = WithMetadata & { date: string | Date; sourceRecordId?: string };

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
 * The day of an activity of this addon, as the bank gave it: the user may have moved the activity, and a time the bank
 * gives may fall on the day before in UTC.
 */
function importedDay(activity: Activity): string | undefined {
  const kept: unknown = importedTransaction(activity);
  return isReadable(kept) ? bookedOn(kept).slice(0, 10) : dayOf(activity.date);
}

/**
 * The day to import a bank account from when it feeds a Wealthfolio account that already holds
 * activities from elsewhere: the day after the last of them, so none is imported twice. The
 * activities of this addon do not count: they are already deduplicated, and starting after them
 * would skip the entries of their last day still to import. Nor does one from elsewhere count from
 * the first day of these on: a single one typed by hand since would skip weeks without a word,
 * where a double shows.
 */
export function importStartSuggestion(activities: readonly Activity[]): ImportStart | undefined {
  const elsewhere: string[] = [];
  let first: string | undefined;
  for (const activity of activities) {
    const ours = importedRef(activity.sourceRecordId) !== undefined;
    const day = ours ? importedDay(activity) : dayOf(activity.date);
    if (day === undefined) continue;
    if (!ours) elsewhere.push(day);
    else if (first === undefined || day < first) first = day;
  }
  const counted = elsewhere.filter((day) => first === undefined || day < first);
  const last = counted.sort().at(-1);
  if (last === undefined) return undefined;
  const suggested = new Date(Date.parse(`${last}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
  return { count: counted.length, last, suggested };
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
