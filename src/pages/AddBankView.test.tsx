// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
