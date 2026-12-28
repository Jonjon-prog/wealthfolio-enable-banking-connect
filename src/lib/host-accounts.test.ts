import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { resumeAll } from './bank';
import {
  linkedAccountIds,
  readHostAccounts,
  resumed,
  sameAbsent,
  unseen,
  withAbsent,
  withoutDeadLink,
  type HostAccount,
} from './host-accounts';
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

  it('compares with an archived account when none is active: a passing fault proves no deletion', async () => {
    const deps = host([OLD]);
    expect(await absentOf(deps, ['wf-gone'])).toEqual({ 'wf-gone': 'deleted' });
    expect(deps.checkImport.mock.calls[0][0].map((r) => r.accountId)).toEqual(['wf-gone', 'wf-old']);
    deps.checkImport.mockImplementation(async (rows) =>
      rows.map((row) => ({ ...row, isValid: false, errors: { general: ['database is locked'] } })),
    );
    expect(await absentOf(deps, ['wf-gone'])).toEqual({ 'wf-gone': 'unknown' });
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

  it('shows a deleted account to link, with its import start and its last sync, without what else came of the link', () => {
    const [shown, untouched] = view('deleted').accounts;
    expect(shown).toEqual({
      uid: 'u',
      name: 'JANE',
      currency: 'EUR',
      iban: 'FR76',
      importFrom: '2026-06-01',
      lastSyncedOn: '2026-12-01',
      lastSyncedAt: 5,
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

describe('resumed', () => {
  const paused = (uid: string, accountId: string): LinkedAccount => ({
    uid,
    name: uid,
    currency: 'EUR',
    accountId,
    syncEnabled: false,
  });
  const list: Connection[] = [
    {
      sessionId: 's',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [paused('a', 'wf-main'), paused('b', 'wf-old'), paused('c', 'wf-gone')],
    },
  ];
  const absent = new Map([
    ['wf-old', 'archived'],
    ['wf-gone', 'deleted'],
  ] as const);

  it('lifts the pauses of the accounts there, and writes nothing else', () => {
    const [{ accounts }] = resumed(list, absent, resumeAll);
    expect(accounts).toEqual([
      { ...paused('a', 'wf-main'), syncEnabled: true },
      list[0].accounts[1],
      list[0].accounts[2],
    ]);
  });

  it('is held back by an account there that syncs, not by one archived that is not paused', () => {
    const active = (accountId: string) => [
      {
        ...list[0],
        accounts: list[0].accounts.map((a) => (a.accountId === accountId ? { ...a, syncEnabled: true } : a)),
      },
    ];
    expect(resumed(active('wf-old'), absent, resumeAll)[0].accounts[0].syncEnabled).toBe(true);
    expect(
      resumed(
        [{ ...list[0], accounts: [...list[0].accounts, { ...paused('d', 'wf-2'), syncEnabled: true }] }],
        absent,
        resumeAll,
      )[0].accounts[0].syncEnabled,
    ).toBe(false);
  });
});

describe('withoutDeadLink', () => {
  const dead: LinkedAccount = {
    uid: 'u',
    name: 'JANE',
    currency: 'EUR',
    accountId: 'wf-gone',
    syncEnabled: false,
    importFrom: '2026-06-01',
    lastSyncedAt: 5,
  };
  const list: Connection[] = ['s', 't'].map((sessionId) => ({
    sessionId,
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-06-01T00:00:00Z',
    accounts: [dead, { ...dead, uid: 'v' }],
  }));

  it('leaves of the account linked again its start alone, and touches no other', () => {
    const [first, second] = withoutDeadLink(list, 's', 'u', new Map([['wf-gone', 'deleted']]));
    expect(first.accounts).toEqual([
      { uid: 'u', name: 'JANE', currency: 'EUR', importFrom: '2026-06-01' },
      list[0].accounts[1],
    ]);
    expect(second).toBe(list[1]);
  });

  it.each(['archived', 'unknown'] as const)('keeps the link of an account %s', (why) => {
    expect(withoutDeadLink(list, 's', 'u', new Map([['wf-gone', why]]))).toEqual(list);
  });
});

describe('sameAbsent, unseen', () => {
  it('tells a change of the accounts absent, or of the reason', () => {
    const old = new Map([['wf-old', 'archived']] as const);
    expect(sameAbsent(old, new Map([['wf-old', 'archived']]))).toBe(true);
    expect(sameAbsent(old, new Map([['wf-old', 'deleted']]))).toBe(false);
    expect(sameAbsent(old, new Map())).toBe(false);
    expect(sameAbsent(new Map(), old)).toBe(false);
  });

  it('tells a linked account the last read did not look for', () => {
    const read = { accounts: [MAIN, OLD], absent: new Map([['wf-gone', 'deleted']] as const) };
    expect(unseen(read, ['wf-main', 'wf-gone'])).toBe(false);
    expect(unseen(read, ['wf-main', 'wf-new'])).toBe(true);
    // Known as archived, but not looked at as a linked one.
    expect(unseen(read, ['wf-main', 'wf-old'])).toBe(true);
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
