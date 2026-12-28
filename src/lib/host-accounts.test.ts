import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { linkedAccountIds, readHostAccounts, withAbsent, type HostAccount } from './host-accounts';
import { accountState, isSyncing, type Connection, type LinkedAccount } from './state';

const MAIN: HostAccount = { id: 'wf-main', name: 'Main', accountType: 'CASH', isArchived: false };
const OLD: HostAccount = { id: 'wf-old', name: 'Old', accountType: 'CASH', isArchived: true };
const refusal = { general: ['Validation failed: Record not found'] };

/** Wealthfolio 3.14.1: `existing` accounts, archived ones given only when asked for, unless `ignoresArgument`. */
function host(existing: HostAccount[], { ignoresArgument = false } = {}) {
  const getAll = vi.fn(async (includeArchived?: boolean) =>
    existing.filter((a) => !a.isArchived || (includeArchived === true && !ignoresArgument)),
  );
  const checkImport = vi.fn(async (rows: ActivityImport[]) =>
    rows.map((row) =>
      existing.some((a) => a.id === row.accountId) ? { ...row, id: 'x' } : { ...row, isValid: false, errors: refusal },
    ),
  );
  return { getAll, checkImport };
}
const absentOf = async (deps: Parameters<typeof readHostAccounts>[0], linked: string[]) =>
  Object.fromEntries((await readHostAccounts(deps, linked)).absent);

describe('readHostAccounts', () => {
  it('knows an archived account from the list alone, and asks nothing more for the others', async () => {
    const deps = host([MAIN, OLD]);
    const read = await readHostAccounts(deps, ['wf-main', 'wf-old']);
    expect(deps.getAll).toHaveBeenCalledExactlyOnceWith(true);
    expect(read.accounts).toEqual([MAIN, OLD]);
    expect(Object.fromEntries(read.absent)).toEqual({ 'wf-old': 'archived' });
    expect(deps.checkImport).not.toHaveBeenCalled();
  });

  it('says nothing of an archived account no bank account feeds', async () => {
    expect(await absentOf(host([MAIN, OLD]), ['wf-main'])).toEqual({});
  });

  it('knows a deleted account once Wealthfolio refuses it alone, beside one it accepts', async () => {
    const deps = host([MAIN]);
    expect(await absentOf(deps, ['wf-main', 'wf-gone'])).toEqual({ 'wf-gone': 'deleted' });
    expect(deps.checkImport).toHaveBeenCalledTimes(1);
    expect(deps.checkImport.mock.calls[0][0].map((r) => r.accountId)).toEqual(['wf-gone', 'wf-main']);
  });

  it('never takes an archived account for a deleted one on a Wealthfolio that ignores the argument', async () => {
    expect(await absentOf(host([MAIN, OLD], { ignoresArgument: true }), ['wf-old', 'wf-gone'])).toEqual({
      'wf-old': 'archived',
      'wf-gone': 'deleted',
    });
  });

  it('goes by the refusal alone when Wealthfolio has no other account', async () => {
    const deps = host([]);
    expect(await absentOf(deps, ['wf-gone'])).toEqual({ 'wf-gone': 'deleted' });
    expect(deps.checkImport.mock.calls[0][0]).toHaveLength(1);
  });

  it('gives the check a row that no account refuses and that says nothing of the user', async () => {
    const deps = host([MAIN]);
    await readHostAccounts(deps, ['wf-gone']);
    expect(deps.checkImport.mock.calls[0][0][0]).toEqual({
      accountId: 'wf-gone',
      activityType: 'WITHDRAWAL',
      date: '2026-01-01',
      symbol: '',
      amount: 1,
      currency: 'EUR',
      isValid: true,
      isDraft: false,
    });
  });

  it.each<[string, (rows: ActivityImport[]) => unknown]>([
    ['refuses the account that exists too', (rows) => rows.map((r) => ({ ...r, isValid: false, errors: refusal }))],
    [
      'refuses it for something else',
      (rows) => rows.map((r) => (r.accountId === 'wf-main' ? r : { ...r, errors: { accountId: ['No such account'] } })),
    ],
    [
      'refuses it for something else as well',
      (rows) => rows.map((r) => (r.accountId === 'wf-main' ? r : { ...r, errors: { ...refusal, date: ['Bad'] } })),
    ],
    ['calls it invalid without a reason', (rows) => rows.map((r) => ({ ...r, isValid: r.accountId === 'wf-main' }))],
    ['answers fewer rows', (rows) => rows.slice(1)],
    ['answers for other accounts', (rows) => [...rows].reverse()],
    ['answers something else', () => undefined],
    ['answers empty rows', (rows) => rows.map(() => null)],
    [
      'cannot check',
      () => {
        throw new Error('Database is locked');
      },
    ],
  ])('leaves a doubt when Wealthfolio %s', async (_, answer) => {
    const deps = { ...host([MAIN]), checkImport: async (rows: ActivityImport[]) => answer(rows) as ActivityImport[] };
    expect(await absentOf(deps, ['wf-gone'])).toEqual({ 'wf-gone': 'unknown' });
  });

  it('says nothing of an account linked while the list was read', async () => {
    const linked = ['wf-main'];
    const deps = host([MAIN]);
    deps.getAll.mockImplementation(async () => {
      linked.push('wf-new');
      return [MAIN];
    });
    expect(await absentOf(deps, linked)).toEqual({});
  });

  it('fails when the accounts cannot be read, or are no list, rather than tell them all deleted', async () => {
    const busy = { ...host([]), getAll: async () => Promise.reject(new Error('Database is locked')) };
    await expect(readHostAccounts(busy, ['wf-main'])).rejects.toThrow('Database is locked');
    const odd = { ...host([]), getAll: async () => undefined as unknown as HostAccount[] };
    await expect(readHostAccounts(odd, ['wf-main'])).rejects.toThrow();
  });
});

