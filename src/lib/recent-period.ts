import { keptTransaction } from './activity-raw';
import type { FailureCause } from './api-problem';
import { amountOf, bookedOn, isReadable, readAmount } from './bank-transaction';
import { isEarlier } from './import-start';
import type { Identified, StoredActivity } from './record-id';
import { lastSyncDay } from './setup';
import type { LinkedAccount, WholeRead } from './state';

/*
 * What the auto sync asks the bank for: the recent transactions alone, once an account synced, or its whole history.
 * No transaction may be lost, nor imported twice, for the period asked for: in doubt, the whole history.
 */

/** How far before the last sync it goes back: a bank may give a transaction, or correct its day, long after. */
const RECENT_DAYS = 60;

/** How often it reads the whole history all the same, for what came later still, or was deleted in Wealthfolio. */
const WHOLE_EVERY_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * The failures that say nothing of the period asked for: any call is refused for now. No answer is not one, as a bank
 * may take too long for that period alone.
 */
const NOT_THE_PERIOD: readonly FailureCause[] = ['credentials', 'consent', 'rateLimit', 'hostNotApproved'];

/**
 * Whether only the whole history will do after a failure: the period asked for may be why, or there are transactions to
 * try again, as when Wealthfolio refused them all.
 */
export const needsWholeAfter = (cause: FailureCause) => !NOT_THE_PERIOD.includes(cause);

/** Whether a day is one of the last seven, `today` included. One ahead is not: the clock was wrong, or is. */
function isThisWeek(day: string, today: string): boolean {
  const age = (Date.parse(today) - Date.parse(day)) / DAY_MS;
  return age >= 0 && age < WHOLE_EVERY_DAYS;
}

/**
 * The first day the next auto sync of a linked account asks the bank for; undefined for the whole history. It never
 * follows the start date of the account: transactions alike are numbered together, a day at a time.
 */
export function recentStart(account: LinkedAccount, today: string): string | undefined {
  const { wholeRead, lastSyncedAt, importFrom } = account;
  const last = lastSyncDay(account);
  // A version that keeps no `wholeRead` moves the last sync alone, and may have lost some transactions.
  if (!wholeRead || !last || wholeRead.at !== lastSyncedAt) return undefined;
  if (!isThisWeek(wholeRead.on, today) || !(Date.parse(last) <= Date.parse(today))) return undefined;
  if (isEarlier(importFrom, wholeRead.from)) return undefined;
  // The bank would most likely be asked twice again, once in vain.
  if (wholeRead.vain && isThisWeek(wholeRead.vain, today)) return undefined;

  const start = new Date(Date.parse(last) - RECENT_DAYS * DAY_MS).toISOString().slice(0, 10);
  // Some banks answer an error for a day before the account was opened.
  return wholeRead.since && wholeRead.since <= start ? start : undefined;
}

/**
 * Whether only the whole history tells if a transaction is new, among those since the day `from`: `identify` says so,
 * or gave it an activity that may be the one of an older transaction, which the bank was not asked for. Such an activity
 * was imported for a day before `from`, or kept nothing of the bank and no longer looks like the transaction.
 */
export function needsWholeHistory({ raw, date, activity, doubt }: Identified<StoredActivity>, from: string): boolean {
  if (doubt) return true;
  if (!activity || !raw.entry_reference) return false;
  const day = date.slice(0, 10);
  const kept: unknown = keptTransaction(activity);
  if (isReadable(kept)) {
    const keptDay = bookedOn(kept).slice(0, 10);
    return keptDay < from && keptDay !== day;
  }
  const own = activity.date instanceof Date ? activity.date.toISOString() : (activity.date ?? '');
  return own.slice(0, 10) !== day || readAmount(activity.amount) !== amountOf(raw);
}

/** What a sync read of the bank, once it succeeded and left no transaction out. */
export interface HistoryRead {
  /** The day it started. */
  on: string;
  /** The whole history, or else the recent transactions alone. */
  whole: boolean;
  /** The start date it used. */
  importFrom?: string;
  /** The day of the oldest transaction the bank gave. */
  since?: string;
}

/**
 * What to keep on an account, as the list holds it, once a sync succeeded at `at`. Nothing without `read`, so that
 * each sync tries again the transactions left out. A short one makes nothing up: the whole history must have been read
 * before, up to the last sync recorded.
 */
export function wholeReadAfter(
  { wholeRead, lastSyncedAt }: LinkedAccount,
  { read, gaveWay }: { read?: HistoryRead; gaveWay?: boolean },
  at: number,
): WholeRead | undefined {
  if (!read) return undefined;
  const { on, whole, importFrom, since } = read;
  if (whole) {
    const vain = gaveWay ? on : wholeRead?.vain;
    return { on, at, ...(importFrom && { from: importFrom }), ...(since && { since }), ...(vain && { vain }) };
  }
  if (!wholeRead || wholeRead.at !== lastSyncedAt) return undefined;
  return { ...wholeRead, at, ...(isEarlier(wholeRead.from, importFrom) && { from: importFrom }) };
}
