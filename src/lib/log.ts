import { formatEnglish, isKnown, type Message, type Wording } from './message';

const LOG_KEY = 'eb-sync-log';
/** How many entries the log keeps, the newest first. */
export const MAX_ENTRIES = 20;

/**
 * A stored run. `title` and `detail` hold the English text of the moment: what older versions
 * read, so going back to one keeps its overview working, and the fallback once a key is gone.
 * `wording` holds our messages, key and parameters, to show them translated. Raw text from the
 * bank or the API, and entries stored before messages, have none and show as is.
 */
export interface LogEntry {
  at: number;
  kind: 'auto' | 'manual' | 'bank';
  ok: boolean;
  title: string;
  detail: string;
  wording?: { title?: Message; detail?: Message };
}

export type NewLogEntry = Omit<LogEntry, 'title' | 'detail' | 'wording'> & { title: Wording; detail: Wording };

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

// Each append reads the whole log and writes it back: one at a time, or a concurrent one is lost.
let appending: Promise<unknown> = Promise.resolve();

/** Told the log as written here, the newest entry first, and that entry. */
type LogWatcher = (log: LogEntry[], added: LogEntry) => void;
const watchers = new Set<LogWatcher>();

/**
 * Calls `watcher` after every entry this module writes, the auto sync's included, with the log written. Another
 * tab runs its own module: its entries show at the next read.
 */
export function watchLog(watcher: LogWatcher): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

export function appendLog(store: Store, entry: NewLogEntry): Promise<void> {
  const run = appending.then(() => writeEntry(store, entry));
  appending = run.catch(() => undefined);
  return run;
}

async function writeEntry(store: Store, { title, detail, ...rest }: NewLogEntry) {
  const log = await loadLog(store);
  // Only messages that can be read back: a relative time is never stored, it would go stale.
  const wording = {
    ...(isKnown(title) && { title }),
    ...(isKnown(detail) && { detail }),
  };
  const entry: LogEntry = {
    ...rest,
    title: formatEnglish(title),
    detail: formatEnglish(detail),
    ...(Object.keys(wording).length > 0 && { wording }),
  };
  const written = [entry, ...log].slice(0, MAX_ENTRIES);
  await store.set(LOG_KEY, JSON.stringify(written));
  for (const watcher of watchers) {
    try {
      watcher(written, entry);
    } catch {
      // A watcher's failure is its own: the entry is written all the same.
    }
  }
}

/** What to show for a stored field: our message while all its keys exist, else the stored text. */
export function logWording(entry: LogEntry, field: 'title' | 'detail'): Wording {
  const message = entry.wording?.[field];
  return isKnown(message) ? message : entry[field];
}

export function minutesUntilNextSync(lastRunAt: number | undefined, now: number, intervalHours: number): number {
  if (lastRunAt === undefined) return 0;
  return Math.max(0, Math.ceil((lastRunAt + intervalHours * 3_600_000 - now) / 60_000));
}
