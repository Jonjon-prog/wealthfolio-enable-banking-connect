import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { inAccountTurn } from './account-turn';
import { bookedOn, type BankTransaction } from './bank-transaction';
import { mapEntry } from './mapping';
import { identify, importedRef } from './record-id';
import type { Rewrite } from './rewrite';
import { lastSyncDay } from './setup';
import { accountState, type Absence, type LinkedAccount } from './state';
import { checkRows, refusedRows, type SyncDeps } from './sync';

/*
 * One transaction of the list of Transactions imported on its own: what Wealthfolio would make of it, then its import,
 * under the id a sync would give it.
 */

/** What Wealthfolio's check, which writes nothing, says of a transaction before its import. */
export type EntryCheck =
  | { state: 'ready'; activityType: string }
  /** It holds the same activity: this transaction, imported since the list was read, or one from another import. */
  | { state: 'held' }
  /** `errors`: its own words. */
  | { state: 'refused'; errors: string[] };

export type ImportOutcome =
  /** `id`: the one it went in under. */
  | { state: 'imported'; id: string }
  | Exclude<EntryCheck, { state: 'ready' }>
  /** It may be one already imported: see `identify`. */
  | { state: 'doubt' }
  /** Its bank account no longer feeds that Wealthfolio account from that day, or that account was deleted. */
  | { state: 'changed' }
  /** That Wealthfolio account is archived, or cannot be found. */
  | { state: 'absent'; absent: Exclude<Absence, 'deleted'> };

/** Throws when Wealthfolio could not judge the row, as on a locked database: it tells it as an error of no field. */
function verdict(row: ActivityImport): EntryCheck {
  if (row.duplicateOfId) return { state: 'held' };
  const { general = [], ...fields } = row.errors ?? {};
  if (general.length && !Object.keys(fields).length) throw new Error(general.join(' '));
  const errors = [...Object.values(fields).flat(), ...general];
  return errors.length || row.isValid === false
    ? { state: 'refused', errors }
    : { state: 'ready', activityType: row.activityType };
}

/** Asks Wealthfolio about a line of the list, without a call to the bank. */
export async function checkAlone(
  { accountType, ...line }: { raw: BankTransaction; ref: string; accountType?: string },
  accountId: string,
  rewrites: Rewrite[],
  checkImport: SyncDeps['checkImport'],
): Promise<EntryCheck> {
  const [row] = await checkRows(mapEntry(accountId, line, rewrites, accountType), checkImport);
  return verdict(row);
}

export interface AloneDeps extends Pick<SyncDeps, 'getActivities' | 'checkImport' | 'importActivities'> {
  /** The bank account of the transaction as it is now; undefined once it left the list. */
  account(): LinkedAccount | undefined;
  /** The Wealthfolio account as it is now. Throws when Wealthfolio cannot give its accounts. */
  hostAccount(accountId: string): Promise<{ type?: string; absent?: Absence }>;
  rewrites: Rewrite[];
}

/**
 * Imports one transaction. `given`: the whole list it comes from, as its id depends on the others under its reference.
 * `accountId`: the Wealthfolio account its line was shown with, the only one it goes into. What Wealthfolio holds is
 * read again first, and no other import runs meanwhile: the line may have been read long ago.
 */
export async function importAlone(
  { raw, given, accountId }: { raw: BankTransaction; given: readonly BankTransaction[]; accountId?: string },
  deps: AloneDeps,
): Promise<ImportOutcome> {
  /** The bank account, while it still imports a transaction of that day into that Wealthfolio account. */
  const feeding = () => {
    const account = deps.account();
    if (!account || accountState(account) !== 'linked' || account.accountId !== accountId) return undefined;
    return account.importFrom && bookedOn(raw) < account.importFrom ? undefined : account;
  };

  if (!accountId || !feeding()) return { state: 'changed' };
  return inAccountTurn(accountId, async () => {
    const activities = await deps.getActivities(accountId);
    // After them: Wealthfolio gives none of an archived account, which may just have been.
    const { type, absent } = await deps.hostAccount(accountId);
    const account = feeding();
    if (!account || absent === 'deleted') return { state: 'changed' };
    if (absent) return { state: 'absent', absent };
    const line = identify(given, activities, lastSyncDay(account)).find((one) => one.raw === raw);
    if (!line) return { state: 'changed' };
    if (line.activity) return { state: 'held' };
    if (line.doubt) return { state: 'doubt' };

    const rows = await checkRows(mapEntry(accountId, { raw, ref: line.id }, deps.rewrites, type), deps.checkImport);
    const checked = verdict(rows[0]);
    if (checked.state !== 'ready') return checked;
    if (!feeding()) return { state: 'changed' };

    const done = { state: 'imported', id: line.id } as const;
    const answer = await deps.importActivities(rows).catch(async (error: unknown) => {
      // It may have been written all the same: its id was free just before.
      const now = await deps.getActivities(accountId).catch(() => []);
      if (now.some((a) => importedRef(a.sourceRecordId) === line.id)) return undefined;
      throw error;
    });
    if (!answer) return done;
    const { summary, activities: [told] = [] } = answer;
    if (refusedRows(rows, summary)) {
      const why = told && verdict(told);
      return why?.state === 'refused' ? why : { state: 'refused', errors: [] };
    }
    return summary.imported ? done : { state: 'held' };
  });
}
