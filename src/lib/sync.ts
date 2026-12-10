import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { legacyRefs } from './entries';
import { mapTransactions, type BankTransaction } from './mapping';
import { TransactionsPeriodError, type TransactionsOptions } from './client';
import { calendarDate } from './formatting';
import { AddonError, msg, wordingOf, type Wording } from './message';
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
  error?: Wording;
}

export interface SyncResult {
  updated: Connection;
  reports: AccountReport[];
}

async function fetchLongestHistory(deps: SyncDeps, uid: string) {
  try {
    return { transactions: await deps.getTransactions(uid, { strategy: 'longest' }), limited: false };
  } catch (error) {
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
  const accounts = [];

  for (const account of connection.accounts) {
    if (!account.accountId || account.syncEnabled === false) {
      accounts.push(account);
      continue;
    }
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
      accounts.push({ ...account, lastSyncedOn: today, lastSyncedAt: (deps.now ?? Date.now)() });
    } catch (error) {
      reports.push({ uid: account.uid, error: wordingOf(error) });
      accounts.push(account);
    }
  }

  return { updated: { ...connection, accounts }, reports };
}
