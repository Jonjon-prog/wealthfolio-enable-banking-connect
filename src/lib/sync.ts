import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { activityTypeFor, CREDIT_CARD } from './activity-type';
import { readAnswer } from './bank-transaction';
import { mapTransactions } from './mapping';
import { legacyRefs, type StoredActivity } from './record-id';
import { inAccountTurn } from './account-turn';
import { accountLabel } from './accounts';
import { apiProblem, problemCause, type FailureCause } from './api-problem';
import { credentialsAccepted, credentialsVerdictOf, lastResultOf, sentAtOf } from './bank';
import { ApiError, TransactionsPeriodError, type TransactionsOptions } from './client';
import { calendarDate } from './formatting';
import { AddonError, formatEnglish, msg, type Message, type Wording } from './message';
import { leftOutNote } from './overview';
import type { Rewrite } from './rewrite';
import { isSynced, lastSyncDay } from './setup';
import {
  accountState,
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
  /** The names of the Wealthfolio accounts by id, for the log: the names the overview shows. */
  accountNames?(): Promise<ReadonlyMap<string, string>>;
}

export interface AccountReport {
  uid: string;
  fetched?: number;
  imported?: number;
  duplicates?: number;
  limited?: boolean;
  /** Entries the bank returned that were booked before the account start date. */
  beforeStart?: number;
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
}

export interface SyncResult {
  outcomes: AccountOutcome[];
  reports: AccountReport[];
}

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

/** The accounts a sync tries: linked and enabled, never one left out of imports, and only the account `only` when it is for that one alone. */
export const syncable = (connection: Connection, only?: string) =>
  connection.accounts.filter(
    (a): a is typeof a & { accountId: string } =>
      accountState(a) === 'linked' && a.syncEnabled !== false && (only === undefined || a.uid === only),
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

/**
 * Syncs the accounts of a bank, or only the account `only`. The whole bank is given either way, so that a failure
 * names an account without a name by its rank among those of its bank.
 */
export async function syncConnection(connection: Connection, deps: SyncDeps, only?: string): Promise<SyncResult> {
  const today = deps.today();
  if (Date.parse(connection.validUntil) < Date.parse(today)) {
    throw new ExpiredConsentError(
      msg('errors.consentExpired', { bank: connection.aspsp.name, date: calendarDate(connection.validUntil) }),
    );
  }

  const reports: AccountReport[] = [];
  const outcomes: AccountOutcome[] = [];
  const now = deps.now ?? Date.now;

  for (const account of syncable(connection, only)) {
    const sentAt = now();
    try {
      const { transactions, unreadable, limited } = await fetchHistory(deps.getTransactions, account.uid, {
        strategy: 'longest',
      });
      const { importFrom } = account;
      const accountType = deps.accountTypes?.get(account.accountId);
      const { mapped, rows, fresh, checked, summary } = await inAccountTurn(account.accountId, async () => {
        const activities = await deps.getActivities(account.accountId);
        const mapped = mapTransactions(
          account.accountId,
          transactions,
          deps.rewrites,
          accountType,
          activities,
          lastSyncDay(account),
        );
        // Filter after mapping: transactions alike are numbered together, whatever the start date.
        const rows = importFrom ? mapped.filter((r) => String(r.date) >= importFrom) : mapped;
        const known = legacyRefs(activities);
        const fresh = known.size ? rows.filter((r) => !known.has(r.sourceRecordId!)) : rows;
        const checked = await checkRows(fresh, deps.checkImport);
        const { summary } = await deps.importActivities(checked);
        return { mapped, rows, fresh, checked, summary };
      });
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
        ...(limited && { limited }),
        ...(rows.length < mapped.length && { beforeStart: mapped.length - rows.length }),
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
      });
    } catch (error) {
      reports.push({ uid: account.uid, failure: accountFailure(connection, account, error) });
      outcomes.push({
        sessionId: connection.sessionId,
        uid: account.uid,
        result: { ...resultTimes(sentAt, now()), accountId: account.accountId, failure: storedFailure(error) },
      });
    }
  }

  return { outcomes, reports };
}

/**
 * One sentence per cause, naming every account it stopped, bank by bank, in the order they failed: one cause
 * that stops several accounts, such as a bank down or Wealthfolio refusing every call, is told once.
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
  return [...byCause.values()].map(({ error, banks, count }) =>
    msg('errors.syncFailed', {
      count,
      accounts: [...banks].map(([bank, accounts]) => msg('errors.bankAccounts', { bank, accounts })),
      problem: error,
    }),
  );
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
 * so a later one tells a version that keeps no verdict synced since. Nothing for a failure with no verdict.
 */
function learned(account: LinkedAccount, result: AccountResult): CredentialsVerdict | undefined {
  const known = credentialsVerdictOf(account);
  const sent = sentAtOf(result);
  if (credentialsAccepted(result)) {
    // `at` is the last sync as it stands once this result is recorded: a success moves it, a failure does not.
    const at = 'imported' in result ? result.at : (account.lastSyncedAt ?? 0);
    return { ...known, accepted: { sentAt: Math.max(sent, known.accepted?.sentAt ?? -Infinity), at } };
  }
  if ('imported' in result || result.failure.cause !== 'credentials') return undefined;
  return { ...known, refusedAt: Math.max(sent, known.refusedAt ?? -Infinity) };
}

/**
 * Records finished syncs on the list as it is when they end: a bank removed meanwhile stays removed, one added
 * stays, and an account linked elsewhere meanwhile gets no result, since its new Wealthfolio account was not
 * synced. A result replaces the previous one unless that one is newer; only a success moves the last sync. A failure
 * drops the last sync of an account linked before, as nothing would tell it from one into the account linked now.
 */
export function recordSyncs(connections: Connection[], outcomes: AccountOutcome[]): Connection[] {
  return connections.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => {
      const done = outcomes.find(
        (o) => o.sessionId === c.sessionId && o.uid === a.uid && o.result.accountId === a.accountId,
      );
      if (!done) return a;
      // Another sync may have recorded a newer result meanwhile, such as the auto sync during a manual one.
      const kept = lastResultOf(a);
      const lastResult = kept && kept.at > done.result.at ? a.lastResult : done.result;
      const synced = 'imported' in done.result && { lastSyncedOn: done.lastSyncedOn, lastSyncedAt: done.result.at };
      const credentialsVerdict = learned(a, done.result);
      const recorded = { ...a, ...synced, lastResult, ...(credentialsVerdict && { credentialsVerdict }) };
      if (!synced && !isSynced(a)) {
        delete recorded.lastSyncedOn;
        delete recorded.lastSyncedAt;
      }
      return recorded;
    }),
  }));
}
