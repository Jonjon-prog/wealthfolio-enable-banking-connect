import { describe, expect, it, vi } from 'vitest';
import { autoSyncClaim } from './auto-sync-claim';
import { autoSyncIfDue, countAsAutoRun, watchAutoSync, type AutoSyncDeps } from './auto-sync';
import type { LogEntry } from './log';
import { ApiError, TransactionsPeriodError, UnreachableError } from './client';
import { msg } from './message';
import { DEFAULT_SETTINGS } from './settings';
import { MissingCredentialsError } from './token';
import type { Absence, Connection } from './state';
import { AccountsUnreadError } from './sync';

const conn = (id: string, validUntil = '2027-06-01T00:00:00Z'): Connection => ({
  sessionId: id,
  aspsp: { name: id, country: 'FR' },
  validUntil,
  accounts: [{ uid: `${id}-u`, name: 'A', currency: 'EUR', accountId: `wf-${id}` }],
});

function setup(
  opts: { settings?: Partial<typeof DEFAULT_SETTINGS>; connections?: Connection[]; lastRun?: number } = {},
) {
  const store = new Map<string, string>();
  store.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true, intervalHours: 6, ...opts.settings }));
  store.set('eb-connections', JSON.stringify(opts.connections ?? [conn('a')]));
  if (opts.lastRun !== undefined) store.set('eb-last-auto-sync', String(opts.lastRun));

  const syncDeps = {
    getTransactions: vi.fn(async (_uid: string) => [] as never[]),
    getActivities: vi.fn(async () => []),
    checkImport: vi.fn(async (r: never[]) => r),
    importActivities: vi.fn(async () => ({ summary: { imported: 0, duplicates: 0, skipped: 0 } })),
    today: () => '2026-11-27',
  };
  const deps: AutoSyncDeps = {
    storage: { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v) },
    createSyncDeps: vi.fn(async () => syncDeps as never),
    now: () => Date.parse('2026-11-27T12:00:00Z'),
    log: vi.fn(),
  };
  return { deps, store, syncDeps };
}

