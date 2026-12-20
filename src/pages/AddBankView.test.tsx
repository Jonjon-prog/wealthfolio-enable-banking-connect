// @vitest-environment jsdom
import { FormattingProvider } from '@wealthfolio/ui';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, Flow } from '../hooks/useBankSync';
import { ApiError } from '../lib/client';
import { msg } from '../lib/message';
import type { Connection } from '../lib/state';
import { installTestI18n } from '../test-utils/i18n';
import { AddBankView } from './AddBankView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

const DAY_S = 86_400;
const FR_BANKS = [
  { name: 'Société Générale', country: 'FR', maximum_consent_validity: 180 * DAY_S },
  { name: 'Boursorama', country: 'FR' },
  { name: 'Demo Credit Union', country: 'FR', maximum_consent_validity: 30 * DAY_S },
];
const DE_BANKS = [{ name: 'Example Bank', country: 'DE' }];
const MISSING = 'Enable Banking return address is missing.';

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    view: 'add',
    configured: true,
    redirectUrl: 'https://example.com/wf-callback',
    connections: [],
    accounts: [],
    flow: { step: 'choose' },
    authUrl: undefined,
    api: { toast: { success: vi.fn(), info: vi.fn() } },
    setView: vi.fn(),
    setFlow: vi.fn(),
    connect: vi.fn(async () => {}),
    cancelSignIn: vi.fn(async () => {}),
    reopenAuth: vi.fn(async () => {}),
    submitReturnUrl: vi.fn(async () => true),
    linkAccounts: vi.fn(async () => true),
    leaveFoundAccounts: vi.fn(),
    openAddons: vi.fn(async () => {}),
    openSpending: vi.fn(async () => {}),
    loadCountries: vi.fn(async () => ['FR', 'DE']),
    loadBanks: vi.fn(async (country: string) => (country === 'FR' ? FR_BANKS : DE_BANKS)),
    warningFor: () => null,
    wfAccountName: () => undefined,
    suggestImportStart: vi.fn(async () => undefined),
    ...overrides,
  } as unknown as BankSync;
}

/** The page inside the formats the host gives, here a user in France unless told otherwise. */
const renderIn = (node: ReactNode, locale = 'fr-FR') =>
  render(
    <FormattingProvider locale={locale} uiLocale="en">
      {node}
    </FormattingProvider>,
  );

const country = () => screen.getByRole('combobox', { name: 'Country' });
const banks = () => screen.getAllByRole('radio').map((r) => r.closest('label')!.textContent);
const openButton = () => screen.getByRole('button', { name: /^Open (the bank|Boursorama|Société Générale)$/ });

