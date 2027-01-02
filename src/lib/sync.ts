import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { activityTypeFor, CREDIT_CARD } from './activity-type';
import { bookedOn, readAnswer, type BankTransaction } from './bank-transaction';
import { mapIdentified } from './mapping';
import { identify, legacyRefs, type StoredActivity } from './record-id';
import {
  needsWholeAfter,
  needsWholeHistory,
  recentStart,
  waitsAWeek,
  wholeReadAfter,
  wholeReadAfterFailure,
  type HistoryRead,
  type InVain,
} from './recent-period';
import { inAccountTurn } from './account-turn';
import { MissingCredentialsError } from './token';
import { accountLabel } from './accounts';
import { apiProblem, problemCause, type FailureCause } from './api-problem';
import { credentialsAccepted, credentialsVerdictOf, lastResultOf, sentAtOf } from './bank';
import { ApiError, TransactionsPeriodError, type TransactionsOptions } from './client';
import { calendarDate } from './formatting';
import { AddonError, andList, formatEnglish, msg, type Message, type Wording } from './message';
import { leftOutNote, sentences } from './overview';
import type { Rewrite } from './rewrite';
import { isSynced, lastSyncDay } from './setup';
import {
  isSyncing,
  type Absence,
  type AccountResult,
  type Connection,
  type CredentialsVerdict,
  type LinkedAccount,
  type StoredFailure,
} from './state';

export interface ImportSummary {
  imported: number;
  duplicates: number;
  skipped: number;
  success?: boolean;
}

export interface SyncDeps {
  /** As the bank sent them: nothing checks them before `readAnswer`. */
  getTransactions(uid: string, options: TransactionsOptions): Promise<unknown[]>;
  getActivities(accountId: string): Promise<StoredActivity[]>;
  checkImport(rows: ActivityImport[]): Promise<ActivityImport[]>;
  /** `activities`: the rows as Wealthfolio left them, each with its errors. */
  importActivities(rows: ActivityImport[]): Promise<{ summary: ImportSummary; activities?: ActivityImport[] }>;
  today(): string;
  now?(): number;
  rewrites?: Rewrite[];
  /** The types of the Wealthfolio accounts by id, which decide the type of a credit; one absent is unknown. */
  accountTypes?: ReadonlyMap<string, string>;
  /** The linked Wealthfolio accounts no sync may import into, read as it starts: see `withAbsent`. */
  absent?: ReadonlyMap<string, Absence>;
  /** The same of one of them, read again. */
  absenceOf?(accountId: string): Promise<Absence | undefined>;
  /** The names of the Wealthfolio accounts by id, for the log: the names the overview shows. */
  accountNames?(): Promise<ReadonlyMap<string, string>>;
}

export interface AccountReport {
  uid: string;
  fetched?: number;
  imported?: number;
  duplicates?: number;
  /**
   * The bank gave less than its whole history, and what is missing would have been imported: a transaction from before
   * the start date of the account shows that nothing after it is missing.
   */
  limited?: boolean;
  failure?: AccountFailure;
}

/** An account whose sync failed: its bank and its name, never its id (`accountLabel`), and why. */
export interface AccountFailure {
  bank: string;
  account: Wording;
  error: Wording;
  /** For `logger.warn` only: the method, the route and the status of a refused call, in English, without id. */
  call?: string;
}

/**
 * What a sync did for an account, to record on the list once the sync ends: its result, for the Wealthfolio
 * account it was linked to, and the day of a success.
 */
export interface AccountOutcome {
  sessionId: string;
  uid: string;
  result: AccountResult;
  /** Set on a success only: a failure leaves the last successful sync as it was. */
  lastSyncedOn?: string;
  /** Set on a success that left no transaction out: see `wholeReadAfter`. */
  read?: HistoryRead;
  /** The day of the sync, when it asked for the recent transactions alone first, in vain, and is to wait a week. */
  gaveWay?: string;
}

export interface SyncResult {
  outcomes: AccountOutcome[];
  reports: AccountReport[];
  /** The accounts whose Wealthfolio account went meanwhile: nothing is imported nor recorded, as before a sync. */
  stopped: string[];
  /** The credentials went meanwhile, a state rather than a failure: it ended there, with nothing told of the rest. */
  missing?: MissingCredentialsError;
}

/** Told of each account as its sync starts and ends: without an outcome for one that went meanwhile (`stopped`). */
export interface SyncWatcher {
  started(uid: string): void;
  ended(uid: string, outcome: AccountOutcome | undefined): void;
}

