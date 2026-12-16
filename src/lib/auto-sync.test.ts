import { describe, expect, it, vi } from 'vitest';
import { autoSyncIfDue, watchAutoSync, type AutoSyncDeps } from './auto-sync';
import type { LogEntry } from './log';
import { ApiError } from './client';
import { AddonError, msg } from './message';
import { DEFAULT_SETTINGS } from './settings';
import type { Connection } from './state';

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
    expect(a.accounts[0].lastResult).toEqual({ at: expect.any(Number), accountId: 'wf-a', imported: 0 });
    expect(b.accounts[0].lastResult).toEqual({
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

  it('puts the error messages in the log entry so a failure can be diagnosed', async () => {
    const { deps, store, syncDeps } = setup();
    syncDeps.getTransactions.mockRejectedValue(new Error('Enable Banking GET /accounts failed (429): rate limited'));

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.ok).toBe(false);
    expect(entry.detail).toBe(
      'Could not sync 1 account: a (A). Enable Banking GET /accounts failed (429): rate limited (new: 0)',
    );
  });

  it('names the bank and the account, explains the answer and keeps the call, its ids and cursor aside', async () => {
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
    expect(entry.detail).toBe(
      'Could not sync 1 account: BoursoBank (A). The bank did not answer Enable Banking, or refused the request. It may be unavailable for a while, or its consent may have been replaced by another connection to the same bank. Try again later; if it keeps failing, renew the consent for this bank. Details: error 400, Error interacting with ASPSP (new: 0)',
    );
    expect(store.get('eb-sync-log')).not.toMatch(/BoursoBank-u|cursor-secret|\/accounts/);
    expect(deps.log).toHaveBeenCalledWith(
      'Auto sync failed for BoursoBank, A: The bank did not answer Enable Banking, or refused the request. It may be unavailable for a while, or its consent may have been replaced by another connection to the same bank. Try again later; if it keeps failing, renew the consent for this bank. Details: error 400, Error interacting with ASPSP [GET /accounts/{id}/transactions (400)]',
    );
  });

  it('logs one error when every account of a bank fails for the same reason', async () => {
    const twoAccounts = conn('a');
    twoAccounts.accounts.push({ uid: 'a-u2', name: 'B', currency: 'EUR', accountId: 'wf-a2' });
    const { deps, syncDeps, store } = setup({ connections: [twoAccounts] });
    syncDeps.getTransactions.mockRejectedValue(new Error('Addon network host is not allowed'));

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    expect(entry.detail.match(/not allowed/g)).toHaveLength(1);
  });

  it('tells one cause once and names every bank and account it stopped', async () => {
    const wording = msg('errors.unreachable');
    const { deps, syncDeps, store } = setup({ connections: [conn('a'), conn('b')] });
    syncDeps.getTransactions.mockRejectedValue(new AddonError(wording));

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    const accounts = [
      msg('errors.bankAccounts', { bank: 'a', accounts: ['A'] }),
      msg('errors.bankAccounts', { bank: 'b', accounts: ['A'] }),
    ];
    expect(entry.wording?.detail).toEqual(
      msg('log.autoFailed', {
        errors: [msg('errors.syncFailed', { count: 2, accounts, problem: wording })],
        imported: 0,
      }),
    );
  });

  it('keeps the bank name when only one bank got no answer', async () => {
    const wording = msg('errors.unreachable');
    const { deps, syncDeps, store } = setup({ connections: [conn('a'), conn('b')] });
    syncDeps.getTransactions.mockImplementation(async (uid: string) => {
      if (uid === 'a-u') throw new AddonError(wording);
      return [];
    });

    await autoSyncIfDue(deps);

    const [entry] = JSON.parse(store.get('eb-sync-log')!) as LogEntry[];
    const accounts = [msg('errors.bankAccounts', { bank: 'a', accounts: ['A'] })];
    expect(entry.wording?.detail).toEqual(
      msg('log.autoFailed', {
        errors: [msg('errors.syncFailed', { count: 1, accounts, problem: wording })],
        imported: 0,
      }),
    );
  });
});
