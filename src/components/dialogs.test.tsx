// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
    api: { toast: { success: vi.fn(), info: vi.fn() } },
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
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE' }));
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
    expect(app.saveAccount).toHaveBeenCalledExactlyOnceWith('session-1', 'uid-1', {
      accountId: 'wf-2',
      syncEnabled: true,
      importFrom: undefined,
    });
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
    expect(screen.getByRole('button', { name: 'Edit JANE DOE' }).className).toBe('ebs-btn ebs-btn-ghost ebs-ib');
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'wf-2',
      syncEnabled: true,
      importFrom: undefined,
    });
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
        /^Savings already holds 214 transactions imported another way, the last one dated .+\. The proposed date is the day after, to avoid duplicates\.$/,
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

  it('proposes one for the account already linked too, once chosen again', async () => {
    const { user } = await open(ACCOUNT, appWith());
    expect(dateValue()).toBe('');
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await pick(user, 'Checking');

    await waitFor(() => expect(dateValue()).toBe('2026-10-15'));
    expect(screen.getByText(/^Checking already holds 1 transaction imported another way, dated .+\./)).toBeTruthy();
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

  it('never replaces a date saved on this bank account', async () => {
    const saved = fakeApp().connections.map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({ ...a, importFrom: '2026-09-01' })),
    }));
    const { user, app } = await open(ACCOUNT, appWith({ connections: saved }));
    await pick(user, 'Savings');

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateValue()).toBe('2026-09-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('never replaces a date typed in this dialog', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await typeDate(user, '2026-08-01');
    await pick(user, 'Savings');

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateValue()).toBe('2026-08-01');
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
    expect(screen.getByText(/^Joint already holds 1 transaction/)).toBeTruthy();

    await pick(user, 'Create a Wealthfolio account');
    expect(dateValue()).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('hides the sentence once the proposed date is changed, and keeps that date on the next choice', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await typeDate(user, '2026-11-20');

    expect(screen.queryByText(SENTENCE)).toBeNull();
    await pick(user, 'Joint');
    expect(app.suggestImportStart).toHaveBeenCalledTimes(1);
    expect(dateValue()).toBe('2026-11-20');
  });

  it('keeps a date typed back to the proposed one, without the sentence, on the next choice', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await pick(user, 'Savings');
    await waitFor(() => expect(dateValue()).toBe('2026-12-01'));
    await typeDate(user, '2026-11-20');
    await typeDate(user, '2026-12-01');

    expect(screen.queryByText(SENTENCE)).toBeNull();
    await pick(user, 'Joint');
    expect(app.suggestImportStart).toHaveBeenCalledTimes(1);
    expect(dateValue()).toBe('2026-12-01');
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
    expect(screen.getByText(/^Joint already holds/)).toBeTruthy();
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', { ignored: true });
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'wf-2',
      syncEnabled: true,
      importFrom: undefined,
    });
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'wf-1',
      syncEnabled: true,
      importFrom: '2026-10-01',
    });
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
    expect(within(rows[0]).getByRole('button', { name: 'Edit JANE DOE' })).toBeTruthy();
    const link = within(rows[1]).getByRole('button', { name: 'Link SAVINGS to a Wealthfolio account' });
    expect(link.textContent).toBe('Link');
    expect(link.className).toBe('ebs-btn ebs-btn-sm');
    expect(link.querySelector('svg')).not.toBeNull();
    expect(within(rows[2]).getByRole('button', { name: 'Link SHARES to a Wealthfolio account' }).textContent).toBe(
      'Link',
    );
  });

  it('opens the account dialog from Link', async () => {
    const { user, dialog } = await open(BANK, three());
    await user.click(within(dialog).getByRole('button', { name: 'Link SHARES to a Wealthfolio account' }));
    expect(await screen.findByRole('dialog', { name: 'Link account' })).toBeTruthy();
    expect(screen.getByText(/^SHARES · EUR, at Demo Bank\./)).toBeTruthy();
  });
});

