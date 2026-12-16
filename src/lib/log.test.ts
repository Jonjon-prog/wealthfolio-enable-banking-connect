import { describe, expect, it, vi } from 'vitest';
import { en } from '../i18n/en';
import type { Translate } from '../i18n';
import { appendLog, loadLog, logWording, minutesUntilNextSync, watchLog, type LogEntry } from './log';
import { calendarDate, ENGLISH_FORMAT, relativeTime } from './formatting';
import { formatEnglish, msg, render } from './message';

const memory = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v) };
};

const entry = (n: number): LogEntry => ({ at: n, kind: 'auto', ok: true, title: `run ${n}`, detail: 'd' });

describe('sync log', () => {
  it('defaults to empty and survives corrupt data', async () => {
    const s = memory();
    expect(await loadLog(s)).toEqual([]);
    await s.set('eb-sync-log', '{oops');
    expect(await loadLog(s)).toEqual([]);
  });

  it('keeps the newest entries first and caps the length', async () => {
    const s = memory();
    for (let i = 1; i <= 25; i++) await appendLog(s, entry(i));
    const log = await loadLog(s);
    expect(log).toHaveLength(20);
    expect(log[0].at).toBe(25);
    expect(log[19].at).toBe(6);
  });

  it('keeps every entry when two are appended at once', async () => {
    const m = new Map<string, string>();
    // A host store answers later than the next call starts, so both appends would read the same log.
    const slow = {
      get: async (k: string) => {
        const value = m.get(k) ?? null;
        await new Promise((resolve) => setTimeout(resolve, 5));
        return value;
      },
      set: async (k: string, v: string) => void m.set(k, v),
    };

    await Promise.all([appendLog(slow, entry(1)), appendLog(slow, entry(2))]);

    expect((await loadLog(slow)).map((e) => e.at)).toEqual([2, 1]);
  });

  it('still appends after an append failed', async () => {
    const s = memory();
    const broken = { ...s, set: async () => Promise.reject(new Error('Storage is full')) };

    await expect(appendLog(broken, entry(1))).rejects.toThrow('Storage is full');
    await appendLog(s, entry(2));

    expect((await loadLog(s)).map((e) => e.at)).toEqual([2]);
  });
});

describe('watchLog', () => {
  it('tells each watcher the log once it is written, with the entry just added', async () => {
    const s = memory();
    await appendLog(s, entry(1));
    const told: Array<{ stored: LogEntry[]; log: LogEntry[]; added: LogEntry }> = [];
    const stop = watchLog((log, added) => {
      // Told after the write: storage already holds what the watcher is given.
      void loadLog(s).then((stored) => told.push({ stored, log, added }));
    });

    try {
      await appendLog(s, entry(2));
      await Promise.resolve();
    } finally {
      stop();
    }

    expect(told).toHaveLength(1);
    expect(told[0].log.map((e) => e.at)).toEqual([2, 1]);
    expect(told[0].added).toEqual(told[0].log[0]);
    expect(told[0].stored).toEqual(told[0].log);
  });

  it('tells nothing once unwatched, nor for an append that failed', async () => {
    const s = memory();
    const watcher = vi.fn();
    const stop = watchLog(watcher);
    const broken = { ...s, set: async () => Promise.reject(new Error('Storage is full')) };

    try {
      await expect(appendLog(broken, entry(1))).rejects.toThrow('Storage is full');
    } finally {
      stop();
    }
    await appendLog(s, entry(2));

    expect(watcher).not.toHaveBeenCalled();
  });

  it('appends all the same when a watcher fails, and still tells the others', async () => {
    const s = memory();
    const other = vi.fn();
    const stops = [
      watchLog(() => {
        throw new Error('watcher broke');
      }),
      watchLog(other),
    ];

    try {
      await expect(appendLog(s, entry(1))).resolves.toBeUndefined();
    } finally {
      stops.forEach((stop) => stop());
    }

    expect(other).toHaveBeenCalledTimes(1);
    expect((await loadLog(s)).map((e) => e.at)).toEqual([1]);
  });
});