/** Wealthfolio could not give its accounts: without them, nothing tells an account archived from one there. */
export class AccountsUnreadError extends AddonError {
  constructor() {
    super(msg('errors.accountsUnread'));
    this.name = 'AccountsUnreadError';
  }
}

/** The Wealthfolio account was archived or deleted while its bank answered. */
class AbsentAccountError extends Error {}

/** A consent past its end date: the sync refuses the whole bank before asking for any account. */
export class ExpiredConsentError extends AddonError {
  constructor(wording: Message) {
    super(wording);
    this.name = 'ExpiredConsentError';
  }
}

/** Wealthfolio refused the transactions of an account. */
export class RejectedImportError extends AddonError {
  constructor() {
    super(msg('errors.importRejected'));
    this.name = 'RejectedImportError';
  }
}

/**
 * How many rows of an import Wealthfolio refused. It throws nothing then. One row it finds invalid stops them all, and
 * only `success` says so; it answers the same to an empty list, which is no refusal. A row it refuses on its own, such
 * as a deposit on a credit card, is only counted in `skipped`, beside the duplicates, with `success: true`.
 */
export const refusedRows = (rows: readonly ActivityImport[], summary: ImportSummary): number =>
  summary.success === false ? rows.length : Math.max(0, summary.skipped - summary.duplicates);

/**
 * The rows as Wealthfolio's check gives them back, ready to import. A card whose type could not be read, such as an
 * archived one, is known by this check: it refuses the type of a deposit there and nowhere else, and the credits go
 * as payments then. Left as they are, they would be refused at each sync, those Wealthfolio already holds included,
 * as it looks at the type before it looks for a duplicate.
 */
export async function checkRows(rows: ActivityImport[], check: SyncDeps['checkImport']): Promise<ActivityImport[]> {
  const checked = await check(rows);
  if (!checked.some((r) => r.activityType === 'DEPOSIT' && r.errors?.activityType)) return checked;
  return check(
    rows.map((r) => (r.activityType === 'DEPOSIT' ? { ...r, activityType: activityTypeFor(true, CREDIT_CARD) } : r)),
  );
}

// The API's text is shown under "Details" one day: enough to read it, not a whole page a proxy sent instead.
const MAX_STORED_TEXT = 200;

function clip(text: string): string {
  const chars = Array.from(text);
  return chars.length > MAX_STORED_TEXT ? chars.slice(0, MAX_STORED_TEXT - 1).join('') + '…' : text;
}

/** Why a sync failed, known by the error's type and fields. */
export function failureCause(error: unknown): FailureCause {
  if (error instanceof ExpiredConsentError) return 'consent';
  return error instanceof RejectedImportError ? 'rejected' : problemCause(error);
}

/** What a failure leaves on the account: its cause, and the status and the text Enable Banking answered, if any. */
export function storedFailure(error: unknown): StoredFailure {
  const failure: StoredFailure = { cause: failureCause(error) };
  if (error instanceof ApiError) {
    failure.status = error.status;
    const text = error.apiMessage.trim();
    if (text) failure.apiMessage = clip(text);
  }
  return failure;
}

/**
 * A failure the overview cannot explain: an unexpected error that got no answer from Enable Banking, such as a
 * host error, whose text no result keeps. Only a toast can tell it.
 */
export const unexplained = (failure: StoredFailure) => failure.cause === 'other' && failure.status === undefined;

/**
 * The accounts a sync tries: linked and enabled, never one left out of imports nor one whose Wealthfolio account is
 * archived (`withAbsent`), and only the account `only` when it is for that one alone.
 */
export const syncable = (connection: Connection, only?: string) =>
  connection.accounts.filter(
    (a): a is typeof a & { accountId: string } => isSyncing(a) && (only === undefined || a.uid === only),
  );

/** Kept only when the request went out before the result: an equal time adds nothing. */
const sentBefore = (sentAt: number, at: number) => (sentAt < at ? { sentAt } : {});
const resultTimes = (sentAt: number, at: number) => ({ at, ...sentBefore(sentAt, at) });

/** A failure for every account the sync would have tried, when `error` stopped the whole bank before them. */
export function refusedBank(
  connection: Connection,
  error: unknown,
  at: number,
  only?: string,
  /** When the sync of this bank started. */
  sentAt = at,
): AccountOutcome[] {
  const failure = storedFailure(error);
  return syncable(connection, only).map((a) => ({
    sessionId: connection.sessionId,
    uid: a.uid,
    result: { at, ...sentBefore(sentAt, at), accountId: a.accountId, failure },
  }));
}

