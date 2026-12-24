// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { ApiError } from '../lib/client';
import { msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { EntriesView } from './EntriesView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

describe('EntriesView: a failed read', () => {
  it('explains what Enable Banking answered, as a sync does, without the call', async () => {
    const error = vi.fn();
    const app = {
      api: { toast: { success: vi.fn(), error } },
      connections: [],
      fetchEntries: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/acc-secret/transactions?transaction_status=BOOK',
          apiMessage: 'Error interacting with ASPSP',
        });
      }),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    const shown = error.mock.calls[0][0] as string;
    expect(shown).toContain('The bank did not answer Enable Banking');
    // The read covers every bank, so the failure cannot name the consent to renew.
    expect(shown).not.toContain('renew the consent');
    expect(shown).toContain('Error interacting with ASPSP');
    expect(shown).not.toContain('acc-secret');
  });

  it('does not name one consent to renew when a session ended, since the read covers every bank', async () => {
    const error = vi.fn();
    const app = {
      api: { toast: { success: vi.fn(), error } },
      connections: [],
      fetchEntries: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/acc-secret/transactions',
          apiMessage: 'Session is expired',
          apiCode: 'EXPIRED_SESSION',
        });
      }),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0][0]).toContain('one of your banks');
    expect(error.mock.calls[0][0]).not.toContain('this bank');
    // A revoked consent is not an expired one: the advice covers any bank that no longer works.
    expect(error.mock.calls[0][0]).toContain('renew the consent of any that no longer works');
  });
});

