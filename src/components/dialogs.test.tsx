// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, Dialog } from '../hooks/useBankSync';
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
    expect((screen.getByLabelText('Import entries booked from') as HTMLInputElement).value).toBe('2026-12-01');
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
    expect(within(group).getByRole('button', { name: 'Olive green' })).toBeTruthy();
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