/** What the bank gives for the period asked for, else, when it refuses it, for its default one: `limited`. */
export async function fetchHistory(
  getTransactions: SyncDeps['getTransactions'],
  uid: string,
  options: TransactionsOptions,
) {
  try {
    return { ...readAnswer(await getTransactions(uid, options)), limited: false };
  } catch (error) {
    // Only a refused period: a shorter one cannot bring back a bank or a consent that failed.
    if (!(error instanceof TransactionsPeriodError)) throw error;
    return { ...readAnswer(await getTransactions(uid, {})), limited: true };
  }
}

/** Why an account failed, for the log and `logger.warn`. */
export function accountFailure(connection: Connection, account: LinkedAccount, error: unknown): AccountFailure {
  return {
    bank: connection.aspsp.name,
    account: accountLabel(account, connection.accounts),
    error: apiProblem(error, 'account'),
    ...(error instanceof ApiError && { call: `${error.method} ${error.route} (${error.status})` }),
  };
}

type Linked = LinkedAccount & { accountId: string };

/**
 * Imports what the bank gave into the Wealthfolio account. With the transactions since the day `from` alone, nothing at
 * all, and undefined, when only the whole history tells whether one of them is new.
 */
const importHistory = (account: Linked, transactions: readonly BankTransaction[], deps: SyncDeps, from?: string) =>
  inAccountTurn(account.accountId, async () => {
    const { accountId, importFrom } = account;
    const activities = await deps.getActivities(accountId);
    // After the activities: those of an account archived since the sync started read as none.
    if (await deps.absenceOf?.(accountId)) throw new AbsentAccountError();
    const found = identify(transactions, activities, lastSyncDay(account));
    // One the start date leaves out is never imported: its doubt would last.
    const isKept = (date: string) => !importFrom || date >= importFrom;
    if (from && found.some((one) => isKept(one.date) && needsWholeHistory(one, from))) return undefined;

    const mapped = mapIdentified(accountId, found, deps.rewrites, deps.accountTypes?.get(accountId));
    // Filter after mapping: transactions alike are numbered together, whatever the start date.
    const rows = mapped.filter((r) => isKept(String(r.date)));
    const known = legacyRefs(activities);
    const fresh = known.size ? rows.filter((r) => !known.has(r.sourceRecordId!)) : rows;
    const checked = await checkRows(fresh, deps.checkImport);
    const { summary } = await deps.importActivities(checked);
    return { mapped, rows, fresh, checked, summary };
  });

/**
 * Asks the bank for the transactions of an account since the day `from`, and imports them. Why it was in vain, with
 * nothing imported, when only the whole history will do: an error that period may explain, or a doubt they leave.
 */
async function bringRecent(account: Linked, deps: SyncDeps, from: string) {
  let recent;
  try {
    recent = readAnswer(await deps.getTransactions(account.uid, { strategy: 'default', dateFrom: from }));
  } catch (error) {
    if (error instanceof MissingCredentialsError) throw error;
    const inVain: InVain = failureCause(error);
    if (needsWholeAfter(inVain)) return { inVain };
    throw error;
  }
  const done = await importHistory(account, recent.transactions, deps, from);
  return done ? { ...recent, ...done, limited: false, whole: false } : { inVain: 'doubt' as const };
}

/** Asks the bank for the whole history of an account, never inside a turn of its Wealthfolio account, and imports it. */
async function bringWhole(account: Linked, deps: SyncDeps) {
  const history = await fetchHistory(deps.getTransactions, account.uid, { strategy: 'longest' });
  const done = await importHistory(account, history.transactions, deps);
  return { ...history, ...done!, whole: true };
}

const firstDay = (transactions: readonly BankTransaction[]) =>
  transactions
    .map((tx) => bookedOn(tx).slice(0, 10))
    .reduce<string | undefined>((first, day) => (first && first <= day ? first : day), undefined);

/**
 * Syncs the accounts of a bank, or only the account `only`. The whole bank is given either way, so that a failure
 * names an account without a name by its rank among those of its bank. `recent`: each account that allows it asks for
 * its recent transactions alone (`recentStart`); the auto sync does, never a sync the user asked for.
 */
