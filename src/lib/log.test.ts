import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import type { Translate } from '../i18n';
import { appendLog, loadLog, minutesUntilNextSync, type LogEntry } from './log';
import { msg, render } from './message';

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
});

describe('sync log wording', () => {
  // Stands in for a translated build: it only knows the keys of the current bundle.
  const t: Translate = (key, options) => `fr:${key}:${JSON.stringify(options ?? {})}`;

  it('stores a new entry as key, parameters and its English text, and shows it translated', async () => {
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
        title: { key: 'log.bankRemoved', en: 'Bank removed' },
        detail: {
          key: 'log.consentOpen',
          params: { bank: 'Example Bank', error: 'Session not found' },
          en: 'Example Bank; consent not closed: Session not found',
        },
      },
    ]);
    const [entry] = await loadLog(s);
    expect(render(entry.title, t)).toBe('fr:log.bankRemoved:{}');
  });

  it('shows the stored English text once a later version dropped the key', async () => {
    const s = memory();
    const stored = { at: 1, kind: 'manual', ok: true, title: { key: 'log.oldTitle', en: 'Manual sync' }, detail: 'd' };
    expect(en).not.toHaveProperty('log.oldTitle');
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    expect(render(entry.title, t)).toBe('Manual sync');
  });

  it('shows an entry stored before messages as is', async () => {
    const s = memory();
    const stored = { at: 1, kind: 'auto', ok: true, title: 'Auto sync', detail: '3 new, 65 already known' };
    await s.set('eb-sync-log', JSON.stringify([stored]));

    const [entry] = await loadLog(s);
    expect(render(entry.title, t)).toBe('Auto sync');
    expect(render(entry.detail, t)).toBe('3 new, 65 already known');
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
