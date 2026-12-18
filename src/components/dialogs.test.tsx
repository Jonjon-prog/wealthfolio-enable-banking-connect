// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, Dialog } from '../hooks/useBankSync';
import { msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { OpenDialog } from './OpenDialog';

beforeAll(() => installTestI18n());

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
  const closeDialog = (expected: Exclude<Dialog, null>) =>
    setDialog((open) => (JSON.stringify(open) === JSON.stringify(expected) ? null : open));
  const wired = { ...app, dialog, setDialog, closeDialog } as BankSync;
  return (
    <>
      <button onClick={() => setDialog(first)}>Open</button>
      <input aria-label="Outside" />
      <OpenDialog app={wired} />
    </>
  );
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

describe('Edit account dialog', () => {
  it('opens the Spending tracker from the warning', async () => {
    const openSpending = vi.fn(async () => {});
    const { user } = await open(ACCOUNT, fakeApp({ warningFor: () => msg('spending.untracked'), openSpending }));

    const button = screen.getByRole('button', { name: 'Open Spending tracker' });
    expect(button.classList.contains('ebs-btn-outline')).toBe(true);
    expect(button.querySelector('svg')).toBeNull();
    await user.click(button);
    expect(openSpending).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('offers it as well when Spending is off for all of Wealthfolio', async () => {
    await open(ACCOUNT, fakeApp({ warningFor: () => msg('spending.disabled'), openSpending: vi.fn(async () => {}) }));

    expect(screen.getByRole('button', { name: 'Open Spending tracker' })).toBeTruthy();
  });

  it('has no such button without a warning', async () => {
    await open(ACCOUNT);
    expect(screen.queryByRole('button', { name: 'Open Spending tracker' })).toBeNull();
  });

  it('is named by its visible title', async () => {
    await open(ACCOUNT);
    expect(screen.getByRole('dialog', { name: 'Edit account JANE DOE' })).toBeTruthy();
  });

  it('stays open with the edit kept after a click outside', async () => {
    const { user } = await open(ACCOUNT);
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await clickOutside(user);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('wf-2');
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
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('wf-2');
  });

  it('asks the hook to close its own dialog, not whichever one is open, when the save ends', async () => {
    let saved = (_outcome: string) => {};
    const saveAccount = vi.fn(() => new Promise<string>((resolve) => (saved = resolve)));
    const setDialog = vi.fn();
    const closeDialog = vi.fn();
    const first = fakeApp({ dialog: ACCOUNT, setDialog, closeDialog, saveAccount } as Partial<BankSync>);
    const user = userEvent.setup();
    render(<OpenDialog app={first} />);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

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
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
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

    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('wf-1');
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
    expect((screen.getByLabelText('Import transactions booked from') as HTMLInputElement).value).toBe('2026-12-01');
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
  const dateField = () => screen.getByLabelText('Import transactions booked from') as HTMLInputElement;
  const SENTENCE = /The proposed date is the day after/;

  it('proposes the day after the last activity from elsewhere, and says why', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');

    await waitFor(() => expect(dateField().value).toBe('2026-12-01'));
    expect(app.suggestImportStart).toHaveBeenCalledWith('wf-2');
    expect(
      screen.getByText(
        /^Savings already holds 214 transactions imported another way, the last one dated .+\. The proposed date is the day after, to avoid duplicates\.$/,
      ),
    ).toBeTruthy();
  });

  it('proposes nothing when the account holds no activity from elsewhere', async () => {
    const { user, app } = await open(ACCOUNT, appWith({ suggestImportStart: vi.fn(async () => undefined) }));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');

    await waitFor(() => expect(app.suggestImportStart).toHaveBeenCalled());
    expect(dateField().value).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('proposes one for the account already linked too, once chosen again', async () => {
    const { user } = await open(ACCOUNT, appWith());
    expect(dateField().value).toBe('');
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await waitFor(() => expect(dateField().value).toBe('2026-12-01'));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-1');

    await waitFor(() => expect(dateField().value).toBe('2026-10-15'));
    expect(screen.getByText(/^Checking already holds 1 transaction imported another way, dated .+\./)).toBeTruthy();
  });

  it.each([['create a cash account', 'new']])('reads nothing for %s', async (_, value) => {
    const { user, app } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), value);

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateField().value).toBe('');
  });

  it("reads nothing for Don't import", async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), "Don't import");
    expect(app.suggestImportStart).not.toHaveBeenCalled();
  });

  it('never replaces a date saved on this bank account', async () => {
    const saved = fakeApp().connections.map((c) => ({
      ...c,
      accounts: c.accounts.map((a) => ({ ...a, importFrom: '2026-09-01' })),
    }));
    const { user, app } = await open(ACCOUNT, appWith({ connections: saved }));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateField().value).toBe('2026-09-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('never replaces a date typed in this dialog', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    fireEvent.change(dateField(), { target: { value: '2026-08-01' } });
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');

    expect(app.suggestImportStart).not.toHaveBeenCalled();
    expect(dateField().value).toBe('2026-08-01');
  });

  it('keeps a date typed while the read was under way', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    fireEvent.change(dateField(), { target: { value: '2026-08-01' } });
    await act(async () => reads[0].answer(SAVINGS));

    expect(dateField().value).toBe('2026-08-01');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('follows the next choice while the field still holds the proposed date, and drops it for a new account', async () => {
    const { user } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await waitFor(() => expect(dateField().value).toBe('2026-12-01'));

    await user.selectOptions(screen.getByRole('combobox'), 'wf-3');
    await waitFor(() => expect(dateField().value).toBe('2026-10-15'));
    expect(screen.getByText(/^Joint already holds 1 transaction/)).toBeTruthy();

    await user.selectOptions(screen.getByRole('combobox'), 'new');
    expect(dateField().value).toBe('');
    expect(screen.queryByText(SENTENCE)).toBeNull();
  });

  it('hides the sentence once the proposed date is changed, and keeps that date on the next choice', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await waitFor(() => expect(dateField().value).toBe('2026-12-01'));
    fireEvent.change(dateField(), { target: { value: '2026-11-20' } });

    expect(screen.queryByText(SENTENCE)).toBeNull();
    await user.selectOptions(screen.getByRole('combobox'), 'wf-3');
    expect(app.suggestImportStart).toHaveBeenCalledTimes(1);
    expect(dateField().value).toBe('2026-11-20');
  });

  it('keeps a date typed back to the proposed one, without the sentence, on the next choice', async () => {
    const { user, app } = await open(ACCOUNT, appWith());
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await waitFor(() => expect(dateField().value).toBe('2026-12-01'));
    fireEvent.change(dateField(), { target: { value: '2026-11-20' } });
    fireEvent.change(dateField(), { target: { value: '2026-12-01' } });

    expect(screen.queryByText(SENTENCE)).toBeNull();
    await user.selectOptions(screen.getByRole('combobox'), 'wf-3');
    expect(app.suggestImportStart).toHaveBeenCalledTimes(1);
    expect(dateField().value).toBe('2026-12-01');
  });

  it('keeps only the answer for the last choice when an earlier read answers later', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await user.selectOptions(screen.getByRole('combobox'), 'wf-3');
    expect(reads.map((r) => r.accountId)).toEqual(['wf-2', 'wf-3']);

    await act(async () => reads[1].answer(JOINT));
    await act(async () => reads[0].answer(SAVINGS));

    expect(dateField().value).toBe('2026-10-15');
    expect(screen.getByText(/^Joint already holds/)).toBeTruthy();
  });

  it('drops an answer that comes after the dialog closed', async () => {
    const { reads, suggestImportStart } = heldReads();
    const { user } = await open(ACCOUNT, appWith({ suggestImportStart }));
    await user.selectOptions(screen.getByRole('combobox'), 'wf-2');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await act(async () => reads[0].answer(SAVINGS));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await screen.findByRole('dialog');
    expect(dateField().value).toBe('');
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
  const menu = () => screen.getByRole('combobox', { name: 'Feeds this Wealthfolio account' }) as HTMLSelectElement;
  const options = () => [...menu().options].map((o) => o.text);
  const HIDDEN = 'This account does not show on the overview or in transactions.';
  const UNREAD = 'The addon reads nothing from it.';
  const KEPT = 'Its transactions already imported stay in Wealthfolio.';

  it('offers it last in the menu, and never "Not linked"', async () => {
    await open(ACCOUNT);
    expect(options()).toEqual(['Checking', 'Savings', 'Create a new cash account…', "Don't import"]);
  });

  it('hides the sync settings once chosen, says what it means, and saves it', async () => {
    const { user, app } = await open(ACCOUNT);
    expect(screen.getByRole('switch', { name: 'Sync this account' })).toBeTruthy();

    await user.selectOptions(menu(), "Don't import");

    expect(screen.queryByRole('switch', { name: 'Sync this account' })).toBeNull();
    expect(screen.queryByLabelText('Import transactions booked from')).toBeNull();
    expect(screen.getByText(`${HIDDEN} ${UNREAD} ${KEPT}`)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', { ignored: true });
  });

  it('says nothing of transactions already imported for an account never linked', async () => {
    const { user } = await open(ACCOUNT, bank({}));
    await user.selectOptions(menu(), "Don't import");
    expect(screen.getByText(`${HIDDEN} ${UNREAD}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain(KEPT);
  });

  it('shows an account to link on a prompt it cannot choose, and saves nothing until an account is chosen', async () => {
    const { user, app } = await open(ACCOUNT, bank({}));
    const prompt = menu().options[0];
    expect(menu().value).toBe('');
    expect(prompt.text).toBe('Link to account…');
    expect(prompt.disabled).toBe(true);
    const save = screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await user.selectOptions(menu(), 'wf-2');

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
    expect(menu().selectedOptions[0].text).toBe("Don't import");
    expect(screen.queryByRole('switch', { name: 'Sync this account' })).toBeNull();
    expect(screen.getByText(`${HIDDEN} ${UNREAD}`)).toBeTruthy();

    await user.selectOptions(menu(), 'wf-1');

    expect(screen.getByRole('switch', { name: 'Sync this account' })).toBeTruthy();
    expect((screen.getByLabelText('Import transactions booked from') as HTMLInputElement).value).toBe('2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'uid-1', {
      accountId: 'wf-1',
      syncEnabled: true,
      importFrom: '2026-10-01',
    });
  });

  it('keeps the choice through a click outside, as an edit', async () => {
    const { user } = await open(ACCOUNT);
    await user.selectOptions(menu(), "Don't import");
    await clickOutside(user);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(menu().selectedOptions[0].text).toBe("Don't import");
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
      expect.stringContaining('feeds Checking'),
      expect.stringContaining('To link'),
      expect.stringContaining('Not imported'),
    ]);
    expect(within(rows[0]).getByRole('button', { name: 'Edit account' })).toBeTruthy();
    expect(within(rows[1]).getByRole('button', { name: 'Link SAVINGS to a Wealthfolio account' }).textContent).toBe(
      'Link',
    );
    expect(within(rows[2]).getByRole('button', { name: 'Link SHARES to a Wealthfolio account' }).textContent).toBe(
      'Link',
    );
  });

  it('opens the account dialog from Link', async () => {
    const { user, dialog } = await open(BANK, three());
    await user.click(within(dialog).getByRole('button', { name: 'Link SHARES to a Wealthfolio account' }));
    expect(await screen.findByRole('dialog', { name: 'Edit account SHARES' })).toBeTruthy();
  });
});

describe('Manage bank dialog', () => {
  const pending = () =>
    fakeApp({ authUrl: 'https://bank.example/authorize', authStatus: 'manual' } as Partial<BankSync>);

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

  it('gives focus back to the first opener when reached from the account dialog', async () => {
    const { user, opener } = await open(ACCOUNT);
    await user.click(screen.getByRole('button', { name: /^Manage Demo Bank/ }));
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
    expect(screen.getByRole('dialog', { name: 'Edit account Unnamed account' })).toBeTruthy();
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
    expect(screen.getByRole('dialog', { name: 'Edit account Unnamed account 2' })).toBeTruthy();
  });

  it('gets its rank among those of its bank in the bank dialog', async () => {
    const { dialog } = await open(BANK, twins());
    expect(within(dialog).getByText('Unnamed account 1')).toBeTruthy();
    expect(within(dialog).getByText('Unnamed account 2')).toBeTruthy();
  });
});
