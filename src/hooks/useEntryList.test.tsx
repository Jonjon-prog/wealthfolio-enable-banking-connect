// @vitest-environment jsdom
import type { Account, AddonContext } from '@wealthfolio/addon-sdk';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, TransactionsPeriodError } from '../lib/client';
import { formatEnglish } from '../lib/message';
import type { Connection, LinkedAccount } from '../lib/state';
import { MissingCredentialsError } from '../lib/token';
import { useEntryList } from './useEntryList';

const getTransactions = vi.fn();
const createClient = vi.fn();
vi.mock('../lib/api-deps', () => ({ createClient: () => createClient() }));

const NOW = Date.parse('2026-12-15T11:40:00Z');
const HOUR = 3_600_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  getTransactions.mockReset();
  createClient.mockReset();
  createClient.mockImplementation(async () => ({ getTransactions }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: uid,
  currency: 'EUR',
  ...more,
});
const bank = (sessionId: string, accounts: LinkedAccount[], name = 'Bank A'): Connection => ({
  sessionId,
  aspsp: { name, country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts,
});
const tx = (ref: string, date = '2026-12-10') => ({
  entry_reference: ref,
  transaction_amount: { amount: '5.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: date,
});
const refused = (status: number, apiMessage = '') =>
  new ApiError({ status, method: 'GET', path: '/accounts/uid-secret/transactions', apiMessage });

/** Every request to a bank waits until the test answers it, in the order it likes. */
function heldBank() {
  const calls: Array<{ uid: string; options: object; answer: (value: unknown) => Promise<void> }> = [];
  getTransactions.mockImplementation(
    (uid: string, options: object) =>
      new Promise((resolve, reject) =>
        calls.push({
          uid,
          options,
          answer: (value) => act(async () => (value instanceof Error ? reject(value) : resolve(value))),
        }),
      ),
  );
  return calls;
}

interface Props {
  active: boolean;
  visit: unknown;
  connections: Connection[];
  apiHost?: { approved: boolean; readAt: number };
}

function open(connections: Connection[], more: Partial<Props> = {}) {
  const getAll = vi.fn(async (_accountId: string): Promise<object[]> => []);
  const warn = vi.fn();
  const onNoCredentials = vi.fn();
  const api = { activities: { getAll }, logger: { warn } } as unknown as AddonContext['api'];
  const accounts = [{ id: 'wf-1', name: 'Main', accountType: 'CASH' }] as unknown as Account[];
  let props: Props = { active: true, visit: undefined, connections, ...more };
  const hook = renderHook((p: Props) => useEntryList({ api, accounts, now: Date.now(), onNoCredentials, ...p }), {
    initialProps: props,
  });
  return {
    getAll,
    warn,
    onNoCredentials,
    list: () => hook.result.current,
    refs: () => hook.result.current.items.map((i) => i.ref),
    set: (next: Partial<Props>) => act(async () => hook.rerender((props = { ...props, ...next }))),
    settle: () => act(async () => {}),
  };
}

describe('useEntryList: what is asked', () => {
  it('asks for nothing until the page shows, then once for each account the addon reads', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const banks = [bank('s1', [account('a'), account('b', { ignored: true })])];
    const page = open(banks, { active: false });
    await page.settle();
    expect(getTransactions).not.toHaveBeenCalled();
    expect(page.getAll).not.toHaveBeenCalled();

    await page.set({ active: true });
    expect(getTransactions.mock.calls).toEqual([['a', { dateFrom: '2026-11-15' }]]);
    expect(page.refs()).toEqual(['1']);
  });

  it('shows the list kept in memory on coming back, and asks the banks again past an hour', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await page.set({ active: false });
    await page.set({ active: true });
    expect(getTransactions).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + HOUR);
    const calls = heldBank();
    await page.set({ visit: {} });
    expect(page.refs()).toEqual(['1']);
    expect(page.list().busy).toBe(true);
    expect(page.list().pending).toBe(false);
    await calls[0].answer([tx('2')]);
    expect(page.refs()).toEqual(['2']);
  });

  it('reads Wealthfolio again, not the banks, when the bank list is written, as a sync does', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const page = open([bank('s1', [account('a', { accountId: 'wf-1' })])]);
    await page.settle();
    expect(page.list().items[0].status).toBe('not-imported');
    page.getAll.mockResolvedValue([{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' }]);
    await page.set({ connections: [bank('s1', [account('a', { accountId: 'wf-1', lastSyncedAt: NOW })])] });
    expect(page.list().items[0].status).toBe('imported');
    expect(getTransactions).toHaveBeenCalledTimes(1);
  });

  it('asks once for a double click on Reload', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await calls[0].answer([]);
    await act(async () => {
      void page.list().reload();
      void page.list().reload();
    });
    expect(calls).toHaveLength(2);
    await calls[1].answer([tx('1')]);
    expect(page.list().busy).toBe(false);
  });

  it('calls no bank for a consent that has ended, a host not approved or missing credentials', async () => {
    const ended = { ...bank('s1', [account('a')]), validUntil: '2026-12-01T00:00:00Z' };
    const consent = open([ended]);
    await consent.settle();
    expect(consent.list().alerts.map((a) => a.action)).toEqual([{ kind: 'renew', sessionId: 's1' }]);

    const host = open([bank('s1', [account('a')])], { apiHost: { approved: false, readAt: NOW } });
    await host.settle();
    expect(host.list().alerts.map((a) => a.action)).toEqual([{ kind: 'addons' }]);

    createClient.mockRejectedValue(new MissingCredentialsError());
    const credentials = open([bank('s1', [account('a')])]);
    await credentials.settle();
    expect(credentials.list().alerts.map((a) => a.action)).toEqual([{ kind: 'settings' }]);
    expect(credentials.onNoCredentials).toHaveBeenCalled();
    expect(credentials.warn).not.toHaveBeenCalled();
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('takes the default period of a bank that refuses the one asked for, and says so', async () => {
    getTransactions.mockImplementation(async (_uid: string, options: { dateFrom?: string }) => {
      if (options.dateFrom) {
        throw new TransactionsPeriodError({ status: 422, method: 'GET', path: '/x', apiMessage: 'WRONG_PERIOD' });
      }
      return [tx('1')];
    });
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    expect(page.refs()).toEqual(['1']);
    expect(page.list().alerts).toEqual([]);
    expect(page.list().limited).toBeDefined();
  });

  it('never shows an amount that is no number, nor zero in its place', async () => {
    const as = (ref: string, amount: string) => ({ ...tx(ref), transaction_amount: { amount, currency: 'EUR' } });
    getTransactions.mockResolvedValue([
      as('1', 'five'),
      as('2', ''),
      as('3', '1,50'),
      as('4', '0.00'),
      as('5', '1.50'),
    ]);
    const page = open([bank('s1', [account('a', { name: 'JOINT' })])]);
    await page.settle();
    expect(page.list().items.map((i) => i.amount)).toEqual([-0, -1.5]);
    expect(formatEnglish(page.list().unreadable!)).toBe('3 unreadable transactions, not shown: Bank A (JOINT).');
  });

  it('shows the others when it cannot read a transaction, and says how many have no line', async () => {
    getTransactions.mockImplementation(async (uid: string) =>
      uid === 'a' ? [tx('1'), { ...tx('secret-reference'), transaction_amount: null }] : [null],
    );
    const page = open([bank('s1', [account('a', { name: 'JOINT' }), account('b', { name: 'CARD' })])]);
    await page.settle();
    expect(page.refs()).toEqual(['1']);
    expect(page.list().alerts).toEqual([]);
    expect(formatEnglish(page.list().unreadable!)).toBe(
      '2 unreadable transactions, not shown: Bank A (JOINT and CARD).',
    );
    // An answer all the same: the account has nothing to show, and is not told as one that never loaded.
    expect([...page.list().unloaded]).toEqual([]);
    expect(page.warn).not.toHaveBeenCalled();
  });
});

describe('useEntryList: answers in any order', () => {
  it('shows an account as soon as it answers, and the failure of another beside it', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a'), account('b')])]);
    await page.settle();
    expect(page.list().pending).toBe(true);
    await calls[0].answer([tx('1')]);
    expect(page.refs()).toEqual(['1']);
    expect(page.list().pending).toBe(true);
    await calls[1].answer(refused(400, 'Error interacting with ASPSP'));
    expect(page.refs()).toEqual(['1']);
    expect(page.list().pending).toBe(false);
    expect(page.list().alerts.map((a) => a.uids)).toEqual([['b']]);
  });

  it('keeps the answer of the period on screen when that of the one before ends last', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await act(async () => page.list().setDays(365));
    expect(calls.map((c) => c.options)).toEqual([{ dateFrom: '2026-11-15' }, { dateFrom: '2025-12-15' }]);
    await calls[1].answer([tx('old', '2026-01-10'), tx('1')]);
    expect(page.refs()).toEqual(['1', 'old']);
    await calls[0].answer([tx('1')]);
    expect(page.refs()).toEqual(['1', 'old']);
    // Back on a period already held: no call.
    await act(async () => page.list().setDays(30));
    expect(page.refs()).toEqual(['1']);
    expect(calls).toHaveLength(2);
  });

  it('asks for the shorter period chosen meanwhile once the longer one failed, or was refused', async () => {
    for (const answer of [
      refused(400),
      new TransactionsPeriodError({ status: 422, method: 'GET', path: '/x', apiMessage: 'WRONG_PERIOD' }),
    ]) {
      const calls = heldBank();
      const page = open([bank('s1', [account('a')])], { active: false });
      await act(async () => page.list().setDays(365));
      await page.set({ active: true });
      await act(async () => page.list().setDays(90));
      expect(calls).toHaveLength(1);
      await calls[0].answer(answer);
      if (answer instanceof TransactionsPeriodError) await calls[1].answer([tx('1')]);
      const last = calls.at(-1)!;
      expect(last.options).toEqual({ dateFrom: '2026-09-16' });
      await last.answer([tx('1'), tx('2', '2026-10-01')]);
      expect(page.refs()).toEqual(['1', '2']);
      expect(page.list().alerts).toEqual([]);
      cleanup();
    }
  });

  it('says nothing of a failure while a later request is under way', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await act(async () => page.list().setDays(90));
    await calls[0].answer(refused(400));
    expect(page.list().alerts).toEqual([]);
    expect(page.list().pending).toBe(true);
    await calls[1].answer([tx('1')]);
    expect(page.list().alerts).toEqual([]);
  });

  it('retries only the accounts that failed, and keeps the others', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a'), account('b')])]);
    await page.settle();
    await calls[0].answer([tx('1')]);
    await calls[1].answer(refused(400));
    await act(async () => void page.list().reload(page.list().alerts[0].uids));
    expect(calls.slice(2).map((c) => c.uid)).toEqual(['b']);
    await calls[2].answer([tx('2', '2026-12-09')]);
    expect(page.refs()).toEqual(['1', '2']);
    expect(page.list().alerts).toEqual([]);
  });

  it('finishes a reload the user left the page during', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await page.set({ active: false });
    await calls[0].answer([tx('1')]);
    await page.set({ active: true });
    expect(page.refs()).toEqual(['1']);
    expect(calls).toHaveLength(1);
  });
});

