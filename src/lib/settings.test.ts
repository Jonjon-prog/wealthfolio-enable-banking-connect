import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, isSyncDue, loadSettings, MIN_INTERVAL_HOURS, patchSettings, saveSettings } from './settings';

const memory = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v) };
};

describe('settings', () => {
  it('defaults to manual sync every 6 hours', async () => {
    expect(await loadSettings(memory())).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toEqual({ autoSync: false, intervalHours: 6, rewrites: [] });
  });

  it('round-trips and merges stored values over defaults', async () => {
    const s = memory();
    await saveSettings(s, { ...DEFAULT_SETTINGS, autoSync: true, intervalHours: 12 });
    expect(await loadSettings(s)).toMatchObject({ autoSync: true, intervalHours: 12 });
  });

  it('drops options that older versions stored', async () => {
    const s = memory();
    await s.set(
      'eb-settings',
      JSON.stringify({ autoSync: true, intervalHours: 1, historyDays: 365, longestHistory: true }),
    );
    expect(await loadSettings(s)).toMatchObject({ autoSync: true, rewrites: [] });
  });

  it('stores the rewrite rules and ignores malformed ones', async () => {
    const s = memory();
    const rules = [{ pattern: 'CARTE X\\d+', replacement: '' }];
    await saveSettings(s, { ...DEFAULT_SETTINGS, rewrites: rules });
    expect((await loadSettings(s)).rewrites).toEqual(rules);

    await s.set('eb-settings', JSON.stringify({ rewrites: [{ pattern: 'a', replacement: 'b' }, 42] }));
    expect((await loadSettings(s)).rewrites).toEqual([{ pattern: 'a', replacement: 'b' }]);
  });

  it('raises an interval below 6 hours to 6, because many banks allow about 4 background fetches a day', async () => {
    const s = memory();
    await s.set('eb-settings', JSON.stringify({ autoSync: true, intervalHours: 1 }));
    expect((await loadSettings(s)).intervalHours).toBe(MIN_INTERVAL_HOURS);
    expect(MIN_INTERVAL_HOURS).toBe(6);
  });

  it('falls back to defaults on corrupt data', async () => {
    const s = memory();
    await s.set('eb-settings', 'nope');
    expect(await loadSettings(s)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('patchSettings', () => {
  it('changes only what it is given, on what storage holds', async () => {
    const s = memory();
    const rewrites = [{ pattern: 'CARTE', replacement: '' }];
    await saveSettings(s, { autoSync: true, intervalHours: 12, rewrites });
    const changed = { autoSync: true, intervalHours: 24, rewrites };
    expect(await patchSettings(s, { intervalHours: 24 })).toEqual(changed);
    expect(await loadSettings(s)).toEqual(changed);
  });

  it('writes nothing when the settings cannot be read', async () => {
    const written: string[] = [];
    const store = {
      get: () => Promise.reject(new Error('unread')),
      set: async (_: string, value: string) => void written.push(value),
    };
    await expect(patchSettings(store, { autoSync: true })).rejects.toThrow('unread');
    expect(written).toEqual([]);
  });

  it('says so when they cannot be written', async () => {
    const store = { get: async () => null, set: () => Promise.reject(new Error('unwritten')) };
    await expect(patchSettings(store, { autoSync: true })).rejects.toThrow('unwritten');
  });
});

describe('isSyncDue', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('is due when never run', () => expect(isSyncDue(undefined, now, 6)).toBe(true));
  it('is due once the interval elapsed', () => expect(isSyncDue(now - 6 * 3_600_000, now, 6)).toBe(true));
  it('is not due before the interval', () => expect(isSyncDue(now - 5 * 3_600_000, now, 6)).toBe(false));
});