describe('Add a bank: choosing the bank', () => {
  it("lists the banks of the user's region at once, sorted, with no button to ask for them", async () => {
    const app = fakeApp();
    renderIn(<AddBankView app={app} />);

    await waitFor(() => expect(banks()).toHaveLength(3));
    expect(country().textContent).toBe('France');
    expect(app.loadBanks).toHaveBeenCalledWith('FR');
    expect(banks()).toEqual(['BOBoursorama', 'DCDemo Credit Unionup to 30 days', 'SGSociété Générale']);
    expect(screen.getByRole('group', { name: 'Banks in the selected country: France' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'List banks' })).toBeNull();
  });

  it('starts from the country of the bank added last, before the region', async () => {
    const added = { sessionId: 's', aspsp: { name: 'Example Bank', country: 'DE' }, validUntil: '', accounts: [] };
    renderIn(<AddBankView app={fakeApp({ connections: [added] })} />);

    await waitFor(() => expect(country().textContent).toBe('Germany'));
    await waitFor(() => expect(banks()).toEqual(['EBExample Bank']));
  });

  it('asks for a country when neither is one Enable Banking lists, nothing open', async () => {
    const app = fakeApp();
    renderIn(<AddBankView app={app} />, 'en-US');

    expect(await screen.findByText('Its banks show at once.')).toBeTruthy();
    expect(app.loadBanks).not.toHaveBeenCalled();
    expect(screen.getByRole('searchbox', { name: 'Your bank' })).toHaveProperty('disabled', true);
    expect(openButton()).toHaveProperty('disabled', true);
    expect(openButton().textContent).toBe('Open the bank');
  });

  it('says when Enable Banking lists no country for the application, and reads them again on Retry', async () => {
    const user = userEvent.setup();
    const loadCountries = vi.fn().mockResolvedValueOnce([]).mockResolvedValue(['FR']);
    renderIn(<AddBankView app={fakeApp({ loadCountries })} />);

    expect(await screen.findByText('Enable Banking lists no country for your application')).toBeTruthy();
    expect(screen.queryByText('Its banks show at once.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(banks()).toHaveLength(3));
    expect(loadCountries).toHaveBeenCalledTimes(2);
  });

  it('forgets the bank chosen once the list shown no longer holds it', async () => {
    const user = userEvent.setup();
    const { rerender } = renderIn(<AddBankView app={fakeApp()} />);
    await user.click(await screen.findByRole('radio', { name: /Boursorama/ }));
    expect(openButton().textContent).toBe('Open Boursorama');

    // A bank added in another tab changes the country shown by default.
    const added = { sessionId: 's', aspsp: { name: 'Example Bank', country: 'DE' }, validUntil: '', accounts: [] };
    rerender(
      <FormattingProvider locale="fr-FR" uiLocale="en">
        <AddBankView app={fakeApp({ connections: [added] })} />
      </FormattingProvider>,
    );

    await waitFor(() => expect(banks()).toEqual(['EBExample Bank']));
    expect(openButton().textContent).toBe('Open the bank');
    expect(openButton()).toHaveProperty('disabled', true);
  });

  it('forgets the bank chosen when another country shown by default lists a bank of the same name', async () => {
    const user = userEvent.setup();
    const loadBanks = vi.fn(async (code: string) =>
      code === 'FR' ? FR_BANKS : [{ name: 'Boursorama', country: 'DE' }],
    );
    const { rerender } = renderIn(<AddBankView app={fakeApp({ loadBanks })} />);
    await user.click(await screen.findByRole('radio', { name: /Boursorama/ }));

    const added = { sessionId: 's', aspsp: { name: 'Example Bank', country: 'DE' }, validUntil: '', accounts: [] };
    rerender(
      <FormattingProvider locale="fr-FR" uiLocale="en">
        <AddBankView app={fakeApp({ loadBanks, connections: [added] })} />
      </FormattingProvider>,
    );

    await waitFor(() => expect(loadBanks).toHaveBeenLastCalledWith('DE'));
    await waitFor(() => expect(banks()).toEqual(['BOBoursorama']));
    expect(screen.getByRole('radio', { name: /Boursorama/ })).toHaveProperty('checked', false);
    expect(openButton().textContent).toBe('Open the bank');
  });

  it('tells the unapproved host above the box while the credentials are missing', async () => {
    renderIn(
      <AddBankView
        app={fakeApp({
          configured: false,
          apiHost: { approved: false, readAt: 1 },
          approvals: { hosts: [], readAt: 1 },
        })}
      />,
    );

    expect(await screen.findAllByText(/api\.enablebanking\.com/)).toHaveLength(1);
  });

  it('forgets the bank chosen once the country shown changed, even when it changes back', async () => {
    const user = userEvent.setup();
    const { rerender } = renderIn(<AddBankView app={fakeApp()} />);
    await user.click(await screen.findByRole('radio', { name: /Boursorama/ }));
    const showWith = (connections: Connection[]) =>
      rerender(
        <FormattingProvider locale="fr-FR" uiLocale="en">
          <AddBankView app={fakeApp({ connections })} />
        </FormattingProvider>,
      );
    showWith([{ sessionId: 's', aspsp: { name: 'Example Bank', country: 'DE' }, validUntil: '', accounts: [] }]);
    await waitFor(() => expect(banks()).toEqual(['EBExample Bank']));

    showWith([]);

    await waitFor(() => expect(banks()).toHaveLength(3));
    expect(screen.getByRole('radio', { name: /Boursorama/ })).toHaveProperty('checked', false);
    expect(openButton().textContent).toBe('Open the bank');
  });

  it('reloads the list for another country, clearing the search and the bank chosen', async () => {
    const user = userEvent.setup();
    const app = fakeApp();
    renderIn(<AddBankView app={app} />);
    await user.click(await screen.findByRole('radio', { name: /Boursorama/ }));
    await user.type(screen.getByRole('searchbox', { name: 'Your bank' }), 'bou');
    expect(openButton().textContent).toBe('Open Boursorama');

    await user.click(country());
    await user.click(await screen.findByRole('option', { name: 'Germany' }));

    await waitFor(() => expect(banks()).toEqual(['EBExample Bank']));
    expect(app.loadBanks).toHaveBeenLastCalledWith('DE');
    expect(screen.getByRole('searchbox', { name: 'Your bank' })).toHaveProperty('value', '');
    expect(openButton().textContent).toBe('Open the bank');
  });

  it('filters without regard to case or accents, and keeps the bank chosen when the filter hides it', async () => {
    const user = userEvent.setup();
    renderIn(<AddBankView app={fakeApp()} />);
    const search = await screen.findByRole('searchbox', { name: 'Your bank' });
    await waitFor(() => expect(search).toHaveProperty('disabled', false));

    await user.type(search, 'SOCIETE gen');
    expect(banks()).toEqual(['SGSociété Générale']);
    await user.click(screen.getByRole('radio', { name: /Société Générale/ }));
    await user.clear(search);
    await user.type(search, 'zzz');

    expect(screen.getByText('No bank matches “zzz”')).toBeTruthy();
    expect(screen.getByText('Check the name, or change country.')).toBeTruthy();
    expect(openButton().textContent).toBe('Open Société Générale');
  });

  it('opens the bank chosen, telling the two authorizations and its consent length', async () => {
    const user = userEvent.setup();
    const app = fakeApp();
    renderIn(<AddBankView app={app} />);
    expect(screen.getByText(/then your bank\./).closest('p')!.textContent).toBe(
      'Two authorizations await you: Enable Banking, then your bank. Read-only.',
    );

    await user.click(await screen.findByRole('radio', { name: /Société Générale/ }));
    expect(screen.getByText(/then Société Générale\./).closest('p')!.textContent).toBe(
      'Two authorizations await you: Enable Banking, then Société Générale. Read-only, 180 days.',
    );
    await user.click(openButton());

    expect(app.connect).toHaveBeenCalledWith(FR_BANKS[0]);
  });

  it('explains a list that could not be loaded where it would be, and tries the same country again', async () => {
    const user = userEvent.setup();
    const loadBanks = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({ status: 401, method: 'GET', path: '/aspsps?country=FR', apiMessage: 'Unauthorized access' }),
      )
      .mockResolvedValue(FR_BANKS);
    renderIn(<AddBankView app={fakeApp({ loadBanks })} />);

    expect(await screen.findByText('The bank list could not be loaded')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Enable Banking refused this application ID and key/);
    expect(screen.getByRole('searchbox', { name: 'Your bank' })).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(banks()).toHaveLength(3));
    expect(loadBanks.mock.calls).toEqual([['FR'], ['FR']]);
  });

  it('asks Enable Banking nothing while its host is known unapproved, and offers the add-ons instead', async () => {
    const user = userEvent.setup();
    const app = fakeApp({
      approvals: { hosts: [], readAt: 1 },
      apiHost: { approved: false, readAt: 1 },
      application: { environment: 'PRODUCTION' } as BankSync['application'],
    });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByText('The bank list cannot be loaded')).toBeTruthy();
    // Told once, in the box: the note above keeps only the sign-in host.
    expect(screen.getAllByText(/api\.enablebanking\.com is not approved/)).toHaveLength(1);
    expect(screen.getByText(/tilisy\.enablebanking\.com is not approved/)).toBeTruthy();
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Open Add-ons' }));

    expect(app.openAddons).toHaveBeenCalled();
    expect(app.loadCountries).not.toHaveBeenCalled();
    expect(app.loadBanks).not.toHaveBeenCalled();
  });

  it('asks for the credentials where the list would be while they are missing', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ configured: false, redirectUrl: '' });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByText('Enable Banking credentials are missing.')).toBeTruthy();
    expect(screen.queryByText(MISSING)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(app.setView).toHaveBeenCalledWith('settings');
    expect(app.loadCountries).not.toHaveBeenCalled();
  });

  it('keeps the bank closed without a return address, pointing to Settings', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ redirectUrl: '' });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByText(MISSING)).toBeTruthy();
    await user.click(await screen.findByRole('radio', { name: /Boursorama/ }));
    expect(openButton()).toHaveProperty('disabled', true);
  });
});

