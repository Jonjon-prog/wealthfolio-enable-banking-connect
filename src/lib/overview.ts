import { accountTitle } from './accounts';
import type { FailureCause } from './api-problem';
import { autoSyncPause, consentEnded, consentTone, daysLeft, lastResultOf, lastSync, sentAtOf } from './bank';
import { calendarDate, shortSpan, span, spanAhead } from './formatting';
import type { HostStatus } from './host-approval';
import { MAX_ENTRIES, minutesUntilNextSync, type LogEntry } from './log';
import { andList, msg, type Message, type Wording } from './message';
import type { Settings } from './settings';
import { hasSynced } from './setup';
import {
  accountState,
  isSyncing,
  takesImports,
  type Connection,
  type LeftOut,
  type LinkedAccount,
  type StoredFailure,
} from './state';

/*
 * What the overview shows, derived from the saved state: the status band, each consent, the schedule, the
 * history and what a sync just imported. Words come out as messages; numbers, dates and durations stay values.
 */

const DAY_MS = 86_400_000;
// "Just now", as `timeAgo` says it.
const JUST_NOW_MS = 60_000;
/** How many history entries show until the user unfolds the rest. */
export const HISTORY_SHORT = 4;

/** What the band's button does after a failure: sync again, renew a bank, or open where the fix is. */
export type FailureAction =
  { kind: 'retry' } | { kind: 'renew'; sessionId: string } | { kind: 'settings' } | { kind: 'addons' };

/**
 * The cause the band tells: a sync failure's, or one known before any sync: the credentials missing, or, under its
 * sync cause `hostNotApproved`, api.enablebanking.com known to be unapproved.
 */
export type BandCause = FailureCause | 'noCredentials';

export interface BandFailure {
  cause: BandCause;
  /** None for too many requests: each line retries its own account. */
  action?: FailureAction;
  /** Each different answer Enable Banking gave for that cause, the newest first; none without an answer. */
  details: Message[];
}

export interface BandContext {
  /** Whether the credentials are saved; unknown until read, and then nothing is said of them. */
  configured?: boolean;
  /** The auto sync, which tells when a failure is tried again. */
  schedule?: Schedule;
  /** Wealthfolio account names by id, to name an account as its line does. */
  names?: ReadonlyMap<string, string>;
  /** When Enable Banking last accepted the saved credentials, in a check of Settings: a refusal before it is over. */
  credentialsCheckedAt?: number;
  /**
   * Whether api.enablebanking.com was approved when the addon loaded; unknown on an older Wealthfolio. Unapproved,
   * it is told before any sync; approved, a refusal of the host recorded before is over.
   */
  apiHost?: HostStatus;
  /** The card that resumes the setup shows above the band: it leads to what is missing, which the band only names. */
  aside?: boolean;
  /** Wealthfolio already holds transactions the addon imported in a linked account, such as one linked again. */
  imported?: boolean;
  /** What a sign-in just brought, told once in place of the last sync, but never over a sync or a failure. */
  arrival?: Message;
  /** The same where something is left to see to, when `arrival` would contradict it. */
  arrivalBesidePoints?: Message;
  /** How many accounts of the syncs under way are done: see `progressCount`. */
  progress?: { done: number; total: number };
}

