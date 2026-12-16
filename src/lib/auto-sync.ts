import { autoSyncPause } from './bank';
import { appendLog } from './log';
import { distinctWordings, formatEnglish, msg, wordingOf, type Wording } from './message';
import { isSyncDue, loadSettings } from './settings';
import { loadConnections, updateConnections } from './state';
import {
  failureLine,
  failureMessages,
  recordSyncs,
  refusedBank,
  syncConnection,
  type AccountFailure,
  type AccountOutcome,
  type SyncDeps,
} from './sync';

const LAST_RUN_KEY = 'eb-last-auto-sync';

export interface AutoSyncDeps {
  storage: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
  createSyncDeps(): Promise<SyncDeps>;
  now(): number;
  log(message: string): void;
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

/** Returns true when a sync pass ran. */
export async function autoSyncIfDue({ storage, createSyncDeps, now, log }: AutoSyncDeps): Promise<boolean> {
  if (running) return false;
  running = true;
  let ran = false;
  try {
    const settings = await loadSettings(storage);
    const lastRaw = await storage.get(LAST_RUN_KEY);
    if (!settings.autoSync || !isSyncDue(lastRaw ? Number(lastRaw) : undefined, now(), settings.intervalHours))
      return false;
    // Paused: nothing to run, and no run recorded, so a bank that can sync again is not kept waiting by an empty pass.
    if (autoSyncPause(await loadConnections(storage), now())) return false;

    const syncDeps = await createSyncDeps();
    // Read again once ready, which may wait on a credentials change: a link saved meanwhile is the one to sync.
    const connections = await loadConnections(storage);
    if (autoSyncPause(connections, now())) return false;

    ran = true;
    const outcomes: AccountOutcome[] = [];
    const totals = { imported: 0, duplicates: 0, errors: [] as Wording[] };
    const failures: AccountFailure[] = [];

    for (const connection of connections) {
      try {
        const result = await syncConnection(connection, syncDeps);
        result.reports.forEach((r) => {
          totals.imported += r.imported ?? 0;
          totals.duplicates += r.duplicates ?? 0;
          if (r.failure) {
            failures.push(r.failure);
            log(failureLine('Auto sync', r.failure));
          }
        });
        outcomes.push(...result.outcomes);
      } catch (error) {
        outcomes.push(...refusedBank(connection, error, now()));
        const reason = wordingOf(error);
        totals.errors.push(reason);
        log(`Auto sync skipped ${connection.aspsp.name}: ${formatEnglish(reason)}`);
      }
    }

    totals.errors.push(...failureMessages(failures));

    // Not on the list read above: a change made while the banks answered stays.
    await updateConnections(storage, (list) => recordSyncs(list, outcomes));
    await storage.set(LAST_RUN_KEY, String(now()));
    await appendLog(storage, {
      at: now(),
      kind: 'auto',
      ok: totals.errors.length === 0,
      title: msg('log.autoSync'),
      detail: totals.errors.length
        ? msg('log.autoFailed', { errors: distinctWordings(totals.errors), imported: totals.imported })
        : msg('log.counts', { imported: totals.imported, duplicates: totals.duplicates }),
    });
    return true;
  } finally {
    running = false;
    if (ran) tellWatchers();
  }
}
