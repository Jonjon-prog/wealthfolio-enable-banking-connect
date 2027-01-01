// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankSync, Dialog } from '../hooks/useBankSync';
import { en } from '../i18n/en';
import { closedAll, closedTo } from '../lib/dialog';
import { msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { OpenDialog } from './OpenDialog';

beforeAll(() => {
  installTestI18n();
  // jsdom has neither; the menu's screen in the bottom sheet (cmdk) measures and scrolls its list.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
  cleanup();
  window.innerWidth = 1024;
});

/** Wealthfolio's dialog turns into a bottom sheet under 768 px, read on resize. */
async function resizeTo(width: number) {
  await act(async () => {
    window.innerWidth = width;
    window.dispatchEvent(new Event('resize'));
  });
}

const NOW = Date.parse('2026-12-11T12:00:00Z');

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    now: NOW,
    connections: [
      {
        sessionId: 'session-1',
        aspsp: { name: 'Demo Bank', country: 'FR' },
        validUntil: '2027-03-01T00:00:00Z',
        accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1', syncEnabled: true }],
      },
    ],
    accounts: [
      { id: 'wf-1', name: 'Checking', isActive: true, isArchived: false },
      { id: 'wf-2', name: 'Savings', isActive: true, isArchived: false },
    ],
    stats: {},
    spending: null,
    authUrl: null,
    warningFor: () => null,
    wfAccountName: (id: string) => (id === 'wf-1' ? 'Checking' : undefined),
    saveAccount: vi.fn(async () => 'saved'),
    suggestImportStart: vi.fn(async () => undefined),
    submitReturnUrl: vi.fn(async () => false),
    api: { toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}

/** Opens the dialogs from a button and drops them on close, as BankSyncApp does. */
function Harness({ app, first }: { app: BankSync; first: Exclude<Dialog, null> }) {
  const [dialog, setDialog] = useState<Dialog>(null);
  const closeDialog = (expected: Exclude<Dialog, null>) => setDialog((open) => closedTo(open, expected));
  const leaveDialog = (expected: Exclude<Dialog, null>) => setDialog((open) => closedAll(open, expected));
  const wired = { ...app, dialog, setDialog, closeDialog, leaveDialog } as BankSync;
  return (
    <>
      <button onClick={() => setDialog(first)}>Open</button>
      <input aria-label="Outside" />
      <OpenDialog app={wired} />
    </>
  );
}

const FEEDS = 'Feeds this Wealthfolio account';
const menu = () => screen.getByRole('combobox', { name: FEEDS });
/** What the closed menu shows. */
const menuText = () => menu().textContent;
type User = ReturnType<typeof userEvent.setup>;

/** Chooses in Wealthfolio's menu as a user does: its button, then the option in the list it opens. */
async function pick(user: User, option: string) {
  await user.click(menu());
  await user.click(await screen.findByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
}

/** The options of the menu, read from its open list, which closes again. */
async function optionsOf(user: User) {
  await user.click(menu());
  const names = (await screen.findAllByRole('option')).map((o) => o.textContent);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  return names;
}

const DATE = 'Import transactions booked from';
/** The day the date field holds, as the form would send it. */
const dateValue = () => (document.querySelector('input[name="importFrom"]') as HTMLInputElement | null)?.value ?? '';

/** Types a day into the date field, segment by segment, in the order of the en-US format. */
async function typeDate(user: User, iso: string) {
  const [year, month, day] = iso.split('-');
  await user.click(within(screen.getByRole('group', { name: DATE })).getAllByRole('spinbutton')[0]);
  await user.keyboard(`${month}${day}${year}`);
}

/** Empties the date field, segment by segment. */
async function emptyDate(user: User) {
  for (const segment of within(screen.getByRole('group', { name: DATE })).getAllByRole('spinbutton')) {
    await user.click(segment);
    await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
  }
}

const ACCOUNT = { kind: 'account', sessionId: 'session-1', uid: 'uid-1' } as const;
const BANK = { kind: 'bank', sessionId: 'session-1' } as const;

async function open(first: Exclude<Dialog, null>, app = fakeApp()) {
  const user = userEvent.setup();
  const view = render(<Harness app={app} first={first} />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  await user.keyboard('{Enter}');
  const dialog = await screen.findByRole('dialog');
  const rerender = (next: BankSync) => view.rerender(<Harness app={next} first={first} />);
  return { user, opener, dialog, app, rerender };
}

/** A click on the page behind the dialog, where its backdrop lies. */
async function clickOutside(user: ReturnType<typeof userEvent.setup>) {
  const backdrop = document.querySelector('[data-slot="dialog-overlay"]');
  expect(backdrop).not.toBeNull();
  await user.click(backdrop!);
}

describe('Edit account: a Wealthfolio account archived meanwhile', () => {
  const without = (app: BankSync, id: string) =>
    ({ ...app, accounts: app.accounts.filter((a) => a.id !== id) }) as BankSync;
  const save = () => screen.getByRole('button', { name: 'Save' });

  it('is asked for again when it was only chosen here', async () => {
    const base = fakeApp();
    const toLink = fakeApp({
      connections: base.connections.map((c) => ({
        ...c,
        accounts: c.accounts.map(({ accountId: _link, ...a }) => a),
      })),
    });
    const { user, app, rerender } = await open(ACCOUNT, toLink);
    const link = () => screen.getByRole('button', { name: 'Link account' });
    await pick(user, 'Savings');
    expect(link()).toHaveProperty('disabled', false);
    rerender(without(app, 'wf-2'));
    expect(menuText()).not.toContain('Savings');
    expect(link()).toHaveProperty('disabled', true);
  });

  it('goes back to the account saved, shown in the menu, without the start proposed for the other', async () => {
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-02', last: '2026-12-01', count: 3 }));
    const { user, app, rerender } = await open(ACCOUNT, fakeApp({ suggestImportStart }));
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-02'));
    rerender(without(app, 'wf-2'));
    expect(menuText()).toContain('Checking');
    await waitFor(() => expect(dateValue()).toBe(''));
    await user.click(screen.getByRole('switch'));
    await user.click(save());
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-1',
        syncEnabled: false,
        importFrom: undefined,
      },
      expect.anything(),
    );
  });

  it('does not come back by itself once restored, and the date typed meanwhile stays', async () => {
    const { user, app, rerender } = await open(ACCOUNT);
    await pick(user, 'Savings');
    rerender(without(app, 'wf-2'));
    await typeDate(user, '2026-06-01');
    rerender(app);
    expect(menuText()).toContain('Checking');
    await user.click(save());
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-1',
        syncEnabled: true,
        importFrom: '2026-06-01',
      },
      expect.anything(),
    );
  });

  it('gets no start from a proposal still being read when it goes', async () => {
    let answer = (_start: unknown) => {};
    const suggestImportStart = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user, app, rerender } = await open(
      ACCOUNT,
      fakeApp({ suggestImportStart: suggestImportStart as unknown as BankSync['suggestImportStart'] }),
    );
    await pick(user, 'Savings');
    rerender(without(app, 'wf-2'));
    await act(async () => answer({ suggested: '2026-12-02', last: '2026-12-01', count: 3 }));
    expect(menuText()).toContain('Checking');
    expect(dateValue()).toBe('');
    expect(save()).toHaveProperty('disabled', false);
  });

  it('stays linked when it already was, and the menu says so', async () => {
    const { app, rerender } = await open(ACCOUNT);
    rerender({ ...without(app, 'wf-1'), wfAccountName: () => undefined } as BankSync);
    expect(menuText()).toContain('feeds a Wealthfolio account');
    expect(save()).toHaveProperty('disabled', false);
  });
});