describe('autoSyncIfDue', () => {
  it('does nothing when auto sync is disabled', async () => {
    const { deps, syncDeps } = setup({ settings: { autoSync: false } });
    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(syncDeps.getTransactions).not.toHaveBeenCalled();
  });

  it('does nothing when the last run is recent', async () => {
    const { deps, syncDeps } = setup({ lastRun: Date.parse('2026-11-27T10:00:00Z') });
    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(syncDeps.getTransactions).not.toHaveBeenCalled();
  });

  it('syncs every linked connection when due and records the run time', async () => {
    const { deps, store, syncDeps } = setup({
      connections: [conn('a'), conn('b')],
      lastRun: Date.parse('2026-11-26T00:00:00Z'),
    });
    expect(await autoSyncIfDue(deps)).toBe(true);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(2);
    expect(store.get('eb-last-auto-sync')).toBe(String(Date.parse('2026-11-27T12:00:00Z')));
    const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved[0].accounts[0].lastSyncedOn).toBe('2026-11-27');
  });

  it('asks for the recent transactions alone from its second pass on, once the bank gave the whole history', async () => {
    const { deps, store, syncDeps } = setup();
    const tx = (entry_reference: string, booking_date: string) => ({
      entry_reference,
      transaction_amount: { amount: '1', currency: 'EUR' },
      credit_debit_indicator: 'DBIT',
      booking_date,
    });
    syncDeps.getTransactions.mockResolvedValue([tx('a', '2026-01-05'), tx('b', '2026-11-25')] as never);

    await autoSyncIfDue(deps);
    await autoSyncIfDue({ ...deps, now: () => Date.parse('2026-11-27T18:30:00Z') });

    expect(syncDeps.getTransactions.mock.calls).toEqual([
      ['a-u', { strategy: 'longest' }],
      ['a-u', { strategy: 'default', dateFrom: '2026-09-28' }],
    ]);
    const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved[0].accounts[0].wholeRead).toEqual({
      on: '2026-11-27',
      at: saved[0].accounts[0].lastSyncedAt,
      since: '2026-01-05',
    });
  });

  it('tells the transactions Wealthfolio refused, in the log and by their number alone to the host', async () => {
    const { deps, store, syncDeps } = setup();
    syncDeps.importActivities.mockResolvedValue({
      summary: { imported: 1, duplicates: 2, skipped: 5, success: true },
    } as never);
    await autoSyncIfDue(deps);
    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry).toMatchObject({
      ok: true,
      detail: 'Wealthfolio refused 3 transactions. New: 1, already in Wealthfolio: 2',
    });
    expect(deps.log).toHaveBeenCalledExactlyOnceWith('Auto sync: Wealthfolio refused 3 transactions.');
    const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved[0].accounts[0].lastResult).toMatchObject({ imported: 1, refused: 3 });
  });

  it('tells the transactions it could not read, in the log and by their number alone to the host', async () => {
    const { deps, store, syncDeps } = setup();
    const unreadable = { entry_reference: 'secret-reference', transaction_amount: null };
    syncDeps.getTransactions.mockResolvedValue([unreadable] as never);
    await autoSyncIfDue(deps);
    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry).toMatchObject({ ok: true });
    expect(entry.detail).toMatch(/^1 unreadable transaction was not imported\. New: /);
    expect(deps.log).toHaveBeenCalledExactlyOnceWith('Auto sync: 1 unreadable transaction was not imported.');
    expect(JSON.stringify([...store.values()])).not.toContain('secret-reference');
    const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved[0].accounts[0].lastResult).toMatchObject({ unreadable: 1 });
  });

  it('skips expired connections but still syncs the others', async () => {
    const { deps, syncDeps } = setup({ connections: [conn('old', '2026-01-01T00:00:00Z'), conn('ok')] });
    await autoSyncIfDue(deps);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
    expect(deps.log).toHaveBeenCalledWith(expect.stringMatching(/expired/i));
  });

  it('records its syncs on the list as it is when it ends', async () => {
    const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b')] });
    let release = () => {};
    syncDeps.getTransactions.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve([]))));
    const run = autoSyncIfDue(deps);
    await vi.waitFor(() => expect(syncDeps.getTransactions).toHaveBeenCalled());

    // Meanwhile, b was removed and c connected, in this tab or another.
    store.set('eb-connections', JSON.stringify([conn('a'), conn('c')]));
    release();
    await run;

    const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved.map((c) => c.sessionId)).toEqual(['a', 'c']);
    expect(saved[0].accounts[0].lastSyncedOn).toBe('2026-11-27');
    expect(saved[1]).toEqual(conn('c'));
  });

  it('records the result of each account, a success and a failure', async () => {
    const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b')] });
    syncDeps.getTransactions.mockImplementation(async (uid: string) => {
      if (uid === 'b-u')
        throw new ApiError({ status: 503, method: 'GET', path: '/accounts/b-u/transactions', apiMessage: '' });
      return [];
    });

    await autoSyncIfDue(deps);

    const [a, b] = JSON.parse(store.get('eb-connections')!) as Connection[];
    // When the request went out is told apart only when it was before the result.
    expect({ ...a.accounts[0].lastResult, sentAt: undefined }).toEqual({
      at: expect.any(Number),
      accountId: 'wf-a',
      imported: 0,
    });
    expect({ ...b.accounts[0].lastResult, sentAt: undefined }).toEqual({
      at: expect.any(Number),
      accountId: 'wf-b',
      failure: { cause: 'unavailable', status: 503 },
    });
    expect(b.accounts[0]).not.toHaveProperty('lastSyncedOn');
  });

  it('records a failure on every account of a bank refused before its accounts', async () => {
    const old: Connection = {
      ...conn('old', '2026-01-01T00:00:00Z'),
      accounts: [
        { uid: 'o1', name: 'A', currency: 'EUR', accountId: 'wf-1', lastSyncedOn: '2025-12-30' },
        { uid: 'o2', name: 'B', currency: 'EUR' },
      ],
    };
    const { deps, store } = setup({ connections: [old, conn('ok')] });

    await autoSyncIfDue(deps);

    const [saved] = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved.accounts[0]).toEqual({
      ...old.accounts[0],
      lastResult: { at: Date.parse('2026-11-27T12:00:00Z'), accountId: 'wf-1', failure: { cause: 'consent' } },
    });
    expect(saved.accounts[1]).toEqual(old.accounts[1]);
  });

  it('waits without a bank: it runs nothing and records neither a run nor a log entry', async () => {
    const { deps, store } = setup({ connections: [] });

    expect(await autoSyncIfDue(deps)).toBe(false);

    expect(deps.createSyncDeps).not.toHaveBeenCalled();
    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);
  });

  it('waits while every consent has ended, and runs as soon as one bank can sync again', async () => {
    const { deps, store, syncDeps } = setup({
      connections: [conn('old', '2026-11-27T12:00:00Z'), conn('older', '2026-01-01T00:00:00Z')],
    });

    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);

    store.set('eb-connections', JSON.stringify([conn('old', '2026-11-27T12:00:00Z'), conn('renewed')]));

    expect(await autoSyncIfDue(deps)).toBe(true);
    expect(syncDeps.getTransactions).toHaveBeenCalledWith('renewed-u', expect.anything());
  });

  it('syncs the list as it stands once ready, a link changed meanwhile included', async () => {
    const { deps, store, syncDeps } = setup();
    const relinked = { ...conn('a'), accounts: [{ ...conn('a').accounts[0], accountId: 'wf-new' }] };
    deps.createSyncDeps = vi.fn(async () => {
      // The user links the account elsewhere while the auto sync gets ready.
      store.set('eb-connections', JSON.stringify([relinked]));
      return syncDeps as never;
    });

    expect(await autoSyncIfDue(deps)).toBe(true);

    const [saved] = JSON.parse(store.get('eb-connections')!) as Connection[];
    expect(saved.accounts[0].lastResult).toMatchObject({ accountId: 'wf-new', imported: 0 });
  });

  it('records no run when the last bank is removed while it gets ready', async () => {
    const { deps, store, syncDeps } = setup();
    deps.createSyncDeps = vi.fn(async () => {
      store.set('eb-connections', JSON.stringify([]));
      return syncDeps as never;
    });

    expect(await autoSyncIfDue(deps)).toBe(false);

    expect(syncDeps.getTransactions).not.toHaveBeenCalled();
    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);
  });

  it('tells its watchers each pass that ran, its log entry written or not, and none it skipped', async () => {
    const { deps, store } = setup();
    const watcher = vi.fn();
    const failing = vi.fn(() => {
      throw new Error('watcher failed');
    });
    const stop = watchAutoSync(watcher);
    const stopFailing = watchAutoSync(failing);
    try {
      expect(await autoSyncIfDue(deps)).toBe(true);
      expect(watcher).toHaveBeenCalledTimes(1);

      expect(await autoSyncIfDue(deps)).toBe(false);
      expect(watcher).toHaveBeenCalledTimes(1);

      store.delete('eb-last-auto-sync');
      const set = deps.storage.set;
      deps.storage.set = async (k, v) => {
        if (k === 'eb-sync-log') throw new Error('Storage is full');
        await set(k, v);
      };
      await expect(autoSyncIfDue(deps)).rejects.toThrow('Storage is full');
      expect(watcher).toHaveBeenCalledTimes(2);
      expect(store.has('eb-last-auto-sync')).toBe(true);
    } finally {
      stop();
      stopFailing();
    }

    store.delete('eb-last-auto-sync');
    await autoSyncIfDue(deps).catch(() => {});
    expect(watcher).toHaveBeenCalledTimes(2);
  });

  it('does not run concurrently with itself', async () => {
    const { deps, syncDeps } = setup();
    await Promise.all([autoSyncIfDue(deps), autoSyncIfDue(deps)]);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
  });

  it('records the run in the sync log with totals', async () => {
    const { deps, store, syncDeps } = setup();
    syncDeps.getTransactions.mockResolvedValue([
      {
        entry_reference: 'a',
        transaction_amount: { amount: '1', currency: 'EUR' },
        credit_debit_indicator: 'DBIT',
        booking_date: '2026-11-25',
      },
    ] as never);
    syncDeps.importActivities.mockResolvedValue({ summary: { imported: 1, duplicates: 4, skipped: 0 } });

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry).toMatchObject({
      kind: 'auto',
      ok: true,
      title: 'Auto sync',
      detail: 'New: 1, already in Wealthfolio: 4',
    });
  });

  it('writes a failed pass under its own title, bank by bank, with the names of the Wealthfolio accounts', async () => {
    const twoAccounts = conn('Example Bank');
    twoAccounts.accounts.push({ uid: 'b2', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-joint' });
    const { deps, store, syncDeps } = setup({ connections: [twoAccounts, conn('Demo')] });
    const withNames = { ...syncDeps, accountNames: vi.fn(async () => new Map([['wf-joint', 'Joint account']])) };
    deps.createSyncDeps = vi.fn(async () => withNames as never);
    syncDeps.getTransactions.mockImplementation(async (uid: string) => {
      if (uid === 'b2')
        throw new ApiError({ status: 503, method: 'GET', path: `/accounts/${uid}/transactions`, apiMessage: '' });
      return [];
    });

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry).toMatchObject({
      kind: 'auto',
      ok: false,
      title: 'Auto sync failed',
      detail: 'Example Bank: Joint account not synced. A: 0 new.\nDemo: 0 new.',
    });
    expect(entry.wording?.title).toEqual(msg('log.autoSyncFailed'));
  });

  it('names its accounts as the bank does when Wealthfolio cannot tell their names', async () => {
    const { deps, store, syncDeps } = setup();
    const withNames = { ...syncDeps, accountNames: vi.fn(async () => Promise.reject(new Error('host down'))) };
    deps.createSyncDeps = vi.fn(async () => withNames as never);
    syncDeps.getTransactions.mockRejectedValue(new Error('boom'));

    expect(await autoSyncIfDue(deps)).toBe(true);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.detail).toBe('a: no account synced.');
  });

  it('keeps the call, its ids and cursor out of the log, and gives logger.warn the explained failure', async () => {
    const { deps, store, syncDeps } = setup({ connections: [conn('BoursoBank')] });
    syncDeps.getTransactions.mockRejectedValue(
      new ApiError({
        status: 400,
        method: 'GET',
        path: '/accounts/BoursoBank-u/transactions?transaction_status=BOOK&continuation_key=cursor-secret',
        apiMessage: 'Error interacting with ASPSP',
      }),
    );

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.detail).toBe('BoursoBank: no account synced.');
    expect(store.get('eb-sync-log')).not.toMatch(/BoursoBank-u|cursor-secret|\/accounts/);
    expect(deps.log).toHaveBeenCalledWith(
      'Auto sync failed for BoursoBank, A: The bank did not answer Enable Banking, or refused the request. It may be unavailable for a while, or its consent may have been replaced by another connection to the same bank. Try again later; if it keeps failing, renew the consent for this bank. Details: error 400, Error interacting with ASPSP [GET /accounts/{id}/transactions (400)]',
    );
  });

  it('tells once a cause that stopped every bank', async () => {
    const { deps, syncDeps, store } = setup({ connections: [conn('a'), conn('b')] });
    syncDeps.getTransactions.mockRejectedValue(new UnreachableError(msg('errors.unreachable')));

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.wording?.detail).toEqual(msg('log.unreachable'));
  });

  it('says when a bank gave a shorter history than asked', async () => {
    const { deps, store, syncDeps } = setup();
    syncDeps.getTransactions.mockRejectedValueOnce(
      new TransactionsPeriodError({
        status: 422,
        method: 'GET',
        path: '/accounts/a-u/transactions',
        apiMessage: 'Wrong period',
      }),
    );

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry).toMatchObject({ ok: true, title: 'Auto sync' });
    expect(entry.wording?.detail).toEqual(msg('log.countsLimited', { imported: 0, duplicates: 0 }));
  });

  it('says nothing of a shorter history that goes back before the start date of the account', async () => {
    const started = conn('a');
    const accounts = [{ ...started.accounts[0], importFrom: '2026-11-01' }];
    const { deps, store, syncDeps } = setup({ connections: [{ ...started, accounts }] });
    const before = {
      entry_reference: 'a',
      transaction_amount: { amount: '1', currency: 'EUR' },
      credit_debit_indicator: 'DBIT',
      booking_date: '2026-10-31',
    };
    syncDeps.getTransactions
      .mockRejectedValueOnce(
        new TransactionsPeriodError({ status: 422, method: 'GET', path: '/x', apiMessage: 'Wrong period' }),
      )
      .mockResolvedValueOnce([before] as never);

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.wording?.detail).toEqual(msg('log.counts', { imported: 0, duplicates: 0 }));
  });

  it('waits while the credentials are missing: no run, no log entry, no error', async () => {
    const { deps, store } = setup();
    deps.createSyncDeps = vi.fn(async () => Promise.reject(new MissingCredentialsError()));
    const watcher = vi.fn();
    const stop = watchAutoSync(watcher);
    try {
      expect(await autoSyncIfDue(deps)).toBe(false);
    } finally {
      stop();
    }

    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);
    expect(watcher).not.toHaveBeenCalled();
  });

  it('waits as well once the credentials go during its pass: no run, no log entry, nothing on the accounts', async () => {
    const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b')] });
    const watcher = vi.fn();
    const stop = watchAutoSync(watcher);
    try {
      const before = store.get('eb-connections');
      syncDeps.getTransactions.mockRejectedValue(new MissingCredentialsError());
      expect(await autoSyncIfDue(deps)).toBe(false);
      expect(syncDeps.getTransactions.mock.calls).toEqual([['a-u', { strategy: 'longest' }]]);
      expect(store.get('eb-connections')).toBe(before);
      expect(store.has('eb-last-auto-sync')).toBe(false);
      expect(store.has('eb-sync-log')).toBe(false);
      expect(deps.log).not.toHaveBeenCalled();
      expect(watcher).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it('keeps what it synced before the credentials went, and runs again as soon as they are back', async () => {
    const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b')] });
    syncDeps.importActivities.mockResolvedValue({ summary: { imported: 3, duplicates: 0, skipped: 0 } });
    syncDeps.getTransactions.mockImplementation(async (uid) => {
      if (uid === 'b-u') throw new MissingCredentialsError();
      return [];
    });
    const results = () =>
      (JSON.parse(store.get('eb-connections')!) as Connection[]).map(({ accounts: [{ lastResult }] }) =>
        lastResult && 'imported' in lastResult ? lastResult.imported : undefined,
      );

    expect(await autoSyncIfDue(deps)).toBe(true);
    expect(results()).toEqual([3, undefined]);
    expect(store.has('eb-last-auto-sync')).toBe(false);
    const log = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(log).toMatchObject([{ ok: true, detail: 'New: 3, already in Wealthfolio: 0' }]);

    syncDeps.getTransactions.mockResolvedValue([]);
    expect(await autoSyncIfDue(deps)).toBe(true);
    expect(results()).toEqual([3, 3]);
    expect(store.has('eb-last-auto-sync')).toBe(true);
  });

  it('does not ask for the whole history once the credentials are gone, as the period is not why', async () => {
    const syncedAt = Date.parse('2026-11-26T10:00:00Z');
    const bank = conn('a');
    Object.assign(bank.accounts[0], {
      lastSyncedOn: '2026-11-26',
      lastSyncedAt: syncedAt,
      wholeRead: { on: '2026-11-26', at: syncedAt, since: '2026-01-05' },
    });
    const { deps, store, syncDeps } = setup({ connections: [bank] });
    const before = store.get('eb-connections');
    // The vault fails right after: a second request would be recorded as one without an answer.
    syncDeps.getTransactions
      .mockRejectedValueOnce(new MissingCredentialsError())
      .mockRejectedValue(new UnreachableError(msg('errors.unreachable')));
    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(syncDeps.getTransactions.mock.calls).toEqual([['a-u', { strategy: 'default', dateFrom: '2026-09-27' }]]);
    expect(store.get('eb-connections')).toBe(before);
  });

  it('waits while Wealthfolio cannot give its accounts: no run, no log entry, and the next check tries again', async () => {
    const { deps, store, syncDeps } = setup();
    deps.createSyncDeps = vi.fn(async () => syncDeps as never).mockRejectedValueOnce(new AccountsUnreadError());
    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);
    expect(await autoSyncIfDue(deps)).toBe(true);
  });

  describe('with a Wealthfolio account archived or deleted', () => {
    const absent = (deps: AutoSyncDeps, syncDeps: object, states: Array<[string, Absence]>) =>
      (deps.createSyncDeps = vi.fn(async () => ({ ...syncDeps, absent: new Map(states) }) as never));

    it('syncs the others, never asking the bank for it, and writes nothing on it', async () => {
      const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b'), conn('c')] });
      absent(deps, syncDeps, [
        ['wf-a', 'archived'],
        ['wf-b', 'deleted'],
      ]);
      expect(await autoSyncIfDue(deps)).toBe(true);
      expect(syncDeps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['c-u']);
      const saved = JSON.parse(store.get('eb-connections')!) as Connection[];
      expect(saved.slice(0, 2)).toEqual([conn('a'), conn('b')]);
      const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
      expect(entry).toMatchObject({ ok: true });
    });

    it('waits when none is left to sync: no run, no log entry', async () => {
      const { deps, store, syncDeps } = setup({ connections: [conn('a'), conn('b')] });
      absent(deps, syncDeps, [
        ['wf-a', 'archived'],
        ['wf-b', 'unknown'],
      ]);
      expect(await autoSyncIfDue(deps)).toBe(false);
      expect(syncDeps.getTransactions).not.toHaveBeenCalled();
      expect(store.has('eb-last-auto-sync')).toBe(false);
      expect(store.has('eb-sync-log')).toBe(false);
    });

    it('logs nothing when the only one is archived while its bank answers', async () => {
      const { deps, store, syncDeps } = setup();
      deps.createSyncDeps = vi.fn(async () => ({ ...syncDeps, absenceOf: async () => 'archived' }) as never);
      expect(await autoSyncIfDue(deps)).toBe(true);
      expect(syncDeps.importActivities).not.toHaveBeenCalled();
      expect(store.has('eb-sync-log')).toBe(false);
      expect(JSON.parse(store.get('eb-connections')!)).toEqual([conn('a')]);
    });
  });

  it('waits with no account to sync, without reading the credentials: no run, no log entry', async () => {
    const paused = conn('a');
    paused.accounts[0].syncEnabled = false;
    const { deps, store } = setup({ connections: [paused] });
    expect(await autoSyncIfDue(deps)).toBe(false);
    expect(deps.createSyncDeps).not.toHaveBeenCalled();
    expect(store.has('eb-last-auto-sync')).toBe(false);
    expect(store.has('eb-sync-log')).toBe(false);
  });

  it('waits while api.enablebanking.com is known to be unapproved: no run, no log entry, no call', async () => {
    const { deps, store } = setup({ lastRun: Date.parse('2026-11-27T00:00:00Z') });
    deps.apiHostBlocked = vi.fn(async () => true);
    const watcher = vi.fn();
    const stop = watchAutoSync(watcher);
    try {
      expect(await autoSyncIfDue(deps)).toBe(false);
    } finally {
      stop();
    }

    expect(deps.createSyncDeps).not.toHaveBeenCalled();
    expect(store.get('eb-last-auto-sync')).toBe(String(Date.parse('2026-11-27T00:00:00Z')));
    expect(store.has('eb-sync-log')).toBe(false);
    expect(watcher).not.toHaveBeenCalled();
  });

  it('syncs once the host is approved, or while the approvals are unknown', async () => {
    for (const blocked of [false, undefined]) {
      const { deps, store } = setup();
      deps.apiHostBlocked = blocked === undefined ? undefined : vi.fn(async () => blocked);
      expect(await autoSyncIfDue(deps)).toBe(true);
      expect(store.has('eb-last-auto-sync')).toBe(true);
    }
  });

  it('still fails when Wealthfolio cannot get the sync ready for another reason', async () => {
    const { deps, store } = setup();
    deps.createSyncDeps = vi.fn(async () => Promise.reject(new Error('Unknown addon host API method')));

    await expect(autoSyncIfDue(deps)).rejects.toThrow('Unknown addon host API method');
    expect(store.has('eb-last-auto-sync')).toBe(false);
  });
});

