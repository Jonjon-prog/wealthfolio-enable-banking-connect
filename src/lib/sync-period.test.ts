import { describe, expect, it, vi } from 'vitest';
import { ApiError, TransactionsPeriodError } from './client';
import { formatEnglish } from './message';
import type { Connection } from './state';
import { syncConnection, type SyncDeps } from './sync';

const connection = (account: Partial<Connection['accounts'][number]> = {}): Connection => ({
  sessionId: 's',
  aspsp: { name: 'Bank', country: 'FR' },
  validUntil: '2027-06-01T00:00:00Z',
  accounts: [{ uid: 'u', name: 'A', currency: 'EUR', accountId: 'wf', lastSyncedOn: '2026-07-08', ...account }],
});

const deps = (getTransactions: SyncDeps['getTransactions']): SyncDeps => ({
  getTransactions,
  getActivities: vi.fn(async () => []),
  checkImport: vi.fn(async (rows) => rows),
  importActivities: vi.fn(async () => ({ summary: { imported: 0, duplicates: 0, skipped: 0 } })),
  today: () => '2026-11-27',
  now: () => 1_700_000_000_000,
});

const periodError = () =>
  new TransactionsPeriodError({
    status: 422,
    method: 'GET',
    path: '/accounts/u/transactions?transaction_status=BOOK',
    apiMessage: 'Wrong transactions period requested',
  });

describe('a bank that refuses the requested period', () => {
  it('falls back to the period the bank picks itself', async () => {
    const getTransactions = vi.fn().mockRejectedValueOnce(periodError()).mockResolvedValueOnce([]);
    const result = await syncConnection(connection(), deps(getTransactions));

    expect(getTransactions).toHaveBeenNthCalledWith(1, 'u', { strategy: 'longest' });
    expect(getTransactions).toHaveBeenNthCalledWith(2, 'u', {});
    expect(getTransactions).toHaveBeenCalledTimes(2);
    expect(result.reports[0]).toMatchObject({ uid: 'u', limited: true });
    expect(result.reports[0].failure).toBeUndefined();
    expect(result.outcomes[0].lastSyncedOn).toBe('2026-11-27');
  });

  it.each([
    ['nothing from before its start date', ['2026-12-01'], true],
    [
      'a transaction from before its start date, so nothing it imports is missing',
      ['2026-11-30', '2026-12-01'],
      undefined,
    ],
  ])('counts the history as limited by what the account would have imported: %s', async (_name, days, limited) => {
    const given = days.map((day) => ({
      entry_reference: day,
      transaction_amount: { amount: '1.00', currency: 'EUR' },
      credit_debit_indicator: 'DBIT',
      booking_date: day,
    }));
    const getTransactions = vi.fn().mockRejectedValueOnce(periodError()).mockResolvedValueOnce(given);
    const result = await syncConnection(connection({ importFrom: '2026-12-01' }), deps(getTransactions));

    expect(result.reports[0].failure).toBeUndefined();
    expect(result.reports[0].limited).toBe(limited);
  });

  it('reports a refused period when even the bank default is refused', async () => {
    const getTransactions = vi.fn().mockRejectedValue(periodError());
    const result = await syncConnection(connection(), deps(getTransactions));

    expect(getTransactions).toHaveBeenCalledTimes(2);
    expect(formatEnglish(result.reports[0].failure!.error)).toBe(
      'Enable Banking answered with error 422. Details: Wrong transactions period requested',
    );
    expect(result.outcomes.map((o) => o.result)).toEqual([
      {
        at: expect.any(Number),
        accountId: 'wf',
        failure: { cause: 'period', status: 422, apiMessage: 'Wrong transactions period requested' },
      },
    ]);
    expect(result.outcomes[0]).not.toHaveProperty('lastSyncedOn');
  });

  it('does not retry other failures', async () => {
    const getTransactions = vi.fn().mockRejectedValue(new Error('Enable Banking GET failed (500): boom'));
    const result = await syncConnection(connection(), deps(getTransactions));

    expect(getTransactions).toHaveBeenCalledTimes(1);
    expect(result.reports[0].failure?.error).toMatch(/boom/);
    expect(result.reports[0].limited).toBeUndefined();
  });

  // Asking again for a shorter period cannot bring back a consent the bank no longer honors.
  it('does not retry a bank that did not answer Enable Banking', async () => {
    const aspsp = new ApiError({
      status: 400,
      method: 'GET',
      path: '/accounts/u/transactions?transaction_status=BOOK&strategy=longest',
      apiMessage: 'Error interacting with ASPSP',
      apiCode: 'ASPSP_ERROR',
    });
    const getTransactions = vi.fn().mockRejectedValue(aspsp);
    const result = await syncConnection(connection(), deps(getTransactions));

    expect(getTransactions).toHaveBeenCalledTimes(1);
    expect(result.reports[0].limited).toBeUndefined();
    expect(result.reports[0].failure?.error).toMatchObject({ key: 'errors.apiExplained' });
  });

  it('does not flag an account that was fine the first time', async () => {
    const getTransactions = vi.fn().mockResolvedValue([]);
    const result = await syncConnection(connection(), deps(getTransactions));
    expect(result.reports[0].limited).toBeUndefined();
  });
});
