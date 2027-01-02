// @vitest-environment jsdom
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DirectionProvider } from '@wealthfolio/ui';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { defaultBankColor } from '../lib/bank';
import type { Link, RestoreOutcome } from '../lib/entry-correct';
import type { EntryItem, ReloadAlert } from '../lib/entry-list';
import { msg } from '../lib/message';
import type { AloneOutcome } from '../lib/entry-detail';
import type { Connection } from '../lib/state';
import { installTestI18n } from '../test-utils/i18n';
import { EntriesView } from './EntriesView';

beforeAll(() => installTestI18n());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ACTIVITY = {
  id: 'act-1',
  accountId: 'wf-1',
  activityType: 'WITHDRAWAL',
  amount: '12',
  currency: 'EUR',
  date: '2026-12-10T00:00:00+00:00',
  accountName: 'Main',
};
const RAW = {
  transaction_amount: { amount: '12.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-10',
};
const item = (ref: string, more: Partial<EntryItem> = {}): EntryItem =>
  ({
    key: `uid-1:${ref}`,
    ref,
    accountUid: 'uid-1',
    sessionId: 's1',
    bank: 'Demo Bank',
    initials: 'DB',
    color: defaultBankColor(0),
    account: 'Main',
    bankAccount: 'JANE DOE · EUR',
    accountId: 'wf-1',
    accountType: 'CASH',
    date: '2026-12-10',
    counterparty: '',
    remittance: `TEXT ${ref}`,
    reference: ref,
    amount: -12,
    currency: 'EUR',
    status: 'imported',
    activityType: 'WITHDRAWAL',
    raw: { ...RAW, entry_reference: ref },
    given: [],
    ...(more.status !== 'not-imported' && { activity: { ...ACTIVITY, id: `act-${ref}` } }),
    ...more,
  }) as unknown as EntryItem;
const missing = (ref: string, more: Partial<EntryItem> = {}) =>
  item(ref, { status: 'not-imported', reason: 'new', ...more });
const many = (n: number) => Array.from({ length: n }, (_, i) => item(`r${i + 1}`));
const ACCOUNTS = [
  { uid: 'uid-1', label: msg('entries.accountOption', { account: 'Main', bank: 'Demo Bank' }) },
  { uid: 'uid-2', label: msg('entries.accountOption', { account: 'Card', bank: 'Demo Bank' }) },
];

const NOW = Date.parse('2026-12-15T12:00:00Z');
const BANK: Connection = {
  sessionId: 's1',
  aspsp: { name: 'Demo Bank', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts: [
    {
      uid: 'uid-1',
      name: 'JANE DOE',
      currency: 'EUR',
      accountId: 'wf-1',
      // In the user's time zone, in which it shows.
      lastSyncedAt: new Date(2026, 11, 14, 8).getTime(),
      lastSyncedOn: '2026-12-14',
    },
    { uid: 'uid-2', name: 'CARD', currency: 'EUR' },
  ],
};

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
    connections: [BANK],
    now: NOW,
    configured: true,
    busy: null,
    progress: [],
    dialog: null,
    setDialog: vi.fn(),
    checkEntry: vi.fn(async () => ({ state: 'ready', activityType: 'WITHDRAWAL' })),
    importEntry: vi.fn(async () => ({ state: 'held' })),
    readLink: vi.fn(async () => ({ state: 'unclear' })),
    restoreAmount: vi.fn(async () => ({ state: 'corrected' })),
    spending: null,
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

describe('EntriesView: the header kept in view', () => {
  /** The browser telling whether the top of the page is on screen. */
  const watched = () => {
    const page = { top: (..._: boolean[]) => {}, watching: 0 };
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (entries: Array<{ isIntersecting: boolean }>) => void) {
          page.top = (...seen) => tell(seen.map((isIntersecting) => ({ isIntersecting })));
        }
        observe = () => page.watching++;
        disconnect = () => page.watching--;
      },
    );
    return page;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('is marked once the page is scrolled, and no more once back at the top', () => {
    const page = watched();
    const { unmount } = show();
    const header = screen.getByRole('banner');
    page.top(true);
    expect(header.hasAttribute('data-stuck')).toBe(false);
    page.top(false);
    expect(header.hasAttribute('data-stuck')).toBe(true);
    page.top(true);
    expect(header.hasAttribute('data-stuck')).toBe(false);
    unmount();
    expect(page.watching).toBe(0);
  });

  // The browser may tell several changes at once, the oldest first.
  it('follows the last of the changes told together', () => {
    const page = watched();
    show();
    const header = screen.getByRole('banner');
    page.top(true, false);
    expect(header.hasAttribute('data-stuck')).toBe(true);
    page.top(false, true);
    expect(header.hasAttribute('data-stuck')).toBe(false);
  });

  // A failure is told by an alert there, and a reload brings the newest transactions there too.
  it('goes back to the top of the page on Reload', async () => {
    const { app, user, container } = show({ items: [item('1')] });
    container.scrollTop = 300;
    await user.click(screen.getByRole('button', { name: 'Reload from banks' }));
    expect(container.scrollTop).toBe(0);
    expect(app.entries.reload).toHaveBeenCalledOnce();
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
        missing('3', { reason: 'notLinked', accountId: undefined }),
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
    missing('VIR-3', { accountUid: 'uid-2', reason: 'notLinked', accountId: undefined }),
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

describe('EntriesView: an account archived in Wealthfolio', () => {
  const absent = msg('entries.archived', { count: 1, accounts: 'Demo Bank (Main)' });
  const TOLD = 'Transactions not shown, account archived in Wealthfolio: Demo Bank (Main).';

  it('is named, and nothing says that everything is in Wealthfolio', async () => {
    const { user } = show({ items: [item('1')], absent });
    expect(screen.getByText(TOLD)).toBeTruthy();
    expect(tab(/^All /).textContent).toBe('All 1');
    await user.click(tab(/^Not imported/));
    expect(screen.queryByText('Everything is in Wealthfolio')).toBeNull();
    expect(screen.getByText('No transactions')).toBeTruthy();
  });

  it('speaks alone when no other account is left: neither a zero nor an empty list', () => {
    show({ items: [], accounts: [], absent, loaded: undefined });
    expect(screen.getByText(TOLD)).toBeTruthy();
    expect(tab(/^All /).textContent).toBe('All –');
    expect(screen.queryByText('No transactions')).toBeNull();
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

/** Renders the page again with other entries, as the hook does when a read ends. */
type Shown = ReturnType<typeof show>;
const again = ({ app, rerender }: Shown, entries: Entries, more: object = {}) =>
  act(() => rerender(<EntriesView app={{ ...app, ...more, entries: { ...app.entries, ...entries } } as BankSync} />));
const held = <T,>() => {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (release = resolve));
  return { promise, release };
};
const button = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name });
const filled = () => [...document.querySelectorAll('.ebs-btn-primary')].map((b) => b.textContent);
const detail = () => screen.getByRole('region');
const value = (name: string) =>
  within(detail())
    .getAllByText(name)
    .map((term) => term.nextSibling?.textContent);

describe('EntriesView: the detail of a transaction', () => {
  const open = async (more: Partial<EntryItem>, app: object = {}) => {
    const shown = show({ items: [item('ref-1', more)] }, app);
    await shown.user.click(rows()[0]);
    return shown;
  };

  it('sets what the bank gives beside what Wealthfolio holds, each named', async () => {
    await open({
      counterparty: 'Example Shop',
      remittance: 'CARD PAYMENT 1234',
      raw: { ...RAW, entry_reference: 'ref-1', value_date: '2026-12-11' } as EntryItem['raw'],
      activity: { ...ACTIVITY, description: 'Payment 1234' } as EntryItem['activity'],
    });
    expect(detail().getAttribute('aria-label')).toBe('Details of the transaction CARD PAYMENT 1234 of Dec 10, 2026');
    expect(
      within(detail())
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['At the bank', 'In Wealthfolio']);
    const terms = [...detail().querySelectorAll('dt')].map((dt) => [dt.textContent, dt.nextSibling?.textContent]);
    expect(terms).toEqual([
      ['Description', 'CARD PAYMENT 1234'],
      ['Other party', 'Example Shop'],
      ['Amount', '-€12.00'],
      ['Booking date', 'Dec 10, 2026'],
      ['Value date', 'Dec 11, 2026'],
      ['Account', 'JANE DOE · EUR · Demo Bank'],
      ['Reference', 'ref-1'],
      ['Activity type', 'Withdrawal'],
      ['Description', 'Payment 1234'],
      ['Amount', '€12.00'],
      ['Date', 'Dec 10, 2026'],
      ['Account', 'Main'],
    ]);
  });

  it('shows the note of an activity without a description, as older versions wrote it', async () => {
    await open({ activity: { ...ACTIVITY, comment: 'CARD PAYMENT' } as EntryItem['activity'] });
    expect(value('Note')).toEqual(['CARD PAYMENT']);
  });

  it('says that an activity changed since, and names the type it was corrected to', async () => {
    const activity = { ...ACTIVITY, amount: '10', activityType: 'CREDIT' } as unknown as EntryItem['activity'];
    await open({ activity, accountType: 'CREDIT_CARD' });
    expect(value('Activity type')).toEqual(['Refund']);
    expect(within(detail()).getByText(/^This activity no longer matches what the bank gives/)).toBeTruthy();
  });

  it('sets what the bank gives beside each value that changed since, and beside no other', async () => {
    const marked = () => [...document.querySelectorAll('.ebs-tx-changed')].map((e) => e.textContent);
    await open({ activity: { ...ACTIVITY, amount: '10' } as EntryItem['activity'] });
    expect(value('Amount')).toEqual(['-€12.00', '€10.00 €12.00 at the bank']);
    expect(value('Date')).toEqual(['Dec 10, 2026']);
    expect(marked()).toEqual(['€10.00']);
    cleanup();

    await open({ activity: { ...ACTIVITY, date: '2026-12-08T00:00:00+00:00' } as unknown as EntryItem['activity'] });
    expect(value('Amount')).toEqual(['-€12.00', '€12.00']);
    expect(value('Date')).toEqual(['Dec 8, 2026 Dec 10, 2026 at the bank']);
    expect(marked()).toEqual(['Dec 8, 2026']);
    cleanup();

    await open({ activity: { ...ACTIVITY, currency: 'USD' } as EntryItem['activity'] });
    expect(value('Amount')).toEqual(['-€12.00', '$12.00 €12.00 at the bank']);
    cleanup();

    await open({ activity: ACTIVITY as EntryItem['activity'] });
    expect(marked()).toEqual([]);
  });

  it('frames the two sides, never the raw answer folded under them', async () => {
    const { user } = await open({});
    await user.click(button('Raw data and identifiers')!);
    const framed = [...detail().querySelectorAll('.ebs-tx-box')];
    expect(framed.map((box) => box.querySelector('h2')?.textContent)).toEqual(['At the bank', 'In Wealthfolio']);
    // The heading says it all: its icon is not read.
    for (const box of framed) expect(box.querySelector('h2 svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(detail().querySelector('.ebs-tx-raw .ebs-tx-box')).toBeNull();
  });

  it('opens the activities, and only logs a refusal to open them', async () => {
    const { app, user } = await open({});
    // Reload stays the one filled button: nothing is to do here.
    expect(filled()).toEqual(['Reload from banks']);
    vi.mocked(app.api.navigation.navigate).mockRejectedValue(new Error('Navigation failed'));
    await user.click(button('Open activities')!);
    expect(app.api.navigation.navigate).toHaveBeenCalledWith('/activities');
    await waitFor(() =>
      expect(app.api.logger.warn).toHaveBeenCalledWith('Could not open the activities: Navigation failed'),
    );
    expect(app.api.toast.error).not.toHaveBeenCalled();
  });

  it('folds the raw answer, with the identifiers of an activity alone', async () => {
    const { user } = await open({
      activity: { ...ACTIVITY, sourceRecordId: 'addon:enable-banking-connect:ref-1' } as EntryItem['activity'],
    });
    expect(screen.queryByText('Source record id')).toBeNull();
    const fold = button('Raw data and identifiers')!;
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    await user.click(fold);
    expect(value('Source record id')).toEqual(['addon:enable-banking-connect:ref-1']);
    expect(value('Activity id')).toEqual(['act-1']);
    expect(screen.getByLabelText('Raw answer of the bank, in JSON').textContent).toContain(
      '"entry_reference": "ref-1"',
    );
    cleanup();

    const { user: other } = await open({ status: 'not-imported', reason: 'new' });
    await other.click(button('Raw data and identifiers')!);
    expect(screen.queryByText('Source record id')).toBeNull();
  });

  it('selects the raw answer where the frame blocks the clipboard', async () => {
    const { app, user } = await open({});
    await user.click(button('Raw data and identifiers')!);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    await user.click(button('Copy raw JSON')!);
    await waitFor(() => expect(getSelection()!.toString()).toContain('"entry_reference": "ref-1"'));
    expect(app.api.toast.info).toHaveBeenCalledWith('Copy is blocked here; select the text instead');
  });
});

describe('EntriesView: a transaction not imported', () => {
  const NEW = missing('ref-1');
  const IMPORTED = item('ref-1');
  const openNew = async (more: object = {}, entries: Entries = {}) => {
    const shown = show({ items: [NEW], ...entries }, more);
    await shown.user.click(rows()[0]);
    return shown;
  };

  it('says why, what an import would create, and offers it as the one filled button', async () => {
    const { app } = await openNew();
    expect(app.checkEntry).toHaveBeenCalledExactlyOnceWith(NEW);
    const said = within(detail()).getByRole('status');
    await waitFor(() =>
      expect(said.textContent).toBe(
        'Not imported yetLast sync of this account: Dec 14, 2026. The next sync will import it; you can also import it now.',
      ),
    );
    expect(screen.getByText('The import will create a withdrawal of €12.00 in Main, dated Dec 10, 2026.')).toBeTruthy();
    expect(filled()).toEqual(['Import this transaction']);
  });

  it('gives the filled button back to Reload once the detail closes', async () => {
    const { user } = await openNew();
    await user.click(rows()[0]);
    expect(filled()).toEqual(['Reload from banks']);
  });

  it('promises nothing while Wealthfolio checks it', async () => {
    await openNew({ checkEntry: vi.fn(() => new Promise(() => {})) });
    expect(within(detail()).getByRole('status').textContent).toMatch(/You can import it now\.$/);
  });

  it('shows the refusal of Wealthfolio, its words folded, with no button', async () => {
    const { user } = await openNew({
      checkEntry: vi.fn(async () => ({ state: 'refused', errors: ['Invalid symbol'] })),
    });
    await screen.findByText(/Wealthfolio refuses this transaction/);
    expect(button('Import this transaction')).toBeNull();
    expect(screen.queryByText(/The import will create/)).toBeNull();
    expect(filled()).toEqual(['Reload from banks']);
    await user.click(button('Details')!);
    expect(screen.getByText('Invalid symbol')).toBeTruthy();
  });

  it('checks it again when Wealthfolio shows the page again, and keeps what it said meanwhile', async () => {
    const shown = await openNew({ visit: 1 });
    await screen.findByText(/The next sync will import it/);
    const { promise, release } = held<object>();
    const checkEntry = vi.fn(() => promise);
    again(shown, {}, { visit: 2, checkEntry });
    expect(checkEntry).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/The next sync will import it/)).toBeTruthy();
    await act(async () => release({ state: 'refused', errors: [] }));
    expect(screen.getByText(/Wealthfolio refuses this transaction/)).toBeTruthy();
    // The same line read again is no reason to ask.
    again(shown, { items: [{ ...NEW }] }, { visit: 2, checkEntry });
    expect(checkEntry).toHaveBeenCalledTimes(1);
  });

  it('keeps what an import learned over a check that started before it, and drops it for one that started after', async () => {
    const refusal: AloneOutcome = { state: 'refused', errors: ['Invalid symbol'] };
    const shown = await openNew({ visit: 1 });
    await screen.findByText(/The next sync will import it/);
    const slow = held<object>();
    const importEntry = vi.fn(async () => refusal);
    again(shown, {}, { visit: 2, checkEntry: vi.fn(() => slow.promise), importEntry });
    await shown.user.click(button('Import this transaction')!);
    expect(screen.getByText(/Wealthfolio refuses this transaction/)).toBeTruthy();

    await act(async () => slow.release({ state: 'ready', activityType: 'WITHDRAWAL' }));
    expect(screen.getByText(/Wealthfolio refuses this transaction/)).toBeTruthy();
    expect(button('Import this transaction')).toBeNull();

    again(shown, {}, { visit: 3, importEntry });
    await screen.findByText(/The next sync will import it/);
    expect(button('Import this transaction')).toBeTruthy();
  });

  it('drops a refusal once a later check accepts it, even if the import of another line ended meanwhile', async () => {
    const other = held<AloneOutcome>();
    const slow = held<object>();
    const importEntry = vi.fn((it: EntryItem) =>
      it.ref === 'ref-2' ? other.promise : Promise.resolve<AloneOutcome>({ state: 'refused', errors: [] }),
    );
    const shown = await openNew({ visit: 1, importEntry }, { items: [NEW, missing('ref-2')] });
    await shown.user.click(rows()[1]);
    await shown.user.click(button('Import this transaction')!);
    await shown.user.click(rows()[0]);
    await shown.user.click(button('Import this transaction')!);
    expect(screen.getByText(/Wealthfolio refuses this transaction/)).toBeTruthy();

    again(shown, { items: [NEW, missing('ref-2')] }, { visit: 2, importEntry, checkEntry: vi.fn(() => slow.promise) });
    await act(async () => other.release({ state: 'imported', id: 'ref-2' }));
    await act(async () => slow.release({ state: 'ready', activityType: 'WITHDRAWAL' }));
    expect(screen.queryByText(/Wealthfolio refuses this transaction/)).toBeNull();
    expect(button('Import this transaction')).toBeTruthy();
  });

  it('keeps the refusal of the open line when the import of another line fails after it', async () => {
    const other = held<AloneOutcome>();
    const importEntry = vi.fn((it: EntryItem) =>
      it.ref === 'ref-2' ? other.promise : Promise.resolve<AloneOutcome>({ state: 'refused', errors: [] }),
    );
    const { app, user } = await openNew({ importEntry }, { items: [NEW, missing('ref-2')] });
    await user.click(rows()[1]);
    await user.click(button('Import this transaction')!);
    await user.click(rows()[0]);
    await user.click(button('Import this transaction')!);
    await act(async () => other.release({ state: 'failed', problem: 'Offline' }));
    expect(screen.getByText(/Wealthfolio refuses this transaction/)).toBeTruthy();
    expect(button('Import this transaction')).toBeNull();
    expect(app.api.toast.error).toHaveBeenCalledExactlyOnceWith(
      'The transaction TEXT ref-2 of Dec 10, 2026 could not be imported. Offline',
    );
  });

  it('never tells the refusal of one account on the line of the account linked in its place', async () => {
    const { promise, release } = held<AloneOutcome>();
    const importEntry = vi.fn(() => promise);
    const shown = await openNew({ importEntry });
    await shown.user.click(button('Import this transaction')!);
    const relinked = { ...BANK, accounts: [{ ...BANK.accounts[0], accountId: 'wf-2' }, BANK.accounts[1]] };
    again(
      shown,
      { items: [missing('ref-1', { accountId: 'wf-2', account: 'Travel' })] },
      { importEntry, connections: [relinked] },
    );
    await act(async () => release({ state: 'refused', errors: [] }));
    expect(screen.queryByText(/Wealthfolio refuses this transaction/)).toBeNull();
    expect(button('Import this transaction')).toBeTruthy();
    expect(shown.app.api.toast.error).toHaveBeenCalledTimes(1);
  });

  it('says in the detail that the link changed, under the account linked now', async () => {
    const { promise, release } = held<AloneOutcome>();
    const importEntry = vi.fn(() => promise);
    const shown = await openNew({ importEntry });
    await shown.user.click(button('Import this transaction')!);
    const relinked = { ...BANK, accounts: [{ ...BANK.accounts[0], accountId: 'wf-2' }, BANK.accounts[1]] };
    again(
      shown,
      { items: [missing('ref-1', { accountId: 'wf-2', account: 'Travel' })] },
      { importEntry, connections: [relinked] },
    );
    await act(async () => release({ state: 'changed' }));
    expect(screen.getByText(/The link of this account changed meanwhile/)).toBeTruthy();
    expect(shown.app.api.toast.error).not.toHaveBeenCalled();
  });

  it('never shows the check of a line on another one', async () => {
    const slow = held<object>();
    const checkEntry = vi.fn((it: EntryItem) =>
      it.ref === 'ref-1' ? slow.promise : Promise.resolve({ state: 'ready', activityType: 'WITHDRAWAL' }),
    );
    const { user } = await openNew({ checkEntry }, { items: [NEW, missing('ref-2')] });
    await user.click(rows()[1]);
    await screen.findByText(/The next sync will import it/);
    await act(async () => slow.release({ state: 'refused', errors: [] }));
    expect(screen.queryByText(/Wealthfolio refuses/)).toBeNull();
  });

  it('waits for the sync of its account', async () => {
    const line = (sessionId: string, uid: string, accountId: string, state: string) => ({
      ...{ run: 1, sessionId, uid, accountId },
      progress: { state, imported: 0 },
    });
    // Until the sync ends, even once this account is done: the activities are read again only then. Whatever sync
    // started last: that of a bank just linked goes beside the one of every bank.
    for (const state of ['waiting', 'running', 'done']) {
      await openNew({ busy: 'another-bank', progress: [line('s1', 'uid-1', 'wf-1', state)] });
      expect(within(detail()).getByRole('status').textContent).toMatch(/A sync is running\.$/);
      expect(button('Import this transaction')!.disabled).toBe(true);
      cleanup();
    }
    await openNew({ busy: 'all', progress: [line('another-bank', 'uid-9', 'wf-9', 'running')] });
    expect(button('Import this transaction')!.disabled).toBe(false);
  });

  it('imports once for a double click, and says so on the line and in the detail', async () => {
    const { promise, release } = held<AloneOutcome>();
    const importEntry = vi.fn(() => promise);
    const shown = await openNew({ importEntry });
    await shown.user.dblClick(button('Import this transaction')!);
    expect(importEntry).toHaveBeenCalledExactlyOnceWith(NEW);
    expect(button('Importing…')!.disabled).toBe(true);

    again(shown, { items: [IMPORTED] });
    await act(async () => release({ state: 'imported', id: 'ref-1' }));

    expect(rows()[0].textContent).toContain('Imported just now');
    expect(rows()[0].closest('li')!.className).not.toContain('todo');
    expect(within(detail()).getByRole('status').textContent).toBe('Imported just now');
    expect(value('Activity type')).toEqual(['Withdrawal']);
    // The button that had the focus is gone.
    expect(document.activeElement?.textContent).toBe('In Wealthfolio');
    expect(shown.app.api.toast.success).not.toHaveBeenCalled();
  });

  it('keeps the line among those not imported until the next filter, and counts it as imported', async () => {
    const shown = show(
      { items: [NEW, missing('ref-2')] },
      { importEntry: vi.fn(async () => ({ state: 'imported', id: 'ref-1' })) },
    );
    await shown.user.click(tab(/^Not imported/));
    await shown.user.click(rows()[0]);
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [IMPORTED, missing('ref-2')] });
    expect(words()).toEqual(['TEXT ref-1', 'TEXT ref-2']);
    expect(tab(/^Not imported/).textContent).toBe('Not imported 1');
    expect(tab(/^Imported/).textContent).toBe('Imported 1');

    await shown.user.click(tab(/^All/));
    expect(rows()[0].textContent).not.toContain('Imported just now');
    await shown.user.click(tab(/^Not imported/));
    expect(words()).toEqual(['TEXT ref-2']);
  });

  it('forgets it at a reload', async () => {
    const shown = await openNew({ importEntry: vi.fn(async () => ({ state: 'imported', id: 'ref-1' })) });
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [IMPORTED] });
    await shown.user.click(button('Reload from banks')!);
    expect(rows()[0].textContent).not.toContain('Imported just now');
    expect(detail()).toBeTruthy();
  });

  it('offers no second import of one that went in while Wealthfolio could not be read again', async () => {
    const shown = await openNew(
      { importEntry: vi.fn(async () => ({ state: 'imported', id: 'ref-1' })) },
      { items: [missing('ref-1', { outdated: true })] },
    );
    await shown.user.click(button('Import this transaction')!);
    expect(within(detail()).getByRole('status').textContent).toBe('Imported just now');
    expect(button('Import this transaction')).toBeNull();
    // Closed and opened again, it still says so.
    await shown.user.click(rows()[0]);
    await shown.user.click(rows()[0]);
    expect(button('Import this transaction')).toBeNull();
  });

  it('offers the import again once the activity just made was deleted in Wealthfolio', async () => {
    const shown = await openNew({ importEntry: vi.fn(async () => ({ state: 'imported', id: 'ref-1' })) });
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [IMPORTED] });
    expect(rows()[0].textContent).toContain('Imported just now');

    again(shown, { items: [NEW] }, { visit: {} });
    expect(rows()[0].textContent).toContain('Not imported yet');
    expect(tab(/^Imported/).textContent).toBe('Imported 0');
    expect(filled()).toEqual(['Import this transaction']);
  });

  it('stays on the line that holds the activity, when another one alike took it', async () => {
    const twins = [missing('A', { key: 'k0' }), missing('A#1', { key: 'k1' })];
    const shown = show({ items: twins }, { importEntry: vi.fn(async () => ({ state: 'imported', id: 'A#1' })) });
    await shown.user.click(rows()[1]);
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [item('A#1', { key: 'k0' }), missing('A', { key: 'k1' })] });
    expect(rows().map((r) => r.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    expect(rows()[0].textContent).toContain('Imported just now');
    expect(rows()[1].textContent).toContain('Not imported yet');
  });

  it('tells a failure in the detail, with a new try, and no toast', async () => {
    const importEntry = vi.fn(async () => ({ state: 'failed', problem: 'Offline' }));
    const { app, user } = await openNew({ importEntry });
    await user.click(button('Import this transaction')!);
    expect(within(detail()).getByRole('alert').textContent).toBe('This transaction could not be imported.Offline');
    expect(app.api.toast.error).not.toHaveBeenCalled();
    await user.click(button('Import this transaction')!);
    expect(importEntry).toHaveBeenCalledTimes(2);
    // Closed and opened again: that try is over.
    await user.click(rows()[0]);
    await user.click(rows()[0]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(app.api.toast.error).not.toHaveBeenCalled();
  });

  const FAILED = 'The transaction TEXT ref-1 of Dec 10, 2026 could not be imported. Offline';

  it('tells a failure by a toast once its detail is closed, or another one open', async () => {
    const { promise, release } = held<AloneOutcome>();
    const { app, user } = await openNew({ importEntry: vi.fn(() => promise) }, { items: [NEW, missing('ref-2')] });
    await user.click(button('Import this transaction')!);
    await user.click(rows()[1]);
    // One import does not hold back that of another line.
    expect(button('Import this transaction')!.disabled).toBe(false);
    await act(async () => release({ state: 'failed', problem: 'Offline' }));
    expect(app.api.toast.error).toHaveBeenCalledExactlyOnceWith(FAILED);
    expect(within(detail()).queryByRole('alert')).toBeNull();
  });

  it('gives back the focus the button lost while it was off, and takes it from nothing else', async () => {
    const first = held<AloneOutcome>();
    const second = held<AloneOutcome>();
    const importEntry = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { user } = await openNew({ importEntry });
    await user.click(button('Import this transaction')!);
    // A browser takes the focus off a button that turns off, which jsdom does not.
    (document.activeElement as HTMLElement).blur();
    await act(async () => first.release({ state: 'failed', problem: 'Offline' }));
    expect(document.activeElement?.textContent).toBe('In Wealthfolio');

    await user.click(button('Import this transaction')!);
    button('Raw data and identifiers')!.focus();
    await act(async () => second.release({ state: 'failed', problem: 'Offline' }));
    expect(document.activeElement?.textContent).toBe('Raw data and identifiers');
  });

  it('tells a failure by a toast once the page is left, and nothing of a success', async () => {
    const { promise, release } = held<AloneOutcome>();
    const { app, user, unmount } = await openNew({ importEntry: vi.fn(() => promise) });
    await user.click(button('Import this transaction')!);
    unmount();
    await act(async () => release({ state: 'failed', problem: 'Offline' }));
    expect(app.api.toast.error).toHaveBeenCalledExactlyOnceWith(FAILED);
    cleanup();

    const other = held<AloneOutcome>();
    const next = await openNew({ importEntry: vi.fn(() => other.promise) });
    await next.user.click(button('Import this transaction')!);
    next.unmount();
    await act(async () => other.release({ state: 'imported', id: 'ref-1' }));
    expect(next.app.api.toast.error).not.toHaveBeenCalled();
  });

  it('tells by a toast that its line went away, as its account left the list meanwhile', async () => {
    const { promise, release } = held<AloneOutcome>();
    const shown = await openNew({ importEntry: vi.fn(() => promise) });
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [] });
    await act(async () => release({ state: 'changed' }));
    expect(shown.app.api.toast.error).toHaveBeenCalledExactlyOnceWith(
      'The transaction TEXT ref-1 of Dec 10, 2026 could not be imported. The link of this account changed meanwhile: this transaction was not imported.',
    );
  });

  it('gives the focus to the title of the page when the line went away with its button', async () => {
    const { promise, release } = held<AloneOutcome>();
    const shown = await openNew({ importEntry: vi.fn(() => promise) });
    await shown.user.click(button('Import this transaction')!);
    again(shown, { items: [], accounts: [] });
    expect(document.activeElement).toBe(document.body);
    await act(async () => release({ state: 'absent', absent: 'archived' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    expect(shown.app.api.toast.error).toHaveBeenCalledExactlyOnceWith(
      'The transaction TEXT ref-1 of Dec 10, 2026 could not be imported. This account is archived in Wealthfolio: nothing more is imported into it. Restore it, or choose another account.',
    );
  });

  it('shows the activity once a sync imported it while its detail was open', async () => {
    const shown = await openNew();
    again(shown, { items: [IMPORTED] });
    expect(value('Activity type')).toEqual(['Withdrawal']);
    expect(rows()[0].textContent).not.toContain('Imported just now');
    expect(filled()).toEqual(['Reload from banks']);
  });

  it('leaves Reload filled when the open line left the tab on its own', async () => {
    const shown = show({ items: [IMPORTED] });
    await shown.user.click(tab(/^Imported/));
    await shown.user.click(rows()[0]);
    // Its activity was deleted in Wealthfolio.
    again(shown, { items: [NEW] });
    expect(rows()).toHaveLength(0);
    expect(filled()).toEqual(['Reload from banks']);
  });

  it('gives the start date of its account, with nothing to do', async () => {
    const accounts = [{ ...BANK.accounts[0], importFrom: '2026-12-12' }];
    const { app } = await openNew(
      { connections: [{ ...BANK, accounts }] },
      { items: [missing('ref-1', { reason: 'beforeStart' })] },
    );
    expect(within(detail()).getByRole('status').textContent).toBe(
      'Before the start dateThis transaction is before the start date of the account (Dec 12, 2026), so it is not imported.',
    );
    expect(filled()).toEqual(['Reload from banks']);
    expect(app.checkEntry).not.toHaveBeenCalled();
  });
});

describe('EntriesView: a transaction of an account to link', () => {
  const TO_LINK = missing('card-1', {
    key: 'uid-2:card-1',
    accountUid: 'uid-2',
    accountId: undefined,
    reason: 'notLinked',
  });
  const DIALOG = { kind: 'account', sessionId: 's1', uid: 'uid-2' } as const;
  const openLink = async () => {
    const shown = show({ items: [TO_LINK] });
    await shown.user.click(rows()[0]);
    expect(filled()).toEqual(['Link this account']);
    await shown.user.click(button('Link this account')!);
    expect(shown.app.setDialog).toHaveBeenCalledExactlyOnceWith(DIALOG);
    again(shown, {}, { dialog: DIALOG });
    return shown;
  };
  const linkedTo = (accountId?: string, more: object = {}): Connection => ({
    ...BANK,
    accounts: [BANK.accounts[0], { ...BANK.accounts[1], accountId, ...more }],
  });

  it('leaves the line open once linked, on what it became, with the focus there', async () => {
    const shown = await openLink();
    const connections = [linkedTo('wf-2')];
    // Its activities are still to read: it has no line meanwhile.
    again(shown, { items: [], pending: true }, { dialog: null, connections });
    expect(document.activeElement).toBe(document.body);
    again(shown, { items: [{ ...TO_LINK, accountId: 'wf-2', reason: 'new' }] }, { dialog: null, connections });
    expect(document.activeElement?.textContent).toBe('In Wealthfolio');
    expect(within(detail()).getByRole('status').textContent).toMatch(
      /^Not imported yetThis account has not been synced yet\./,
    );
  });

  it('takes the focus to the title of the page when its line went away', async () => {
    const shown = await openLink();
    again(shown, { items: [] }, { dialog: null, connections: [linkedTo(undefined, { ignored: true })] });
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('does not wait for the dialog to fade: the focus still in it is lost', async () => {
    const closing = document.createElement('div');
    closing.append(document.createElement('button'));
    document.body.append(closing);
    try {
      for (const [connections, items, focus] of [
        [[linkedTo('wf-2')], [{ ...TO_LINK, accountId: 'wf-2', reason: 'new' }], 'In Wealthfolio'],
        [[linkedTo(undefined, { ignored: true })], [], 'All transactions'],
      ] as const) {
        const shown = await openLink();
        closing.querySelector('button')!.focus();
        closing.setAttribute('inert', '');
        again(shown, { items: [...items] }, { dialog: null, connections: [...connections] });
        expect(document.activeElement?.textContent).toBe(focus);
        cleanup();
      }
    } finally {
      closing.remove();
    }
  });

  it('leaves the focus where Wealthfolio puts it when the link was given up', async () => {
    const shown = await openLink();
    button('Link this account')!.focus();
    again(shown, {}, { dialog: null });
    expect(document.activeElement?.textContent).toBe('Link this account');
  });
});

describe('EntriesView: what is left to do', () => {
  const items = [
    item('1'),
    missing('2'),
    missing('3', { reason: 'notLinked' }),
    missing('4', { reason: 'beforeStart' }),
  ];
  const band = () => document.querySelector('.ebs-tx-todo');

  it('counts what is to import or to link, not what the start date leaves out, and shows it', async () => {
    const { user } = show({ items });
    expect(band()!.textContent).toBe('2 transactions are still to import or to linkShow them');
    await user.click(button('Show them')!);
    expect(words()).toEqual(['TEXT 2', 'TEXT 3', 'TEXT 4']);
    expect(band()).toBeNull();
    expect(document.activeElement).toBe(tab(/^Not imported/));
  });

  it('says one alone in the singular', () => {
    show({ items: items.slice(0, 2) });
    expect(band()!.textContent).toBe('1 transaction is still to import or to linkShow it');
  });

  it('is not there with nothing to do, nor while the number is not known', () => {
    show({ items: [items[0], items[3]] });
    expect(band()).toBeNull();
    cleanup();
    show({ items, pending: true });
    expect(band()).toBeNull();
    cleanup();
    show({ items, accounts: ACCOUNTS.slice(0, 1), unloaded: new Set(['uid-1']) });
    expect(band()).toBeNull();
  });
});

describe('EntriesView: the transactions that may be twice', () => {
  const TAG = 'Possible duplicate';
  const OTHER = { ...ACTIVITY, id: 'typed', date: '2026-12-09T18:20:00+00:00', description: 'Coffee' };
  const twice = (ref: string, more: Partial<EntryItem> = {}) =>
    item(ref, { doubles: [OTHER] as unknown as EntryItem['doubles'], ...more });
  const items = [
    item('1'),
    twice('2'),
    twice('3', { accountUid: 'uid-2' }),
    missing('4', { doubles: twice('2').doubles }),
  ];
  const doubles = () => screen.queryByRole('button', { name: /^Possible duplicate \d|^Possible duplicate –/ });
  const pressed = () => document.querySelector('.ebs-tx-tab[aria-pressed=true]')!.textContent;
  const tags = (row: number) => [...rows()[row].querySelectorAll('.ebs-tx-why')].map((b) => b.textContent);

  it('tags their line, beside another amount, and not one still to import', () => {
    const changed = { ...ACTIVITY, amount: '15' } as EntryItem['activity'];
    show({ items: [...items, twice('5', { activity: changed })] });
    expect([0, 1, 3, 4].map(tags)).toEqual([[], [TAG], ['Not imported yet'], ['Different amount', TAG]]);
    // In the name of the line, as a screen reader says it, and never in the color of a line to import.
    expect(screen.getByRole('button', { name: /TEXT 2.*Possible duplicate|Possible duplicate.*TEXT 2/ })).toBe(
      rows()[1],
    );
    expect(rows()[1].closest('li')!.className).toBe('ebs-tx-item');
  });

  it('has a tab for them, there only with some, whose number follows the account and the search', async () => {
    const { user } = show({ items });
    expect(doubles()!.textContent).toBe(`${TAG} 2`);
    await user.click(doubles()!);
    expect(words()).toEqual(['TEXT 2', 'TEXT 3']);
    await user.type(field(), 'TEXT 3{Enter}');
    expect([doubles()!.textContent, words()]).toEqual([`${TAG} 1`, ['TEXT 3']]);
    // A search that finds none does not take the open tab away.
    await user.clear(field());
    await user.type(field(), 'TEXT 1{Enter}');
    expect([doubles()!.textContent, pressed(), words()]).toEqual([`${TAG} 0`, `${TAG} 0`, []]);
    // Left open, it is one of the others: gone with nothing to show.
    await user.click(tab(/^All/));
    expect(doubles()).toBeNull();
    cleanup();
    show({ items: [item('1')] });
    expect(doubles()).toBeNull();
    cleanup();
    show({ items, pending: true });
    expect(doubles()!.textContent).toBe(`${TAG} –`);
  });

  it('goes back to all once the last one was deleted in Wealthfolio, and keeps the focus', async () => {
    const shown = show({ items });
    await shown.user.click(doubles()!);
    expect(document.activeElement).toBe(doubles());
    again(shown, { items: [item('1'), item('2'), twice('3', { accountUid: 'uid-2' })] });
    expect([pressed(), words()]).toEqual([`${TAG} 1`, ['TEXT 3']]);
    again(shown, { items: [item('1'), item('2'), item('3', { accountUid: 'uid-2' })] });
    expect([pressed(), words()]).toEqual(['All 3', ['TEXT 1', 'TEXT 2', 'TEXT 3']]);
    expect(document.activeElement).toBe(tab(/^All/));
    // One that comes back does not open the tab again by itself.
    again(shown, { items });
    expect(pressed()).toBe('All 4');
  });

  it('stays on its tab while the account of its duplicates loads, as after a renewal in another tab', async () => {
    const shown = show({ items });
    await shown.user.click(doubles()!);
    again(shown, { items: [], pending: true });
    expect(pressed()).toBe(`${TAG} –`);
    again(shown, { items });
    expect([pressed(), words()]).toEqual([`${TAG} 2`, ['TEXT 2', 'TEXT 3']]);
    again(shown, { items: [], pending: true });
    again(shown, { items: [item('1')] });
    expect(pressed()).toBe('All 1');
  });

  it('goes back to all with the search kept, and leaves the focus where the user is', async () => {
    const shown = show({ items });
    await shown.user.click(doubles()!);
    await shown.user.type(field(), 'TEXT 2{Enter}');
    again(shown, { items: [item('1'), item('2')] });
    expect([pressed(), words()]).toEqual(['All 1', ['TEXT 2']]);
    expect(document.activeElement).toBe(field());
  });

  it('keeps the detail open on its line, and its focus, when its double is the one deleted', async () => {
    const shown = show({ items });
    await shown.user.click(doubles()!);
    await shown.user.click(rows()[0]);
    await shown.user.click(button('Open activities')!);
    again(shown, { items: [item('1'), item('2')] });
    expect([pressed(), words()]).toEqual(['All 2', ['TEXT 1', 'TEXT 2']]);
    expect(detail().closest('li')!.textContent).toContain('TEXT 2');
    expect(document.activeElement).toBe(button('Open activities'));
  });

  it('shows the other activity with its time in the detail, and a way to the activities alone', async () => {
    const { app, user } = show({ items: [twice('2')] });
    await user.click(rows()[0]);
    const box = within(detail()).getByRole('status');
    expect(box.querySelector('strong')!.textContent).toBe(TAG);
    expect(within(box).getByRole('heading').textContent).toBe('Other activity');
    expect([...box.querySelectorAll('dd')].map((d) => d.textContent)).toEqual([
      'Withdrawal',
      'Coffee',
      expect.stringMatching(/12\.00/),
      expect.stringMatching(/2026.* at \d/),
    ]);
    expect(filled()).toEqual(['Reload from banks']);
    const names = within(detail())
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names).toEqual(['Open activities', 'Raw data and identifiers']);
    await user.click(button('Open activities')!);
    expect(app.api.navigation.navigate).toHaveBeenCalledWith('/activities');
  });

  it('warns by the import button of one not imported yet', async () => {
    const { user } = show({ items: [items[3]] });
    await user.click(rows()[0]);
    expect(detail().textContent).toContain('importing it would duplicate it.');
    expect(within(detail()).queryByText('Other activity')).toBeNull();
    expect(button('Import this transaction')).not.toBeNull();
  });
});

describe('EntriesView: the amount of the bank restored', () => {
  const RESTORE = "Restore the bank's amount";
  const DONE = "Bank's amount restored";
  const changed = (activity: object = {}, more: Partial<EntryItem> = {}) =>
    item('ref-1', { activity: { ...ACTIVITY, amount: '15', ...activity } as EntryItem['activity'], ...more });
  const CHANGED = changed();
  const BACK = changed({ amount: '12' });
  const LEG = { activityType: 'TRANSFER_OUT', sourceGroupId: 'g1' };
  const TRANSFER = changed(LEG);
  const OTHER = { id: 'act-2', accountId: 'wf-2', accountName: 'Savings', currency: 'EUR', amount: '15', after: 12 };
  const LINK: Link = { state: 'linked', other: OTHER };
  const alert = () => within(detail()).queryByRole('alert');
  const dialog = () => screen.queryByRole('dialog');

  async function openChanged(more: object = {}, items: EntryItem[] = [CHANGED]) {
    const shown = show({ items }, more);
    await shown.user.click(rows()[0]);
    return shown;
  }

  it('is told on the line by a tag, for the amount or its currency alone, never in the color of a line to import', () => {
    const lines = [
      [CHANGED, true],
      [changed({ amount: '12', currency: 'USD' }), true],
      [changed({ activityType: 'FEE' }), true],
      [BACK, false],
      [changed({ amount: '12', date: '2026-12-08T00:00:00Z' }), false],
      [missing('ref-1'), false],
    ] as const;
    for (const [line, told] of lines) {
      show({ items: [line] });
      expect(within(rows()[0]).queryAllByText('Different amount')).toHaveLength(told ? 1 : 0);
      if (told) expect(document.querySelector('.ebs-tx-item.todo')).toBeNull();
      cleanup();
    }
  });

  it('has its tag no more once restored, even when Wealthfolio could not be read again', async () => {
    const shown = await openChanged();
    expect(within(rows()[0]).getByText('Different amount')).toBeTruthy();
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [{ ...CHANGED, outdated: true }] });
    expect(within(rows()[0]).queryByText('Different amount')).toBeNull();
  });

  it('says nothing on the activity of another account of what came of the former one', async () => {
    const relinked = (more: object = {}) => ({
      ...changed({ id: 'act-9', accountId: 'wf-2', ...more }, { outdated: true }),
      accountId: 'wf-2',
    });
    // Linked to another one after the write, then during it.
    const shown = await openChanged();
    await shown.user.click(button(RESTORE)!);
    expect(shown.app.restoreAmount).toHaveBeenCalledOnce();
    again(shown, { items: [relinked()] });
    expect(screen.queryByText(DONE)).toBeNull();
    expect(value('Amount')).toEqual(['-€12.00', '€15.00 €12.00 at the bank']);
    cleanup();
    const { promise, release } = held<RestoreOutcome>();
    const restoreAmount = vi.fn(() => promise);
    const during = await openChanged({ restoreAmount });
    await during.user.click(button(RESTORE)!);
    again(during, { items: [relinked()] }, { restoreAmount });
    await act(async () => release({ state: 'moved' }));
    expect(alert()).toBeNull();
    expect(during.app.api.toast.error).toHaveBeenCalledOnce();
  });

  it('does not say it of an activity made again meanwhile', async () => {
    const shown = await openChanged();
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [changed({ id: 'act-9' }, { outdated: true })] });
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it('is offered beside the difference, outlined, with what it does to a split', async () => {
    const { app, user, container } = await openChanged();
    expect(button(RESTORE)!.className).not.toContain('primary');
    expect([...container.querySelectorAll('.ebs-btn-primary')].map((b) => b.textContent)).toEqual([
      'Reload from banks',
    ]);
    expect(within(detail()).getByText(/its split will be erased/)).toBeTruthy();
    await user.click(button(RESTORE)!);
    expect(app.restoreAmount).toHaveBeenCalledExactlyOnceWith(CHANGED, undefined);
    expect(app.readLink).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it('says nothing of a split where Spending is off, nor anything once nothing is to restore', async () => {
    await openChanged({ spending: { enabled: false, accountIds: [] } });
    expect(button(RESTORE)).toBeTruthy();
    expect(screen.queryByText(/split/)).toBeNull();
    for (const same of [
      BACK,
      changed({ ...LEG, currency: 'USD' }),
      changed({ amount: '12', date: '2026-12-08T00:00:00Z' }),
    ]) {
      cleanup();
      await openChanged({}, [same]);
      expect(button(RESTORE)).toBeNull();
      expect(screen.queryByText(/split/)).toBeNull();
      expect(button('Open activities')).toBeTruthy();
    }
  });

  it('restores the currency too, and says nothing of a split when the number stays', async () => {
    const line = changed({ amount: '12', currency: 'USD' });
    const { app, user } = await openChanged({}, [line]);
    expect(screen.queryByText(/split/)).toBeNull();
    await user.click(button(RESTORE)!);
    expect(app.restoreAmount).toHaveBeenCalledExactlyOnceWith(line, undefined);
  });

  it('writes once for a double click, says so, and gives the focus the button had to the block', async () => {
    const { promise, release } = held<RestoreOutcome>();
    const restoreAmount = vi.fn(() => promise);
    const shown = await openChanged({ restoreAmount });
    await shown.user.dblClick(button(RESTORE)!);
    expect(restoreAmount).toHaveBeenCalledTimes(1);
    expect(button('Restoring…')!.disabled).toBe(true);
    again(shown, { items: [BACK] }, { restoreAmount });
    await act(async () => release({ state: 'corrected' }));
    expect(within(detail()).getByRole('status').textContent).toBe(DONE);
    expect(button(RESTORE)).toBeNull();
    expect(document.querySelector('.ebs-tx-changed')).toBeNull();
    expect(document.activeElement?.textContent).toBe('In Wealthfolio');
    expect(shown.app.api.toast.error).not.toHaveBeenCalled();
  });

  it('shows the amount restored, and offers it no more, when Wealthfolio could not be read again', async () => {
    const shown = await openChanged();
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [{ ...CHANGED, outdated: true }] });
    expect(screen.getByText(DONE)).toBeTruthy();
    expect(value('Amount')).toEqual(['-€12.00', '€12.00']);
    expect(button(RESTORE)).toBeNull();
  });

  it('offers it again once the amount changed again', async () => {
    const shown = await openChanged();
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [BACK] });
    expect(screen.getByText(DONE)).toBeTruthy();
    again(shown, { items: [changed({ amount: '20' })] });
    expect(screen.queryByText(DONE)).toBeNull();
    expect(button(RESTORE)!.disabled).toBe(false);
  });

  it('no longer says so once the activity is deleted', async () => {
    const shown = await openChanged();
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [BACK] });
    expect(screen.getByText(DONE)).toBeTruthy();
    again(shown, { items: [missing('ref-1')] });
    expect(screen.queryByText(DONE)).toBeNull();
  });

  it('is off, and says why, while Wealthfolio could not be read again', async () => {
    await openChanged({}, [changed({}, { outdated: true })]);
    expect(button(RESTORE)!.disabled).toBe(true);
    expect(screen.getByText(/the amount cannot be restored for now/)).toBeTruthy();
    cleanup();
    await openChanged({ readLink: vi.fn(async () => ({ state: 'unread' })) }, [TRANSFER]);
    expect(button(RESTORE)!.disabled).toBe(true);
  });

  it('tells in the detail why nothing was written, and lets the user try again', async () => {
    const restoreAmount = vi
      .fn<() => Promise<RestoreOutcome>>()
      .mockResolvedValueOnce({ state: 'moved' })
      .mockResolvedValueOnce({ state: 'failed', problem: 'Addon is not allowed to call activities.update' })
      .mockResolvedValue({ state: 'corrected' });
    const shown = await openChanged({ restoreAmount });
    await shown.user.click(button(RESTORE)!);
    expect(alert()!.textContent).toBe(
      'The amount could not be restored.This activity changed in Wealthfolio meanwhile: nothing was written.',
    );
    await shown.user.click(button(RESTORE)!);
    expect(alert()!.textContent).toContain('not allowed to call activities.update');
    await shown.user.click(button(RESTORE)!);
    expect(alert()).toBeNull();
    expect(shown.app.api.toast.error).not.toHaveBeenCalled();
  });

  it('keeps the reason on the line once its activity is gone', async () => {
    const shown = await openChanged({ restoreAmount: vi.fn(async () => ({ state: 'gone' })) });
    await shown.user.click(button(RESTORE)!);
    again(shown, { items: [missing('ref-1')] });
    expect(screen.getByText(/no longer in this Wealthfolio account/)).toBeTruthy();
  });

  it('forgets what was said once the detail is closed', async () => {
    const { user } = await openChanged({ restoreAmount: vi.fn(async () => ({ state: 'moved' })) });
    await user.click(button(RESTORE)!);
    expect(alert()).toBeTruthy();
    await user.click(rows()[0]);
    await user.click(rows()[0]);
    expect(alert()).toBeNull();
  });

  it('tells a failure by a toast, and a success by nothing, once the detail is no longer on screen', async () => {
    for (const leave of ['close', 'other', 'page', 'gone'] as const) {
      for (const result of [{ state: 'absent', absent: 'archived' }, { state: 'corrected' }] as RestoreOutcome[]) {
        const { promise, release } = held<RestoreOutcome>();
        const restoreAmount = vi.fn(() => promise);
        const shown = await openChanged({ restoreAmount }, [CHANGED, item('ref-2')]);
        await shown.user.click(button(RESTORE)!);
        if (leave === 'page') shown.unmount();
        else if (leave === 'gone') again(shown, { items: [item('ref-2')] }, { restoreAmount });
        else await shown.user.click(rows()[leave === 'close' ? 0 : 1]);
        await act(async () => release(result));
        const told = vi.mocked(shown.app.api.toast.error).mock.calls.map(([text]) => text);
        expect(told).toHaveLength(result.state === 'corrected' ? 0 : 1);
        if (told.length) {
          expect(told[0]).toMatch(/^The amount of the transaction TEXT ref-1 of Dec 10, 2026 could not be restored\. /);
        }
        if (leave === 'other') expect(within(detail()).queryByText(DONE)).toBeNull();
        cleanup();
      }
    }
  });

  describe('on a linked transfer', () => {
    const readLink = () => vi.fn(async () => LINK);

    it('asks first, naming the other account and what changes there', async () => {
      const { app, user } = await openChanged({ readLink: readLink() }, [TRANSFER]);
      // Wealthfolio splits no linked transfer.
      expect(screen.queryByText(/split/)).toBeNull();
      await user.click(await screen.findByRole('button', { name: RESTORE }));
      expect(dialog()!.textContent).toContain('This activity goes from €15.00 to €12.00.');
      expect(dialog()!.textContent).toContain(
        'It is linked to an activity of Savings, which goes from €15.00 to €12.00 too.',
      );
      expect(app.restoreAmount).not.toHaveBeenCalled();
      await user.dblClick(within(dialog()!).getByRole('button', { name: 'Restore both amounts' }));
      expect(app.restoreAmount).toHaveBeenCalledExactlyOnceWith(TRANSFER, OTHER);
    });

    it('writes nothing once given up, by the button or by Escape', async () => {
      const { app, user } = await openChanged({ readLink: readLink() }, [TRANSFER]);
      const ask = async () => user.click(await screen.findByRole('button', { name: RESTORE }));
      await ask();
      await user.click(within(dialog()!).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(dialog()).toBeNull());
      await ask();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(dialog()).toBeNull());
      expect(app.restoreAmount).not.toHaveBeenCalled();
    });

    it('asks nothing when the other side already has its amount', async () => {
      const same = { ...OTHER, amount: '12.00' };
      const { app, user } = await openChanged({ readLink: vi.fn(async () => ({ state: 'linked', other: same })) }, [
        TRANSFER,
      ]);
      await user.click(await screen.findByRole('button', { name: RESTORE }));
      expect(dialog()).toBeNull();
      expect(app.restoreAmount).toHaveBeenCalledExactlyOnceWith(TRANSFER, same);
    });

    it('sends to the activities when its other side cannot be found', async () => {
      await openChanged({}, [TRANSFER]);
      expect(await screen.findByText(/The other side of this transfer cannot be found/)).toBeTruthy();
      expect(button(RESTORE)).toBeNull();
      expect(button('Open activities')).toBeTruthy();
    });

    it('offers nothing until the other side is read, looks again on return, and shows no answer of another line', async () => {
      const slow = held<Link>();
      const read = vi.fn(() => slow.promise);
      const second = { ...changed(LEG), key: 'uid-1:ref-2', ref: 'ref-2' };
      const shown = await openChanged({ readLink: read }, [TRANSFER, second]);
      expect(button(RESTORE)).toBeNull();
      const never = held<Link>();
      read.mockImplementation(() => never.promise);
      await shown.user.click(rows()[1]);
      await act(async () => slow.release(LINK));
      expect(button(RESTORE)).toBeNull();
      expect(read).toHaveBeenCalledTimes(2);
      again(shown, { items: [TRANSFER, { ...second, activity: { ...second.activity! } }] }, { readLink: read });
      expect(read).toHaveBeenCalledTimes(3);
    });

    it('looks at the other side again each time the activities are read, after a failed read or a write refused', async () => {
      const readLink = vi.fn<() => Promise<Link>>().mockResolvedValueOnce({ state: 'unread' }).mockResolvedValue(LINK);
      const more = { readLink, restoreAmount: vi.fn(async () => ({ state: 'moved' })) };
      const shown = await openChanged(more, [TRANSFER]);
      expect(button(RESTORE)!.disabled).toBe(true);
      again(shown, { items: [changed(LEG)] }, more);
      await waitFor(() => expect(button(RESTORE)!.disabled).toBe(false));

      // Changed in another tab: the write is refused, and the next question tells the new amount.
      const ask = async () => shown.user.click(button(RESTORE)!);
      await ask();
      await shown.user.click(within(dialog()!).getByRole('button', { name: 'Restore both amounts' }));
      const now: Link = { state: 'linked', other: { ...OTHER, amount: '14' } };
      readLink.mockResolvedValue(now);
      again(shown, { items: [changed(LEG)] }, more);
      await waitFor(() => expect(dialog()).toBeNull());
      await ask();
      expect(dialog()!.textContent).toContain('which goes from €14.00 to €12.00 too.');
      expect(readLink).toHaveBeenCalledTimes(3);
    });

    it('closes the question with the line it is about', async () => {
      const more = { readLink: readLink() };
      const shown = await openChanged(more, [TRANSFER]);
      await shown.user.click(await screen.findByRole('button', { name: RESTORE }));
      expect(dialog()).toBeTruthy();
      again(shown, { items: [] }, more);
      await waitFor(() => expect(dialog()).toBeNull());
      // Nor asks it again on its own, once the line is back.
      again(shown, { items: [TRANSFER] }, more);
      expect(await screen.findByRole('button', { name: RESTORE })).toBeTruthy();
      expect(dialog()).toBeNull();
      expect(shown.app.restoreAmount).not.toHaveBeenCalled();
    });
  });
});