describe('autoSyncIfDue in two tabs', () => {
  const CLAIM = 'eb-auto-sync-claim';

  /** Two loads of the module on one storage, as two tabs of Wealthfolio web. */
  async function twoTabs(opts?: Parameters<typeof setup>[0]) {
    const world = setup(opts);
    const { store, deps } = world;
    const storage = { ...deps.storage, delete: async (k: string) => void store.delete(k) };
    const waits: Array<() => void> = [];
    const load = async (id: string, wait: (ms: number) => Promise<void>) => {
      vi.resetModules();
      const { autoSyncIfDue: run } = await import('./auto-sync');
      const claim = autoSyncClaim({ storage, now: () => deps.now(), id, wait });
      return { claim, run: (over: Partial<AutoSyncDeps> = {}) => run({ ...deps, storage, claim, ...over }) };
    };
    const held = () => new Promise<void>((r) => waits.push(r));
    return { ...world, storage, load, held, waits, entries: () => JSON.parse(store.get('eb-sync-log') ?? '[]') };
  }

  /** The bank answers once `release` is called. */
  function slowBank(syncDeps: ReturnType<typeof setup>['syncDeps']) {
    let release!: () => void;
    const answered = new Promise<void>((r) => (release = r));
    syncDeps.getTransactions.mockImplementation(async () => {
      await answered;
      return [];
    });
    return release;
  }

  it('asks each bank once when a second tab opens during a pass', async () => {
    const { load, syncDeps, store, entries } = await twoTabs();
    const release = slowBank(syncDeps);
    const [a, b] = [await load('a', async () => {}), await load('b', async () => {})];
    const first = a.run();
    try {
      await vi.waitFor(() => expect(syncDeps.getTransactions).toHaveBeenCalled());
      expect(await b.run()).toBe(false);
    } finally {
      release();
    }
    expect(await first).toBe(true);
    expect(await b.run()).toBe(false);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
    expect(entries()).toHaveLength(1);
    expect(store.has(CLAIM)).toBe(false);
  });

  it('asks each bank once when two tabs start at the same moment', async () => {
    const { load, held, waits, syncDeps, store, entries } = await twoTabs();
    const [a, b] = [await load('a', held), await load('b', held)];
    const both = Promise.all([a.run(), b.run()]);
    await vi.waitFor(() => expect(waits).toHaveLength(2));
    waits.forEach((go) => go());
    expect((await both).filter(Boolean)).toHaveLength(1);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
    expect(entries()).toHaveLength(1);
    expect(store.has(CLAIM)).toBe(false);
  });

  it('runs nothing when the other tab ended its pass while this one got ready', async () => {
    const { load, deps, syncDeps, store, entries } = await twoTabs();
    const [a, b] = [await load('a', async () => {}), await load('b', async () => {})];
    const createSyncDeps = async () => {
      expect(await a.run()).toBe(true);
      return deps.createSyncDeps();
    };
    expect(await b.run({ createSyncDeps })).toBe(false);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
    expect(entries()).toHaveLength(1);
    expect(store.has(CLAIM)).toBe(false);
  });

  it('syncs the banks as they are once the claim is confirmed', async () => {
    const { load, held, waits, syncDeps, store } = await twoTabs();
    const { run } = await load('a', held);
    const pass = run();
    await vi.waitFor(() => expect(waits).toHaveLength(1));
    store.set('eb-connections', JSON.stringify([conn('b')]));
    waits[0]();
    expect(await pass).toBe(true);
    expect(syncDeps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['b-u']);
  });

  it('leaves no claim behind when the last bank goes while it is confirmed', async () => {
    const { load, held, waits, store } = await twoTabs();
    const { run } = await load('a', held);
    const pass = run();
    await vi.waitFor(() => expect(waits).toHaveLength(1));
    store.set('eb-connections', '[]');
    waits[0]();
    expect(await pass).toBe(false);
    expect(store.has(CLAIM)).toBe(false);
    expect(store.has('eb-last-auto-sync')).toBe(false);
  });

  it.each<[string, Partial<AutoSyncDeps>, Parameters<typeof setup>[0]?]>([
    ['turned off', {}, { settings: { autoSync: false } }],
    ['no bank', {}, { connections: [] }],
    ['the host not approved', { apiHostBlocked: async () => true }],
    // From the modules this tab loaded, which know their own errors alone.
    [
      'no credentials',
      { createSyncDeps: async () => Promise.reject(new (await import('./token')).MissingCredentialsError()) },
    ],
    [
      'the accounts unread',
      { createSyncDeps: async () => Promise.reject(new (await import('./sync')).AccountsUnreadError()) },
    ],
  ])('claims nothing while it waits: %s', async (_name, over, opts) => {
    const { load, storage, store } = await twoTabs(opts);
    const set = vi.spyOn(storage, 'set');
    const { run } = await load('a', async () => {});
    expect(await run(over)).toBe(false);
    expect(set).not.toHaveBeenCalled();
    expect(store.has(CLAIM)).toBe(false);
  });

  it('takes its claim back after a pass that failed', async () => {
    const { load, storage, store } = await twoTabs();
    const set = storage.set;
    storage.set = async (k, v) => {
      if (k === 'eb-connections') throw new Error('Storage is full');
      await set(k, v);
    };
    const { run } = await load('a', async () => {});
    await expect(run()).rejects.toThrow('Storage is full');
    expect(store.has(CLAIM)).toBe(false);
  });

  const ofOneBank: Connection = {
    ...conn('a'),
    accounts: ['a', 'b', 'c'].map((id) => ({ ...conn(id).accounts[0]! })),
  };
  it.each([
    ['of several banks', [conn('a'), conn('b'), conn('c')]],
    ['of several accounts of one bank', [ofOneBank]],
  ])('keeps its claim during a pass %s longer than it lasts', async (_what, connections) => {
    const { load, deps, syncDeps, store } = await twoTabs({ connections });
    let now = deps.now();
    deps.now = () => now;
    const [a, b] = [await load('a', async () => {}), await load('b', async () => {})];
    const others: boolean[] = [];
    syncDeps.getTransactions.mockImplementation(async () => {
      now += 6 * 60_000;
      others.push(await b.run());
      return [];
    });
    expect(await a.run()).toBe(true);
    expect(others).toEqual([false, false, false]);
    expect(store.has(CLAIM)).toBe(false);
  });

  it('runs as before while storage refuses the claim', async () => {
    const { load, storage, syncDeps, entries } = await twoTabs();
    const { get, set } = storage;
    storage.get = async (k) => (k === CLAIM ? Promise.reject(new Error('locked')) : get(k));
    storage.set = async (k, v) => (k === CLAIM ? Promise.reject(new Error('locked')) : set(k, v));
    const { run } = await load('a', async () => {});
    expect(await run()).toBe(true);
    expect(syncDeps.getTransactions).toHaveBeenCalledTimes(1);
    expect(entries()).toHaveLength(1);
  });
});