export async function syncConnection(
  connection: Connection,
  deps: SyncDeps,
  only?: string,
  recent = false,
  watcher?: SyncWatcher,
): Promise<SyncResult> {
  const today = deps.today();
  if (Date.parse(connection.validUntil) < Date.parse(today)) {
    throw new ExpiredConsentError(
      msg('errors.consentExpired', { bank: connection.aspsp.name, date: calendarDate(connection.validUntil) }),
    );
  }

  const reports: AccountReport[] = [];
  const outcomes: AccountOutcome[] = [];
  const stopped: string[] = [];
  let missing: MissingCredentialsError | undefined;
  const now = deps.now ?? Date.now;

  for (const account of syncable(connection, only)) {
    watcher?.started(account.uid);
    const sentAt = now();
    const from = recent ? recentStart(account, today) : undefined;
    let inVain: InVain | undefined;
    try {
      const { importFrom } = account;
      const recentOnly = from ? await bringRecent(account, deps, from) : undefined;
      if (recentOnly && 'inVain' in recentOnly) inVain = recentOnly.inVain;
      const { transactions, unreadable, limited, whole, mapped, rows, fresh, checked, summary } =
        recentOnly && !('inVain' in recentOnly) ? recentOnly : await bringWhole(account, deps);
      const unread = unreadable.filter((day) => !importFrom || !day || day >= importFrom).length;
      const refused = refusedRows(checked, summary);
      const duplicates = summary.duplicates + rows.length - fresh.length;
      // Nothing came in and nothing was there: the account did not sync, even if Wealthfolio calls it a success.
      if (refused && (summary.success === false || !(summary.imported + duplicates))) throw new RejectedImportError();

      reports.push({
        uid: account.uid,
        fetched: transactions.length + unreadable.length,
        imported: summary.imported,
        duplicates,
        ...(limited && rows.length === mapped.length && { limited }),
      });
      outcomes.push({
        sessionId: connection.sessionId,
        uid: account.uid,
        result: {
          ...resultTimes(sentAt, now()),
          accountId: account.accountId,
          imported: summary.imported,
          ...(refused > 0 && { refused }),
          ...(unread > 0 && { unreadable: unread }),
        },
        lastSyncedOn: today,
        ...(inVain && { gaveWay: today }),
        ...(!refused && !unread && { read: { on: today, whole, importFrom, since: firstDay(transactions) } }),
      });
    } catch (error) {
      if (error instanceof AbsentAccountError) {
        stopped.push(account.uid);
        watcher?.ended(account.uid, undefined);
        continue;
      }
      if (error instanceof MissingCredentialsError) {
        missing = error;
        watcher?.ended(account.uid, undefined);
        break;
      }
      reports.push({ uid: account.uid, failure: accountFailure(connection, account, error) });
      outcomes.push({
        sessionId: connection.sessionId,
        uid: account.uid,
        result: { ...resultTimes(sentAt, now()), accountId: account.accountId, failure: storedFailure(error) },
        ...(inVain && waitsAWeek(inVain, failureCause(error)) && { gaveWay: today }),
      });
    }
    watcher?.ended(account.uid, outcomes.at(-1));
  }

  return { outcomes, reports, stopped, ...(missing && { missing }) };
}

