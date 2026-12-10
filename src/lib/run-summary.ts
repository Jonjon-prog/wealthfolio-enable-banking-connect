import type { LogEntry, NewLogEntry } from './log';
import { msg, type Message, type Wording } from './message';

export interface RunTotals {
  imported: number;
  duplicates: number;
  limited: boolean;
  errors: Wording[];
}

export function summarizeRun(
  kind: LogEntry['kind'],
  totals: RunTotals,
): Pick<NewLogEntry, 'ok'> & { title: Message; detail: Message } {
  const ok = totals.errors.length === 0;
  if (!ok) return { ok, title: msg('log.manualSyncFailed'), detail: msg('sync.errors', { errors: totals.errors }) };

  const counts = { imported: totals.imported, duplicates: totals.duplicates };
  const detail = totals.limited ? msg('log.countsLimited', counts) : msg('log.counts', counts);
  return { ok, title: msg('log.manualSync'), detail };
}
