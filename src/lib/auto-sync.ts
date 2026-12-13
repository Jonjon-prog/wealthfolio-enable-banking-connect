import { appendLog } from './log';
import { distinctWordings, formatEnglish, msg, wordingOf, type Wording } from './message';
import { isSyncDue, loadSettings } from './settings';
import { loadConnections, updateConnections } from './state';
import { recordSyncs, syncConnection, type SyncDeps, type SyncedAccount } from './sync';

const LAST_RUN_KEY = 'eb-last-auto-sync';

export interface AutoSyncDeps {
  storage: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
  createSyncDeps(): Promise<SyncDeps>;
  now(): number;
  log(message: string): void;
}

let running = false;

/** Returns true when a sync pass ran. */
export async function autoSyncIfDue({ storage, createSyncDeps, now, log }: AutoSyncDeps): Promise<boolean> {
  if (running) return false;
  running = true;
  try {
    const settings = await loadSettings(storage);
    const lastRaw = await storage.get(LAST_RUN_KEY);
    if (!settings.autoSync || !isSyncDue(lastRaw ? Number(lastRaw) : undefined, now(), settings.intervalHours))
      return false;

    const syncDeps = await createSyncDeps();
    const connections = await loadConnections(storage);
    const synced: SyncedAccount[] = [];
    const totals = { imported: 0, duplicates: 0, errors: [] as Wording[] };
    // One cause that stops several banks, such as Wealthfolio refusing every call, is told once with their names.
    const byCause = new Map<string, { error: Wording; banks: string[] }>();

    for (const connection of connections) {
      try {
        const result = await syncConnection(connection, syncDeps);
        result.reports.forEach((r) => {
          totals.imported += r.imported ?? 0;
          totals.duplicates += r.duplicates ?? 0;
          if (r.error) {
            const cause = JSON.stringify(r.error);
            let group = byCause.get(cause);
            if (!group) byCause.set(cause, (group = { error: r.error, banks: [] }));
            if (!group.banks.includes(connection.aspsp.name)) group.banks.push(connection.aspsp.name);
            log(`Auto sync failed for ${connection.aspsp.name}: ${formatEnglish(r.error)}`);
          }
        });
        synced.push(...result.synced);
      } catch (error) {
        const reason = wordingOf(error);
        totals.errors.push(reason);
        log(`Auto sync skipped ${connection.aspsp.name}: ${formatEnglish(reason)}`);
      }
    }

    for (const { error, banks } of byCause.values()) totals.errors.push(msg('errors.forBank', { bank: banks, error }));

    // Not on the list read above: a change made while the banks answered stays.
    await updateConnections(storage, (list) => recordSyncs(list, synced));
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
  }
}
