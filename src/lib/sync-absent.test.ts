import { describe, expect, it, vi } from 'vitest';
import { wealthfolio } from '../test-utils/wealthfolio';
import { LEGACY_SOURCE_PREFIX } from './addon-id';
import { linkedAccountIds, readHostAccounts, withAbsent } from './host-accounts';
import type { Connection, LinkedAccount } from './state';
import { recordSyncs, syncConnection, type SyncDeps } from './sync';

const tx = (entry_reference: string, booking_date: string) => ({
  entry_reference,
  transaction_amount: { amount: '5.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT' as const,
  booking_date,
  remittance_information: [`Paid on ${booking_date}`],
});

/** A bank account that feeds `wf`, beside another Wealthfolio account, and syncs as the addon runs them. */
function setup({ ignoresArgument = false, account = {} }: { ignoresArgument?: boolean; account?: object } = {}) {
  const wf = { id: 'wf', name: 'Main', accountType: 'CASH', isArchived: false };
  const accounts = [wf, { id: 'wf-2', name: 'Other', accountType: 'CASH', isArchived: false }];
  const host = wealthfolio(accounts, { ignoresArgument });
  const bank = { given: [] as ReturnType<typeof tx>[] };
  const getTransactions = vi.fn(async (): Promise<unknown[]> => bank.given);
  const linked: LinkedAccount = { uid: 'u', name: 'JANE', currency: 'EUR', accountId: 'wf', ...account };
  let list: Connection[] = [
    {
      sessionId: 's',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [linked],
    },
  ];
  const sync = async (day: string, recent = false) => {
    const { absent } = await readHostAccounts(host, linkedAccountIds(list));
    const deps: SyncDeps = {
      ...host,
      getTransactions,
      getActivities: async (id) => (await host.getActivities(id)) as never,
      absenceOf: async (id) => (await readHostAccounts(host, [id])).absent.get(id),
      today: () => day,
      now: () => Date.parse(day),
    };
    const result = await syncConnection(withAbsent(list, absent)[0], deps, undefined, recent);
    list = recordSyncs(list, result.outcomes, Date.parse(day));
    return result;
  };
  return {
    host,
    wf,
    bank,
    sync,
    getTransactions,
    account: () => list[0].accounts[0],
    remove: () => accounts.splice(accounts.indexOf(wf), 1),
    days: () => host.held.map((h) => h.date.slice(0, 10)).sort(),
  };
}

describe.each([false, true])('a sync into an archived account (Wealthfolio ignores the argument: %s)', (ignores) => {
  it('asks the bank for nothing, imports nothing and records nothing', async () => {
    const s = setup({ ignoresArgument: ignores });
    s.wf.isArchived = true;
    s.bank.given = [tx('a', '2026-12-01')];
    const before = s.account();
    expect(await s.sync('2026-12-02')).toEqual({ outcomes: [], reports: [], stopped: [] });
    expect(s.getTransactions).not.toHaveBeenCalled();
    expect(s.days()).toEqual([]);
    expect(s.account()).toEqual(before);
  });

  // Each reference below would lose or double a transaction in an import that sees no activity in the account.
  it.each([
    ['its reference repeated', 'R', 3],
    ['its reference repeated', 'R', 40],
    ['a reference of its own', 'U', 3],
  ])('loses and doubles nothing once restored: %s (%s), %i days later', async (_, ref, gap) => {
    const s = setup({ ignoresArgument: ignores, account: { importFrom: '2026-10-01' } });
    const day = (n: number) => new Date(Date.parse('2026-10-01') + n * 86_400_000).toISOString().slice(0, 10);
    const first = tx('R', day(0));
    s.bank.given = [first];
    await s.sync(day(1), true);
    s.wf.isArchived = true;
    s.bank.given = [tx(ref, day(gap)), first];
    await s.sync(day(gap + 1), true);
    expect(s.days()).toEqual([day(0)]);

    s.wf.isArchived = false;
    await s.sync(day(gap + 2), true);
    await s.sync(day(gap + 3), true);
    expect(s.days()).toEqual([day(0), day(gap)]);
    expect(s.account()).toMatchObject({ accountId: 'wf', importFrom: '2026-10-01', lastSyncedOn: day(gap + 3) });
  });

  it.each([
    [
      'sixty days before its last success, within a week of the last whole read',
      5,
      { strategy: 'default', dateFrom: '2026-10-03' },
    ],
    ['with the whole history after that', 12, { strategy: 'longest' }],
  ])('goes on once restored as after a pause: %s', async (_, restored, asked) => {
    const s = setup({ ignoresArgument: ignores });
    const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
    const before = [tx('old', '2026-01-05'), tx('a', '2026-12-01')];
    s.bank.given = before;
    await s.sync(day(2), true);
    s.wf.isArchived = true;
    s.bank.given = [tx('late', '2026-10-20'), tx('b', day(3)), ...before];
    await s.sync(day(4), true);
    s.wf.isArchived = false;
    await s.sync(day(restored), true);
    expect(s.getTransactions).toHaveBeenCalledTimes(2);
    expect(s.getTransactions).toHaveBeenLastCalledWith('u', asked);
    expect(s.days()).toEqual(['2026-01-05', '2026-10-20', '2026-12-01', '2026-12-03']);
  });
});

describe('a sync into an account archived or deleted while its bank answers', () => {
  const meanwhile = (change: (s: ReturnType<typeof setup>) => void) => {
    const s = setup();
    s.host.held.push({
      id: 'x',
      accountId: 'wf',
      sourceRecordId: `${LEGACY_SOURCE_PREFIX}a`,
      date: '2026-12-01',
      amount: '5.00',
      activityType: 'WITHDRAWAL',
    });
    s.getTransactions.mockImplementation(async () => {
      change(s);
      return [tx('a', '2026-12-01')];
    });
    return s;
  };

  it.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ['archived', (s) => (s.wf.isArchived = true)],
    ['deleted', (s) => s.remove()],
  ])('imports nothing into one %s, and records neither a success nor a failure', async (_, change) => {
    const s = meanwhile(change);
    const before = s.account();
    expect(await s.sync('2026-12-02')).toEqual({ outcomes: [], reports: [], stopped: ['u'] });
    expect(s.days()).toEqual(['2026-12-01']);
    expect(s.account()).toEqual(before);
  });

  it('fails the account when Wealthfolio cannot say, rather than import blindly', async () => {
    const s = meanwhile((all) => {
      all.host.getAll = async () => Promise.reject(new Error('Database is locked'));
    });
    const { outcomes, stopped } = await s.sync('2026-12-02');
    expect(outcomes).toMatchObject([{ uid: 'u', result: { failure: { cause: 'other' } } }]);
    expect(stopped).toEqual([]);
    expect(s.days()).toEqual(['2026-12-01']);
  });
});

describe('a sync into a deleted account', () => {
  it('asks the bank for nothing, and neither fails nor succeeds, even with nothing to import', async () => {
    const s = setup({ account: { importFrom: '2026-06-01', syncEnabled: true } });
    s.remove();
    const before = s.account();
    expect(await s.sync('2026-12-02')).toEqual({ outcomes: [], reports: [], stopped: [] });
    expect(s.getTransactions).not.toHaveBeenCalled();
    expect(s.account()).toEqual(before);
  });

  it('comes back with its link and its start when it was not deleted after all', async () => {
    const s = setup({ account: { importFrom: '2026-06-01' } });
    s.bank.given = [tx('a', '2026-12-01')];
    const checkImport = s.host.checkImport;
    const getAll = s.host.getAll;
    s.host.getAll = async () => [];
    s.host.checkImport = async (rows) => rows.map((r) => ({ ...r, errors: { general: ['Validation failed'] } }));
    await s.sync('2026-12-02');
    expect(s.days()).toEqual([]);
    Object.assign(s.host, { getAll, checkImport });
    await s.sync('2026-12-03');
    expect(s.days()).toEqual(['2026-12-01']);
    expect(s.account()).toMatchObject({ accountId: 'wf', importFrom: '2026-06-01' });
  });
});
