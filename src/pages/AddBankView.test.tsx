// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { installTestI18n } from '../test-utils/i18n';
import { AddBankView } from './AddBankView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

const BANK = { name: 'Demo Bank', country: 'FR', maximum_consent_validity: 7_776_000 };
const MISSING = 'Enable Banking return address is missing.';

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    configured: true,
    redirectUrl: 'https://example.com/wf-callback',
    connections: [],
    authUrl: undefined,
    setView: vi.fn(),
    connect: vi.fn(async () => {}),
    listBanks: vi.fn(async () => [BANK]),
    ...overrides,
  } as unknown as BankSync;
}

async function listBanks() {
  await userEvent.click(screen.getByRole('button', { name: 'List banks' }));
  return screen.findByRole('button', { name: /Demo Bank/ });
}

describe('AddBankView without a return address', () => {
  it('points to Settings and keeps the banks visible but closed', async () => {
    const app = fakeApp({ redirectUrl: '' });
    render(<AddBankView app={app} />);

    expect(screen.getByText(MISSING)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(app.setView).toHaveBeenCalledWith('settings');

    const bank = await listBanks();
    expect(bank).toHaveProperty('disabled', true);
    await userEvent.click(bank);
    expect(app.connect).not.toHaveBeenCalled();
  });

  it('says nothing about the address once one is saved', async () => {
    const app = fakeApp();
    render(<AddBankView app={app} />);
    expect(screen.queryByText(MISSING)).toBeNull();
    await userEvent.click(await listBanks());
    expect(app.connect).toHaveBeenCalledWith(BANK);
  });

  it('asks for the credentials first when both are missing', () => {
    render(<AddBankView app={fakeApp({ configured: false, redirectUrl: '' })} />);
    expect(screen.getByText('Enable Banking credentials are missing.')).toBeTruthy();
    expect(screen.queryByText(MISSING)).toBeNull();
  });
});

describe('AddBankView: the accounts to link', () => {
  it('calls an account the bank gives no name an unnamed account, never by its id', () => {
    const app = fakeApp({
      accounts: [],
      warningFor: () => null,
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }],
        },
      ],
    } as Partial<BankSync>);
    render(<AddBankView app={app} />);
    expect(screen.getByText('Unnamed account')).toBeTruthy();
    expect(document.body.textContent).not.toContain('acc-7f3e');
  });

  it('numbers the accounts a bank gives no name, as every other screen does', () => {
    const app = fakeApp({
      accounts: [],
      warningFor: () => null,
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' },
            { uid: 'acc-9a1b', name: '', currency: 'EUR' },
          ],
        },
      ],
    } as Partial<BankSync>);
    render(<AddBankView app={app} />);
    expect(screen.getByText('Unnamed account 1')).toBeTruthy();
    expect(screen.getByText('Unnamed account 2')).toBeTruthy();
    expect(screen.getByText(/^Demo Bank gives no name to some of its accounts/)).toBeTruthy();
  });

  it('says nothing about numbers while a bank names its accounts', () => {
    const app = fakeApp({
      accounts: [],
      warningFor: () => null,
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'acc-7f3e', name: '', currency: 'EUR' },
            { uid: 'acc-9a1b', name: 'JANE DOE', currency: 'EUR' },
          ],
        },
      ],
    } as Partial<BankSync>);
    render(<AddBankView app={app} />);
    expect(screen.queryByText(/gives no name/)).toBeNull();
  });
});

