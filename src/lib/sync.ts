import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { legacyRefs } from './entries';
import { mapTransactions, type BankTransaction } from './mapping';
import { apiProblem } from './api-problem';
import { ApiError, TransactionsPeriodError, type TransactionsOptions } from './client';
import { calendarDate } from './formatting';
import { AddonError, formatEnglish, msg, type Message, type Wording } from './message';
import type { Rewrite } from './rewrite';
import type { Connection } from './state';

export interface SyncDeps {
  getTransactions(uid: string, options: TransactionsOptions): Promise<BankTransaction[]>;
  getActivities(accountId: string): Promise<Array<{ sourceRecordId?: string }>>;
  checkImport(rows: ActivityImport[]): Promise<ActivityImport[]>;
  importActivities(
    rows: ActivityImport[],
  ): Promise<{ summary: { imported: number; duplicates: number; skipped: number } }>;
  today(): string;
  now?(): number;
  rewrites?: Rewrite[];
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

/** An account whose sync failed: its bank and its name, and why. */
export interface AccountFailure {
  bank: string;
  account: string;
  error: Wording;
  /** For `logger.warn` only: the method, the route and the status of a refused call, in English, without id. */
  call?: string;
}

/** An account a sync went through, to record on the list once the sync ends. */
export interface SyncedAccount {
  sessionId: string;
  uid: string;
  /** The Wealthfolio account it imported into. */
  accountId: string;
  lastSyncedOn: string;
  lastSyncedAt: number;
}

export interface SyncResult {
  synced: SyncedAccount[];
  reports: AccountReport[];
}

async function fetchLongestHistory(deps: SyncDeps, uid: string) {
  try {
    return { transactions: await deps.getTransactions(uid, { strategy: 'longest' }), limited: false };
  } catch (error) {
    // Only a refused period: a shorter one cannot bring back a bank or a consent that failed.
    if (!(error instanceof TransactionsPeriodError)) throw error;
    return { transactions: await deps.getTransactions(uid, {}), limited: true };
  }
}

export async function syncConnection(connection: Connection, deps: SyncDeps): Promise<SyncResult> {
  const today = deps.today();
  if (Date.parse(connection.validUntil) < Date.parse(today)) {
    throw new AddonError(
      msg('errors.consentExpired', { bank: connection.aspsp.name, date: calendarDate(connection.validUntil) }),
    );
  }

  const reports: AccountReport[] = [];
  const synced: SyncedAccount[] = [];

  for (const account of connection.accounts) {
    if (!account.accountId || account.syncEnabled === false) continue;
    try {
      const { transactions, limited } = await fetchLongestHistory(deps, account.uid);
      const mapped = mapTransactions(account.accountId, transactions, deps.rewrites);
      // Filter after mapping, so ids that count repeated entries stay the same whatever the start date.
      const rows = account.importFrom ? mapped.filter((r) => String(r.date) >= account.importFrom!) : mapped;
      const known = legacyRefs(await deps.getActivities(account.accountId));
      const fresh = known.size ? rows.filter((r) => !known.has(r.sourceRecordId!)) : rows;
      const checked = await deps.checkImport(fresh);
      const { summary } = await deps.importActivities(checked);

      reports.push({
        uid: account.uid,
        fetched: transactions.length,
        imported: summary.imported,
        duplicates: summary.duplicates + rows.length - fresh.length,
        ...(limited && { limited }),
        ...(rows.length < mapped.length && { beforeStart: mapped.length - rows.length }),
      });
      synced.push({
        sessionId: connection.sessionId,
        uid: account.uid,
        accountId: account.accountId,
        lastSyncedOn: today,
        lastSyncedAt: (deps.now ?? Date.now)(),
      });
    } catch (error) {
      const failure: AccountFailure = {
        bank: connection.aspsp.name,
        account: account.name,
        error: apiProblem(error, 'account'),
      };
      if (error instanceof ApiError) failure.call = `${error.method} ${error.route} (${error.status})`;
      reports.push({ uid: account.uid, failure });
    }
  }

  return { synced, reports };
}

/**
 * One sentence per cause, naming every account it stopped, bank by bank, in the order they failed: one cause
 * that stops several accounts, such as a bank down or Wealthfolio refusing every call, is told once.
 */
export function failureMessages(failures: readonly AccountFailure[]): Message[] {
  const byCause = new Map<string, { error: Wording; banks: Map<string, string[]>; count: number }>();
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
  return `${run} failed for ${bank}, ${account}: ${formatEnglish(error)}${call ? ` [${call}]` : ''}`;
}

/**
 * Records finished syncs on the list as it is when they end: a bank removed meanwhile stays removed, one added
 * stays, and an account linked elsewhere meanwhile does not show as synced, since its new Wealthfolio account
 * was not.
 */
export function recordSyncs(connections: Connection[], synced: SyncedAccount[]): Connection[] {
  return connections.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => {
      const done = synced.find((s) => s.sessionId === c.sessionId && s.uid === a.uid && s.accountId === a.accountId);
      return done ? { ...a, lastSyncedOn: done.lastSyncedOn, lastSyncedAt: done.lastSyncedAt } : a;
    }),
  }));
}