describe('useEntryList: the bank list changes during a read', () => {
  it('drops the answer of a bank removed, or of an account left out of imports, and says nothing', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a'), account('b')]), bank('s2', [account('c')], 'Bank C')]);
    await page.settle();
    await page.set({ connections: [bank('s1', [account('a'), account('b', { ignored: true })])] });
    await calls[0].answer([tx('1')]);
    await calls[1].answer([tx('2')]);
    await calls[2].answer(refused(400));
    expect(page.refs()).toEqual(['1']);
    expect(page.list().alerts).toEqual([]);
    expect(page.list().busy).toBe(false);
  });

  it('asks for an account taken back in after it was left out', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await page.set({ connections: [bank('s1', [account('a', { ignored: true })])] });
    await page.set({ connections: [bank('s1', [account('a')])] });
    expect(calls).toHaveLength(2);
    await calls[1].answer([tx('2')]);
    await calls[0].answer([tx('1')]);
    expect(page.refs()).toEqual(['2']);
  });

  it('keeps nothing of an answer that comes while its account is left out, and asks again once it is back', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    await page.set({ connections: [bank('s1', [account('a', { ignored: true })])] });
    await calls[0].answer([tx('1')]);
    await page.set({ connections: [bank('s1', [account('a')])] });
    expect(page.refs()).toEqual([]);
    expect(calls).toHaveLength(2);
    await calls[1].answer([tx('2')]);
    expect(page.refs()).toEqual(['2']);
  });

  it('asks nothing for an archived account, and shows at once what it had once restored', async () => {
    const calls = heldBank();
    const held = { id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' };
    const linked = (absent?: LinkedAccount['absent']) => [
      bank('s1', [account('a', { accountId: 'wf-1', ...(absent && { absent }) })]),
    ];
    const page = open(linked());
    page.getAll.mockResolvedValue([held]);
    await page.settle();
    // Archived while its bank answers.
    page.getAll.mockResolvedValue([]);
    await page.set({ connections: linked('archived') });
    const reads = page.getAll.mock.calls.length;
    expect(page.list().busy).toBe(false);
    await calls[0].answer([tx('1')]);
    vi.setSystemTime(NOW + 2 * HOUR);
    await page.set({ visit: {} });
    await act(async () => page.list().reload());
    expect(page.refs()).toEqual([]);
    expect(page.list().accounts).toEqual([]);
    expect(formatEnglish(page.list().absent!)).toMatch(/^Transactions not shown, account archived in Wealthfolio/);
    expect(calls).toHaveLength(1);
    expect(page.getAll).toHaveBeenCalledTimes(reads);

    page.getAll.mockResolvedValue([held]);
    await page.set({ connections: linked() });
    expect(page.list().items.map((i) => [i.ref, i.status])).toEqual([['1', 'imported']]);
    expect(page.list().absent).toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('does not ask twice for an account archived, then restored, while its bank answers', async () => {
    const calls = heldBank();
    const linked = (absent?: LinkedAccount['absent']) => [
      bank('s1', [account('a', { accountId: 'wf-1', ...(absent && { absent }) })]),
    ];
    const page = open(linked());
    await page.settle();
    await page.set({ connections: linked('unknown') });
    await page.set({ connections: linked() });
    expect(calls).toHaveLength(1);
    expect(page.list().busy).toBe(true);
    await calls[0].answer([tx('1')]);
    expect(page.refs()).toEqual(['1']);
  });

  it('never takes the silence of Wealthfolio on an archived account for an account it holds nothing of', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const linked = (absent?: LinkedAccount['absent']) => [
      bank('s1', [account('a', { accountId: 'wf-1', ...(absent && { absent }) })]),
    ];
    const page = open(linked());
    await page.settle();
    // Read as empty, just before the account is known as archived.
    let late!: (rows: object[]) => void;
    page.getAll.mockImplementationOnce(() => new Promise((resolve) => (late = resolve)));
    await page.set({ visit: {} });
    await page.set({ connections: linked('archived') });
    await act(async () => late([]));

    let answer!: (rows: object[]) => void;
    page.getAll.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await page.set({ connections: linked() });
    expect(page.refs()).toEqual([]);
    expect(page.list().pending).toBe(true);
    await act(async () => answer([{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' }]));
    expect(page.list().items.map((i) => i.status)).toEqual(['imported']);
  });

  it('goes over to the new consent of a renewed bank, and asks it for what the former one still owed', async () => {
    const calls = heldBank();
    const hashed = { identificationHash: 'h' };
    const page = open([bank('s1', [account('a', hashed)])]);
    await page.settle();
    await calls[0].answer([tx('1')]);
    await act(async () => void page.list().reload());
    await page.set({ connections: [bank('s2', [account('a2', hashed)])] });
    expect(page.list().items.map((i) => [i.ref, i.accountUid])).toEqual([['1', 'a2']]);
    expect(calls.map((c) => c.uid)).toEqual(['a', 'a', 'a2']);
    await calls[1].answer(refused(422, 'Session is expired'));
    expect(page.list().alerts).toEqual([]);
    await calls[2].answer([tx('2')]);
    expect(page.refs()).toEqual(['2']);
  });

  it('tells the transactions of an account linked during the read by its new link', async () => {
    const calls = heldBank();
    const page = open([bank('s1', [account('a')])]);
    await page.settle();
    page.getAll.mockResolvedValue([{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' }]);
    await page.set({ connections: [bank('s1', [account('a', { accountId: 'wf-1' })])] });
    await calls[0].answer([tx('1'), tx('2')]);
    expect(page.list().items.map((i) => [i.ref, i.status, i.reason])).toEqual([
      ['1', 'imported', undefined],
      ['2', 'not-imported', 'new'],
    ]);
    expect(page.getAll).toHaveBeenCalledWith('wf-1');
  });
});

describe('useEntryList: Wealthfolio cannot tell what it holds', () => {
  const banks = [bank('s1', [account('a', { accountId: 'wf-1' }), account('b')])];

  it('shows the other accounts, says why, and Retry reads Wealthfolio alone', async () => {
    getTransactions.mockImplementation(async (uid: string) => [tx(uid)]);
    const page = open(banks, { active: false });
    page.getAll.mockRejectedValue(new Error('Database is busy'));
    await page.set({ active: true });
    expect(page.refs()).toEqual(['b']);
    const [alert] = page.list().alerts;
    expect(formatEnglish(alert.sentence)).toContain('Database is busy');
    expect(page.warn.mock.calls.flat().join()).not.toContain('wf-1');

    page.getAll.mockResolvedValue([]);
    expect(alert.action).toEqual({ kind: 'reread' });
    await act(async () => page.list().reread(alert.uids));
    expect(page.refs().sort()).toEqual(['a', 'b']);
    expect(page.list().alerts).toEqual([]);
    expect(getTransactions).toHaveBeenCalledTimes(2);
  });

  it('does not say it loaded a list that no account can show', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const page = open(
      [banks[0]].map((b) => ({ ...b, accounts: [b.accounts[0]] })),
      { active: false },
    );
    page.getAll.mockRejectedValue(new Error('Database is busy'));
    await page.set({ active: true });
    expect(page.list().alerts).toHaveLength(1);
    expect(page.list().loaded).toBeUndefined();
    expect([...page.list().unloaded]).toEqual(['a']);
    expect(page.list().pending).toBe(false);
  });

  it('keeps the lines when a later read fails, says they may be old, and Retry asks no bank', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const page = open([banks[0]]);
    await page.settle();
    page.getAll.mockRejectedValue(new Error('Database is busy'));
    // The bank refuses more requests too: reading Wealthfolio again must not send it one.
    getTransactions.mockRejectedValue(refused(429));
    await act(async () => page.list().reload());
    const alert = page.list().alerts.at(-1)!;
    expect(formatEnglish(alert.sentence)).toContain('may be out of date');
    expect(page.refs()).toContain('1');
    getTransactions.mockClear();

    page.getAll.mockResolvedValue([]);
    await act(async () => page.list().reread(alert.uids));
    expect(page.list().alerts.map((a) => a.action)).toEqual([undefined]);
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('lets no older read of the activities replace a newer one', async () => {
    getTransactions.mockResolvedValue([tx('1')]);
    const page = open([banks[0]], { active: false });
    const imported = [{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' }];
    let older = (_value: object[]) => {};
    page.getAll.mockImplementationOnce(() => new Promise((resolve) => (older = resolve)));
    await page.set({ active: true });
    page.getAll.mockResolvedValue(imported);
    await act(async () => page.list().readActivities(['wf-1']));
    await act(async () => older([]));
    expect(page.list().items.find((i) => i.accountUid === 'a')?.status).toBe('imported');
  });
});

describe('useEntryList: the possible doubles', () => {
  it('follow what Wealthfolio holds on each return, and ask no bank for it', async () => {
    const raw = tx('1');
    getTransactions.mockResolvedValue([raw]);
    const common = { currency: 'EUR', amount: '5', activityType: 'WITHDRAWAL', date: '2026-12-10T13:00:00+00:00' };
    const own = { ...common, id: 'own', sourceRecordId: 'addon:enable-banking-connect:1' };
    const page = open([bank('s1', [account('a', { accountId: 'wf-1' })])], { active: false });
    page.getAll.mockResolvedValue([own, { ...common, id: 'typed' }]);
    await page.set({ active: true });
    const told = () => page.list().items.map((i) => i.doubles?.map((d) => d.id));
    expect(told()).toEqual([['typed']]);
    expect(page.getAll).toHaveBeenCalledTimes(1);

    page.getAll.mockResolvedValue([own]);
    await page.set({ visit: {} });
    expect(told()).toEqual([undefined]);
    expect(getTransactions).toHaveBeenCalledTimes(1);
    expect(page.warn).not.toHaveBeenCalled();
  });
});

describe('useEntryList: a transaction imported while its bank answers', () => {
  it('is told as no double of one alike, as the answer may not hold it', async () => {
    const calls = heldBank();
    const raw = { ...tx('1'), remittance_information: ['FARE'] };
    const start = Date.now();
    const own = (ref: string, seconds: number) => ({
      ...{ id: ref, currency: 'EUR', amount: '5', activityType: 'WITHDRAWAL', date: '2026-12-10T10:00:00+00:00' },
      sourceRecordId: `addon:enable-banking-connect:${ref}`,
      metadata: { addons: { 'enable-banking-connect': { raw: { ...raw, entry_reference: ref } } } },
      createdAt: new Date(start + seconds * 1000).toISOString(),
    });
    const told = async (seconds: number) => {
      const page = open([bank('s1', [account('a', { accountId: 'wf-1' })])], { active: false });
      page.getAll.mockResolvedValue([own('1', -3600), own('2', seconds)]);
      vi.setSystemTime(start);
      await page.set({ active: true });
      vi.setSystemTime(start + 60_000);
      await calls.at(-1)!.answer([raw]);
      const [item] = page.list().items;
      cleanup();
      return item.doubles?.length;
    };
    expect(await told(30)).toBeUndefined();
    expect(await told(-30)).toBe(1);
  });
});

describe('useEntryList: what the log gets', () => {
  it('names the bank, the account and the route, never an id nor a transaction', async () => {
    getTransactions.mockRejectedValue(refused(400, 'Error interacting with ASPSP'));
    const page = open([bank('s1', [account('uid-secret')])]);
    await page.settle();
    const told = page.warn.mock.calls.flat().join();
    expect(told).toContain('Reload failed for Bank A, Unnamed account');
    expect(told).toContain('(400)');
    expect(told).not.toContain('uid-secret');
  });
});