describe('AddBankView: an account left out of imports', () => {
  const withAccounts = (accounts: object[], overrides: Partial<BankSync> = {}) =>
    fakeApp({
      accounts: [{ id: 'wf-1', name: 'Checking', isActive: true, isArchived: false }],
      warningFor: () => null,
      saveAccount: vi.fn(async () => 'saved'),
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts,
        },
      ],
      ...overrides,
    } as Partial<BankSync>);
  const menus = () => screen.getAllByRole('combobox', { name: 'Wealthfolio account' }) as HTMLSelectElement[];

  it("offers Don't import last in the menu of each account found, and saves that choice", async () => {
    const app = withAccounts([{ uid: 'u1', name: 'JANE DOE', currency: 'EUR' }]);
    render(<AddBankView app={app} />);
    const [menu] = menus();
    expect([...menu.options].map((o) => o.text).at(-1)).toBe("Don't import");

    await userEvent.selectOptions(menu, "Don't import");

    expect(app.saveAccount).toHaveBeenCalledWith('session-1', 'u1', { ignored: true });
  });

  it('takes no other choice for an account while its last one is being saved', async () => {
    let finish: (outcome: string) => void = () => {};
    const saveAccount = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    render(
      <AddBankView app={withAccounts([{ uid: 'u1', name: 'JANE DOE', currency: 'EUR' }], { saveAccount } as never)} />,
    );

    await userEvent.selectOptions(menus()[0], '+ Create cash account');

    expect(menus()[0].disabled).toBe(true);
    await act(async () => finish('saved'));
    expect(menus()[0].disabled).toBe(false);
    expect(saveAccount).toHaveBeenCalledTimes(1);
  });

  it('takes a new choice again after a save that failed', async () => {
    const saveAccount = vi.fn(async () => 'failed');
    render(
      <AddBankView app={withAccounts([{ uid: 'u1', name: 'JANE DOE', currency: 'EUR' }], { saveAccount } as never)} />,
    );

    await userEvent.selectOptions(menus()[0], "Don't import");

    await waitFor(() => expect(menus()[0].disabled).toBe(false));
  });

  it('shows an account left out as such while another one of its bank is still to link', () => {
    render(
      <AddBankView
        app={withAccounts([
          { uid: 'u1', name: 'JANE DOE', currency: 'EUR' },
          { uid: 'u2', name: 'SHARES', currency: 'EUR', ignored: true },
        ])}
      />,
    );
    expect(menus().map((m) => m.selectedOptions[0].text)).toEqual(['Link to account…', "Don't import"]);
    expect(screen.queryByRole('button', { name: 'Done, go to overview' })).toBeNull();
  });

  it('is done once each account is linked or left out', () => {
    render(
      <AddBankView
        app={withAccounts([
          { uid: 'u1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' },
          { uid: 'u2', name: 'SHARES', currency: 'EUR', ignored: true },
        ])}
      />,
    );
    expect(screen.queryAllByRole('combobox', { name: 'Wealthfolio account' })).toEqual([]);
    expect(screen.getByRole('button', { name: 'Done, go to overview' })).toBeTruthy();
  });
});

describe('AddBankView: a host left unapproved', () => {
  const API = /Wealthfolio blocks the requests to Enable Banking because api\.enablebanking\.com is not approved/;
  const SIGN_IN = /cannot open your bank's sign-in page because tilisy\.enablebanking\.com is not approved/;
  const PRODUCTION = { environment: 'PRODUCTION' } as BankSync['application'];

  it('warns of each host the step needs before anything is asked, with the add-ons one click away', async () => {
    const app = fakeApp({
      approvals: { hosts: [], readAt: 1 },
      application: PRODUCTION,
      openAddons: vi.fn(async () => {}),
    });
    render(<AddBankView app={app} />);

    expect(screen.getByText(API)).toBeTruthy();
    expect(screen.getByText(SIGN_IN)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open Add-ons' }));
    expect(app.openAddons).toHaveBeenCalled();
  });

  it('says nothing once the hosts are approved, or while the approvals are unknown', () => {
    const approved = { hosts: ['api.enablebanking.com', 'tilisy.enablebanking.com'], readAt: 1 };
    render(<AddBankView app={fakeApp({ approvals: approved, application: PRODUCTION })} />);
    expect(screen.queryByText(API)).toBeNull();
    expect(screen.queryByText(SIGN_IN)).toBeNull();
    cleanup();

    render(<AddBankView app={fakeApp({ approvals: undefined, application: PRODUCTION })} />);
    expect(screen.queryByRole('button', { name: 'Open Add-ons' })).toBeNull();
  });
});
