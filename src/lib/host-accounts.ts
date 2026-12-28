import type { Account, ActivityImport, AddonContext } from '@wealthfolio/addon-sdk';
import { withoutLink } from './bank';
import { isSynced } from './setup';
import type { Absence, Connection, LinkedAccount } from './state';

/*
 * The Wealthfolio accounts the bank accounts feed. Wealthfolio hides the activities of an archived one as if it had
 * none, so an import into it would be blind: transactions lost, or imported twice. Nothing of it is ever written on the
 * bank list, which paired devices share: an account taken for deleted by mistake would lose its link everywhere.
 */

/** A Wealthfolio account, as `accounts.getAll` gives it. */
export interface HostAccount {
  id: string;
  name: string;
  accountType: string;
  isArchived?: boolean;
}

export interface HostAccounts<A extends HostAccount = HostAccount> {
  /** Every account of Wealthfolio, the archived ones included. */
  accounts: A[];
  /** The linked ones no sync may import into, and why. */
  absent: ReadonlyMap<string, Absence>;
}

export interface HostAccountsApi<A extends HostAccount = HostAccount> {
  getAll(includeArchived: boolean): Promise<A[]>;
  checkImport(rows: ActivityImport[]): Promise<ActivityImport[]>;
}

/** Wealthfolio's own, for `readHostAccounts`. */
export const hostAccountsApi = (api: AddonContext['api']): HostAccountsApi<Account> => ({
  // Wealthfolio takes the argument since 3.14.0 at least; its types do not declare it.
  getAll: (includeArchived) =>
    (api.accounts as { getAll(includeArchived?: boolean): Promise<Account[]> }).getAll(includeArchived),
  checkImport: (rows) => api.activities.checkImport(rows),
});

/** The Wealthfolio accounts that bank accounts feed. */
export const linkedAccountIds = (connections: readonly Connection[]): string[] => [
  ...new Set(connections.flatMap((c) => c.accounts.flatMap((a) => a.accountId || []))),
];

// No account of any type refuses it, nor a currency other than its own. The check writes nothing.
const probeRow = (accountId: string): ActivityImport => ({
  accountId,
  activityType: 'WITHDRAWAL',
  date: '2026-01-01',
  symbol: '',
  amount: 1,
  currency: 'EUR',
  isValid: true,
  isDraft: false,
});

const accepts = (row: ActivityImport) => row.isValid !== false && !Object.keys(row.errors ?? {}).length;

/** Wealthfolio could not open the account: an error of the whole row, and of no field. */
const refusesAccount = (row: ActivityImport) => {
  const fields = Object.keys(row.errors ?? {});
  return fields.length === 1 && fields[0] === 'general';
};

/**
 * What became of accounts the list no longer holds, from the check of an import. One it accepts is there all the same,
 * so archived: that Wealthfolio did not give the archived accounts. One it cannot open is deleted, unless it cannot
 * open `witness` either, an account of the list, as on a database in error. Any other answer proves nothing.
 */
async function lookFor(
  missing: readonly string[],
  witness: string | undefined,
  checkImport: HostAccountsApi['checkImport'],
): Promise<Absence[]> {
  const asked = [...missing, ...(witness === undefined ? [] : [witness])];
  let rows: ActivityImport[];
  try {
    rows = await checkImport(asked.map(probeRow));
  } catch {
    rows = [];
  }
  if (!Array.isArray(rows) || rows.length !== asked.length || rows.some((row, i) => row?.accountId !== asked[i])) {
    return missing.map(() => 'unknown');
  }
  const trusted = witness === undefined || accepts(rows[rows.length - 1]);
  return missing.map((_, i) =>
    accepts(rows[i]) ? 'archived' : trusted && refusesAccount(rows[i]) ? 'deleted' : 'unknown',
  );
}

/**
 * Reads the accounts of Wealthfolio, and what became of the `linked` ones. Only those linked before the read count: one
 * created and linked meanwhile is in no list read before. Throws when Wealthfolio cannot give its accounts.
 */