export interface Band {
  kind: 'none' | 'busy' | 'ok' | 'unsynced' | 'warn' | 'fail';
  /**
   * What the user has to see to: each consent expired or ending within 14 days, each bank account not linked, or whose
   * Wealthfolio account is archived or not found, each one of whose transactions Wealthfolio refused some at the last
   * sync.
   */
  points: number;
  /** A consent expired: a renewal is then the one filled button of the page. */
  expired: boolean;
  /** The session whose Renew is that button: the first expired consent in the list. */
  renew?: string;
  /** Whether a sync has anything to do: a bank whose consent runs, with an account linked and not paused. */
  canSync: boolean;
  title: Wording;
  sentence: Wording;
  /**
   * The sentence counts the accounts done, which changes at each: a screen reader is not told each time. This is the
   * last count it will show, whose room it keeps from the start.
   */
  counting?: Message;
  /** No bank can be connected, which the band says without a button, as what fixes it is just above. */
  blocked?: true;
  /** The failure the band tells, only while it tells it: during a sync, a line not syncing keeps its own Details. */
  failure?: BandFailure;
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

// The cause that stops the most comes first: every bank, then a bank, then an account.
export const CAUSE_ORDER: readonly FailureCause[] = [
  'credentials',
  'hostNotApproved',
  'unreachable',
  'unavailable',
  'consent',
  'bank',
  'period',
  'rejected',
  'rateLimit',
  'other',
];

/** Causes that stop every bank: the band alone tells them, and no line does. */
export type EveryBankCause = 'credentials' | 'hostNotApproved' | 'unreachable' | 'noCredentials';
const EVERY_BANK_CAUSES: readonly BandCause[] = ['credentials', 'hostNotApproved', 'unreachable', 'noCredentials'];
export const everyBank = (cause: BandCause): cause is EveryBankCause => EVERY_BANK_CAUSES.includes(cause);

/** The last result of an account a sync still tries, on a consent that has not ended, when it is a failure. */
function lastFailure(connection: Connection, account: LinkedAccount, now: number) {
  if (!isSyncing(account) || consentEnded(connection, now)) return undefined;
  const result = lastResultOf(account);
  return result && 'failure' in result ? result : undefined;
}

interface Failed {
  connection: Connection;
  account: LinkedAccount;
  failure: StoredFailure;
  at: number;
  /** When its request went out: a refusal of credentials replaced since is over. */
  sentAt: number;
}

function failedAccounts(connections: Connection[], now: number): Failed[] {
  return connections.flatMap((connection) =>
    connection.accounts.flatMap((account) => {
      const result = lastFailure(connection, account, now);
      return result ? [{ connection, account, failure: result.failure, at: result.at, sentAt: sentAtOf(result) }] : [];
    }),
  );
}

/** What Enable Banking answered, "error 400, Error interacting with ASPSP", or its status alone; none unanswered. */
export function apiAnswer({ status, apiMessage }: Pick<StoredFailure, 'status' | 'apiMessage'>): Message | undefined {
  if (status === undefined) return undefined;
  return apiMessage
    ? msg('overview.failure.apiAnswer', { status, text: apiMessage })
    : msg('overview.failure.apiStatus', { status });
}

export const CAUSE_SENTENCES: Record<Exclude<FailureCause, EveryBankCause>, Message> = {
  bank: msg('overview.failure.sentence.bank'),
  consent: msg('overview.failure.sentence.consent'),
  rateLimit: msg('overview.failure.sentence.rateLimit'),
  unavailable: msg('overview.failure.sentence.unavailable'),
  period: msg('overview.failure.sentence.period'),
  rejected: msg('overview.failure.sentence.rejected'),
  other: msg('overview.failure.sentence.other'),
};

export const LINE_REASONS: typeof CAUSE_SENTENCES = {
  bank: msg('overview.failure.line.bank'),
  consent: msg('overview.failure.line.consent'),
  rateLimit: msg('overview.failure.line.rateLimit'),
  unavailable: msg('overview.failure.line.unavailable'),
  period: msg('overview.failure.line.period'),
  rejected: msg('overview.failure.line.rejected'),
  other: msg('overview.failure.line.other'),
};

/** When the auto sync tries again, while it runs: none when it is off or paused. */
function retry(schedule: Schedule | undefined): Message | undefined {
  if (schedule?.kind !== 'on') return undefined;
  return schedule.nextMinutes
    ? msg('overview.failure.retryIn', { when: spanAhead(schedule.nextMinutes * 60_000) })
    : msg('overview.failure.retrySoon');
}

/** Sentences one after the other, as the language sets them: each is its own key. */
export const sentences = (first: Message, ...rest: Array<Message | undefined>): Message =>
  rest.reduce<Message>((all, next) => (next ? msg('common.twoSentences', { first: all, next }) : all), first);

/** What these syncs left out, if anything: what Wealthfolio refused, then what the bank sent unreadable. */
export function leftOutNote(results: readonly LeftOut[]): Message | undefined {
  const count = (key: keyof LeftOut) => results.reduce((sum, result) => sum + (result[key] ?? 0), 0);
  const [refused, unreadable] = [count('refused'), count('unreadable')];
  const unread = unreadable ? msg('sync.unreadable', { count: unreadable }) : undefined;
  return refused ? sentences(msg('sync.refused', { count: refused }), unread) : unread;
}

/** Accounts bank by bank in the list's order, each named as its line names it, such as those one cause stopped. */
export function namedByBank(
  failed: ReadonlyArray<Pick<Failed, 'connection' | 'account'>>,
  names: ReadonlyMap<string, string>,
) {
  const banks = new Map<Connection, Wording[]>();
  for (const { connection, account } of failed) {
    banks.set(connection, [...(banks.get(connection) ?? []), accountTitle(account, connection.accounts, names)]);
  }
  return andList(
    [...banks].map(([connection, accounts]) =>
      msg('errors.bankAccounts', { bank: connection.aspsp.name, accounts: andList(accounts) }),
    ),
  );
}

// What the band says of a cause that stops every bank: no account is named, and the action goes where the fix is.
const EVERY_BANK = {
  noCredentials: {
    action: { kind: 'settings' },
    title: msg('overview.failure.noCredentials.title'),
    sentence: msg('overview.failure.noCredentials.sentence'),
  },
  credentials: {
    action: { kind: 'settings' },
    title: msg('overview.failure.credentials.title'),
    sentence: msg('overview.failure.credentials.sentence'),
  },
  hostNotApproved: {
    action: { kind: 'addons' },
    title: msg('overview.failure.hostNotApproved.title'),
    sentence: msg('overview.failure.hostNotApproved.sentence'),
  },
  unreachable: {
    action: { kind: 'addons' },
    title: msg('overview.failure.unreachable.title'),
    sentence: msg('overview.failure.unreachable.sentence'),
  },
} satisfies Record<string, { action: FailureAction; title: Message; sentence: Message }>;

/**
 * What to say of a cause that stops every bank, and what fixes it. With the host approved, nothing but the network is
 * left to blame for an Enable Banking unreached: no add-ons to open.
 */
export function everyBankFailure(
  cause: EveryBankCause,
  apiHost: HostStatus | undefined,
): { action: FailureAction; title: Message; sentence: Message } {
  if (cause !== 'unreachable' || !apiHost?.approved) return EVERY_BANK[cause];
  return {
    action: { kind: 'retry' },
    title: msg('overview.failure.unreachableApproved.title'),
    sentence: msg('overview.failure.unreachableApproved.sentence'),
  };
}

/**
 * The failure the band tells, if any: the cause that stops the most, its accounts, its one action and what Enable
 * Banking answered. The accounts another cause stopped are counted; their lines tell why.
 */
function bandFailure(
  connections: Connection[],
  now: number,
  { configured, schedule, names = new Map(), credentialsCheckedAt = -Infinity, apiHost }: BandContext,
): { failure: BandFailure; title: Message; sentence: Message } | undefined {
  const approvedAt = apiHost?.approved ? apiHost.readAt : -Infinity;
  const failed = failedAccounts(connections, now).filter(
    (f) =>
      (f.failure.cause !== 'credentials' || f.sentAt >= credentialsCheckedAt) &&
      (f.failure.cause !== 'hostNotApproved' || f.at >= approvedAt),
  );
  // The host first: without it, the credentials cannot even be checked.
  const cause: BandCause | undefined =
    apiHost?.approved === false
      ? 'hostNotApproved'
      : configured === false
        ? 'noCredentials'
        : CAUSE_ORDER.find((c) => failed.some((f) => f.failure.cause === c));
  if (!cause) return undefined;

  const ofCause = failed.filter((f) => f.failure.cause === cause);
  const newest = [...ofCause].sort((a, b) => b.at - a.at);
  const details = [
    ...new Map(newest.flatMap((f) => apiAnswer(f.failure) ?? []).map((m) => [JSON.stringify(m), m])).values(),
  ];
  const othersCount = failed.filter((f) => f.failure.cause !== cause && !everyBank(f.failure.cause)).length;
  const others = othersCount ? msg('overview.failure.others', { count: othersCount }) : undefined;

  if (everyBank(cause)) {
    const { action, title, sentence } = everyBankFailure(cause, apiHost);
    return {
      failure: { cause, action, details },
      title,
      // Only a retry is worth telling when the next one comes.
      sentence: sentences(sentence, action.kind === 'retry' ? retry(schedule) : undefined, others),
    };
  }
  const action: FailureAction | undefined =
    cause === 'consent'
      ? { kind: 'renew', sessionId: ofCause[0].connection.sessionId }
      : cause === 'rateLimit'
        ? undefined
        : { kind: 'retry' };
  return {
    failure: { cause, ...(action && { action }), details },
    title: msg('overview.failure.title', { count: ofCause.length, accounts: namedByBank(ofCause, names) }),
    // A consent does not come back by trying again.
    sentence: sentences(CAUSE_SENTENCES[cause], cause === 'consent' ? undefined : retry(schedule), others),
  };
}

/** Why a bank account did not sync, under its name, unless the band alone tells it (credentials, unreached). */
export interface LineFailure {
  reason: Message;
  /** What Enable Banking answered, only for a cause the band does not tell, where its own details are. */
  details?: Message;
}

/** The failure a bank account's line shows, given the cause the band tells. */
export function lineFailure(
  connection: Connection,
  account: LinkedAccount,
  now: number,
  told: BandCause | undefined,
): LineFailure | undefined {
  const failure = lastFailure(connection, account, now)?.failure;
  if (!failure || everyBank(failure.cause)) return undefined;
  const reason = LINE_REASONS[failure.cause];
  const details = failure.cause === told ? undefined : apiAnswer(failure);
  return details ? { reason, details } : { reason };
}

/**
 * What the last sync left out, on the line of an account that synced. Nothing once the account is paused or its consent
 * has ended, as for a failure.
 */
export function lineLeftOut(connection: Connection, account: LinkedAccount, now: number): Message | undefined {
  if (!isSyncing(account) || consentEnded(connection, now)) return undefined;
  const result = lastResultOf(account);
  return result && 'imported' in result ? leftOutNote([result]) : undefined;
}

/**
 * When a linked account that is not up to date last synced, under its name: on a failure, its last success; paused
 * or on a consent that has ended, its last sync, as nothing is tried any more. Nothing on an account up to date or
 * never synced, nor on one whose Wealthfolio account is archived, which its line tells. Short words, as the line has
 * little room: "Last success 7 hr. ago".
 */
export function lastSuccess(connection: Connection, account: LinkedAccount, now: number): Message | undefined {
  if (!takesImports(account)) return undefined;
  const last = lastSync([account]);
  if (!last) return undefined;
  const failed = lastFailure(connection, account, now) !== undefined;
  if (!failed && account.syncEnabled !== false && !consentEnded(connection, now)) return undefined;
  if ('on' in last) {
    const date = calendarDate(last.on);
    return failed ? msg('overview.account.lastSuccessOn', { date }) : msg('overview.account.syncedOn', { date });
  }
  // Each language words "just now" in a sentence of its own, as the band does.
  if (now - last.at < JUST_NOW_MS)
    return failed ? msg('overview.account.lastSuccessJustNow') : msg('overview.account.syncedJustNow');
  const when = shortSpan(last.at - now);
  return failed ? msg('overview.account.lastSuccessAgo', { when }) : msg('overview.account.syncedAgo', { when });
}

const isOut = ({ accountId, absent }: LinkedAccount) => accountId !== undefined && absent !== undefined;

/** Why nothing is imported into an account whose Wealthfolio account is archived, deleted or not found, if it is. */
export function absenceNote({ absent }: LinkedAccount): Message | undefined {
  if (!absent) return undefined;
  if (absent === 'deleted') return msg('overview.account.deleted');
  return absent === 'archived' ? msg('overview.account.archived') : msg('overview.account.notFound');
}

/**
 * What a menu of the Wealthfolio accounts says under it, while it shows what is saved (`target`): that account is
 * archived or not found, or it was deleted and there is another one to choose.
 */
export function absenceHint({ accountId, absent }: LinkedAccount, target: string): Message | undefined {
  if (!absent || target !== (accountId ?? '')) return undefined;
  if (absent === 'deleted') return msg('editAccount.deleted');
  return absent === 'archived' ? msg('editAccount.archived') : msg('editAccount.notFound');
}

/** Whether a sync found the consent expired or revoked before its end date: its line then says so. */
export const consentFailed = (connection: Connection, now: number) =>
  connection.accounts.some((a) => lastFailure(connection, a, now)?.failure.cause === 'consent');

/** The band with no bank connected: what keeps the user from connecting one, else that there is nothing to sync. */
function noBankBand({ configured, apiHost, aside }: BandContext): Band {
  const band = { points: 0, expired: false, canSync: false };
  // The host first, as with a bank: without it, the credentials cannot even be checked.
  const cause = apiHost?.approved === false ? 'hostNotApproved' : configured === false ? 'noCredentials' : undefined;
  if (cause === 'hostNotApproved' || (cause && !aside)) {
    const { action, title } = EVERY_BANK[cause];
    const sentence =
      cause === 'hostNotApproved'
        ? msg('overview.failure.hostNotApproved.noBank')
        : msg('overview.failure.noCredentials.noBank');
    return { ...band, kind: 'fail', title, sentence, failure: { cause, action, details: [] } };
  }
  return {
    ...band,
    kind: 'none',
    title: msg('overview.band.noBank'),
    ...(cause
      ? { sentence: msg('addBank.missingCredentials'), blocked: true }
      : { sentence: msg('overview.band.nothingToSync') }),
  };
}

export interface EmptyState {
  text: Message;
  /** None where the band, or the card that resumes the setup, has the way on. */
  action?: 'add' | 'settings';
}

/** The card in the place of the banks. What the band already `told` is neither repeated there nor fixed from there. */
export function emptyState({
  told,
  aside,
  synced,
  addressMissing,
  credentialsUnread,
}: {
  told: boolean;
  aside: boolean;
  /** A sync took place, so a bank was connected before. */
  synced: boolean;
  addressMissing: boolean;
  credentialsUnread: boolean;
}): EmptyState {
  const text = synced ? msg('overview.empty.again') : msg('overview.empty.first');
  if (told) return { text };
  if (credentialsUnread) return { text: msg('settings.unread'), action: 'settings' };
  if (!addressMissing) return { text, action: 'add' };
  return { text: msg('addBank.missingReturnAddress'), ...(!aside && { action: 'settings' }) };
}

export function bandState(connections: Connection[], now: number, busy: boolean, context: BandContext = {}): Band {
  if (!connections.length) return noBankBand(context);
  const accounts = connections.flatMap((c) => c.accounts);
  const points =
    connections.filter((c) => consentTone(daysLeft(c.validUntil, now)) !== 'ok').length +
    accounts.filter((a) => accountState(a) === 'toLink' || isOut(a)).length +
    connections.reduce((n, c) => n + c.accounts.filter((a) => lineLeftOut(c, a, now)).length, 0);
  const failed = bandFailure(connections, now, context);
  const linked = accounts.filter((a) => accountState(a) === 'linked').length;
  const unsynced = linked > 0 && !hasSynced(connections);
  const kind = busy ? 'busy' : failed ? 'fail' : points ? 'warn' : unsynced ? 'unsynced' : 'ok';
  const renew = connections.find((c) => consentEnded(c, now))?.sessionId;
  // A single account has its own line to tell it.
  const { done, total } = context.progress ?? { done: 0, total: 0 };
  const counting = kind === 'busy' && total > 1;
  return {
    kind,
    points,
    expired: renew !== undefined,
    ...(renew !== undefined && { renew }),
    canSync: connections.some((c) => !consentEnded(c, now) && c.accounts.some(isSyncing)),
    title:
      kind === 'busy'
        ? msg('overview.band.syncing')
        : kind === 'fail'
          ? failed!.title
          : points
            ? msg('overview.band.points', { count: points })
            : kind === 'unsynced'
              ? msg('overview.band.unsynced')
              : msg('overview.band.upToDate'),
    sentence:
      kind === 'fail'
        ? failed!.sentence
        : kind !== 'busy' && context.arrival
          ? (points && context.arrivalBesidePoints) || context.arrival
          : kind === 'unsynced'
            ? context.imported
              ? msg('guide.import.next', { count: linked })
              : msg('overview.band.nothingImported', { count: linked })
            : counting
              ? msg('overview.band.progress', { count: done, total })
              : lastSyncSentence(accounts, now, busy),
    ...(counting && { counting: msg('overview.band.progress', { count: total, total }) }),
    ...(kind === 'fail' && { failure: failed!.failure }),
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
 * A consent as its bank card shows it. The bar needs the start: a start not yet known, not a date, after now or
 * not before the end gives the days alone. An expired consent shows an empty bar, start or not.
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
  if (!(start <= now && start < end)) return { tone, days, until };
  const total = Math.max(1, Math.round((end - start) / DAY_MS));
  return { tone, days, until, bar: { fraction: Math.min(1, days / total), total } };
}

export type Schedule =
  | { kind: 'off' }
  | { kind: 'paused'; reason: 'noBank' | 'hostNotApproved' | 'noCredentials' | 'expired' | 'noAccount' }
  | { kind: 'on'; hours: number; nextMinutes?: number };

/**
 * The auto sync as the band says it: off by the user's choice, paused when no bank is connected, api.enablebanking.com
 * is known to be unapproved, the credentials are known to be missing, every consent has expired or no account is to
 * sync, else on, with the next run when one is due later.
 */
export function scheduleState(
  settings: Pick<Settings, 'autoSync' | 'intervalHours'>,
  lastAutoRun: number | undefined,
  now: number,
  connections: Connection[],
  configured?: boolean,
  apiHost?: HostStatus,
): Schedule {
  if (!settings.autoSync) return { kind: 'off' };
  const pause = autoSyncPause(connections, now);
  if (pause === 'noBank') return { kind: 'paused', reason: pause };
  // The auto sync then waits too, without a run, until Wealthfolio reloads the addon with the host approved.
  if (apiHost?.approved === false) return { kind: 'paused', reason: 'hostNotApproved' };
  // The auto sync then waits as for a pause, and records no run until the credentials are saved.
  if (configured === false) return { kind: 'paused', reason: 'noCredentials' };
  if (pause) return { kind: 'paused', reason: pause };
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

/**
 * A bank's card subtitle: its country and its accounts, or, when some are left out of imports, those it imports
 * (linked or to link) out of all of them.
 */
export function bankMeta(connection: Connection, country: string): Message {
  const total = connection.accounts.length;
  const count = connection.accounts.filter((a) => accountState(a) !== 'ignored').length;
  return count === total
    ? msg('overview.bank.meta', { country, count })
    : msg('overview.bank.metaOf', { country, count, total });
}

/** The country of a bank in the interface language, or its code as it came when that names none. */
export function countryName(code: string, language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
