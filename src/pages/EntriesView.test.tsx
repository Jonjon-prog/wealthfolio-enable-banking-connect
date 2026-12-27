// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DirectionProvider } from '@wealthfolio/ui';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { defaultBankColor } from '../lib/bank';
import type { EntryItem, ReloadAlert } from '../lib/entry-list';
import { msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { EntriesView } from './EntriesView';

beforeAll(() => installTestI18n());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const item = (ref: string, more: Partial<EntryItem> = {}): EntryItem =>
  ({
    ref,
    accountUid: 'uid-1',
    sessionId: 's1',
    bank: 'Demo Bank',
    initials: 'DB',
    color: defaultBankColor(0),
    account: 'Main',
    bankAccount: 'JANE DOE · EUR',
    linked: true,
    accountType: 'CASH',
    date: '2026-12-10',
    counterparty: '',
    remittance: `TEXT ${ref}`,
    reference: ref,
    amount: -12,
    currency: 'EUR',
    status: 'imported',
    activityType: 'WITHDRAWAL',
    raw: { entry_reference: ref },
    ...more,
  }) as unknown as EntryItem;
const missing = (ref: string, more: Partial<EntryItem> = {}) =>
  item(ref, { status: 'not-imported', reason: 'new', ...more });
const many = (n: number) => Array.from({ length: n }, (_, i) => item(`r${i + 1}`));
const ACCOUNTS = [
  { uid: 'uid-1', label: msg('entries.accountOption', { account: 'Main', bank: 'Demo Bank' }) },
  { uid: 'uid-2', label: msg('entries.accountOption', { account: 'Card', bank: 'Demo Bank' }) },
];

type Entries = Partial<BankSync['entries']>;
function appWith(entries: Entries = {}, more: object = {}) {
  return {
    api: {
      toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
      logger: { warn: vi.fn() },
      navigation: { navigate: vi.fn(async () => {}) },
    },
    setView: vi.fn(),
    renew: vi.fn(),
    openAddons: vi.fn(),
    importEntry: vi.fn(async () => {}),
    entries: {
      items: [],
      days: 30,
      setDays: vi.fn(),
      busy: false,
      pending: false,
      accounts: ACCOUNTS,
      alerts: [],
      loaded: msg('entries.reloadedAt', { time: '11:40' }),
      unloaded: new Set(),
      reread: vi.fn(async () => {}),
      reload: vi.fn(async () => {}),
      readActivities: vi.fn(async () => {}),
      ...entries,
    },
    ...more,
  } as unknown as BankSync;
}
const show = (entries: Entries = {}, more: object = {}) => {
  const app = appWith(entries, more);
  return { app, user: userEvent.setup(), ...render(<EntriesView app={app} />) };
};
const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.ebs-tx-row')];
const words = () => rows().map((r) => r.querySelector('.ebs-tx-words')!.textContent!.trim());
const tab = (name: RegExp) => screen.getByRole('button', { name });
const field = () => screen.getByRole('searchbox');

const ALERT: ReloadAlert = {
  key: 'bank:',
  title: msg('entries.failure.title', { count: 1, accounts: 'Demo Bank (Main)' }),
  sentence: msg('overview.failure.sentence.bank'),
  action: { kind: 'retry' },
  details: [msg('overview.failure.apiAnswer', { status: 400, text: 'Error interacting with ASPSP' })],
  uids: ['uid-1'],
};

describe('EntriesView: the header', () => {
  it('goes back by the arrow, and has Reload as its one filled button', async () => {
    const { app, user, container } = show({ items: [item('1')] });
    await user.click(screen.getByRole('button', { name: 'Back to overview' }));
    expect(app.setView).toHaveBeenCalledWith('overview');
    expect([...container.querySelectorAll('.ebs-btn-primary')].map((b) => b.textContent)).toEqual([
      'Reload from banks',
    ]);
    await user.click(screen.getByRole('button', { name: 'Reload from banks' }));
    // Every account: the click event is no list of accounts.
    expect(vi.mocked(app.entries.reload).mock.calls).toEqual([[]]);
  });

  it('is off during a reload, and with no account to read', () => {
    const { rerender } = show({ busy: true, items: [item('1')] });
    expect((screen.getByRole('button', { name: 'Loading…' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Reloading from your banks…')).toBeTruthy();
    expect(words()).toEqual(['TEXT 1']);
    rerender(<EntriesView app={appWith({ accounts: [], loaded: undefined })} />);
    expect((screen.getByRole('button', { name: 'Reload from banks' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No transactions')).toBeTruthy();
  });
});

describe('EntriesView: a line', () => {
  it('names the account and its bank in the tip of the bundle, each kept in its own direction in Arabic', () => {
    const tip = () => document.querySelector('.ebs-tx-account')!.getAttribute('title');
    show({ items: [item('1')] });
    expect(tip()).toBe('Main · Demo Bank');
    cleanup();
    installTestI18n(() => 'ar');
    try {
      render(
        <DirectionProvider direction="rtl">
          <EntriesView app={appWith({ items: [item('1')] })} />
        </DirectionProvider>,
      );
      expect(tip()).toBe('\u2068Main\u2069 · \u2068Demo Bank\u2069');
    } finally {
      installTestI18n();
    }
  });

  it('shows the payee, then the text of the bank, and the amount with its sign and no color', () => {
    show({
      items: [
        item('1', { counterparty: 'BAKERY', remittance: 'CARD 1234' }),
        item('2', { counterparty: 'JANE', remittance: 'JANE', amount: 150 }),
        item('3', { counterparty: '', remittance: '' }),
      ],
    });
    expect(words()).toEqual(['BAKERY CARD 1234', 'JANE', '—']);
    const amounts = rows().map((r) => r.querySelector<HTMLElement>('.ebs-tx-amount')!);
    expect(amounts.map((a) => a.textContent![0])).toEqual(['-', '+', '-']);
    expect(amounts.every((a) => !a.getAttribute('style'))).toBe(true);
  });

  it('says why a transaction is missing, and nothing on one imported', () => {
    show({
      items: [
        item('1'),
        missing('2'),
        missing('3', { reason: 'notLinked', linked: false }),
        missing('4', { reason: 'beforeStart' }),
      ],
    });
    const tags = rows().map((r) => r.querySelector('.ebs-badge')?.textContent);
    expect(tags).toEqual([undefined, 'Not imported yet', 'Account not linked', 'Before the start date']);
    // Only what the user can do something about stands out.
    expect([...document.querySelectorAll('.ebs-tx-item')].map((i) => i.classList.contains('todo'))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('shows a dash for a reference the bank did not give, never the id computed in its place', () => {
    show({ items: [item('h:2026-12-10|DBIT|12.00|EUR||X#0', { reference: undefined, remittance: 'X' })] });
    expect(document.querySelector('.ebs-tx-ref')!.textContent).toBe('—');
    expect(document.body.textContent).not.toContain('h:2026');
  });

  it('opens one detail at a time, by the whole line', async () => {
    const { user } = show({ items: [item('1'), item('2')] });
    await user.click(rows()[0]);
    await user.click(rows()[1]);
    expect(rows().map((r) => r.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    expect(document.querySelectorAll('.ebs-tx-detail')).toHaveLength(1);
    await user.click(rows()[1]);
    expect(document.querySelector('.ebs-tx-detail')).toBeNull();
  });
});

describe('EntriesView: the filters', () => {
  const items = [
    item('CB-1', { counterparty: 'Café' }),
    missing('CB-2'),
    missing('VIR-3', { accountUid: 'uid-2', reason: 'notLinked', linked: false }),
  ];
  const numbers = () => screen.getByRole('group', { name: 'Filter by status' }).textContent;

  it('counts each tab over the whole period, and filters by it', async () => {
    const { user } = show({ items });
    expect(numbers()).toBe('All 3Imported 1Not imported 2');
    await user.click(tab(/^Not imported/));
    expect(tab(/^Not imported/).getAttribute('aria-pressed')).toBe('true');
    expect(words()).toEqual(['TEXT CB-2', 'TEXT VIR-3']);
  });

  it('shows no number until every account answered for the period', () => {
    show({ items, pending: true });
    expect(numbers()).toBe('All –Imported –Not imported –');
    expect(words()).toHaveLength(3);
  });

  it('searches on Enter or by the button, never while typing, and the numbers follow', async () => {
    const { user } = show({ items });
    await user.type(field(), 'cafe');
    expect(words()).toHaveLength(3);
    await user.keyboard('{Enter}');
    expect(words()).toEqual(['Café TEXT CB-1']);
    expect(tab(/^All/).textContent).toBe('All 1');

    await user.clear(field());
    await user.type(field(), 'vir');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(words()).toEqual(['TEXT VIR-3']);

    await user.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(words()).toHaveLength(3);
    expect(document.activeElement).toBe(field());
  });

  it('leaves the Enter that ends a word being composed to the keyboard', () => {
    show({ items });
    fireEvent.change(field(), { target: { value: 'zzz' } });
    fireEvent(field(), createEvent.keyDown(field(), { key: 'Enter', isComposing: true }));
    expect(words()).toHaveLength(3);
  });

  it('filters by account, and goes back to all once that one leaves the list', async () => {
    const { user, rerender } = show({ items });
    await user.click(screen.getByRole('combobox', { name: 'Account' }));
    await user.click(await screen.findByRole('option', { name: 'Card · Demo Bank' }));
    await waitFor(() => expect(words()).toEqual(['TEXT VIR-3']));
    rerender(<EntriesView app={appWith({ items: items.slice(0, 2), accounts: ACCOUNTS.slice(0, 1) })} />);
    expect(words()).toHaveLength(2);
    expect(screen.getByRole('combobox', { name: 'Account' }).textContent).toContain('All accounts');
  });

  it('asks for another period', async () => {
    const { app, user } = show({ items });
    await user.click(screen.getByRole('combobox', { name: 'Period' }));
    await user.click(await screen.findByRole('option', { name: 'Last 90 days' }));
    await waitFor(() => expect(app.entries.setDays).toHaveBeenCalledWith(90));
  });
});

describe('EntriesView: a long list', () => {
  it('shows 25 lines, then 25 more, with the focus on the first of them', async () => {
    const { user } = show({ items: many(60) });
    expect(rows()).toHaveLength(25);
    expect(screen.getByText('25 transactions shown out of 60')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show more · 35 left' }));
    expect(rows()).toHaveLength(50);
    expect(document.activeElement).toBe(rows()[25]);
    await user.click(screen.getByRole('button', { name: 'Show more · 10 left' }));
    expect(rows()).toHaveLength(60);
    expect(document.activeElement).toBe(rows()[50]);
    expect(screen.queryByRole('button', { name: /^Show more/ })).toBeNull();
  });

  it('starts again from 25 on another filter, and says nothing of a list that fits', async () => {
    const { user } = show({ items: many(30) });
    await user.click(screen.getByRole('button', { name: /^Show more/ }));
    await user.click(tab(/^Imported/));
    expect(rows()).toHaveLength(25);
    cleanup();
    show({ items: many(25) });
    expect(screen.queryByText(/shown out of/)).toBeNull();
  });
});

describe('EntriesView: nothing to show', () => {
  it('holds the place of the lines while the first answers come', () => {
    show({ pending: true, busy: true, loaded: undefined });
    expect(document.querySelectorAll('.ebs-tx-skel')).toHaveLength(8);
    expect(screen.getByText('Loading from your banks…')).toBeTruthy();
    expect(screen.queryByText('No transactions')).toBeNull();
  });

  it('says what a search with no result covered, and clears it', async () => {
    const { user } = show({ items: [item('1')] });
    await user.type(field(), 'zzz{Enter}');
    expect(screen.getByText('No transaction matches “zzz”')).toBeTruthy();
    expect(screen.getByText(/in all accounts, over the last 30 days\.$/)).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Clear the search' })[1]);
    expect(words()).toHaveLength(1);
  });

  it('does not say that nothing matches when another tab holds what does', async () => {
    const { user } = show({ items: [item('1')] });
    await user.type(field(), 'text{Enter}');
    await user.click(tab(/^Not imported/));
    expect(screen.queryByText(/matches/)).toBeNull();
    expect(screen.getByText('No transactions')).toBeTruthy();
  });

  it('says that everything is in Wealthfolio only when it is known', async () => {
    const { user } = show({ items: [item('1')] });
    await user.click(tab(/^Not imported/));
    expect(screen.getByText('Everything is in Wealthfolio')).toBeTruthy();
    cleanup();
    show({ items: [item('1')], alerts: [ALERT] });
    await user.click(tab(/^Not imported/));
    expect(screen.queryByText('Everything is in Wealthfolio')).toBeNull();
  });

  it('does not say that an account that never loaded has no transactions', async () => {
    const { user } = show({ items: [item('1')], unloaded: new Set(['uid-2']), alerts: [ALERT] });
    expect(tab(/^All /).textContent).toBe('All 1');
    await user.click(screen.getByRole('combobox', { name: 'Account' }));
    await user.click(await screen.findByRole('option', { name: 'Card · Demo Bank' }));
    await waitFor(() => expect(tab(/^All /).textContent).toBe('All –'));
    expect(screen.queryByText('No transactions')).toBeNull();
  });

  it('leaves the alert alone to speak when nothing was ever loaded', () => {
    show({ loaded: undefined, unloaded: new Set(['uid-1', 'uid-2']), alerts: [ALERT] });
    expect(screen.queryByText('No transactions')).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
    // Nothing is known of them: a zero would say the bank has none.
    expect(tab(/^All /).textContent).toBe('All –');
  });
});

describe('EntriesView: a reload that failed', () => {
  it('tells the accounts and the cause, folds the answer, and retries those accounts alone', async () => {
    const { app, user } = show({ items: [item('1')], alerts: [ALERT] });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('1 account could not be reloaded: Demo Bank (Main).');
    expect(alert.textContent).not.toContain('error 400');
    await user.click(within(alert).getByRole('button', { name: 'Details' }));
    expect(alert.textContent).toContain('error 400, Error interacting with ASPSP');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(app.entries.reload).toHaveBeenCalledWith(['uid-1']);
    expect(words()).toEqual(['TEXT 1']);
  });

  it('reads Wealthfolio alone again where only that failed', async () => {
    const { app, user } = show({ items: [item('1')], alerts: [{ ...ALERT, action: { kind: 'reread' } }] });
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(app.entries.reread).toHaveBeenCalledWith(['uid-1']);
    expect(app.entries.reload).not.toHaveBeenCalled();
  });

  it('offers what fixes each cause, and nothing for too many requests', async () => {
    const other = (key: string, action: ReloadAlert['action']) => ({ ...ALERT, key, action });
    const { app, user } = show({
      alerts: [
        other('1', { kind: 'renew', sessionId: 's1' }),
        other('2', { kind: 'settings' }),
        other('3', { kind: 'addons' }),
        other('4', undefined),
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Renew' }));
    expect(app.renew).toHaveBeenCalledWith('s1');
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(app.setView).toHaveBeenCalledWith('settings');
    await user.click(screen.getByRole('button', { name: 'Open Add-ons' }));
    expect(app.openAddons).toHaveBeenCalled();
    expect(document.querySelectorAll('.ebs-lctl-a')).toHaveLength(3);
  });

  it('says which accounts have a shorter history than the period', () => {
    show({ items: [item('1')], limited: msg('entries.limited', { accounts: 'Demo Bank (Main)' }) });
    expect(screen.getByText('Shorter history than the period chosen: Demo Bank (Main).')).toBeTruthy();
  });

  it('says which accounts have transactions it cannot show, and never that everything is in Wealthfolio then', async () => {
    const unreadable = msg('entries.unreadable', { count: 2, accounts: 'Demo Bank (Main)' });
    const { user } = show({ items: [item('1')], unreadable });
    expect(screen.getByText('2 unreadable transactions, not shown: Demo Bank (Main).')).toBeTruthy();
    await user.click(tab(/^Not imported/));
    expect(screen.queryByText('Everything is in Wealthfolio')).toBeNull();
    expect(screen.getByText('No transactions')).toBeTruthy();
  });
});

describe('EntriesView: copying the list', () => {
  it('copies every transaction of the filter, those not shown yet included', async () => {
    const { user } = show({ items: many(30) });
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: 'Copy this view as JSON' }));
    expect(JSON.parse(write.mock.calls[0][0])).toHaveLength(30);
  });

  it('shows the text selected where the frame blocks the clipboard', async () => {
    const { app, user } = show({ items: [item('1')] });
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    await user.click(screen.getByRole('button', { name: 'Copy this view as JSON' }));
    await waitFor(() => expect(getSelection()!.toString()).toContain('"entry_reference": "1"'));
    expect(app.api.toast.info).toHaveBeenCalledWith('Copy is blocked here; select the text instead');
  });
});

describe('EntriesView: the detail of a transaction', () => {
  const open = async (more: Partial<EntryItem>, app: object = {}) => {
    const shown = show({ items: [item('ref-1', more)] }, app);
    await shown.user.click(rows()[0]);
    return shown;
  };
  const value = (name: string) => screen.getByText(name).nextSibling?.textContent;
  const activity = {
    id: 'act-1',
    activityType: 'WITHDRAWAL',
    amount: '12',
    currency: 'EUR',
    date: '2026-12-10T12:00:00Z',
    accountName: 'Main',
  };

  it('opens the activities, and only logs a refusal to open them', async () => {
    const { app, user } = await open({ activity } as unknown as Partial<EntryItem>);
    vi.mocked(app.api.navigation.navigate).mockRejectedValue(new Error('Navigation failed'));
    await user.click(screen.getByRole('button', { name: 'Open activities' }));
    expect(app.api.navigation.navigate).toHaveBeenCalledWith('/activities');
    await waitFor(() =>
      expect(app.api.logger.warn).toHaveBeenCalledWith('Could not open the activities: Navigation failed'),
    );
    expect(app.api.toast.error).not.toHaveBeenCalled();
  });

  it('imports a transaction once for a double click', async () => {
    let done = () => {};
    const importEntry = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    const { user } = await open({ status: 'not-imported', reason: 'new' }, { importEntry });
    const button = screen.getByRole('button', { name: 'Import this transaction' }) as HTMLButtonElement;
    await user.dblClick(button);
    expect(importEntry).toHaveBeenCalledTimes(1);
    done();
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it.each([
    ['a credit of a credit card', { activityType: 'TRANSFER_IN', accountType: 'CREDIT_CARD' }, 'Payment'],
    ['a credit of a cash account', { activityType: 'DEPOSIT', accountType: 'CASH' }, 'Deposit'],
    ['a credit whose account type is unknown', { activityType: 'DEPOSIT', accountType: undefined }, '—'],
  ] as const)('says what %s would be', async (_name, more, expected) => {
    await open({ status: 'not-imported', reason: 'new', ...more });
    expect(value('Would be')).toBe(expected);
  });

  it('names the type a card transaction has in Wealthfolio, as corrected there', async () => {
    const corrected = { activity: { ...activity, activityType: 'CREDIT' }, accountType: 'CREDIT_CARD' };
    await open(corrected as unknown as Partial<EntryItem>);
    expect(value('Activity type')).toBe('Refund');
  });

  it('gives no id for a reference the bank repeats: only a sync knows it', async () => {
    await open({ status: 'not-imported', reason: 'new', repeated: true });
    expect(value('Source record id')).toBe('—');
  });
});