const SENTENCE_END = /[.!?…。！？؟]["'”’»)\]]*$/;

/** A text of the host as a sentence of its own, as most end without a period; a message of ours stays as it is. */
function asSentence(error: Wording): Wording {
  if (typeof error !== 'string') return error;
  const text = error.trim();
  return !text || SENTENCE_END.test(text) ? text : msg('common.asSentence', { text });
}

/**
 * One sentence per cause, naming every account it stopped, bank by bank, in the order they failed: one cause
 * that stops several accounts, such as a bank down or Wealthfolio refusing every call, is told once. All in one
 * message, one sentence after the other, as a toast of Wealthfolio keeps no line break; none without a failure.
 */
export function failureMessages(failures: readonly AccountFailure[]): Message[] {
  const byCause = new Map<string, { error: Wording; banks: Map<string, Wording[]>; count: number }>();
  for (const { bank, account, error } of failures) {
    const cause = JSON.stringify(error);
    let group = byCause.get(cause);
    if (!group) byCause.set(cause, (group = { error, banks: new Map(), count: 0 }));
    const accounts = group.banks.get(bank) ?? [];
    group.banks.set(bank, [...accounts, account]);
    group.count++;
  }
  const [first, ...others] = [...byCause.values()].map(({ error, banks, count }) =>
    msg('errors.syncFailed', {
      count,
      accounts: andList(
        [...banks].map(([bank, accounts]) => msg('errors.bankAccounts', { bank, accounts: andList(accounts) })),
      ),
      problem: asSentence(error),
    }),
  );
  return first ? [sentences(first, ...others)] : [];
}

/** The English line for `logger.warn`: the failure, and the call that failed without its id. */
export function failureLine(run: string, { bank, account, error, call }: AccountFailure): string {
  return `${run} failed for ${bank}, ${formatEnglish(account)}: ${formatEnglish(error)}${call ? ` [${call}]` : ''}`;
}

/** What a sync left out of the accounts it synced, if anything. */
export const leftOutOf = (outcomes: readonly AccountOutcome[]): Message | undefined =>
  leftOutNote(outcomes.flatMap(({ result }) => ('imported' in result ? [result] : [])));

/** The same in English for `logger.warn`: numbers, and nothing of the transactions nor of their account. */
export function leftOutLine(run: string, outcomes: readonly AccountOutcome[]): string | undefined {
  const note = leftOutOf(outcomes);
  return note && `${run}: ${formatEnglish(note)}`;
}

/**
 * What a result adds to what the account's syncs learned of the credentials, ordered by when the requests went out:
 * an earlier request never replaces a later one, whenever it ends. An acceptance keeps the last sync as it left it,
 * so a later one tells a version that keeps no verdict synced since. Nothing for a failure with no verdict. `late`: a
 * later sync was recorded first, and the last sync stays the one it moved.
 */
function learned(account: LinkedAccount, result: AccountResult, late: boolean): CredentialsVerdict | undefined {
  const known = credentialsVerdictOf(account);
  const sent = sentAtOf(result);
  if (credentialsAccepted(result)) {
    // `at` is the last sync as it stands once this result is recorded: a success moves it, a failure does not. After a
    // late one it stays as it was, or it would account for a sync of a version that keeps no verdict.
    const moved = 'imported' in result ? result.at : (account.lastSyncedAt ?? 0);
    const at = late ? (known.accepted?.at ?? moved) : moved;
    return { ...known, accepted: { sentAt: Math.max(sent, known.accepted?.sentAt ?? -Infinity), at } };
  }
  if ('imported' in result || result.failure.cause !== 'credentials') return undefined;
  return { ...known, refusedAt: Math.max(sent, known.refusedAt ?? -Infinity) };
}

/**
 * Records finished syncs on the list as it is when they end: a bank removed meanwhile stays removed, one added
 * stays, and an account linked elsewhere meanwhile gets no result, since its new Wealthfolio account was not
 * synced. A result replaces the previous one unless that one is newer; only a success moves the last sync, never back,
 * unless the one kept is ahead of `now`, as the clock was wrong then. A failure drops the last sync of an account
 * linked before, as nothing would tell it from one into the account linked now.
 */
export function recordSyncs(connections: Connection[], outcomes: AccountOutcome[], now = Date.now()): Connection[] {
  return connections.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => {
      const done = outcomes.find(
        (o) => o.sessionId === c.sessionId && o.uid === a.uid && o.result.accountId === a.accountId,
      );
      if (!done) return a;
      // Another sync may have recorded a newer result meanwhile, such as the auto sync during a manual one.
      const kept = lastResultOf(a);
      const outdated = !!kept && kept.at > done.result.at;
      const lastResult = outdated ? a.lastResult : done.result;
      const succeeded = 'imported' in done.result;
      const last = isSynced(a) ? (a.lastSyncedAt ?? 0) : 0;
      const late = succeeded && last > done.result.at && last <= now;
      const synced = succeeded && !late && { lastSyncedOn: done.lastSyncedOn, lastSyncedAt: done.result.at };
      const credentialsVerdict = learned(a, done.result, late);
      const recorded = { ...a, ...synced, lastResult, ...(credentialsVerdict && { credentialsVerdict }) };
      // The newer sync may have left out transactions this one did not meet, so this one proves nothing.
      const { read, gaveWay } = done;
      const wholeRead =
        'failure' in done.result
          ? wholeReadAfterFailure(a, done.result.failure.cause, gaveWay)
          : wholeReadAfter(a, { read: outdated || late ? undefined : read, gaveWay }, done.result.at);
      if (wholeRead) recorded.wholeRead = wholeRead;
      else delete recorded.wholeRead;
      if (!succeeded && !isSynced(a)) {
        delete recorded.lastSyncedOn;
        delete recorded.lastSyncedAt;
        delete recorded.wholeRead;
      }
      return recorded;
    }),
  }));
}
