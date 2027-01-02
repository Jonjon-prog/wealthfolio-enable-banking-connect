import type { AutoSyncClaim } from './auto-sync-claim';
import { autoSyncPause } from './bank';
import { appendLog } from './log';
import { formatEnglish, wordingOf } from './message';
import { summarizeRun } from './run-summary';
import { isSyncDue, loadSettings } from './settings';
import { loadConnections, updateConnections } from './state';
import { withAbsent } from './host-accounts';
import {
  AccountsUnreadError,
  failureLine,
  leftOutLine,
  recordSyncs,
  refusedBank,
  syncConnection,
  type AccountOutcome,
  type SyncDeps,
} from './sync';
import { MissingCredentialsError } from './token';

const LAST_RUN_KEY = 'eb-last-auto-sync';

export interface AutoSyncDeps {
  storage: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
  createSyncDeps(): Promise<SyncDeps>;
  now(): number;
  log(message: string): void;
  /** Whether api.enablebanking.com is known to be unapproved; false or absent when approved or unknown. Never throws. */
  apiHostBlocked?(): Promise<boolean>;
  /** Keeps the other tabs of Wealthfolio web from running the same pass. */
  claim?: AutoSyncClaim;
}

let running = false;

const watchers = new Set<() => void>();

/**
 * Tells `watcher` each time a pass ends, whether it wrote its log entry or not, so a screen can read again when it
 * ran and what it imported. Returns the function that stops watching.
 */
export function watchAutoSync(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

function tellWatchers() {
  for (const watcher of watchers) {
    try {
      watcher();
    } catch {
      // A watcher's failure stops neither the auto sync nor the other watchers.
    }
  }
}

let lastRunQueue: Promise<unknown> = Promise.resolve();

/** One write of the last run at a time: an import counted while a pass ends would put back its earlier time. */
function lastRunTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = lastRunQueue.then(work);
  lastRunQueue = turn.catch(() => {});
  return turn;
}

/**
 * Counts a sync that ended at `at` as the last pass, unless a later one ran, and returns when the last pass ran: the
 * auto sync turned on just after an import then waits for its interval, rather than ask every bank again at once.
 */
export function countAsAutoRun(storage: AutoSyncDeps['storage'], at: number): Promise<number> {
  return lastRunTurn(async () => {
    const last = Number((await storage.get(LAST_RUN_KEY)) ?? 0);
    if (last >= at) return last;
    await storage.set(LAST_RUN_KEY, String(at));
    return at;
  });
}

/** The names of the Wealthfolio accounts; without them, the log names an account as the bank does. */
async function accountNames(deps: SyncDeps): Promise<ReadonlyMap<string, string>> {
  try {
    return (await deps.accountNames?.()) ?? new Map();
  } catch {
    return new Map();
  }
}

/** Returns true when a sync pass ran. */
export async function autoSyncIfDue({
  storage,
  createSyncDeps,
  now,
  log,
  apiHostBlocked,
  claim,
}: AutoSyncDeps): Promise<boolean> {
  if (running) return false;
  running = true;
  let ran = false;
  const isDue = async () => {
    const settings = await loadSettings(storage);
    const lastRaw = await storage.get(LAST_RUN_KEY);
    return settings.autoSync && isSyncDue(lastRaw ? Number(lastRaw) : undefined, now(), settings.intervalHours);
  };
  try {
    if (!(await isDue())) return false;
    // Paused: nothing to run, and no run recorded, so a bank that can sync again is not kept waiting by an empty pass.
    if (autoSyncPause(await loadConnections(storage), now())) return false;
    // Every call would be refused, a state the overview tells: wait as for a pause. Wealthfolio reloads the addon once
    // the host is approved, and the pass then runs at once, since no run was recorded meanwhile.
    if (await apiHostBlocked?.()) return false;

    let syncDeps: SyncDeps;
    try {
      syncDeps = await createSyncDeps();
    } catch (error) {
      // Missing credentials are a state the overview tells: the auto sync waits as for a pause, without a run. So it
      // does while Wealthfolio cannot give its accounts, and the next check tries again.
      if (error instanceof MissingCredentialsError || error instanceof AccountsUnreadError) return false;
      throw error;
    }
    // Last, so that a wait claims nothing. Another tab may have ended its pass since this one read when the last ran.
    if (claim && !((await claim.take()) && (await isDue()))) return false;
    // Read again once ready, which may wait on a credentials change: a link saved meanwhile is the one to sync.
    const connections = withAbsent(await loadConnections(storage), syncDeps.absent ?? new Map());
    if (autoSyncPause(connections, now())) return false;

    // Before each account: one may take long, and the next ones would then run past the claim.
    const claimedDeps: SyncDeps = {
      ...syncDeps,
      getTransactions: async (uid, options) => {
        await claim?.renew();
        return syncDeps.getTransactions(uid, options);
      },
    };
    const outcomes: AccountOutcome[] = [];
    const totals = { imported: 0, duplicates: 0, limited: false };
    let missing = false;

    for (const connection of connections) {
      const sentAt = now();
      try {
        const result = await syncConnection(connection, claimedDeps, undefined, true);
        result.reports.forEach((r) => {
          totals.imported += r.imported ?? 0;
          totals.duplicates += r.duplicates ?? 0;
          totals.limited ||= r.limited === true;
          if (r.failure) log(failureLine('Auto sync', r.failure));
        });
        outcomes.push(...result.outcomes);
        if (result.missing) {
          missing = true;
          break;
        }
      } catch (error) {
        outcomes.push(...refusedBank(connection, error, now(), undefined, sentAt));
        log(`Auto sync skipped ${connection.aspsp.name}: ${formatEnglish(wordingOf(error))}`);
      }
    }

    // Gone during the pass: it waits as when they are missing from the start, but for what it did before.
    if (missing && !outcomes.length) return false;
    ran = true;

    const leftOut = leftOutLine('Auto sync', outcomes);
    if (leftOut) log(leftOut);

    // Not on the list read above: a change made while the banks answered stays.
    await updateConnections(storage, (list) => recordSyncs(list, outcomes));
    // No run while banks are left to sync: the next one is due as soon as the credentials are back.
    if (!missing) await lastRunTurn(() => storage.set(LAST_RUN_KEY, String(now())));
    // Every account went meanwhile: a state, which the log does not tell.
    if (!outcomes.length) return true;
    const names = await accountNames(syncDeps);
    await appendLog(storage, {
      at: now(),
      kind: 'auto',
      ...summarizeRun({ kind: 'auto', totals, connections, outcomes, names }),
    });
    return true;
  } finally {
    await claim?.release();
    running = false;
    if (ran) tellWatchers();
  }
}