describe('Account dialog: a Wealthfolio account archived, not found or deleted', () => {
  const gone = (absent: 'archived' | 'unknown' | 'deleted', over: Partial<BankSync> = {}) => {
    const app = fakeApp({ spending: { enabled: true, accountIds: ['wf-1'] }, ...over } as Partial<BankSync>);
    const [bank] = app.connections;
    const accountId = absent === 'deleted' ? undefined : 'wf-1';
    return {
      ...app,
      connections: [{ ...bank, accounts: [{ ...bank.accounts[0], accountId, absent }] }],
      accounts: absent === 'archived' ? [{ ...app.accounts[0], isArchived: true }, app.accounts[1]] : [app.accounts[1]],
      openAccounts: vi.fn(async () => {}),
    } as BankSync;
  };
  const ARCHIVED = en.editAccount.archived;
  const openAccounts = () => screen.queryByRole('button', { name: 'Open Accounts' });

  it('says that an archived one takes no import, and opens the accounts of Wealthfolio, where it is restored', async () => {
    const app = gone('archived');
    const { user, dialog } = await open(ACCOUNT, app);
    expect(menuText()).toBe('Checking');
    expect(dialog.textContent).toContain(ARCHIVED);
    expect(dialog.querySelectorAll('.ebs-warn .ebs-sentence')).toHaveLength(2);
    expect(dialog.textContent).not.toContain(en.editAccount.syncOn);
    expect(dialog.textContent).not.toContain(en.editAccount.spendingOn);
    expect(openAccounts()!.className).toBe('ebs-btn ebs-btn-sm');
    await user.click(openAccounts()!);
    expect(app.openAccounts).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps a change not saved while the user is on that page', async () => {
    const app = gone('archived');
    const { user } = await open(ACCOUNT, app);
    await user.click(screen.getByRole('switch'));
    await user.click(openAccounts()!);
    expect(app.openAccounts).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(app.saveAccount).not.toHaveBeenCalled();
  });

  it('says nothing of it any more once another account is chosen', async () => {
    const { user, dialog } = await open(ACCOUNT, gone('archived'));
    await pick(user, 'Savings');
    expect(dialog.textContent).not.toContain(ARCHIVED);
    expect(openAccounts()).toBeNull();
    expect(dialog.textContent).toContain(en.editAccount.syncOn);
  });

  it('says that one cannot be found, without a page to open', async () => {
    const { dialog } = await open(ACCOUNT, gone('unknown'));
    expect(dialog.textContent).toContain(en.editAccount.notFound);
    expect(openAccounts()).toBeNull();
  });

  it('asks for another account once it was deleted, which is no choice any more', async () => {
    const { user, dialog } = await open(ACCOUNT, gone('deleted'));
    expect(dialog.textContent).toContain(en.editAccount.deleted);
    expect(openAccounts()).toBeNull();
    expect(menuText()).toBe(en.editAccount.choose);
    expect(await optionsOf(user)).toEqual(['Savings', en.editAccount.createCash, en.common.dontImport]);
    await pick(user, 'Savings');
    expect(dialog.textContent).not.toContain(en.editAccount.deleted);
  });

  it('keeps the start date of the link to a deleted account, for the account chosen in its place', async () => {
    const app = gone('deleted');
    const [bank] = app.connections;
    const { user } = await open(ACCOUNT, {
      ...app,
      connections: [{ ...bank, accounts: [{ ...bank.accounts[0], importFrom: '2026-10-01' }] }],
    });
    expect(dateValue()).toBe('2026-10-01');
    await pick(user, 'Savings');
    expect(dateValue()).toBe('2026-10-01');
  });
});