describe('Add a bank: waiting for the bank', () => {
  const waiting = (more: Partial<BankSync> = {}) =>
    fakeApp({
      flow: { step: 'signIn' },
      authBank: { name: 'Demo Bank', country: 'FR' },
      authUrl: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc',
      authStatus: 'opened',
      authMode: 'flow',
      ...more,
    });
  const PASTE = 'Paste here the address your browser shows after the bank';

  it('waits for the bank, the way back folded under a question, and cancels', async () => {
    const user = userEvent.setup();
    const app = waiting();
    renderIn(<AddBankView app={app} />);

    expect(screen.getByRole('heading', { name: 'Waiting for Demo Bank' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: PASTE })).toBeNull();
    await user.click(screen.getByRole('button', { name: "The return doesn't happen on its own?" }));
    expect(screen.getByRole('textbox', { name: 'Bank authorization link' })).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: PASTE }), 'https://example.com/wf-callback?code=c&state=s');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(app.submitReturnUrl).toHaveBeenCalledWith('https://example.com/wf-callback?code=c&state=s');

    await user.click(screen.getByRole('button', { name: 'Reopen the bank page' }));
    expect(app.reopenAuth).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(app.cancelSignIn).toHaveBeenCalled();
  });

  it("never offers to paste when the web host's return page brings the answer, only the link", async () => {
    const user = userEvent.setup();
    renderIn(<AddBankView app={waiting({ authMode: 'web-host', authStatus: 'waiting' })} />);

    await user.click(screen.getByRole('button', { name: "The return doesn't happen on its own?" }));
    expect(screen.getByRole('textbox', { name: 'Bank authorization link' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: PASTE })).toBeNull();
  });

  it('unfolds the field to paste once the host stopped waiting, telling why', () => {
    const note = { message: msg('auth.timedOut'), tone: 'alert' as const };
    renderIn(<AddBankView app={waiting({ authStatus: 'manual', authNote: note })} />);

    expect(screen.getByRole('textbox', { name: PASTE })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/^The sign-in did not finish within 10 minutes/);
  });

  it('keeps the address pasted while the answer is tried, for a new try after a failure', async () => {
    const user = userEvent.setup();
    const app = waiting();
    const { rerender } = renderIn(<AddBankView app={app} />);
    await user.click(screen.getByRole('button', { name: "The return doesn't happen on its own?" }));
    await user.type(screen.getByRole('textbox', { name: PASTE }), 'https://example.com/wf-callback?code=c&state=s');
    const again = (more: Partial<BankSync>) =>
      rerender(
        <FormattingProvider locale="fr-FR" uiLocale="en">
          <AddBankView app={{ ...app, ...more } as BankSync} />
        </FormattingProvider>,
      );

    again({ flow: { step: 'connecting' } });
    again({ flow: { step: 'signIn' } });

    await user.click(screen.getByRole('button', { name: "The return doesn't happen on its own?" }));
    expect(screen.getByRole('textbox', { name: PASTE })).toHaveProperty(
      'value',
      'https://example.com/wf-callback?code=c&state=s',
    );
  });

  it('unfolds the field to paste once the host stopped waiting, even after the user folded it', async () => {
    const user = userEvent.setup();
    const app = waiting();
    const { rerender } = renderIn(<AddBankView app={app} />);
    const toggle = () => screen.getByRole('button', { name: "The return doesn't happen on its own?" });
    await user.click(toggle());
    await user.click(toggle());
    expect(screen.queryByRole('textbox', { name: PASTE })).toBeNull();

    rerender(
      <FormattingProvider locale="fr-FR" uiLocale="en">
        <AddBankView app={{ ...app, authStatus: 'manual' } as BankSync} />
      </FormattingProvider>,
    );

    expect(screen.getByRole('textbox', { name: PASTE })).toBeTruthy();
  });

  it('unfolds the field to paste again when a new wait stops, whatever the user chose in the one before', async () => {
    const user = userEvent.setup();
    const app = waiting({ authStatus: 'manual' });
    const { rerender } = renderIn(<AddBankView app={app} />);
    await user.click(screen.getByRole('button', { name: "The return doesn't happen on its own?" }));
    expect(screen.queryByRole('textbox', { name: PASTE })).toBeNull();
    const again = (more: Partial<BankSync>) =>
      rerender(
        <FormattingProvider locale="fr-FR" uiLocale="en">
          <AddBankView app={{ ...app, ...more } as BankSync} />
        </FormattingProvider>,
      );

    again({ authUrl: 'https://tilisy.enablebanking.com/ais/start?sessionid=new', authStatus: 'opened' });
    again({ authUrl: 'https://tilisy.enablebanking.com/ais/start?sessionid=new', authStatus: 'manual' });

    expect(screen.getByRole('textbox', { name: PASTE })).toBeTruthy();
  });

  it('shows only the wheel while its sign-in starts, never the link of a sign-in to another bank', () => {
    renderIn(
      <AddBankView
        app={waiting({
          authBank: { name: 'Other Bank', country: 'FR' },
          authShown: { name: 'Demo Bank', country: 'FR' },
          authStatus: 'manual',
        } as Partial<BankSync>)}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Waiting for Other Bank' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: PASTE })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reopen the bank page' })).toBeNull();
  });

  it('ends a sign-in under way when the user goes back by the arrow', async () => {
    const user = userEvent.setup();
    const app = waiting();
    renderIn(<AddBankView app={app} />);

    await user.click(screen.getByRole('button', { name: 'Back to overview' }));

    expect(app.cancelSignIn).toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledWith('overview');
  });
});

