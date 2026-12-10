import { record, type Recorded, type Wording } from './message';

const LOG_KEY = 'eb-sync-log';
const MAX_ENTRIES = 20;

/**
 * A stored run. `title` and `detail` are a message with its English text of the moment
 * (shown if a later version drops the key), or a plain string: the format before messages,
 * shown as is.
 */
export interface LogEntry {
  at: number;
  kind: 'auto' | 'manual' | 'bank';
  ok: boolean;
  title: string | Recorded;
  detail: string | Recorded;
}

export type NewLogEntry = Omit<LogEntry, 'title' | 'detail'> & { title: Wording; detail: Wording };

interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export async function loadLog(store: Store): Promise<LogEntry[]> {
  const raw = await store.get(LOG_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as LogEntry[];
  } catch {
    return [];
  }
}

export async function appendLog(store: Store, { title, detail, ...rest }: NewLogEntry) {
  const log = await loadLog(store);
  const entry: LogEntry = { ...rest, title: record(title), detail: record(detail) };
  await store.set(LOG_KEY, JSON.stringify([entry, ...log].slice(0, MAX_ENTRIES)));
}

export function minutesUntilNextSync(lastRunAt: number | undefined, now: number, intervalHours: number): number {
  if (lastRunAt === undefined) return 0;
  return Math.max(0, Math.ceil((lastRunAt + intervalHours * 3_600_000 - now) / 60_000));
}