describe('Account dialog: the Spending tracker', () => {
  const untracked = (id?: string) => (id === 'wf-2' ? msg('spending.untracked') : null);

  it('opens it and closes, as the user leaves the page, when nothing changed', async () => {
    const openSpending = vi.fn(async () => {});
    const { user, app } = await open(ACCOUNT, fakeApp({ warningFor: () => msg('spending.untracked'), openSpending }));

    const button = screen.getByRole('button', { name: 'Open Spending tracker' });
    expect(button.className).toBe('ebs-btn ebs-btn-sm');
    expect(button.querySelector('svg')).toBeNull();
    await user.click(button);
    expect(openSpending).toHaveBeenCalledTimes(1);
    expect(app.saveAccount).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes Manage bank as well when opened from there', async () => {
    const openSpending = vi.fn(async () => {});
    const { user } = await open(BANK, fakeApp({ warningFor: () => msg('spending.untracked'), openSpending }));
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE · EUR' }));
    await screen.findByRole('dialog', { name: 'Edit account' });

    await user.click(screen.getByRole('button', { name: 'Open Spending tracker' }));
    expect(openSpending).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('saves a change first, under a label that says so, then opens it', async () => {
    const openSpending = vi.fn(async () => {});
    const { user, app } = await open(ACCOUNT, fakeApp({ warningFor: untracked, openSpending }));
    await pick(user, 'Savings');

    expect(screen.queryByRole('button', { name: 'Open Spending tracker' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Save and open Spending tracker' }));
    expect(app.saveAccount).toHaveBeenCalledExactlyOnceWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-2',
        syncEnabled: true,
        importFrom: undefined,
      },
      expect.anything(),
    );
    expect(openSpending).toHaveBeenCalledTimes(1);
    expect(vi.mocked(app.saveAccount).mock.invocationCallOrder[0]).toBeLessThan(
      openSpending.mock.invocationCallOrder[0],
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps Save and open Spending tracker off until the start proposed is known', async () => {
    let answer = (_found: unknown) => {};
    const suggestImportStart = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user } = await open(ACCOUNT, fakeApp({ warningFor: untracked, suggestImportStart } as Partial<BankSync>));
    await pick(user, 'Savings');
    const button = screen.getByRole('button', { name: 'Save and open Spending tracker' });

    expect(button).toHaveProperty('disabled', true);
    await act(async () => answer(undefined));

    await waitFor(() => expect(button).toHaveProperty('disabled', false));
  });

  it.each(['SECURITIES', 'CRYPTOCURRENCY'])(
    'says nothing of an account of type %s, which Spending cannot track',
    async (accountType) => {
      const accounts = [
        { id: 'wf-1', name: 'Checking', accountType: 'CASH', isActive: true, isArchived: false },
        { id: 'wf-2', name: 'Savings', accountType, isActive: true, isArchived: false },
      ] as BankSync['accounts'];
      const spending = { enabled: false, accountIds: [] };
      const { user } = await open(ACCOUNT, fakeApp({ accounts, spending }));
      expect(screen.getByText('Tracked in Spending.')).toBeTruthy();

      await pick(user, 'Savings');

      expect(screen.queryByText('Tracked in Spending.')).toBeNull();
    },
  );

  it('counts a paused sync as a change too', async () => {
    const { user } = await open(ACCOUNT, fakeApp({ warningFor: () => msg('spending.untracked') }));
    await user.click(screen.getByRole('switch', { name: 'Sync this account' }));
    expect(screen.getByRole('button', { name: 'Save and open Spending tracker' })).toBeTruthy();
  });

  it('stays with the draft and opens nothing when the save fails', async () => {
    const openSpending = vi.fn(async () => {});
    const saveAccount = vi.fn(async () => 'failed');
    const { user } = await open(
      ACCOUNT,
      fakeApp({ warningFor: untracked, openSpending, saveAccount } as Partial<BankSync>),
    );
    await pick(user, 'Savings');

    await user.click(screen.getByRole('button', { name: 'Save and open Spending tracker' }));
    expect(saveAccount).toHaveBeenCalledTimes(1);
    expect(openSpending).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy();
    expect(menuText()).toBe('Savings');
  });
});

describe('Manage bank', () => {
  it('draws the pencil of a linked account as the overview does, with no outline', async () => {
    await open(BANK, fakeApp());
    expect(screen.getByRole('button', { name: 'Edit JANE DOE · EUR' }).className).toBe('ebs-btn ebs-btn-ghost ebs-ib');
  });
});

describe('Account dialog: a save under way', () => {
  it.each([
    ['Save', 'Save'],
    ['Save and open Spending tracker', 'Save and open Spending tracker'],
  ])('sends one save on a double click on %s, and keeps both buttons off meanwhile', async (_, name) => {
    let answer: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user } = await open(
      ACCOUNT,
      fakeApp({ warningFor: () => msg('spending.untracked'), saveAccount } as Partial<BankSync>),
    );
    await user.click(screen.getByRole('switch', { name: 'Sync this account' }));

    await user.dblClick(screen.getByRole('button', { name }));
    expect(saveAccount).toHaveBeenCalledTimes(1);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    const spending = screen.getByRole('button', { name: 'Save and open Spending tracker' }) as HTMLButtonElement;
    expect(spending.disabled).toBe(true);

    await act(async () => answer('failed'));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(spending.disabled).toBe(false);
  });
});

describe('Edit account dialog', () => {
  it('offers the Spending tracker as well when Spending is off for all of Wealthfolio', async () => {
    await open(ACCOUNT, fakeApp({ warningFor: () => msg('spending.disabled'), openSpending: vi.fn(async () => {}) }));

    expect(screen.getByRole('button', { name: 'Open Spending tracker' })).toBeTruthy();
  });

  it('has no such button without a warning', async () => {
    await open(ACCOUNT);
    expect(screen.queryByRole('button', { name: 'Open Spending tracker' })).toBeNull();
  });

  it('is named by its visible title', async () => {
    await open(ACCOUNT);
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy();
  });

  it('stays open with the edit kept after a click outside', async () => {
    const { user } = await open(ACCOUNT);
    await pick(user, 'Savings');
    await clickOutside(user);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(menuText()).toBe('Savings');
  });

  it('stays open after a click outside with nothing changed', async () => {
    const { user } = await open(ACCOUNT);
    await clickOutside(user);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('closes on Escape with nothing changed and gives focus back to the opener', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('ignores Escape once an edit is made, and Cancel still closes', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('closes again on Escape once the edit is undone', async () => {
    const { user } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('switch'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    const { user, dialog } = await open(ACCOUNT);
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (const shift of [false, true]) {
      for (let i = 0; i < 12; i++) {
        await user.tab({ shift });
        await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      }
    }
  });

  it('saves, then closes and gives focus back to the opener', async () => {
    const { user, opener, app } = await open(ACCOUNT);
    await pick(user, 'Savings');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-2',
        syncEnabled: true,
        importFrom: undefined,
      },
      expect.anything(),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it.each(['failed', 'gone'])('stays open with its draft when the change was not saved (%s)', async (outcome) => {
    const { user } = await open(ACCOUNT, fakeApp({ saveAccount: vi.fn(async () => outcome) } as Partial<BankSync>));
    await pick(user, 'Savings');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(menuText()).toBe('Savings');
  });

  it('asks the hook to close its own dialog, not whichever one is open, when the save ends', async () => {
    let saved = (_outcome: string) => {};
    const saveAccount = vi.fn(() => new Promise<string>((resolve) => (saved = resolve)));
    const setDialog = vi.fn();
    const closeDialog = vi.fn();
    const first = fakeApp({ dialog: ACCOUNT, setDialog, closeDialog, saveAccount } as Partial<BankSync>);
    const user = userEvent.setup();
    render(<OpenDialog app={first} />);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => saved('saved'));

    expect(closeDialog).toHaveBeenCalledExactlyOnceWith(ACCOUNT);
    expect(setDialog).not.toHaveBeenCalled();
  });

  it('leaves a reopened editor alone when the save of the one before ends', async () => {
    let saved = (_outcome: string) => {};
    const saveAccount = vi.fn(() => new Promise<string>((resolve) => (saved = resolve)));
    const closeDialog = vi.fn();
    const first = fakeApp({ dialog: ACCOUNT, closeDialog, saveAccount } as Partial<BankSync>);
    const user = userEvent.setup();
    const view = render(<OpenDialog app={first} />);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    view.rerender(<OpenDialog app={{ ...first, dialog: null } as BankSync} />);
    view.rerender(<OpenDialog app={{ ...first, dialog: ACCOUNT } as BankSync} />);
    await act(async () => saved('saved'));

    expect(closeDialog).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('starts from the saved values of the new consent once it moved there, not from the draft', async () => {
    const user = userEvent.setup();
    const first = fakeApp({ dialog: ACCOUNT, setDialog: vi.fn() } as Partial<BankSync>);
    const view = render(<OpenDialog app={first} />);
    await pick(user, 'Savings');
    await user.click(screen.getByRole('switch'));

    // Another tab renewed the consent: the hook moved the editor to the account that took over.
    const renewed = {
      sessionId: 'session-2',
      aspsp: { name: 'Demo Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [{ uid: 'uid-2', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1', importFrom: '2026-12-01' }],
    };
    const moved = { kind: 'account', sessionId: 'session-2', uid: 'uid-2' } as const;
    view.rerender(<OpenDialog app={{ ...first, connections: [renewed], dialog: moved } as BankSync} />);

    expect(menuText()).toBe('Checking');
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect(dateValue()).toBe('2026-12-01');
  });
});

describe('Edit account dialog: the import start proposed for the chosen account', () => {
  type Proposal = { count: number; last: string; suggested: string };
  const SAVINGS: Proposal = { count: 214, last: '2026-11-30', suggested: '2026-12-01' };
  const JOINT: Proposal = { count: 1, last: '2026-10-14', suggested: '2026-10-15' };
  const ACCOUNTS = [
    { id: 'wf-1', name: 'Checking', isActive: true, isArchived: false },
    { id: 'wf-2', name: 'Savings', isActive: true, isArchived: false },
    { id: 'wf-3', name: 'Joint', isActive: true, isArchived: false },
  ];
  const byAccount: Record<string, Proposal> = { 'wf-1': JOINT, 'wf-2': SAVINGS, 'wf-3': JOINT };

  /** Reads that answer only when the test resolves them, in the order it chooses. */
  function heldReads() {
    const reads: Array<{ accountId: string; answer: (p: Proposal | undefined) => void }> = [];
    const suggestImportStart = vi.fn(
      (accountId: string) => new Promise<Proposal | undefined>((resolve) => reads.push({ accountId, answer: resolve })),
    );
    return { reads, suggestImportStart };
  }

  const appWith = (overrides: Partial<BankSync> = {}) =>
    fakeApp({
      accounts: ACCOUNTS,
      wfAccountName: (id: string) => ACCOUNTS.find((a) => a.id === id)?.name,
      suggestImportStart: vi.fn(async (id: string) => byAccount[id]),
      ...overrides,
    } as Partial<BankSync>);
  const SENTENCE = /The proposed date is the day after/;

  it('proposes the day after the last activity from elsewhere, and says why', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');

    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    expect(app.suggestImportStart).toHaveBeenCalledWith('wf-2');
    expect(
      screen.getByText(
        /^Up to .+, Savings already holds 214 transactions imported another way\. The proposed date is the day after, to avoid duplicates\.$/,
      ),
    ).toBeTruthy();
  });

  it('keeps Save off until the start proposed for the account chosen is known', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await pick(user, 'Savings');
    const save = screen.getByRole('button', { name: 'Save' });

    expect(save).toHaveProperty('disabled', true);
    await act(async () => reads[0].answer(SAVINGS));

    await waitFor(() => expect(save).toHaveProperty('disabled', false));
  });

  it('proposes nothing when the account holds no activity from elsewhere', async () => {
    const { user, app } = await open(ACCOUNT, appWith({ suggestImportStart: vi.fn(async () => undefined) }));
    await pick(user, 'Savings');

    await waitFor(() => expect(app.suggestImportStart).toHaveBeenCalled());
    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('proposes nothing either when its activities cannot be read', async () => {
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart: vi.fn(async () => 'unread' as const) }));
    await pick(user, 'Savings');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false));
    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('goes back to no date on the account linked, when none was saved', async () => {
    const { user } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await pick(user, 'Checking');

    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  });

  it('reads nothing for a Wealthfolio account still to create', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, 'Create a Wealthfolio account');

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateValue()).toBe('');
  });

  it("reads nothing for Don't import", async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, "Don't import");
    expect(app.suggestImportStart).not.toHaveBeenCalled();
  });

  const savedFrom = (importFrom: string) =>
    fakeApp().connections.map((c) => ({ ...c, accounts: c.accounts.map((a) => ({ ...a, importFrom })) }));

  const saveOn = () =>
    waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false));

  it('leaves the saved date with its account, whoever chose it, and proposes that of the next one', async () => {
    const { user, app } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01') }));
    await pick(user, 'Savings');

    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    expect(screen.getByText(/^Up to .+, Savings already holds 214 transactions/)).toBeTruthy();
    expect(app.suggestImportStart).toHaveBeenCalledExactlyOnceWith('wf-2');
  });

  it.each(['Savings', 'Create a Wealthfolio account'])('shows no date for %s, which holds nothing', async (name) => {
    const suggestImportStart = vi.fn(async () => undefined);
    const { user } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01'), suggestImportStart }));
    await pick(user, name);
    await saveOn();
    expect(dateValue()).toBe('');
  });

  it('shows the saved date again on the account linked, and saves nothing then', async () => {
    const { user, app } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01') }));
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    vi.mocked(app.suggestImportStart).mockClear();
    await pick(user, 'Checking');

    expect(dateValue()).toBe('2026-09-01');
    expect(app.suggestImportStart).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).not.toHaveBeenCalled();
  });

  it('keeps the date typed for each account, and shows it again there alone', async () => {
    const { user, app } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01') }));
    await typeDate(user, '2026-08-01');
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await typeDate(user, '2026-11-20');
    expect(screen.queryByText(SENTENCE)).toBeNull();
    await pick(user, 'Joint');
    await waitFor(() => expect(dateValue()).toBe('2026-10-15'));

    await pick(user, 'Checking');
    expect(dateValue()).toBe('2026-08-01');
    await pick(user, 'Savings');
    expect(dateValue()).toBe('2026-11-20');
    expect(app.suggestImportStart).toHaveBeenCalledTimes(2);
  });

  it('keeps a date emptied with its account too', async () => {
    const { user } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01') }));
    await emptyDate(user);
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await pick(user, 'Checking');
    expect(dateValue()).toBe('');
  });

  it('shows the saved date again once the account chosen is archived', async () => {
    const { user, app, rerender } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01') }));
    await pick(user, 'Savings');
    await saveOn();
    await emptyDate(user);
    rerender({ ...app, accounts: app.accounts.filter((a) => a.id !== 'wf-2') } as BankSync);

    expect(menuText()).toBe('Checking');
    expect(dateValue()).toBe('2026-09-01');
  });

  it('keeps the date shown last when the account chosen cannot be read, as none would import everything', async () => {
    const suggestImportStart = vi.fn(async (id: string) => (id === 'wf-3' ? ('unread' as const) : byAccount[id]));
    const { user } = await open(ACCOUNT, appWith({ connections: savedFrom('2026-09-01'), suggestImportStart }));
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await pick(user, 'Joint');
    await saveOn();
    expect(dateValue()).toBe('2026-09-01');

    await typeDate(user, '2026-08-01');
    await pick(user, 'Checking');
    expect(dateValue()).toBe('2026-09-01');
  });

  it.each([{ accountId: undefined }, { accountId: undefined, ignored: true }])(
    'keeps a date saved without a link on the account chosen: %j',
    async (state) => {
      const connections = savedFrom('2026-09-01').map((c) => ({
        ...c,
        accounts: c.accounts.map((a) => ({ ...a, ...state })),
      }));
      const { user, app } = await open(ACCOUNT, appWith({ connections } as Partial<BankSync>));
      await pick(user, 'Savings');
      expect(dateValue()).toBe('2026-09-01');
      expect(app.suggestImportStart).not.toHaveBeenCalled();
    },
  );

  it('keeps the date on screen, not that of an account archived, when the next one cannot be read', async () => {
    const suggestImportStart = vi.fn(async (id: string) => (id === 'wf-3' ? ('unread' as const) : byAccount[id]));
    const { user, app, rerender } = await open(
      ACCOUNT,
      appWith({ connections: savedFrom('2026-09-01'), suggestImportStart }),
    );
    await pick(user, 'Savings');
    await saveOn();
    await emptyDate(user);
    rerender({ ...app, accounts: app.accounts.filter((x) => x.id !== 'wf-2') } as BankSync);
    expect(dateValue()).toBe('2026-09-01');
    await pick(user, 'Joint');
    await saveOn();
    expect(dateValue()).toBe('2026-09-01');
  });

  it('keeps a date typed while the read was under way', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await pick(user, 'Savings');
    await typeDate(user, '2026-08-01');
    await act(async () => reads[0].answer(SAVINGS));

    expect(dateValue()).toBe('2026-08-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('follows the next choice while the field still holds the proposed date, and drops it for a new account', async () => {
    const { user } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));

    await pick(user, 'Joint');
    await waitFor(() => expect(dateValue()).toBe('2026-10-15'));
    expect(screen.getByText(/^Up to .+, Joint already holds 1 transaction/)).toBeTruthy();

    await pick(user, 'Create a Wealthfolio account');
    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('keeps a date typed back to the proposed one as typed, without the sentence', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await typeDate(user, '2026-11-20');
    await typeDate(user, '2026-12-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();

    await pick(user, 'Checking');
    await pick(user, 'Savings');
    expect(dateValue()).toBe('2026-12-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(app.suggestImportStart).toHaveBeenCalledTimes(1);
  });

  it('keeps only the answer for the last choice when an earlier read answers later', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await pick(user, 'Savings');
    await pick(user, 'Joint');
    expect(reads.map((r) => r.accountId)).toEqual(['wf-2', 'wf-3']);

    await act(async () => reads[1].answer(JOINT));
    await act(async () => reads[0].answer(SAVINGS));

    expect(dateValue()).toBe('2026-10-15');
    expect(screen.getByText(/^Up to .+, Joint already holds/)).toBeTruthy();
  });

  it('drops an answer that comes after the dialog closed', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await pick(user, 'Savings');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await act(async () => reads[0].answer(SAVINGS));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');
    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });
});

