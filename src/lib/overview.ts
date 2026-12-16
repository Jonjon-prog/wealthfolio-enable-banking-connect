import { consentTone, daysLeft, lastResultOf, lastSync } from './bank';
import { calendarDate, span } from './formatting';
import { MAX_ENTRIES, minutesUntilNextSync, type LogEntry } from './log';
import { msg, type Wording } from './message';
import type { Settings } from './settings';
import type { Connection, LinkedAccount } from './state';

/*
 * What the overview shows, derived from the saved state: the status band, each consent, the schedule, the
 * history and what a sync just imported. Words come out as messages; numbers, dates and durations stay values.
 */

const DAY_MS = 86_400_000;
// "Just now", as `timeAgo` says it.
const JUST_NOW_MS = 60_000;
/** How many history entries show until the user unfolds the rest. */
export const HISTORY_SHORT = 4;

const isExpired = (connection: Connection, now: number) =>
  consentTone(daysLeft(connection.validUntil, now)) === 'expired';
const syncs = (account: LinkedAccount) => !!account.accountId && account.syncEnabled !== false;

export interface Band {
  kind: 'none' | 'busy' | 'ok' | 'warn';
  /** What the user has to see to: each consent expired or ending within 14 days, each bank account not linked. */
  points: number;
  /** A consent expired: a renewal is then the one filled button of the page. */
  expired: boolean;
  /** The session whose Renew is that button: the first expired consent in the list. */
  renew?: string;
  /** Whether a sync has anything to do: a bank whose consent runs, with an account linked and not paused. */
  canSync: boolean;
  title: Wording;
  sentence: Wording;
}

/** When the accounts last synced, as the band says it: during a sync, it is the previous one. */
function lastSyncSentence(accounts: LinkedAccount[], now: number, busy: boolean): Wording {
  const last = lastSync(accounts);
  if (!last) return msg('overview.band.neverSynced');
  if ('on' in last) {
    const date = calendarDate(last.on);
    return busy ? msg('overview.band.previousOn', { date }) : msg('overview.band.syncedOn', { date });
  }
  if (now - last.at < JUST_NOW_MS)
    return busy ? msg('overview.band.previousJustNow') : msg('overview.band.syncedJustNow');
  const when = span(last.at - now);
  return busy ? msg('overview.band.previousAgo', { when }) : msg('overview.band.syncedAgo', { when });
}

export function bandState(connections: Connection[], now: number, busy: boolean): Band {
  if (!connections.length) {
    return {
      kind: 'none',
      points: 0,
      expired: false,
      canSync: false,
      title: msg('overview.band.noBank'),
      sentence: msg('overview.band.nothingToSync'),
    };
  }
  const accounts = connections.flatMap((c) => c.accounts);
  const points =
    connections.filter((c) => consentTone(daysLeft(c.validUntil, now)) !== 'ok').length +
    accounts.filter((a) => !a.accountId).length;
  const kind = busy ? 'busy' : points ? 'warn' : 'ok';
  const renew = connections.find((c) => isExpired(c, now))?.sessionId;
  return {
    kind,
    points,
    expired: renew !== undefined,
    ...(renew !== undefined && { renew }),
    canSync: connections.some((c) => !isExpired(c, now) && c.accounts.some(syncs)),
    title:
      kind === 'busy'
        ? msg('overview.band.syncing')
        : points
          ? msg('overview.band.points', { count: points })
          : msg('overview.band.upToDate'),
    sentence: lastSyncSentence(accounts, now, busy),
  };
}

export type ConsentGauge =
  | {
      tone: 'ok' | 'soon';
      days: number;
      until: string;
      /** The share of the consent left, and its length in days, once its start is known. */
      bar?: { fraction: number; total: number };
    }
  | {
      tone: 'expired';
      until: string;
      /** Whole days since the end; none within the first day. */
      daysSince?: number;
    };

/**
 * A consent as its bank card shows it. The bar needs the start: a start not yet known, not a date, or not before
 * now and the end gives the days alone. An expired consent shows an empty bar, start or not.
 */
