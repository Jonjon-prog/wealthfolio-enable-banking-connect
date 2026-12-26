import { parseRewrites, type Rewrite } from './rewrite';

const SETTINGS_KEY = 'eb-settings';
/** Many banks allow about four fetches a day when the user is not present. */
export const MIN_INTERVAL_HOURS = 6;

export interface Settings {
  autoSync: boolean;
  intervalHours: number;
  rewrites: Rewrite[];
}

export const DEFAULT_SETTINGS: Settings = {
  autoSync: false,
  intervalHours: 6,
  rewrites: [],
};

interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export async function loadSettings(store: KeyValueStore): Promise<Settings> {
  const raw = await store.get(SETTINGS_KEY);
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const stored = JSON.parse(raw);
    return {
      autoSync: stored.autoSync ?? DEFAULT_SETTINGS.autoSync,
      intervalHours: Math.max(MIN_INTERVAL_HOURS, stored.intervalHours ?? DEFAULT_SETTINGS.intervalHours),
      rewrites: parseRewrites(stored.rewrites),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(store: KeyValueStore, settings: Settings) {
  return store.set(SETTINGS_KEY, JSON.stringify(settings));
}

/**
 * Applies a change to the settings storage holds, never to a copy kept elsewhere: another tab may have saved others
 * since they were read. Nothing is written when they cannot be read.
 */
export async function patchSettings(store: KeyValueStore, patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings(store)), ...patch };
  await saveSettings(store, next);
  return next;
}

export function isSyncDue(lastRunAt: number | undefined, now: number, intervalHours: number) {
  return lastRunAt === undefined || now - lastRunAt >= intervalHours * 3_600_000;
}