describe('withAbsent', () => {
  const account: LinkedAccount = {
    uid: 'u',
    name: 'JANE',
    currency: 'EUR',
    iban: 'FR76',
    accountId: 'wf-old',
    syncEnabled: false,
    importFrom: '2026-06-01',
    lastSyncedOn: '2026-12-01',
    lastSyncedAt: 5,
    lastResult: { at: 5, accountId: 'wf-old', imported: 1 },
    credentialsVerdict: { refusedAt: 4 },
    wholeRead: { on: '2026-12-01', at: 5 },
  };
  const other: LinkedAccount = { uid: 'v', name: 'JOHN', currency: 'EUR', accountId: 'wf-main' };
  const list = (): Connection[] => [
    {
      sessionId: 's',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [account, other],
    },
  ];
  const view = (absent: 'archived' | 'deleted' | 'unknown') => withAbsent(list(), new Map([['wf-old', absent]]))[0];

  it('gives the very list back when every account is there', () => {
    const connections = list();
    expect(withAbsent(connections, new Map())).toBe(connections);
    expect(withAbsent(connections, new Map([['wf-elsewhere', 'deleted']]))).toBe(connections);
  });

  it.each(['archived', 'unknown'] as const)('keeps the link of an account %s, which syncs no more', (absent) => {
    const active = withAbsent(
      [{ ...list()[0], accounts: [{ ...account, syncEnabled: true }] }],
      new Map([['wf-old', absent]]),
    )[0].accounts[0];
    expect(active).toEqual({ ...account, syncEnabled: true, absent });
    expect(accountState(active)).toBe('linked');
    expect(isSyncing(active)).toBe(false);
    expect(isSyncing(other)).toBe(true);
  });

  it('shows a deleted account to link, with its import start and without what came of the link', () => {
    const [shown, untouched] = view('deleted').accounts;
    expect(shown).toEqual({
      uid: 'u',
      name: 'JANE',
      currency: 'EUR',
      iban: 'FR76',
      importFrom: '2026-06-01',
      absent: 'deleted',
    });
    expect(accountState(shown)).toBe('toLink');
    expect(untouched).toBe(other);
  });

  it('changes nothing of the list it is given', () => {
    const connections = list();
    withAbsent(connections, new Map([['wf-old', 'deleted']]));
    expect(connections).toEqual(list());
  });
});

describe('linkedAccountIds', () => {
  it('gives each linked Wealthfolio account once', () => {
    const accounts: LinkedAccount[] = [
      { uid: '1', name: 'A', currency: 'EUR', accountId: 'wf-1' },
      { uid: '2', name: 'B', currency: 'EUR', accountId: 'wf-1' },
      { uid: '3', name: 'C', currency: 'EUR' },
      { uid: '4', name: 'D', currency: 'EUR', ignored: true },
    ];
    const bank = { sessionId: 's', aspsp: { name: 'Bank', country: 'FR' }, validUntil: '2027-06-01T00:00:00Z' };
    expect(linkedAccountIds([{ ...bank, accounts }])).toEqual(['wf-1']);
  });
});
