import { describe, expect, it } from 'vitest';
import { MAX_ENTRIES, type LogEntry } from './log';
import { formatEnglish, msg } from './message';
import {
  HISTORY_SHORT,
  bandState,
  consentGauge,
  countryName,
  historyView,
  newImports,
  scheduleState,
} from './overview';
import { span } from './formatting';
import type { Connection, LinkedAccount } from './state';

const NOW = Date.parse('2099-06-15T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (at: number) => new Date(at).toISOString();

const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: `Account ${uid}`,
  currency: 'EUR',
  accountId: `wf-${uid}`,
  ...more,
});

const bank = (sessionId: string, validFor: number, accounts: LinkedAccount[], more: Partial<Connection> = {}) => ({
  sessionId,
  aspsp: { name: `Bank ${sessionId}`, country: 'FR' },
  validUntil: iso(NOW + validFor),
  accounts,
  ...more,
});

describe('bandState', () => {
  it('says nothing is connected, and that there is nothing to sync', () => {
    const band = bandState([], NOW, false);
    expect(band).toMatchObject({ kind: 'none', points: 0, expired: false, canSync: false });
    expect(formatEnglish(band.title)).toBe('No bank connected');
    expect(formatEnglish(band.sentence)).toBe('Nothing to sync.');
  });

  it('says all is up to date, and when the last sync was', () => {
    const band = bandState([bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])], NOW, false);
    expect(band).toMatchObject({ kind: 'ok', points: 0, expired: false, canSync: true });
    expect(band.title).toEqual(msg('overview.band.upToDate'));
    expect(band.sentence).toEqual(msg('overview.band.syncedAgo', { when: span(-HOUR) }));
  });

  it('counts a consent ending within 14 days, one expired, and each bank account not linked', () => {
    const band = bandState(
      [
        bank('soon', 14 * DAY, [account('1'), account('2', { accountId: undefined })]),
        bank('later', 15 * DAY, [account('3', { accountId: undefined })]),
        bank('gone', -3 * DAY, [account('4')]),
      ],
      NOW,
      false,
    );
    expect(band).toMatchObject({ kind: 'warn', points: 4, expired: true, canSync: true });
    expect(band.title).toEqual(msg('overview.band.points', { count: 4 }));
    expect(formatEnglish(band.title)).toBe('4 items need attention');
  });

  it('does not count an account in pause, nor a consent ending in more than 14 days', () => {
    const band = bandState([bank('a', 14 * DAY + HOUR, [account('1', { syncEnabled: false })])], NOW, false);
    expect(band).toMatchObject({ kind: 'ok', points: 0, canSync: false });
  });

  it('can sync only a bank whose consent runs, with an account linked and not paused', () => {
    const expiredOnly = [bank('a', -DAY, [account('1')])];
    const unlinkedOnly = [bank('b', 60 * DAY, [account('2', { accountId: undefined })])];
    const pausedOnly = [bank('c', 60 * DAY, [account('3', { syncEnabled: false })])];
    for (const list of [expiredOnly, unlinkedOnly, pausedOnly]) expect(bandState(list, NOW, false).canSync).toBe(false);
    expect(bandState([...expiredOnly, bank('d', 60 * DAY, [account('4')])], NOW, false).canSync).toBe(true);
  });

  it('gives the filled Renew to the first expired consent only', () => {
    const list = [
      bank('ok', 60 * DAY, [account('1')]),
      bank('first', -DAY, [account('2')]),
      bank('second', -3 * DAY, [account('3')]),
    ];
    expect(bandState(list, NOW, false).renew).toBe('first');
    expect(bandState(list, NOW, true).renew).toBe('first');
    expect(bandState([list[0]], NOW, false).renew).toBeUndefined();
  });

  it('syncs a consent until its very end, and counts it expired from then', () => {
    expect(bandState([bank('a', 12 * HOUR, [account('1')])], NOW, false)).toMatchObject({
      points: 1,
      expired: false,
      canSync: true,
    });
    expect(bandState([bank('a', 0, [account('1')])], NOW, false)).toMatchObject({
      points: 1,
      expired: true,
      canSync: false,
    });
  });

  it('says a sync runs, and when the previous one was', () => {
    const band = bandState([bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])], NOW, true);
    expect(band.kind).toBe('busy');
    expect(formatEnglish(band.title)).toBe('Syncing');
    expect(band.sentence).toEqual(msg('overview.band.previousAgo', { when: span(-HOUR) }));
  });

  it('words the last sync from the newest account, just now, on a day kept by an older version, or never', () => {
    const at = (accounts: LinkedAccount[], busy = false) => bandState([bank('a', 60 * DAY, accounts)], NOW, busy);
    const recent = [account('1', { lastSyncedAt: NOW - 3 * HOUR }), account('2', { lastSyncedAt: NOW - 20_000 })];
    expect(at(recent).sentence).toEqual(msg('overview.band.syncedJustNow'));
    expect(at(recent, true).sentence).toEqual(msg('overview.band.previousJustNow'));
    const older = [account('1', { lastSyncedOn: '2099-06-01' })];
    expect(formatEnglish(at(older).sentence)).toBe('Synced on 2099-06-01');
    expect(formatEnglish(at(older, true).sentence)).toBe('Previous sync on 2099-06-01');
    expect(formatEnglish(at([account('1')]).sentence)).toBe('Not synced yet');
    expect(formatEnglish(at([account('1')], true).sentence)).toBe('Not synced yet');
  });
});