describe('Add a bank: the accounts found', () => {
  const FOUND: Connection = {
    sessionId: 'session-1',
    aspsp: { name: 'Demo Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [
      { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', iban: 'FR7630006000011234567890189' },
      { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
    ],
  };
  const found = (more: Partial<BankSync> = {}) =>
    fakeApp({
      flow: { step: 'accounts', sessionId: 'session-1' } as Flow,
      connections: [FOUND],
      accounts: [
        { id: 'wf-1', name: 'Checking', isActive: true, isArchived: false },
        { id: 'wf-old', name: 'Closed', isActive: false, isArchived: true },
      ] as BankSync['accounts'],
      wfAccountName: (id?: string) => (id === 'wf-1' ? 'Checking' : undefined),
      ...more,
    });
  const menuOf = (account: string) =>
    screen.getByRole('combobox', { name: `Wealthfolio account for ${account} · EUR` });
  type User = ReturnType<typeof userEvent.setup>;
  const pick = async (user: User, account: string, option: string) => {
    await user.click(menuOf(account));
    await user.click(await screen.findByRole('option', { name: option }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  };
  const linkButton = () => screen.getByRole('button', { name: /^Link \d+ accounts? and sync$/ });

  it("offers the Wealthfolio accounts, then a new one, then Don't import, and shows the IBAN masked", async () => {
    const user = userEvent.setup();
    renderIn(<AddBankView app={found()} />);

    expect(screen.getByRole('heading', { name: '2 accounts found at Demo Bank' })).toBeTruthy();
    expect(screen.getByText('FR76 •••• •••• 0189')).toBeTruthy();
    expect(document.body.textContent).not.toContain('FR7630006000011234567890189');
    await user.click(menuOf('JANE DOE'));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Checking',
      'Create a Wealthfolio account',
      "Don't import",
    ]);
  });

  it('tells two accounts of the same name apart by their IBAN, in their menu and their date alike', async () => {
    const user = userEvent.setup();
    const twins: Connection = {
      ...FOUND,
      accounts: [
        FOUND.accounts[0],
        { uid: 'uid-3', name: 'JANE DOE', currency: 'EUR', iban: 'FR7630006000011234567890422' },
      ],
    };
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 3 }));
    renderIn(<AddBankView app={found({ connections: [twins], suggestImportStart })} />);

    const menus = screen.getAllByRole('combobox', { name: 'Wealthfolio account for JANE DOE · EUR' });
    const described = (element: Element) =>
      (element.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((ref) => document.getElementById(ref)?.textContent)
        .join(' ');
    expect(menus.map(described)).toEqual(['FR76 •••• •••• 0189', 'FR76 •••• •••• 0422']);
    for (const menu of menus) {
      await user.click(menu);
      await user.click(await screen.findByRole('option', { name: 'Checking' }));
      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    }
    const dates = await screen.findAllByRole('group', { name: 'Import transactions booked from' });
    // The date picker adds its own description, the date selected, before the account's.
    expect(dates.map((date) => described(date).replace(/^.*?(?=JANE)/, ''))).toEqual([
      'JANE DOE · EURFR76 •••• •••• 0189',
      'JANE DOE · EURFR76 •••• •••• 0422',
    ]);
  });

  it('keeps Link off until an account is linked, and says why', async () => {
    const user = userEvent.setup();
    renderIn(<AddBankView app={found()} />);

    expect(linkButton()).toHaveProperty('disabled', true);
    expect(screen.getByText('Link at least one account to continue.')).toBeTruthy();
    await pick(user, 'JANE DOE CARD', "Don't import");
    expect(linkButton()).toHaveProperty('disabled', true);
    await pick(user, 'JANE DOE', 'Checking');
    expect(linkButton().textContent).toBe('Link 1 account and sync');
    expect(screen.queryByText('Link at least one account to continue.')).toBeNull();
  });

  it('links each choice, a new account under the name proposed and edited, then syncs', async () => {
    const user = userEvent.setup();
    const app = found();
    renderIn(<AddBankView app={app} />);

    await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
    const name = screen.getByRole('textbox', { name: 'Name of the new account' });
    expect(name).toHaveProperty('value', 'Demo Bank JANE DOE');
    await user.clear(name);
    expect(linkButton()).toHaveProperty('disabled', true);
    await user.type(name, 'Daily');
    await pick(user, 'JANE DOE CARD', "Don't import");
    await user.click(linkButton());

    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      { uid: 'uid-1', patch: { accountId: 'new', importFrom: undefined, name: 'Daily' } },
      { uid: 'uid-2', patch: { ignored: true } },
    ]);
  });

  it('proposes the start of the Wealthfolio account chosen, which the link carries', async () => {
    const user = userEvent.setup();
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    const app = found({ suggestImportStart });
    renderIn(<AddBankView app={app} />);

    await pick(user, 'JANE DOE', 'Checking');

    expect(await screen.findByText(/^Checking already holds 214 transactions imported another way/)).toBeTruthy();
    expect((document.querySelector('input[name="importFrom-uid-1"]') as HTMLInputElement).value).toBe('2026-12-01');
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      { uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: '2026-12-01' } },
    ]);
  });

  it('keeps Link off until the start proposed for the account chosen is known', async () => {
    const user = userEvent.setup();
    let answer = (_found: unknown) => {};
    const suggestImportStart = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    renderIn(<AddBankView app={found({ suggestImportStart } as Partial<BankSync>)} />);

    await pick(user, 'JANE DOE', 'Checking');
    expect(linkButton()).toHaveProperty('disabled', true);
    answer({ suggested: '2026-12-01', last: '2026-11-30', count: 214 });

    await waitFor(() => expect(linkButton()).toHaveProperty('disabled', false));
  });

  it('saves no start for a new account, whose date field does not show', async () => {
    const user = userEvent.setup();
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    const app = found({ suggestImportStart });
    renderIn(<AddBankView app={app} />);
    await pick(user, 'JANE DOE', 'Checking');
    const date = await screen.findByRole('group', { name: 'Import transactions booked from' });
    await user.type(within(date).getAllByRole('spinbutton')[0], '01112026');

    await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
    await user.click(linkButton());

    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      { uid: 'uid-1', patch: { accountId: 'new', importFrom: undefined, name: 'Demo Bank JANE DOE' } },
    ]);
  });

  it('keeps the arrow from leaving while the choices are saved', () => {
    renderIn(<AddBankView app={found({ linking: 'session-1' } as Partial<BankSync>)} />);

    expect(screen.getByRole('button', { name: 'Back to overview' })).toHaveProperty('disabled', true);
  });

  it('warns of an account Spending does not track, with the button that opens its settings', async () => {
    const user = userEvent.setup();
    const warningFor = (id?: string, options?: { button?: boolean }) =>
      id === 'wf-1' ? msg(options?.button ? 'spending.untrackedHere' : 'spending.untracked') : null;
    const app = found({ warningFor } as Partial<BankSync>);
    renderIn(<AddBankView app={app} />);

    await pick(user, 'JANE DOE', 'Checking');

    expect(
      screen.getByText('This account is not tracked by Spending, so its transactions show under Investments.'),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: "Open Wealthfolio's Spending tracker, for JANE DOE · EUR" }));
    expect(app.openSpending).toHaveBeenCalled();
  });

  it('keeps the bank on Back, its accounts to link, and so does the arrow', async () => {
    const user = userEvent.setup();
    const app = found();
    renderIn(<AddBankView app={app} />);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back to overview' }));

    expect(app.leaveFoundAccounts).toHaveBeenCalledTimes(2);
    expect(app.leaveFoundAccounts).toHaveBeenCalledWith('session-1');
    expect(app.linkAccounts).not.toHaveBeenCalled();
  });

  it('calls an account the bank gives no name an unnamed account, numbered among its bank, never by its id', () => {
    const unnamed: Connection = {
      ...FOUND,
      accounts: [
        { uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' },
        { uid: 'acc-9a1b', name: '', currency: 'EUR' },
      ],
    };
    renderIn(<AddBankView app={found({ connections: [unnamed] })} />);

    expect(screen.getByText('Unnamed account 1 · EUR')).toBeTruthy();
    expect(screen.getByText('Unnamed account 2 · EUR')).toBeTruthy();
    expect(screen.getByText(/^Demo Bank gives no name to some of its accounts/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('acc-7f3e');
  });
});

describe('Add a bank: a sign-in that stopped', () => {
  const BANK = { name: 'Demo Bank', country: 'FR' };

  it('tells a bank that sent no account, with the Control Panel and a new sign-in', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ flow: { step: 'noAccounts', bank: BANK, renewal: false } });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByRole('heading', { name: 'Demo Bank sent no account' })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Open the Control Panel' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reopen Demo Bank' }));
    expect(app.connect).toHaveBeenCalledWith(BANK);
    await user.click(screen.getByRole('button', { name: 'Choose another bank' }));
    expect(app.cancelSignIn).toHaveBeenCalled();
  });

  it('offers no other bank for a renewal', () => {
    renderIn(<AddBankView app={fakeApp({ flow: { step: 'notSaved', bank: BANK, renewal: true } })} />);

    expect(
      screen.getByRole('heading', { name: 'Wealthfolio could not save Demo Bank: nothing was connected.' }),
    ).toBeTruthy();
    expect(screen.getByText('Reopen the bank to start the connection again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose another bank' })).toBeNull();
  });

  it("tells a refusal in the addon's words, with what the bank answered folded", async () => {
    const user = userEvent.setup();
    const app = fakeApp({
      flow: { step: 'signIn' },
      authBank: BANK,
      authStatus: 'refused',
      canReopen: true,
      authNote: { message: msg('auth.refused.accessDenied'), detail: 'User canceled', tone: 'alert' },
    });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByRole('heading', { name: 'Demo Bank did not give authorization' })).toBeTruthy();
    expect(screen.getByText(/^Access was declined at your bank/)).toBeTruthy();
    expect(screen.queryByText('User canceled')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'What the bank answered' }));
    expect(screen.getByText('User canceled')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(app.reopenAuth).toHaveBeenCalled();
  });
});

