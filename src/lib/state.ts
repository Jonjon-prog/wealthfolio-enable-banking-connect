import type { FailureCause } from './api-problem';

const CONNECTIONS_KEY = 'eb-connections';

/** Why a sync failed, as a code; the status and the API's text only when Enable Banking answered. */
export interface StoredFailure {
  cause: FailureCause;
  status?: number;
  apiMessage?: string;
}

/** The transactions a sync left out of an account that synced, beside those it imported or Wealthfolio already had. */
export interface LeftOut {
  /** How many Wealthfolio refused one by one. */
  refused?: number;
  /** How many the bank sent that the addon cannot read. */
  unreadable?: number;
}

/**
 * What the last sync did for an account: entries imported, or why it failed. It holds for the Wealthfolio
 * account linked then (`accountId`) and is read through `lastResultOf`, which ignores it once the link changed.
 */
export type AccountResult = {
  at: number;
  /**
   * When its request went out to Enable Banking, if before `at`: what it says of the credentials holds from then.
   * A sync started before other credentials were saved does not speak of them, and an import that ended late
   * does not outdate a refusal that came in between.
   */
  sentAt?: number;
  accountId: string;
} & (({ imported: number } & LeftOut) | { failure: StoredFailure });

export interface CredentialsVerdict {
  /** The last request Enable Banking accepted (`sentAt`), and `lastSyncedAt` once its result was recorded (`at`). */
  accepted?: { sentAt: number; at: number };
  /** The last request refused for the credentials. */
  refusedAt?: number;
}

/**
 * The last sync that read the whole history of an account, which lets the auto sync ask for the recent transactions
 * alone. Kept only while nothing is left to read again: see `recentStart` (`recent-period.ts`).
 */
export interface WholeRead {
  /** The day it started. */
  on: string;
  /**
   * `lastSyncedAt` as the last sync of a version that keeps this left it. Nothing is proven when they differ: another
   * version synced since, or, at 0, only `vain` is kept.
   */
  at: number;
  /** The latest start date a sync used from then on; absent when each one took everything. */
  from?: string;
  /** The day of the oldest transaction the bank gave; absent when it gave none. */
  since?: string;
  /** The day a request for the recent transactions alone was last in vain, and gave way to one for the whole history. */
  vain?: string;
}

export interface LinkedAccount {
  uid: string;
  name: string;
  currency: string;
  iban?: string;
  /**
   * What the bank says of the account beside `name`, for the user to tell it apart, never for a renewal to match it:
   * its description, its product and its type, as `sessionAccounts` keeps them. Absent when the bank gave none, and on
   * an account linked before they were kept, until its bank is renewed.
   */
  details?: string;
  product?: string;
  kind?: string;
  /** The last four characters of its number of another scheme, without an IBAN. The rest is never kept. */
  otherId?: string;
  /**
   * What Enable Banking identifies the account by across consents (`identification_hash`), kept as sent. As sensitive as
   * an account id: never shown nor logged. Absent on an account linked before it was kept, until it is asked for.
   */
  identificationHash?: string;
  accountId?: string;
  lastSyncedOn?: string;
  lastSyncedAt?: number;
  syncEnabled?: boolean;
  /** First booking date to import (YYYY-MM-DD); older entries stay with whatever was imported before. */
  importFrom?: string;
  lastResult?: AccountResult;
  /**
   * What this account's syncs last learned of the credentials, ordered by when their requests went out, not by when
   * they ended, so a slow import never hides a later refusal, nor a later failure of another cause an earlier
   * acceptance. Read through `credentialsVerdictOf`.
   */
  credentialsVerdict?: CredentialsVerdict;
  wholeRead?: WholeRead;
  /**
   * Left out of imports by the user ("Don't import"): the addon reads nothing of it. Set only without a link, so an
   * older version sees an account to link and imports nothing; read through `accountState`.
   */
  ignored?: boolean;
  /** Why its Wealthfolio account takes no import: set by `withAbsent` on the list as it is read, never stored. */
  absent?: Absence;
}

/**
 * What became of a linked Wealthfolio account no sync may import into: archived, as the user may restore it; deleted;
 * or not found, with nothing to tell which.
 */
export type Absence = 'archived' | 'deleted' | 'unknown';

/**
 * Where a bank account stands: linked to a Wealthfolio account; left out of imports by the user; or to link, which
 * the user never chooses: an account new or ambiguous at a renewal, left on the found accounts, or left unlinked by
 * an older version. A link wins over the flag, as only an older version can link an account left out, and a value
 * it does not know leaves the account to link, so the user is asked.
 */