describe('consentGauge', () => {
  it('fills the bar with the days left of the whole consent, once its start is known', () => {
    const connection = bank('a', 89 * DAY - HOUR, [], { consentStart: iso(NOW - DAY + HOUR) });
    expect(consentGauge(connection, NOW)).toEqual({
      tone: 'ok',
      days: 89,
      until: connection.validUntil,
      bar: { fraction: 89 / 90, total: 90 },
    });
  });

  it('warns within 14 days', () => {
    const connection = bank('a', 6 * DAY - HOUR, [], { consentStart: iso(NOW - 84 * DAY) });
    expect(consentGauge(connection, NOW)).toMatchObject({ tone: 'soon', days: 6, bar: { total: 90 } });
  });

  it.each([
    ['unknown', undefined],
    ['not a date', 'soon'],
    ['in the future', iso(NOW + HOUR)],
    ['after the end', iso(NOW + 61 * DAY)],
  ])('shows the days without a bar when the start is %s', (_, consentStart) => {
    const connection = bank('a', 60 * DAY - HOUR, [], { consentStart });
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'ok', days: 60, until: connection.validUntil });
  });

  it('says for how many days an expired consent has been over, from a whole day after its end', () => {
    const connection = bank('a', -3 * DAY - HOUR, [], { consentStart: iso(NOW - 93 * DAY) });
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'expired', until: connection.validUntil, daysSince: 3 });
  });

  it('leaves out the days of a consent that ended less than a day ago', () => {
    for (const validFor of [-23 * HOUR, 0]) {
      const connection = bank('a', validFor, []);
      expect(consentGauge(connection, NOW)).toEqual({ tone: 'expired', until: connection.validUntil });
    }
  });

  it('counts the last hours of a consent as one day left', () => {
    const connection = bank('a', 12 * HOUR, []);
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'soon', days: 1, until: connection.validUntil });
  });
});

describe('scheduleState', () => {
  const on = { autoSync: true, intervalHours: 6 };
  const running = [bank('a', 60 * DAY, [account('1')])];

  it('is off when the user turned it off, banks or not', () => {
    expect(scheduleState({ ...on, autoSync: false }, undefined, NOW, [])).toEqual({ kind: 'off' });
    expect(scheduleState({ ...on, autoSync: false }, NOW - HOUR, NOW, running)).toEqual({ kind: 'off' });
  });

  it('pauses without a bank, or when every consent has expired', () => {
    expect(scheduleState(on, undefined, NOW, [])).toEqual({ kind: 'paused', reason: 'noBank' });
    const expired = [bank('a', -DAY, [account('1')]), bank('b', -3 * DAY, [account('2')])];
    expect(scheduleState(on, NOW - HOUR, NOW, expired)).toEqual({ kind: 'paused', reason: 'expired' });
  });

  it('runs while one consent runs, even with nothing linked', () => {
    const mixed = [bank('a', -DAY, [account('1')]), bank('b', 60 * DAY, [account('2', { accountId: undefined })])];
    expect(scheduleState(on, NOW - HOUR, NOW, mixed)).toEqual({ kind: 'on', hours: 6, nextMinutes: 300 });
  });

  it('gives the next run only when one is due later', () => {
    expect(scheduleState(on, undefined, NOW, running)).toEqual({ kind: 'on', hours: 6 });
    expect(scheduleState(on, NOW - 7 * HOUR, NOW, running)).toEqual({ kind: 'on', hours: 6 });
    expect(scheduleState({ ...on, intervalHours: 24 }, NOW - HOUR, NOW, running)).toEqual({
      kind: 'on',
      hours: 24,
      nextMinutes: 23 * 60,
    });
  });
});