describe('countAsAutoRun', () => {
  const store = (value: string | null) => ({ get: vi.fn(async () => value), set: vi.fn(async () => {}) });

  it('records a sync as the last pass, so the next one waits for its interval', async () => {
    const storage = store(null);
    expect(await countAsAutoRun(storage, 1_000)).toBe(1_000);
    expect(storage.set).toHaveBeenCalledExactlyOnceWith('eb-last-auto-sync', '1000');
  });

  it('never moves a later pass back', async () => {
    const storage = store('2000');
    expect(await countAsAutoRun(storage, 1_000)).toBe(2_000);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('never moves back a pass that ends while the last one is read', async () => {
    const { deps, store: data, syncDeps } = setup();
    let answer!: () => void;
    syncDeps.getTransactions.mockImplementation(async () => {
      await new Promise<void>((r) => (answer = r));
      return [];
    });
    const pass = autoSyncIfDue(deps);
    await vi.waitFor(() => expect(syncDeps.getTransactions).toHaveBeenCalled());
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const reading = vi.fn();
    const slow = {
      ...deps.storage,
      get: async (key: string) => {
        const value = await deps.storage.get(key);
        reading();
        await held;
        return value;
      },
    };
    const counted = countAsAutoRun(slow, deps.now() - 1_000);
    try {
      await vi.waitFor(() => expect(reading).toHaveBeenCalled());
      answer();
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      release();
    }
    await Promise.all([pass, counted]);
    expect(data.get('eb-last-auto-sync')).toBe(String(deps.now()));
  });
});