export type AccountState = 'linked' | 'ignored' | 'toLink';

export const accountState = (account: LinkedAccount): AccountState =>
  account.accountId ? 'linked' : account.ignored === true ? 'ignored' : 'toLink';

/** Whether an import may go into the account: linked, and its Wealthfolio account there. The user may have paused it. */
export const takesImports = (account: LinkedAccount): boolean => accountState(account) === 'linked' && !account.absent;

/** Whether the syncs import into the account: one that takes imports, not paused. */
export const isSyncing = (account: LinkedAccount): boolean => takesImports(account) && account.syncEnabled !== false;

export interface Connection {
  sessionId: string;
  aspsp: { name: string; country: string };
  validUntil: string;
  /**
   * When the consent started (ISO 8601): when its session opened here, else, for a bank connected before this
   * was kept, when Enable Banking says the user authorized it. Absent until known.
   */
  consentStart?: string;
  color?: string;
  accounts: LinkedAccount[];
}

interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export async function loadConnections(store: KeyValueStore): Promise<Connection[]> {
  const raw = await store.get(CONNECTIONS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Connection[];
  } catch {
    return [];
  }
}

/**
 * The sessions of the stored list, to close none that is in use. Fails on a list that cannot be read, which
 * `loadConnections` gives as empty: no session may pass for one the addon forgot.
 */
export async function listedSessions(store: Pick<KeyValueStore, 'get'>): Promise<Set<string>> {
  const raw = await store.get(CONNECTIONS_KEY);
  if (!raw) return new Set();
  return new Set((JSON.parse(raw) as Connection[]).map((c) => c.sessionId));
}

function saveConnections(store: KeyValueStore, connections: Connection[]) {
  return store.set(CONNECTIONS_KEY, JSON.stringify(connections));
}

// The hook and the auto sync run in the same addon module, so one chain keeps their changes from overwriting
// each other. Another tab runs its own module: nothing here orders its writes.
let changesTail: Promise<unknown> = Promise.resolve();
// A write takes the next tick when it ends, a read when it starts. A read tells its list only if nothing was told
// since it started, so neither a change written meanwhile nor a later read goes back to an older list.
let clock = 0;
let toldAt = 0;
/**
 * Told the list, and what storage held before: the list it was changed from when the change was made here, so
 * a session missing from `list` but in `stored` is one this change removed; the list itself when it was read.
 */
type Watcher = (list: Connection[], stored: Connection[]) => void;
const watchers = new Set<Watcher>();

function tell(list: Connection[], stored: Connection[], at: number) {
  toldAt = at;
  for (const watcher of watchers) {
    try {
      watcher(list, stored);
    } catch {
      // A watcher's failure is its own: the list is written all the same.
    }
  }
}

/** Calls `watcher` with every list written here, and every list read for display that nothing newer overtook. */
export function watchConnections(watcher: Watcher): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/**
 * Applies `change` to the list storage holds, never to a copy kept elsewhere, once the changes asked before
 * have ended, then tells the watchers. `change` stays pure: a call to the host belongs before, out of the lock. One
 * that gives the list back as it is writes nothing, as a write could only undo what another tab just wrote; it tells
 * the list it read, unless a newer one was told meanwhile.
 */
export function updateConnections(store: KeyValueStore, change: (connections: Connection[]) => Connection[]) {
  const run = changesTail.then(async () => {
    const startedAt = ++clock;
    const previous = await loadConnections(store);
    const list = change(previous);
    if (list === previous) {
      if (toldAt <= startedAt) tell(list, previous, startedAt);
      return { previous, list };
    }
    await saveConnections(store, list);
    tell(list, previous, ++clock);
    return { previous, list };
  });
  changesTail = run.catch(() => undefined);
  return run;
}

/**
 * Reads the list for display and tells the watchers, unless a change written here or a read started later was
 * told meanwhile: the watchers already have that newer list. Returns the list it told, if any.
 */
export async function refreshConnections(store: KeyValueStore): Promise<Connection[] | undefined> {
  const startedAt = ++clock;
  const list = await loadConnections(store);
  if (toldAt > startedAt) return undefined;
  tell(list, list, startedAt);
  return list;
}

export function linkAccount(connection: Connection, uid: string, accountId: string): Connection {
  return {
    ...connection,
    accounts: connection.accounts.map((a) => (a.uid === uid ? { ...a, accountId } : a)),
  };
}