describe('historyView', () => {
  const entries = (n: number): LogEntry[] =>
    Array.from({ length: n }, (_, i) => ({
      at: NOW - i * HOUR,
      kind: 'auto',
      ok: true,
      title: 'Auto sync',
      detail: '',
    }));

  it('shows the latest four, and offers the rest only when there is more', () => {
    expect(HISTORY_SHORT).toBe(4);
    expect(historyView(entries(4), false)).toEqual({ entries: entries(4), full: false });
    expect(historyView(entries(4), true)).toEqual({ entries: entries(4), full: false });
    expect(historyView(entries(7), false)).toEqual({ entries: entries(4), toggle: 'more', full: false });
  });

  it('unfolds in place to every entry kept, and says so once the log is full', () => {
    expect(historyView(entries(7), true)).toEqual({ entries: entries(7), toggle: 'less', full: false });
    expect(MAX_ENTRIES).toBe(20);
    expect(historyView(entries(MAX_ENTRIES), true)).toEqual({
      entries: entries(MAX_ENTRIES),
      toggle: 'less',
      full: true,
    });
    expect(historyView(entries(MAX_ENTRIES), false).full).toBe(false);
  });

  it('says nothing without an entry', () => {
    expect(historyView([], false)).toEqual({ entries: [], full: false });
  });
});

describe('newImports', () => {
  const result = (uid: string, at: number, imported: number) =>
    account(uid, { lastResult: { at, accountId: `wf-${uid}`, imported } });
  const failed = (uid: string, at: number) =>
    account(uid, { lastResult: { at, accountId: `wf-${uid}`, failure: { cause: 'bank', status: 400 } } });
  const list = (...accounts: LinkedAccount[]) => [bank('a', 60 * DAY, accounts)];

  it('shows nothing for the first list the screen gets, and waits for one with a bank', () => {
    expect(newImports(undefined, [], NOW)).toEqual({ imported: new Map(), seen: undefined });
    const first = newImports(undefined, list(result('1', NOW - 1000, 3)), NOW);
    expect(first.imported).toEqual(new Map());
    expect(first.seen).toEqual(new Set(['wf-1@' + (NOW - 1000)]));
  });

  it('shows what a sync that just ended imported, account by account, above zero only', () => {
    const { seen } = newImports(undefined, list(result('1', NOW - DAY, 4), result('2', NOW - DAY, 1)), NOW - HOUR);
    const next = newImports(seen, list(result('1', NOW - 2000, 3), result('2', NOW - 1000, 0)), NOW);
    expect(next.imported).toEqual(new Map([['1', 3]]));
    expect(next.seen!.has(`wf-2@${NOW - 1000}`)).toBe(true);
    expect(newImports(next.seen, list(result('1', NOW - 2000, 3), result('2', NOW - 1000, 0)), NOW).imported.size).toBe(
      0,
    );
  });

  it('shows every account of a long sync, whose first accounts ended minutes before the list was written', () => {
    const { seen } = newImports(undefined, list(account('1'), account('2'), account('3')), NOW - HOUR);
    const synced = list(result('1', NOW - 5 * MINUTE, 2), result('2', NOW - 2 * MINUTE, 1), failed('3', NOW - 1000));
    expect(newImports(seen, synced, NOW).imported).toEqual(
      new Map([
        ['1', 2],
        ['2', 1],
      ]),
    );
  });

  it('does not show results the screen gets long after they came, from another tab', () => {
    const { seen } = newImports(undefined, list(account('1')), NOW - DAY);
    expect(newImports(seen, list(result('1', NOW - HOUR, 5)), NOW).imported.size).toBe(0);
  });

  it('does not show a result a renewal carried over to the new account of the same link', () => {
    const { seen } = newImports(undefined, list(result('1', NOW - 1000, 3)), NOW);
    const renewed = [bank('b', 90 * DAY, [{ ...result('1', NOW - 1000, 3), uid: 'new-1' }])];
    expect(newImports(seen, renewed, NOW).imported.size).toBe(0);
  });

  it('ignores a result kept for another Wealthfolio account than the one linked now', () => {
    const { seen } = newImports(undefined, list(account('1')), NOW - HOUR);
    const relinked = list({ ...result('1', NOW - 1000, 3), accountId: 'wf-other' });
    expect(newImports(seen, relinked, NOW).imported.size).toBe(0);
  });
});

describe('countryName', () => {
  it('names the country in the interface language', () => {
    expect(countryName('FR', 'fr')).toBe('France');
    expect(countryName('DE', 'fr')).toBe('Allemagne');
    expect(countryName('FR', 'en')).toBe('France');
    expect(countryName('DE', 'zh-Hant')).toBe('德國');
  });

  it('keeps the code as it came when it names no country', () => {
    expect(countryName('not a code', 'fr')).toBe('not a code');
    expect(countryName('', 'fr')).toBe('');
  });
});