describe('Manage bank dialog', () => {
  const pending = () =>
    fakeApp({
      authUrl: 'https://bank.example/authorize',
      authStatus: 'manual',
      authBank: { name: 'Demo Bank', country: 'FR' },
    } as Partial<BankSync>);

  it('shows no sign-in under way to another bank, which Add a bank shows', async () => {
    await open(
      BANK,
      fakeApp({
        authUrl: 'https://bank.example/authorize',
        authStatus: 'manual',
        authBank: { name: 'Other Bank', country: 'FR' },
      } as Partial<BankSync>),
    );
    expect(screen.queryByRole('textbox', { name: 'Address the bank returned to' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open my bank again' })).toBeNull();
  });

  it('is named by its hidden title', async () => {
    await open(BANK);
    expect(screen.getByRole('dialog', { name: 'Manage bank' })).toBeTruthy();
  });

  it('names its color choices, not their codes', async () => {
    await open(BANK);
    const group = screen.getByRole('group', { name: 'Bank color' });
    expect(within(group).getByRole('button', { name: /^Olive$/ })).toBeTruthy();
    expect(within(group).queryByRole('button', { name: /#/ })).toBeNull();
  });

  it('stays open after a click outside, and closes on Escape with nothing pasted', async () => {
    const { user, opener } = await open(BANK);
    await clickOutside(user);
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('keeps a pasted return address through a click outside and Escape', async () => {
    const { user } = await open(BANK, pending());
    const field = screen.getByRole('textbox', { name: 'Address the bank returned to' });
    await user.type(field, 'https://return.example/cb');
    await clickOutside(user);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Address the bank returned to' }) as HTMLInputElement).value).toBe(
      'https://return.example/cb',
    );
  });

  it('keeps a pasted return address when the window crosses the mobile width', async () => {
    const { user } = await open(BANK, pending());
    const label = 'Address the bank returned to';
    await user.type(screen.getByRole('textbox', { name: label }), 'https://return.example/cb');
    await resizeTo(700);
    await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull());
    const field = screen.getByRole('textbox', { name: label }) as HTMLInputElement;
    expect(field.value).toBe('https://return.example/cb');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.clear(field);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps Finish locked while the address is sent, across the mobile width', async () => {
    let settle: (done: boolean) => void = () => {};
    const submitReturnUrl = vi.fn(() => new Promise<boolean>((resolve) => (settle = resolve)));
    const { user } = await open(BANK, { ...pending(), submitReturnUrl } as BankSync);
    await user.type(screen.getByRole('textbox', { name: 'Address the bank returned to' }), 'https://return.example/cb');
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    await resizeTo(700);
    await waitFor(() => expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull());
    const sending = screen.getByRole('button', { name: 'Connecting…' }) as HTMLButtonElement;
    expect(sending.disabled).toBe(true);
    await act(async () => settle(false));
    expect((screen.getByRole('button', { name: 'Finish' }) as HTMLButtonElement).disabled).toBe(false);
    expect(submitReturnUrl).toHaveBeenCalledTimes(1);
  });

  it('keeps a pasted return address through the removal and Keep it', async () => {
    const { user } = await open(BANK, { ...pending(), removeBank: vi.fn(async () => {}) } as BankSync);
    const label = 'Address the bank returned to';
    await user.type(screen.getByRole('textbox', { name: label }), 'https://return.example/cb');
    await user.click(screen.getByRole('button', { name: 'Remove…' }));
    await user.click(await screen.findByRole('button', { name: 'Keep it' }));
    await screen.findByRole('dialog', { name: 'Manage bank' });
    expect((screen.getByRole('textbox', { name: label }) as HTMLInputElement).value).toBe('https://return.example/cb');
  });

  it('forgets a pasted return address and a Finish under way once closed, as another bank may open next', async () => {
    let answer: (done: boolean) => void = () => {};
    const submitReturnUrl = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const { user, opener } = await open(BANK, { ...pending(), submitReturnUrl } as BankSync);
    const label = 'Address the bank returned to';
    await user.type(screen.getByRole('textbox', { name: label }), 'https://return.example/cb');
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('button', { name: 'Connecting…' })).toBeTruthy();
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    await user.click(closeButtons[closeButtons.length - 1]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(opener);
    await screen.findByRole('dialog', { name: 'Manage bank' });
    expect((screen.getByRole('textbox', { name: label }) as HTMLInputElement).value).toBe('');
    await user.type(screen.getByRole('textbox', { name: label }), 'https://return.example/other');
    expect((screen.getByRole('button', { name: 'Finish' }) as HTMLButtonElement).disabled).toBe(false);
    await act(async () => answer(false));
  });

  it('closes on Escape again once the bank answer came back on its own', async () => {
    const { user, rerender } = await open(BANK, pending());
    await user.type(screen.getByRole('textbox', { name: 'Address the bank returned to' }), 'x');
    rerender(fakeApp());
    expect(screen.queryByRole('textbox', { name: 'Address the bank returned to' })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes from its Close button with an address pasted', async () => {
    const { user, opener } = await open(BANK, pending());
    await user.type(screen.getByRole('textbox', { name: 'Address the bank returned to' }), 'x');
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    await user.click(closeButtons[closeButtons.length - 1]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('gives focus back to the first opener after a visit to the account dialog', async () => {
    const { user, opener } = await open(BANK);
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE' }));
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
    expect(within(dialog).getByText('Unnamed account')).toBeTruthy();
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
    expect(within(dialog).getByText('Unnamed account 1')).toBeTruthy();
    expect(within(dialog).getByText('Unnamed account 2')).toBeTruthy();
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'new',
      syncEnabled: true,
      importFrom: undefined,
      name: 'Daily account',
    });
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
      'Without a date, each sync goes as far back as the bank allows. Changing the Wealthfolio account does not move the transactions already imported.',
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
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'wf-1',
      syncEnabled: true,
      importFrom: '2026-08-01',
    });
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
    await user.click(screen.getByRole('button', { name: 'Edit JANE DOE' }));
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

  it('has no consent block and no Renew, and shows the sign-in the overview started', async () => {
    await open(BANK);
    expect(screen.queryByRole('button', { name: /Renew/ })).toBeNull();
    expect(document.body.textContent).not.toContain('Consent ends');
    cleanup();
    await open(
      BANK,
      fakeApp({
        authUrl: 'https://bank.example/authorize',
        authStatus: 'manual',
        authBank: { name: 'Demo Bank', country: 'FR' },
      } as Partial<BankSync>),
    );
    expect(screen.getByRole('textbox', { name: 'Address the bank returned to' })).toBeTruthy();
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
    await opened.user.click(screen.getByRole('button', { name: 'Remove…' }));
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

  it('removes the bank from its destructive button', async () => {
    const { user, app } = await openRemoval();
    const confirm = screen.getByRole('button', { name: 'Remove Demo Bank' });
    expect(confirm.classList.contains('ebs-btn-danger')).toBe(true);
    await user.click(confirm);
    expect(app.removeBank).toHaveBeenCalledExactlyOnceWith('session-1');
  });
});