describe('Add a bank: an answer Enable Banking no longer accepts', () => {
  it('says why, with a new sign-in to the bank and another bank to choose', async () => {
    const user = userEvent.setup();
    const bank = { name: 'Demo Bank', country: 'FR' };
    const app = fakeApp({ flow: { step: 'spent', bank, renewal: false } });
    renderIn(<AddBankView app={app} />);

    expect(screen.getByRole('heading', { name: 'The answer from Demo Bank is no longer valid' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(
      'Enable Banking no longer accepts it: it was already used, or it expired. Nothing was connected.',
    );
    expect(screen.getByText('Reopen the bank to start the connection again.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Reopen Demo Bank' }));
    expect(app.connect).toHaveBeenCalledWith(bank);
    expect(screen.getByRole('button', { name: 'Choose another bank' })).toBeTruthy();
  });
});

describe('Renew a bank', () => {
  const BANK = { name: 'Demo Bank', country: 'FR' };
  const LISTED: Connection = { sessionId: 's', aspsp: BANK, validUntil: '2027-03-01T00:00:00Z', accounts: [] };
  const renewing = (more: Partial<BankSync> = {}) =>
    fakeApp({
      view: 'renew',
      connections: [LISTED],
      flow: { step: 'signIn' },
      authBank: BANK,
      authUrl: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc',
      authStatus: 'opened',
      authMode: 'flow',
      ...more,
    });
  const title = () => screen.queryByRole('heading', { level: 1 })?.textContent;

  it('is titled after the bank it renews and starts at the wait, which Cancel ends', async () => {
    const user = userEvent.setup();
    const app = renewing();
    renderIn(<AddBankView app={app} />);

    expect(title()).toBe('Renew Demo Bank');
    expect(screen.getByText('Enable Banking Connect')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Waiting for Demo Bank' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Country' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(app.cancelSignIn).toHaveBeenCalled();
  });

  it('ends the renewal under way when the user goes back by the arrow', async () => {
    const user = userEvent.setup();
    const app = renewing();
    renderIn(<AddBankView app={app} />);

    await user.click(screen.getByRole('button', { name: 'Back to overview' }));

    expect(app.cancelSignIn).toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledWith('overview');
  });

  it('offers only a new sign-in to the same bank on each of its stops', () => {
    const stops: Flow[] = [
      { step: 'noAccounts', bank: BANK, renewal: true },
      { step: 'notSaved', bank: BANK, renewal: true },
      { step: 'spent', bank: BANK, renewal: true },
    ];
    for (const flow of stops) {
      renderIn(<AddBankView app={renewing({ flow })} />);
      expect(title()).toBe('Renew Demo Bank');
      expect(screen.getByRole('button', { name: 'Reopen Demo Bank' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Choose another bank' })).toBeNull();
      cleanup();
    }
    renderIn(
      <AddBankView
        app={renewing({
          authStatus: 'refused',
          authUrl: undefined,
          canReopen: true,
          authNote: { message: msg('auth.refused.accessDenied'), tone: 'alert' },
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Demo Bank did not give authorization' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose another bank' })).toBeNull();
  });

  it('shows an answer read on load with no title until its bank is known, then where it goes', () => {
    const { rerender } = renderIn(<AddBankView app={fakeApp({ flow: { step: 'connecting' } })} />);
    expect(title()).toBeUndefined();
    expect(screen.getByRole('status').textContent).toBe('Connecting…');

    rerender(
      <FormattingProvider locale="fr-FR" uiLocale="en">
        <AddBankView app={renewing({ flow: { step: 'connecting', bank: BANK } })} />
      </FormattingProvider>,
    );
    expect(title()).toBe('Renew Demo Bank');
    expect(screen.getByText('Connecting…')).toBeTruthy();
  });

  it('goes back to the overview by the arrow while its session opens, ending nothing', async () => {
    const user = userEvent.setup();
    const app = renewing({ flow: { step: 'connecting', bank: BANK } });
    renderIn(<AddBankView app={app} />);

    await user.click(screen.getByRole('button', { name: 'Back to overview' }));

    expect(app.cancelSignIn).not.toHaveBeenCalled();
    expect(app.setFlow).toHaveBeenCalledWith({ step: 'choose' });
    expect(app.setView).toHaveBeenCalledWith('overview');
  });
});