describe('sync log wording', () => {
  // Stands in for a translated build: it only knows the keys of the current bundle.
  const t: Translate = (key, options) => `fr:${key}:${JSON.stringify(options ?? {})}`;
  const shown = (entry: LogEntry) => [
    render(logWording(entry, 'title'), t, ENGLISH_FORMAT),
    render(logWording(entry, 'detail'), t, ENGLISH_FORMAT),
  ];

  it('stores the English text where older versions read it, and the message beside it', async () => {
    const s = memory();
    await appendLog(s, {
      at: 1,
      kind: 'bank',
      ok: false,
      title: msg('log.bankRemoved'),
      detail: msg('log.consentOpen', { bank: 'Example Bank', error: 'Session not found' }),
    });

    expect(JSON.parse((await s.get('eb-sync-log'))!)).toEqual([
      {
        at: 1,
        kind: 'bank',
        ok: false,
        title: 'Bank removed',
        detail: 'Example Bank; consent not closed: Session not found',
        wording: {
          title: { key: 'log.bankRemoved' },
          detail: { key: 'log.consentOpen', params: { bank: 'Example Bank', error: 'Session not found' } },
        },
      },
    ]);
    const [entry] = await loadLog(s);
    expect(shown(entry)).toEqual([
      'fr:log.bankRemoved:{}',
      'fr:log.consentOpen:{"bank":"Example Bank","error":"Session not found"}',
    ]);
  });

  it('keeps a raw detail as plain text, with no message for it', async () => {
    const s = memory();
    await appendLog(s, { at: 1, kind: 'bank', ok: true, title: msg('log.bankConnected'), detail: 'Example Bank' });

    const [entry] = await loadLog(s);
    expect(entry).toMatchObject({ title: 'Bank connected', detail: 'Example Bank' });
    expect(entry.wording).toEqual({ title: { key: 'log.bankConnected' } });
    expect(shown(entry)).toEqual(['fr:log.bankConnected:{}', 'Example Bank']);
  });

  it('stores a calendar date in the message and in ISO in the English text', async () => {
    const s = memory();
    const error = msg('errors.consentExpired', { bank: 'Example Bank', date: calendarDate('2026-12-06') });
    await appendLog(s, { at: 1, kind: 'auto', ok: false, title: msg('log.autoSync'), detail: error });

    const [entry] = await loadLog(s);
    expect(entry.detail).toBe('Bank consent for Example Bank expired on 2026-12-06; reconnect it');
    expect(entry.wording?.detail).toEqual(error);
  });

  it('never stores a relative time, which would go stale: only its English text of the moment', async () => {
    const s = memory();
    const detail = msg('overview.band.syncedAgo', { when: relativeTime(-5, 'minute') });
    await appendLog(s, { at: 1, kind: 'manual', ok: true, title: relativeTime(-1, 'hour'), detail });

    const raw = (await s.get('eb-sync-log'))!;
    expect(raw).not.toContain('relativeTime');
    const [entry] = await loadLog(s);
    expect(entry).toMatchObject({ title: '1 hour ago', detail: 'Synced 5 minutes ago' });
    expect(entry.wording).toBeUndefined();
  });

  it('shows the stored English text once a later version dropped the key', async () => {
    const s = memory();
    const stored: LogEntry = {
      at: 1,
      kind: 'manual',
      ok: true,
      title: 'Manual sync',
      detail: 'New: 2, already known: 68',
      wording: { title: { key: 'log.oldTitle' } as never, detail: msg('log.counts', { imported: 2, duplicates: 68 }) },
    };
    expect(en).not.toHaveProperty('log.oldTitle');
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    expect(shown(entry)).toEqual(['Manual sync', 'fr:log.counts:{"imported":2,"duplicates":68}']);
  });

  // Before the sentence left its details out, an empty API text was stored in `errors.api`.
  it('reads an entry stored with an API error that had no details', async () => {
    const s = memory();
    const stored: LogEntry = {
      at: 1,
      kind: 'manual',
      ok: false,
      title: 'Manual sync failed',
      detail: 'Enable Banking answered with error 502. Details: ',
      wording: { title: msg('log.manualSyncFailed'), detail: msg('errors.api', { status: 502, detail: '' }) },
    };
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    expect(shown(entry)[1]).toBe('fr:errors.api:{"status":502,"detail":""}');
    expect(formatEnglish(logWording(entry, 'detail'))).toBe('Enable Banking answered with error 502. Details: ');
  });

  // Up to 2.x, `errors.api` took the method and the path called; the sentence now leaves them out.
  it('reads an entry stored with the former API error, without its call', async () => {
    const s = memory();
    const former = {
      key: 'errors.api',
      params: {
        method: 'GET',
        path: '/accounts/acc-secret/transactions?transaction_status=BOOK&continuation_key=cursor-secret',
        status: 400,
        detail: 'Error interacting with ASPSP',
      },
    };
    const stored: LogEntry = {
      at: 1,
      kind: 'manual',
      ok: false,
      title: 'Manual sync failed',
      detail:
        'Enable Banking GET /accounts/acc-secret/transactions?transaction_status=BOOK&continuation_key=cursor-secret failed (400): Error interacting with ASPSP',
      wording: {
        title: msg('log.manualSyncFailed'),
        detail: { key: 'sync.errors', params: { errors: [former] } } as never,
      },
    };
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    const detail = logWording(entry, 'detail');
    expect(detail).toEqual(stored.wording!.detail);
    expect(formatEnglish(detail)).toBe('Enable Banking answered with error 400. Details: Error interacting with ASPSP');
  });

  it('shows an entry stored before messages as is', async () => {
    const s = memory();
    const stored = { at: 1, kind: 'auto', ok: true, title: 'Auto sync', detail: '3 new, 65 already known' };
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    expect(shown(entry)).toEqual(['Auto sync', '3 new, 65 already known']);
  });
});

describe('minutesUntilNextSync', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('counts the minutes left in the interval', () => {
    expect(minutesUntilNextSync(now - 26 * 60_000, now, 1)).toBe(34);
  });
  it('is zero when due or never run', () => {
    expect(minutesUntilNextSync(now - 2 * 3_600_000, now, 1)).toBe(0);
    expect(minutesUntilNextSync(undefined, now, 1)).toBe(0);
  });
});