describe('Edit account dialog: leaving an account out of imports', () => {
  const bank = (account: object) =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', ...account }],
        },
      ],
    } as Partial<BankSync>);
  const HIDDEN = 'This account does not show on the overview or in transactions.';
  const UNREAD = 'The addon reads nothing from it.';
  const KEPT = 'Its transactions already imported stay in Wealthfolio.';

  it('offers it last in the menu, and never "Not linked"', async () => {
    const { user } = await open(ACCOUNT);
    expect(await optionsOf(user)).toEqual(['Checking', 'Savings', 'Create a Wealthfolio account', "Don't import"]);
  });

  it('hides the sync settings once chosen, says what it means, and saves it', async () => {
    const { user, app } = await open(ACCOUNT);
    expect(screen.getByRole('switch', { name: 'Sync this account' })).toBeTruthy();

    await pick(user, "Don't import");

    expect(screen.queryByRole('switch', { name: 'Sync this account' })).toBeNull();
    expect(screen.queryByRole('group', { name: DATE })).toBeNull();
    expect(screen.getByText(`${HIDDEN} ${UNREAD} ${KEPT}`)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', { ignored: true }, expect.anything());
  });

  it('says nothing of transactions already imported for an account never linked', async () => {
    const { user } = await open(ACCOUNT, bank({}));
    await pick(user, "Don't import");
    expect(screen.getByText(`${HIDDEN} ${UNREAD}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain(KEPT);
  });

  it('shows an account to link on a prompt it cannot choose, and saves nothing until an account is chosen', async () => {
    const { user, app } = await open(ACCOUNT, bank({}));
    expect(menuText()).toBe('Choose an account');
    expect(await optionsOf(user)).not.toContain('Choose an account');
    const save = screen.getByRole('button', { name: 'Link account' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await pick(user, 'Savings');

    expect(save.disabled).toBe(false);
    await user.click(save);
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-2',
        syncEnabled: true,
        importFrom: undefined,
      },
      expect.anything(),
    );
  });

  it('shows an account left out as such, and brings back its settings and start date once it is linked', async () => {
    const { user, app } = await open(ACCOUNT, bank({ ignored: true, importFrom: '2026-10-01' }));
    expect(menuText()).toBe("Don't import");
    expect(screen.queryByRole('switch', { name: 'Sync this account' })).toBeNull();
    expect(screen.getByText(`${HIDDEN} ${UNREAD}`)).toBeTruthy();

    await pick(user, 'Checking');

    expect(screen.getByRole('switch', { name: 'Sync this account' })).toBeTruthy();
    expect(dateValue()).toBe('2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Link account' }));
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-1',
        syncEnabled: true,
        importFrom: '2026-10-01',
      },
      expect.anything(),
    );
  });

  it('keeps the choice through a click outside, as an edit', async () => {
    const { user } = await open(ACCOUNT);
    await pick(user, "Don't import");
    await clickOutside(user);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(menuText()).toBe("Don't import");
  });
});

describe('A dialog that closes', () => {
  // jsdom plays no animation: this one holds the closing dialog on screen until the test ends it.
  let end: () => void = () => {};
  beforeEach(() => {
    const finished = new Promise<void>((resolve) => (end = resolve));
    const animation = { finished, pending: false, playState: 'running', effect: null };
    Element.prototype.getAnimations = function (this: Element) {
      return this.hasAttribute('data-closed') ? [animation as unknown as Animation] : [];
    };
  });
  afterEach(() => {
    end();
    vi.useRealTimers();
    delete (Element.prototype as Partial<Element>).getAnimations;
  });
  const popup = () => document.querySelector('[data-slot="dialog-content"]');
  const fading = () => waitFor(() => expect(popup()?.hasAttribute('data-closed')).toBe(true));

  it('fades out as it was, out of reach, then gives focus back to the opener', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await fading();

    expect(popup()!.hasAttribute('inert')).toBe(true);
    expect(popup()!.querySelector('[role="switch"]')!.getAttribute('aria-checked')).toBe('false');
    await act(async () => end());
    await waitFor(() => expect(popup()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('leaves focus where the user put it meanwhile', async () => {
    const { user } = await open(BANK);
    await user.keyboard('{Escape}');
    await fading();
    const outside = screen.getByLabelText('Outside');
    act(() => outside.focus());
    await act(async () => end());
    await waitFor(() => expect(popup()).toBeNull());
    expect(document.activeElement).toBe(outside);
  });

  it('goes at last when the end of its fade never comes, as Wealthfolio may hide the page', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.keyboard('{Escape}');
    await fading();
    await waitFor(() => expect(popup()).toBeNull(), { timeout: 2000 });
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('gives way at once to a dialog opened meanwhile, which starts afresh', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await fading();
    act(() => opener.click());

    expect(document.querySelectorAll('[data-slot="dialog-content"]')).toHaveLength(1);
    await waitFor(() => expect(popup()!.hasAttribute('data-open')).toBe(true));
    expect(popup()!.hasAttribute('inert')).toBe(false);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    // Past the time a closing dialog may take: that of the one before must not end this one.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(popup()!.hasAttribute('data-open')).toBe(true);
  });

  it('shows Manage bank at once behind an account dialog opened from there', async () => {
    const { user } = await open(BANK);
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE · EUR' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(document.querySelectorAll('[data-slot="dialog-content"]')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Manage bank' })).toBeTruthy();
  });

  it('keeps showing a bank removed or renewed meanwhile', async () => {
    const app = fakeApp({ dialog: BANK } as Partial<BankSync>);
    const view = render(<OpenDialog app={app} />);
    view.rerender(<OpenDialog app={{ ...app, dialog: null, connections: [] } as BankSync} />);
    await fading();
    expect(popup()!.textContent).toContain('Demo Bank');
    view.rerender(<OpenDialog app={{ ...app, dialog: null, connections: [] } as BankSync} />);
    expect(popup()!.textContent).toContain('Demo Bank');
  });

  it('saves once on a double click on Save', async () => {
    const { user, app } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    const save = screen.getByRole('button', { name: 'Save' });
    await user.dblClick(save);
    await fading();
    act(() => save.click());
    expect(app.saveAccount).toHaveBeenCalledTimes(1);
  });

  it('opens nothing for a save that ends once it closes', async () => {
    let answer: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const openSpending = vi.fn(async () => {});
    const overrides = { warningFor: () => msg('spending.untracked'), saveAccount, openSpending };
    const { user } = await open(ACCOUNT, fakeApp(overrides as Partial<BankSync>));
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save and open Spending tracker' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await fading();
    await act(async () => answer('saved'));
    expect(openSpending).not.toHaveBeenCalled();
  });

  it('does not come back when the window crosses 768 px meanwhile', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.keyboard('{Escape}');
    await fading();
    await resizeTo(600);
    await waitFor(() => expect(document.querySelector('[data-slot$="-content"]')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe('Account dialog: the account changed in another tab', () => {
  const NOTE = 'This account changed while this dialog was open.';
  const changed = (app: BankSync, change: object) =>
    ({
      ...app,
      connections: app.connections.map((c) => ({ ...c, accounts: c.accounts.map((a) => ({ ...a, ...change })) })),
    }) as BankSync;
  const elsewhere = { accountId: 'wf-2', syncEnabled: false, importFrom: '2026-11-05' };
  const shows = (target: string, on: string, date: string) => {
    expect(menuText()).toBe(target);
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe(on);
    expect(dateValue()).toBe(date);
  };

  it('follows the link, the pause and the start together, without a word when nothing was changed here', async () => {
    const { user, app, rerender } = await open(ACCOUNT);
    rerender(changed(app, elsewhere));

    await waitFor(() => shows('Savings', 'false', '2026-11-05'));
    expect(document.body.textContent).not.toContain(NOTE);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('drops a change made here for what is saved, and says so', async () => {
    const { user, app, rerender } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await typeDate(user, '2026-06-01');
    rerender(changed(app, { accountId: 'wf-2' }));

    await waitFor(() => shows('Savings', 'true', ''));
    expect(screen.getByRole('status').textContent).toContain(NOTE);
    await user.click(screen.getByRole('switch'));
    // Still true once another change is made: it tells what became of the first one, not what the fields show.
    expect(screen.getByRole('status').textContent).toBe(
      `${NOTE} What is saved replaced your change: check it, then make your change again if you still want to.`,
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).toHaveBeenCalledExactlyOnceWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-2',
        syncEnabled: false,
        importFrom: undefined,
      },
      expect.anything(),
    );
  });

  it('says nothing when the other tab saved the same change', async () => {
    const { user, app, rerender } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    rerender(changed(app, { syncEnabled: false }));

    shows('Checking', 'false', '');
    expect(document.body.textContent).not.toContain(NOTE);
  });

  it('keeps a change through a sync, which writes other fields of the account', async () => {
    const { user, app, rerender } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    rerender(changed(app, { lastSyncedOn: '2026-12-11', lastSyncedAt: '2026-12-11T12:00:00Z' }));

    shows('Checking', 'false', '');
    expect(document.body.textContent).not.toContain(NOTE);
  });

  it('gets no start from a proposal still being read when it changes', async () => {
    let answer = (_start: unknown) => {};
    const suggestImportStart = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user, app, rerender } = await open(ACCOUNT, fakeApp({ suggestImportStart } as unknown as BankSync));
    await pick(user, 'Savings');
    rerender(changed(app, { importFrom: '2026-11-05' }));
    await act(async () => answer({ suggested: '2026-12-02', last: '2026-12-01', count: 3 }));

    shows('Checking', 'true', '2026-11-05');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  });

  it('takes its own save for no change made elsewhere, and keeps its title until it closes', async () => {
    let answer: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const base = changed(fakeApp({ saveAccount } as Partial<BankSync>), { accountId: undefined });
    const { user, app, rerender } = await open(ACCOUNT, base);
    await pick(user, 'Savings');
    await user.click(screen.getByRole('button', { name: 'Link account' }));
    rerender(changed(app, { accountId: 'wf-2' }));

    expect(document.body.textContent).not.toContain(NOTE);
    expect(screen.getByRole('dialog', { name: 'Link account' })).toBeTruthy();
    await act(async () => answer('saved'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('hands over with its change what it showed, the pause included', async () => {
    const { user, app } = await open(ACCOUNT);
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).toHaveBeenCalledExactlyOnceWith('session-1', 'uid-1', expect.anything(), {
      target: 'wf-1',
      syncEnabled: true,
      importFrom: '',
    });
  });

  it.each(['Save', 'Save and open Spending tracker'])(
    'stays open on what is saved, and says so, once %s was refused as the account had changed',
    async (name) => {
      let answer: (outcome: string) => void = () => {};
      const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
      const openSpending = vi.fn(async () => {});
      const overrides = { saveAccount, openSpending, warningFor: () => msg('spending.untracked') };
      const { user, app, rerender } = await open(ACCOUNT, fakeApp(overrides as Partial<BankSync>));
      await user.click(screen.getByRole('switch'));
      await user.click(screen.getByRole('button', { name }));
      rerender(changed(app, elsewhere));
      await act(async () => answer('changed'));

      await waitFor(() => shows('Savings', 'false', '2026-11-05'));
      expect(screen.getByRole('status').textContent).toContain(NOTE);
      expect(openSpending).not.toHaveBeenCalled();
      expect(app.api.toast.warning).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
    },
  );

  it('drops the change a refused save held, and says so, even once the account is back to what it showed', async () => {
    const saveAccount = vi.fn(async () => 'changed');
    const { user } = await open(ACCOUNT, fakeApp({ saveAccount } as unknown as Partial<BankSync>));
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByRole('status').textContent).toContain(NOTE));
    shows('Checking', 'true', '');
  });

  it('tells a save refused once the dialog is closed, naming the account', async () => {
    let answer: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user, app } = await open(ACCOUNT, fakeApp({ saveAccount } as Partial<BankSync>));
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => answer('changed'));
    expect(app.api.toast.warning).toHaveBeenCalledExactlyOnceWith(
      'JANE DOE · EUR changed elsewhere, so your change was not saved: check it, then make your change again if you still want to.',
    );
  });

  it('follows the change once its own save failed', async () => {
    let answer: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { user, app, rerender } = await open(ACCOUNT, fakeApp({ saveAccount } as Partial<BankSync>));
    await user.click(screen.getByRole('switch'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    rerender(changed(app, { accountId: 'wf-2' }));
    expect(menuText()).toBe('Checking');

    await act(async () => answer('failed'));
    await waitFor(() => shows('Savings', 'true', ''));
    expect(screen.getByRole('status').textContent).toContain(NOTE);
  });
});

describe('Manage bank dialog: the state of each account', () => {
  const three = () =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' },
            { uid: 'uid-2', name: 'SAVINGS', currency: 'EUR' },
            { uid: 'uid-3', name: 'SHARES', currency: 'EUR', ignored: true },
          ],
        },
      ],
    } as Partial<BankSync>);

  it('lists every account: linked with its Wealthfolio account, to link, and not imported', async () => {
    const { dialog } = await open(BANK, three());
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Checking'),
      expect.stringContaining('To link'),
      expect.stringContaining('Not imported'),
    ]);
    expect(within(rows[0]).getByRole('button', { name: 'Edit JANE DOE · EUR' })).toBeTruthy();
    const link = within(rows[1]).getByRole('button', { name: 'Link SAVINGS · EUR to a Wealthfolio account' });
    expect(link.textContent).toBe('Link');
    expect(link.className).toBe('ebs-btn ebs-btn-sm');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(
      within(rows[2]).getByRole('button', { name: 'Link SHARES · EUR to a Wealthfolio account' }).textContent,
    ).toBe('Link');
  });

  it('tags the Wealthfolio account of one archived or not found, and offers to link one whose account was deleted', async () => {
    const app = three();
    const [bank] = app.connections;
    const accounts = [
      { ...bank.accounts[0], absent: 'archived' as const },
      { ...bank.accounts[0], uid: 'uid-4', absent: 'unknown' as const },
      { ...bank.accounts[1], absent: 'deleted' as const },
    ];
    const { dialog } = await open(BANK, { ...app, connections: [{ ...bank, accounts }] } as BankSync);
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows[0].textContent).toContain('CheckingArchived');
    expect(within(rows[0]).getByRole('button', { name: /^Edit / })).toBeTruthy();
    expect(rows[1].textContent).toContain('CheckingNot found');
    expect(rows[2].textContent).toContain('To link');
  });

  it('opens the account dialog from Link', async () => {
    const { user, dialog } = await open(BANK, three());
    await user.click(within(dialog).getByRole('button', { name: 'Link SHARES · EUR to a Wealthfolio account' }));
    expect(await screen.findByRole('dialog', { name: 'Link account' })).toBeTruthy();
    expect(screen.getByText(/^SHARES · EUR, at Demo Bank\./)).toBeTruthy();
  });
});

describe('Manage bank dialog', () => {
  it('shows no sign-in, not even one under way to this bank, which its Renew page shows', async () => {
    const { dialog } = await open(
      BANK,
      fakeApp({
        authUrl: 'https://bank.example/authorize',
        authStatus: 'manual',
        authBank: { name: 'Demo Bank', country: 'FR' },
      } as Partial<BankSync>),
    );
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(within(dialog).queryByRole('link')).toBeNull();
    expect(dialog.textContent).not.toContain('https://bank.example/authorize');
  });

  it('is named by its hidden title', async () => {
    await open(BANK);
    expect(screen.getByRole('dialog', { name: 'Manage bank' })).toBeTruthy();
  });

  it('names each bank account with its currency, as the bank gives them', async () => {
    const { dialog } = await open(BANK);
    expect(within(dialog).getByText('JANE DOE · EUR')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Edit JANE DOE · EUR' })).toBeTruthy();
  });

  it('names its color choices, not their codes', async () => {
    await open(BANK);
    const group = screen.getByRole('group', { name: 'Bank color' });
    expect(within(group).getByRole('button', { name: /^Olive$/ })).toBeTruthy();
    expect(within(group).queryByRole('button', { name: /#/ })).toBeNull();
  });

  it('stays open after a click outside, and closes on Escape', async () => {
    const { user, opener } = await open(BANK);
    await clickOutside(user);
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('gives focus back to the first opener after a visit to the account dialog', async () => {
    const { user, opener } = await open(BANK);
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE · EUR' }));
    await screen.findByRole('dialog', { name: 'Edit account' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByRole('dialog', { name: 'Manage bank' });
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    await user.click(closeButtons[closeButtons.length - 1]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe('An account the bank gives no name', () => {
  // As versions before 2.1 stored it: the account id in place of the missing name.
  const legacy = () =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'uid-1', name: 'uid-1', currency: 'EUR', accountId: 'wf-1' }],
        },
      ],
    } as Partial<BankSync>);

  it('is called an unnamed account in its editor, never by its id', async () => {
    await open(ACCOUNT, legacy());
    expect(screen.getByRole('dialog', { description: /^Unnamed account · EUR, at Demo Bank\./ })).toBeTruthy();
    expect(document.body.textContent).not.toContain('uid-1');
  });

  it('is called an unnamed account in its bank dialog, never by its id', async () => {
    const { dialog } = await open(BANK, legacy());
    expect(within(dialog).getByText('Unnamed account · EUR')).toBeTruthy();
    expect(dialog.textContent).not.toContain('uid-1');
  });

  // Two accounts of one bank without a name: a blank one, then one an older version stored under its id.
  const twins = () =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'uid-0', name: '', currency: 'EUR' },
            { uid: 'uid-1', name: 'uid-1', currency: 'EUR', accountId: 'wf-1' },
          ],
        },
      ],
    } as Partial<BankSync>);

  it('gets its rank among those of its bank in its editor', async () => {
    await open(ACCOUNT, twins());
    expect(screen.getByText(/^Unnamed account 2 · EUR, at Demo Bank\./)).toBeTruthy();
  });

  it('gets its rank among those of its bank in the bank dialog', async () => {
    const { dialog } = await open(BANK, twins());
    expect(within(dialog).getByText('Unnamed account 1 · EUR')).toBeTruthy();
    expect(within(dialog).getByText('Unnamed account 2 · EUR')).toBeTruthy();
  });
});

describe('Account dialog: link or edit in one dialog', () => {
  const bank = (account: object, overrides: Partial<BankSync> = {}) =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', ...account }],
        },
      ],
      ...overrides,
    } as Partial<BankSync>);

  it('is titled Link account for an account to link or left out, and Edit account once linked', async () => {
    await open(ACCOUNT, bank({}));
    expect(screen.getByRole('dialog', { name: 'Link account' })).toBeTruthy();
    cleanup();
    await open(ACCOUNT, bank({ ignored: true }));
    expect(screen.getByRole('dialog', { name: 'Link account' })).toBeTruthy();
    cleanup();
    await open(ACCOUNT);
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy();
    expect(
      screen.getByText('JANE DOE · EUR, at Demo Bank. These settings apply to this account, from the next sync.'),
    ).toBeTruthy();
  });

  it("says Save once Don't import is chosen for an account to link", async () => {
    const { user } = await open(ACCOUNT, bank({}));
    await pick(user, "Don't import");
    expect(screen.queryByRole('button', { name: 'Link account' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('creates a Wealthfolio account under the name typed, proposed from the bank and the account', async () => {
    const { user, app } = await open(ACCOUNT, bank({}));
    await pick(user, 'Create a Wealthfolio account');

    expect(menuText()).toBe('New account');
    const name = screen.getByRole('textbox', { name: 'Name of the new account' }) as HTMLInputElement;
    expect(name.value).toBe('Demo Bank JANE DOE');
    expect(
      screen.getByText(
        'Created in EUR in Wealthfolio, when you save. Spending tracking is set afterwards in Wealthfolio.',
      ),
    ).toBeTruthy();
    const link = screen.getByRole('button', { name: 'Link account' }) as HTMLButtonElement;
    await user.clear(name);
    await user.type(name, '   ');
    expect(link.disabled).toBe(true);

    await user.clear(name);
    await user.type(name, ' Daily account ');
    await user.click(link);
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'new',
        syncEnabled: true,
        importFrom: undefined,
        name: 'Daily account',
      },
      expect.anything(),
    );
  });

  it('tells the Spending tracking of the account chosen in the menu, not the one saved', async () => {
    const warningFor = (id?: string) => (id === 'wf-2' ? msg('spending.untracked') : null);
    const { user } = await open(ACCOUNT, fakeApp({ warningFor, spending: {} } as Partial<BankSync>));
    expect(screen.queryByRole('button', { name: 'Open Spending tracker' })).toBeNull();
    expect(screen.getByText('Tracked in Spending.')).toBeTruthy();

    await pick(user, 'Savings');
    expect(screen.getByRole('button', { name: 'Save and open Spending tracker' })).toBeTruthy();
    expect(screen.queryByText('Tracked in Spending.')).toBeNull();

    await pick(user, 'Create a Wealthfolio account');
    expect(screen.queryByRole('button', { name: /Spending tracker$/ })).toBeNull();
  });

  it('says what the switch does', async () => {
    const { user } = await open(ACCOUNT);
    expect(screen.getByText('Imported at each sync.')).toBeTruthy();
    await user.click(screen.getByRole('switch', { name: 'Sync this account' }));
    expect(screen.getByText('Paused: nothing is imported.')).toBeTruthy();
  });

  it('folds the long explanation under Learn more', async () => {
    const { user } = await open(ACCOUNT);
    const more = screen.getByRole('button', { name: 'Learn more' });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.body.textContent).not.toContain('does not move the transactions already imported');

    await user.click(more);
    expect(screen.getByRole('button', { name: 'Less' }).getAttribute('aria-expanded')).toBe('true');
    expect(document.body.textContent).toContain(
      'Without a date, the addon goes as far back as the bank allows. Changing the Wealthfolio account does not move the transactions already imported.',
    );
  });

  it('names its options the same in the bottom sheet, where the menu opens as a screen of the sheet', async () => {
    const { user } = await open(ACCOUNT, bank({}));
    await resizeTo(700);
    await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull());
    expect(await optionsOf(user)).toEqual(['Checking', 'Savings', 'Create a Wealthfolio account', "Don't import"]);

    await pick(user, 'Create a Wealthfolio account');
    expect(menuText()).toBe('New account');
  });

  it('closes its open menu on Escape and stays open itself', async () => {
    const { user } = await open(ACCOUNT);
    await user.click(menu());
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy();
  });

  it('saves the day typed in the date field as it was typed', async () => {
    const { user, app } = await open(ACCOUNT);
    await typeDate(user, '2026-08-01');
    await waitFor(() => expect(dateValue()).toBe('2026-08-01'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(app.saveAccount).toHaveBeenCalledWith(
      'session-1',
      'uid-1',
      {
        accountId: 'wf-1',
        syncEnabled: true,
        importFrom: '2026-08-01',
      },
      expect.anything(),
    );
  });
});

describe('Account dialog opened from Manage bank', () => {
  it.each([
    ['Cancel', async (user: User) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['the close cross', async (user: User) => user.click(screen.getAllByRole('button', { name: 'Close' })[0])],
    ['Escape', async (user: User) => user.keyboard('{Escape}')],
    [
      'Save',
      async (user: User) => {
        await pick(user, 'Savings');
        await user.click(screen.getByRole('button', { name: 'Save' }));
      },
    ],
  ])('goes back to Manage bank on %s', async (_, leave) => {
    const { user } = await open(BANK);
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE · EUR' }));
    await screen.findByRole('dialog', { name: 'Edit account' });

    await leave(user);
    expect(await screen.findByRole('dialog', { name: 'Manage bank' })).toBeTruthy();
  });

  it('closes when opened from a line of the overview', async () => {
    const { user } = await open(ACCOUNT);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('Manage bank dialog: colors, accounts and the sign-in under way', () => {
  const ibans = () =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            {
              uid: 'uid-1',
              name: 'JANE DOE',
              currency: 'EUR',
              accountId: 'wf-1',
              iban: 'FR7630006000011234567890189',
            },
            { uid: 'uid-2', name: 'SAVINGS', currency: 'EUR' },
          ],
        },
      ],
    } as Partial<BankSync>);

  it('shows each IBAN masked under its name, and no line for an account without one', async () => {
    const { dialog } = await open(BANK, ibans());
    const rows = within(dialog).getAllByRole('listitem');
    expect(within(rows[0]).getByText('FR76 •••• •••• 0189')).toBeTruthy();
    expect(dialog.textContent).not.toContain('FR7630006000011234567890189');
    expect(rows[1].querySelector('.ebs-mono')).toBeNull();
  });

  it('says what the bank says of each account, and names the button of each namesake apart', async () => {
    const app = ibans();
    const holder = { name: 'JANE DOE', currency: 'EUR', details: 'Livret A', kind: 'SVGS' };
    app.connections[0].accounts = [
      { ...holder, uid: 'uid-1', otherId: '4821' },
      { ...holder, uid: 'uid-2', otherId: '9999' },
    ];
    const { user, dialog } = await open(BANK, app);
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows[0].querySelector('.ebs-bkl-t')!.textContent).toBe('JANE DOE · EURSavings•••• 4821');
    await user.click(
      within(rows[1]).getByRole('button', { name: 'Link JANE DOE · EUR · •••• 9999 to a Wealthfolio account' }),
    );
    const editor = await screen.findByRole('dialog', { name: 'Link account' });
    expect(within(editor).getByText(/^JANE DOE · EUR · •••• 9999, at Demo Bank\./)).toBeTruthy();
    expect(within(editor).getByText('Savings')).toBeTruthy();
  });

  it('says once that the bank sends no currency, under the list and where an account is created', async () => {
    const note = 'The bank sends no currency: the addon assumes it is the euro.';
    const app = ibans();
    app.connections[0].accounts = [
      { uid: 'uid-1', name: 'JANE DOE', currency: '' },
      { uid: 'uid-2', name: 'JOHN DOE', currency: '' },
    ];
    const { user, dialog } = await open(BANK, app);
    expect(within(dialog).getAllByText(note)).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Link JANE DOE · EUR to a Wealthfolio account' }));
    const editor = await screen.findByRole('dialog', { name: 'Link account' });
    expect(editor.textContent).not.toContain(note);
    await user.click(within(editor).getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Create a Wealthfolio account' }));
    expect(editor.textContent).toContain(note);
  });

  it('offers the eight colors of the palette, in its order', async () => {
    await open(BANK);
    const swatches = within(screen.getByRole('group', { name: 'Bank color' })).getAllByRole('button');
    // In the order of the palette, read from the bundle: a color word written here would read as a color.
    const { olive, blue, brown, red, purple, gray, teal, raspberry } = en.manageBank.colors;
    expect(swatches.map((b) => b.getAttribute('aria-label'))).toEqual([
      olive,
      blue,
      brown,
      red,
      purple,
      gray,
      teal,
      raspberry,
    ]);
  });

  it('marks the color the overview shows for a bank without a stored one: the default of its place', async () => {
    const other = { ...fakeApp().connections[0], sessionId: 'session-0' };
    await open(BANK, fakeApp({ connections: [other, fakeApp().connections[0]] } as Partial<BankSync>));
    expect(screen.getByRole('button', { name: en.manageBank.colors.blue, pressed: true })).toBeTruthy();
  });

  it('has no consent block and no Renew', async () => {
    await open(BANK);
    expect(screen.queryByRole('button', { name: /Renew/ })).toBeNull();
    expect(document.body.textContent).not.toContain('Consent ends');
  });
});

describe('Remove bank dialog', () => {
  const removable = (overrides: Partial<BankSync> = {}) =>
    fakeApp({
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' },
            { uid: 'uid-2', name: 'CARD', currency: 'EUR', accountId: 'wf-2', syncEnabled: false },
            { uid: 'uid-3', name: 'SAVINGS', currency: 'EUR' },
            { uid: 'uid-4', name: 'SHARES', currency: 'EUR', ignored: true },
          ],
        },
      ],
      stats: { 'uid-1': { imported: 79 }, 'uid-2': { imported: 61 }, 'uid-4': { imported: 40 } },
      removeBank: vi.fn(async () => {}),
      ...overrides,
    } as Partial<BankSync>);

  async function openRemoval(app = removable()) {
    const opened = await open(BANK, app);
    await opened.user.click(screen.getByRole('button', { name: 'Remove' }));
    await screen.findByRole('dialog', { name: 'Remove Demo Bank?' });
    return opened;
  }

  it('opens from Manage bank and says what is kept and what is lost', async () => {
    await openRemoval();
    expect(screen.getByText('The bank leaves this page. Nothing is deleted in Wealthfolio.')).toBeTruthy();
    const kept = screen.getByRole('list', { name: 'What is kept' });
    expect(
      within(kept)
        .getAllByRole('listitem')
        .map((i) => i.textContent),
    ).toEqual([
      '140 transactions already imported stay in Wealthfolio.',
      'Your Wealthfolio accounts and their settings do not change.',
      'You can reconnect Demo Bank later.',
    ]);
    const lost = screen.getByRole('list', { name: 'What is lost' });
    expect(
      within(lost)
        .getAllByRole('listitem')
        .map((i) => i.textContent),
    ).toEqual([
      'The consent is closed at the bank.',
      'Syncing its 2 accounts stops.',
      'The connection to the bank is forgotten.',
    ]);
  });

  it('drops the lines it would have to say with 0', async () => {
    await openRemoval(removable({ stats: {} } as Partial<BankSync>));
    expect(document.body.textContent).not.toMatch(/\b0 transactions?\b/);
    cleanup();
    const app = removable();
    app.connections[0].accounts = [{ uid: 'uid-3', name: 'SAVINGS', currency: 'EUR' }];
    await openRemoval(app);
    expect(document.body.textContent).not.toContain('Syncing its');
  });

  it('goes back to Manage bank on Keep it', async () => {
    const { user, app } = await openRemoval();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(await screen.findByRole('dialog', { name: 'Manage bank' })).toBeTruthy();
    expect(app.removeBank).not.toHaveBeenCalled();
  });

  it('opens from an outlined button, as the filled red one is the one that removes', async () => {
    const { user } = await openRemoval();
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    const opener = await screen.findByRole('button', { name: 'Remove' });
    expect(opener.className).toBe('ebs-btn ebs-btn-warn');
  });

  it('removes the bank from its destructive button', async () => {
    const { user, app } = await openRemoval();
    const confirm = screen.getByRole('button', { name: 'Remove Demo Bank' });
    expect(confirm.classList.contains('ebs-btn-danger')).toBe(true);
    await user.click(confirm);
    expect(app.removeBank).toHaveBeenCalledExactlyOnceWith('session-1');
  });
});