export function consentGauge(connection: Connection, now: number): ConsentGauge {
  const { validUntil: until } = connection;
  const days = daysLeft(until, now);
  const tone = consentTone(days);
  const end = Date.parse(until);
  if (tone === 'expired') {
    const since = now - end;
    return since >= DAY_MS ? { tone, until, daysSince: Math.floor(since / DAY_MS) } : { tone, until };
  }
  const start = Date.parse(connection.consentStart ?? '');
  if (!(start < now && start < end)) return { tone, days, until };
  const total = Math.max(1, Math.round((end - start) / DAY_MS));
  return { tone, days, until, bar: { fraction: Math.min(1, days / total), total } };
}

export type Schedule =
  | { kind: 'off' }
  | { kind: 'paused'; reason: 'noBank' | 'expired' }
  | { kind: 'on'; hours: number; nextMinutes?: number };

/**
 * The auto sync as the band says it: off by the user's choice, paused when no bank is connected or every consent
 * has expired, else on, with the next run when one is due later.
 */
export function scheduleState(
  settings: Pick<Settings, 'autoSync' | 'intervalHours'>,
  lastAutoRun: number | undefined,
  now: number,
  connections: Connection[],
): Schedule {
  if (!settings.autoSync) return { kind: 'off' };
  if (!connections.length) return { kind: 'paused', reason: 'noBank' };
  if (connections.every((c) => isExpired(c, now))) return { kind: 'paused', reason: 'expired' };
  const next = minutesUntilNextSync(lastAutoRun, now, settings.intervalHours);
  return next > 0
    ? { kind: 'on', hours: settings.intervalHours, nextMinutes: next }
    : { kind: 'on', hours: settings.intervalHours };
}

export interface HistoryView {
  entries: LogEntry[];
  /** The button under the list: none while every entry already shows. */
  toggle?: 'more' | 'less';
  /** The unfolded list holds every entry the log keeps, so older ones are gone. */
  full: boolean;
}

export function historyView(log: LogEntry[], expanded: boolean): HistoryView {
  if (log.length <= HISTORY_SHORT) return { entries: log, full: false };
  if (!expanded) return { entries: log.slice(0, HISTORY_SHORT), toggle: 'more', full: false };
  return { entries: log.slice(0, MAX_ENTRIES), toggle: 'less', full: log.length >= MAX_ENTRIES };
}

/** A result, known by its Wealthfolio account and its time: a renewal carries it over unchanged. */
const resultKey = (accountId: string, at: number) => `${accountId}@${at}`;

export interface NewImports {
  /** What each bank account, by uid, just imported, above zero only. */
  imported: Map<string, number>;
  /** Every result the screen has had, to give next time; none until it has had a bank. */
  seen: Set<string> | undefined;
}

/**
 * What a sync just imported, from the list the screen just got. The first list with a bank only tells what the
 * screen already shows. A result is new once, and only while the sync it came from just ended: its newest result,
 * the last account it synced, is less than a minute old. The list is written once the sync ends, so its first
 * accounts may have ended minutes before. A result from long ago, such as another tab's, shows nothing.
 */
export function newImports(seen: ReadonlySet<string> | undefined, connections: Connection[], now: number): NewImports {
  const results = connections.flatMap((c) =>
    c.accounts.flatMap((account) => {
      const result = lastResultOf(account);
      return result ? [{ uid: account.uid, key: resultKey(result.accountId, result.at), result }] : [];
    }),
  );
  const all = new Set([...(seen ?? []), ...results.map((r) => r.key)]);
  if (!seen) return { imported: new Map(), seen: connections.length ? all : undefined };
  const unseen = results.filter((r) => !seen.has(r.key));
  const ended = Math.max(-Infinity, ...unseen.map((r) => r.result.at));
  const imported = new Map<string, number>();
  if (now - ended < JUST_NOW_MS) {
    for (const { uid, result } of unseen) {
      if ('imported' in result && result.imported > 0) imported.set(uid, result.imported);
    }
  }
  return { imported, seen: all };
}

/** The country of a bank in the interface language, or its code as it came when that names none. */
export function countryName(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