describe('EntriesView: the accounts', () => {
  it('calls an account the bank gives no name an unnamed account, never by its id', async () => {
    const app = {
      api: { toast: { success: vi.fn(), error: vi.fn() } },
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }],
        },
      ],
      fetchEntries: vi.fn(async () => [
        {
          accountUid: 'acc-7f3e',
          ref: 'r1',
          date: '2026-12-01',
          amount: -12,
          currency: 'EUR',
          text: 'Bakery',
          status: 'not-imported',
          raw: {},
          sessionId: 'session-1',
          bank: 'Demo Bank',
          accountName: msg('common.unnamedAccount'),
        },
      ]),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    expect(await screen.findByRole('option', { name: 'Demo Bank · Unnamed account' })).toBeTruthy();
    await waitFor(() => expect(screen.getByTitle('Demo Bank · Unnamed account')).toBeTruthy());
    expect(document.body.textContent).not.toContain('acc-7f3e');
  });

  it('numbers the accounts a bank gives no name in the account filter', async () => {
    const app = {
      api: { toast: { success: vi.fn(), error: vi.fn() } },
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
      fetchEntries: vi.fn(async () => []),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    expect(await screen.findByRole('option', { name: 'Demo Bank · Unnamed account 1' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Demo Bank · Unnamed account 2' })).toBeTruthy();
  });

  it('leaves an account left out of imports out of the account filter, and keeps the others numbered', async () => {
    const app = {
      api: { toast: { success: vi.fn(), error: vi.fn() } },
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [
            { uid: 'acc-1', name: '', currency: 'EUR', ignored: true },
            { uid: 'acc-2', name: '', currency: 'EUR' },
            { uid: 'acc-3', name: 'SHARES', currency: 'EUR', ignored: true },
          ],
        },
      ],
      fetchEntries: vi.fn(async () => []),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    expect(await screen.findByRole('option', { name: 'Demo Bank · Unnamed account 2' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Demo Bank · Unnamed account 1' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Demo Bank · SHARES' })).toBeNull();
  });

  it('shows every account again once the one chosen in the filter is left out of imports in another tab', async () => {
    const item = (uid: string, text: string) => ({
      accountUid: uid,
      ref: `r-${uid}`,
      date: '2026-12-01',
      amount: -12,
      currency: 'EUR',
      text,
      status: 'not-imported',
      raw: {},
      sessionId: 'session-1',
      bank: 'Demo Bank',
      accountName: msg('common.unnamedAccount'),
    });
    const bank = (ignored: boolean) => ({
      sessionId: 'session-1',
      aspsp: { name: 'Demo Bank', country: 'FR' },
      validUntil: '2027-03-01T00:00:00Z',
      accounts: [
        { uid: 'acc-1', name: 'CHECKING', currency: 'EUR' },
        { uid: 'acc-2', name: 'SHARES', currency: 'EUR', ...(ignored && { ignored: true }) },
      ],
    });
    const app = (ignored: boolean, items: object[]) =>
      ({
        api: { toast: { success: vi.fn(), error: vi.fn() } },
        connections: [bank(ignored)],
        fetchEntries: vi.fn(async () => items),
      }) as unknown as BankSync;
    const both = [item('acc-1', 'Bakery'), item('acc-2', 'Broker fee')];
    const view = render(<EntriesView app={app(false, both)} />);
    await screen.findByText('Bakery');
    const filter = screen.getByRole('combobox', { name: 'Account' }) as HTMLSelectElement;
    await userEvent.selectOptions(filter, 'acc-2');
    expect(screen.queryByText('Bakery')).toBeNull();

    view.rerender(<EntriesView app={app(true, [both[0]])} />);

    expect(await screen.findByText('Bakery')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Account' }) as HTMLSelectElement).value).toBe('');
  });
});

describe('EntriesView: an imported transaction', () => {
  it('opens the activities, and only logs a refusal to open them', async () => {
    const navigate = vi.fn(async () => Promise.reject(new Error('Navigation failed')));
    const warn = vi.fn();
    const error = vi.fn();
    const app = {
      api: { toast: { success: vi.fn(), error }, navigation: { navigate }, logger: { warn } },
      connections: [],
      fetchEntries: vi.fn(async () => [
        {
          accountUid: 'acc-1',
          ref: 'r1',
          date: '2026-12-01',
          amount: -12,
          currency: 'EUR',
          text: 'Bakery',
          status: 'imported',
          raw: {},
          sessionId: 'session-1',
          bank: 'Demo Bank',
          accountName: 'Checking',
          activity: {
            id: 'act-1',
            activityType: 'WITHDRAWAL',
            amount: 12,
            currency: 'EUR',
            date: '2026-12-01T00:00:00Z',
            accountName: 'Checking',
            sourceRecordId: 'addon:enable-banking-connect:r1',
          },
        },
      ]),
    } as unknown as BankSync;
    const user = userEvent.setup();

    render(<EntriesView app={app} />);
    await user.click(await screen.findByRole('button', { name: 'Details' }));
    await user.click(screen.getByRole('button', { name: 'Open activities' }));

    expect(navigate).toHaveBeenCalledWith('/activities');
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Could not open the activities: Navigation failed'));
    expect(error).not.toHaveBeenCalled();
  });
});

describe('EntriesView: the type of a transaction', () => {
  const item = (more: object) => ({
    ref: 'ref-1',
    accountUid: 'u1',
    sessionId: 's1',
    bank: 'Bank',
    accountName: 'JANE DOE CARD',
    date: '2026-12-10',
    text: 'PAYMENT RECEIVED',
    amount: 50,
    currency: 'EUR',
    status: 'not-imported',
    activityType: 'TRANSFER_IN',
    accountType: 'CREDIT_CARD',
    raw: {},
    ...more,
  });
  const open = async (more: object) => {
    const app = {
      api: { toast: { success: vi.fn(), error: vi.fn() } },
      connections: [],
      fetchEntries: vi.fn(async () => [item(more)]),
    } as unknown as BankSync;
    render(<EntriesView app={app} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Details' }));
  };

  it('says what a credit of a credit card would be', async () => {
    await open({});
    expect(screen.getByText('Would be').nextSibling?.textContent).toBe('Payment');
  });

  it('says what a credit of a cash account would be', async () => {
    await open({ activityType: 'DEPOSIT', accountType: 'CASH' });
    expect(screen.getByText('Would be').nextSibling?.textContent).toBe('Deposit');
  });

  it('does not say what a credit would be while the type of the account linked is unknown', async () => {
    await open({ activityType: 'DEPOSIT', accountType: undefined, linked: true });
    expect(screen.getByText('Would be').nextSibling?.textContent).toBe('—');
  });

  it('names the type a card transaction has in Wealthfolio, as corrected there', async () => {
    const activity = { id: 'a', activityType: 'CREDIT', amount: '50', currency: 'EUR', date: '2026-12-10T12:00:00Z' };
    await open({ status: 'imported', activity: { ...activity, accountName: 'Card' } });
    expect(screen.getByText('Activity type').nextSibling?.textContent).toBe('Refund');
  });
});