export async function readHostAccounts<A extends HostAccount>(
  { getAll, checkImport }: HostAccountsApi<A>,
  linked: readonly string[],
): Promise<HostAccounts<A>> {
  const ids = [...linked];
  const accounts = await getAll(true);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const missing = ids.filter((id) => !byId.has(id));
  // The check accepts an archived account too.
  const witness = (accounts.find((a) => !a.isArchived) ?? accounts[0])?.id;
  const found = missing.length ? await lookFor(missing, witness, checkImport) : [];
  return {
    accounts,
    absent: new Map<string, Absence>([
      ...ids.filter((id) => byId.get(id)?.isArchived).map((id) => [id, 'archived'] as const),
      ...missing.map((id, i) => [id, found[i]] as const),
    ]),
  };
}

/** Whether two reads found the same accounts absent, for the same reasons. */
export const sameAbsent = (a: ReadonlyMap<string, Absence>, b: ReadonlyMap<string, Absence>): boolean =>
  a.size === b.size && [...a].every(([id, why]) => b.get(id) === why);

/** Whether a linked account is neither there nor told absent: it was linked since that read, which must be done again. */
export const unseen = ({ accounts, absent }: HostAccounts, linked: readonly string[]): boolean =>
  linked.some((id) => !absent.has(id) && !accounts.some((a) => a.id === id && !a.isArchived));

/** A bank account to link again: its start date stays, and when it last synced, as the setup is over for good. */
function unlinked(account: LinkedAccount): LinkedAccount {
  const { lastSyncedOn, lastSyncedAt } = isSynced(account) ? account : {};
  return {
    ...withoutLink(account),
    ...(lastSyncedOn !== undefined && { lastSyncedOn }),
    ...(lastSyncedAt !== undefined && { lastSyncedAt }),
    absent: 'deleted',
  };
}

/**
 * The bank list as the syncs and the screens read it, never written: a bank account whose Wealthfolio account was
 * deleted is to link, and one whose account is archived, or cannot be found, keeps its link and syncs no more.
 */
export function withAbsent(connections: Connection[], absent: ReadonlyMap<string, Absence>): Connection[] {
  const isAbsent = (a: LinkedAccount) => a.accountId !== undefined && absent.has(a.accountId);
  if (!connections.some((c) => c.accounts.some(isAbsent))) return connections;
  return connections.map((c) =>
    c.accounts.some(isAbsent)
      ? {
          ...c,
          accounts: c.accounts.map((a) => {
            const why = a.accountId && absent.get(a.accountId);
            return !why ? a : why === 'deleted' ? unlinked(a) : { ...a, absent: why };
          }),
        }
      : c,
  );
}

/**
 * Lifts on the stored list the pauses that `change` lifts on that list as it is read: an account whose Wealthfolio
 * account is archived keeps its own, and holds back none of the others.
 */
export function resumed(
  connections: Connection[],
  absent: ReadonlyMap<string, Absence>,
  change: (connections: Connection[]) => Connection[],
): Connection[] {
  const read = change(withAbsent(connections, absent));
  return connections.map((c, i) => ({
    ...c,
    accounts: c.accounts.map((a, n) =>
      a.syncEnabled === false && read[i].accounts[n].syncEnabled === true ? { ...a, syncEnabled: true } : a,
    ),
  }));
}

/** The stored list as a new link of `uid` finds it: nothing left of a link to a deleted Wealthfolio account. */
export const withoutDeadLink = (
  connections: Connection[],
  sessionId: string,
  uid: string,
  absent: ReadonlyMap<string, Absence>,
): Connection[] =>
  connections.map((c) =>
    c.sessionId === sessionId
      ? {
          ...c,
          accounts: c.accounts.map((a) =>
            a.uid === uid && a.accountId && absent.get(a.accountId) === 'deleted' ? withoutLink(a) : a,
          ),
        }
      : c,
  );
