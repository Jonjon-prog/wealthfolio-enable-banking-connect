// @vitest-environment jsdom
import { FormattingProvider } from '@wealthfolio/ui';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, Flow } from '../hooks/useBankSync';
import { BANK_COLORS, bankTint } from '../lib/bank';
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
const NOW = Date.parse('2026-12-21T10:00:00Z');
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
    api: { toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn() } },
    setView: vi.fn(),
    setFlow: vi.fn(),
    connect: vi.fn(async () => {}),
    renew: vi.fn(async () => {}),
    setDialog: vi.fn(),
    now: NOW,
    cancelSignIn: vi.fn(async () => {}),
    reopenAuth: vi.fn(async () => {}),
    submitReturnUrl: vi.fn(async () => true),
    linkAccounts: vi.fn(async () => ({ outcome: 'saved', written: {} })),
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
    await waitFor(() => expect(banks()).toEqual(['EBExample BankAlready connected']));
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

    await waitFor(() => expect(banks()).toEqual(['EBExample BankAlready connected']));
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
    await waitFor(() => expect(banks()).toEqual(['EBExample BankAlready connected']));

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

describe('Add a bank: a bank already connected', () => {
  const LINKED = { uid: '1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' };
  const connected = (more: Partial<Connection> = {}): Connection => ({
    sessionId: 'sess-b',
    aspsp: { name: 'Boursorama', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [LINKED],
    ...more,
  });
  const ENDED = { validUntil: '2026-12-20T10:00:00Z' };
  const REVOKED: Partial<Connection> = {
    accounts: [
      {
        ...LINKED,
        lastResult: { at: NOW - 1000, accountId: 'wf-1', failure: { cause: 'consent', status: 401 } },
      },
    ],
  };
  const in_ = (app: BankSync) => (
    <FormattingProvider locale="fr-FR" uiLocale="en">
      <AddBankView app={app} />
    </FormattingProvider>
  );
  const choose = async (name: RegExp = /Boursorama/) =>
    userEvent.setup().click(await screen.findByRole('radio', { name }));
  const note = () => document.querySelector('.ebs-af-note')!.textContent;
  const button = (name: string) => screen.getByRole('button', { name });

  it('labels it in the list, read with its name, and only it', async () => {
    renderIn(<AddBankView app={fakeApp({ connections: [connected()] })} />);

    expect(await screen.findByRole('radio', { name: /^Boursorama ?Already connected$/ })).toBeTruthy();
    expect(screen.getAllByText('Already connected')).toHaveLength(1);
  });

  it('labels no bank of the same name in another country', async () => {
    const loadBanks = vi.fn(async (code: string) => [{ name: 'Boursorama', country: code }]);
    renderIn(<AddBankView app={fakeApp({ loadBanks, connections: [connected()] })} />);
    await screen.findByText('Already connected');

    await userEvent.setup().click(country());
    await userEvent.setup().click(await screen.findByRole('option', { name: 'Germany' }));

    await waitFor(() => expect(loadBanks).toHaveBeenLastCalledWith('DE'));
    await waitFor(() => expect(banks()).toEqual(['BOBoursorama']));
    await choose();
    expect(openButton().textContent).toBe('Open Boursorama');
  });

  it('shows its accounts on the overview, without a return address and without a sign-in', async () => {
    const app = fakeApp({ connections: [connected()], redirectUrl: '' });
    renderIn(<AddBankView app={app} />);
    await choose();

    expect(note()).toBe('Boursorama is already connected: manage its accounts from the overview.');
    expect(screen.queryByRole('button', { name: /^Open / })?.textContent).toBe('Open settings');
    await userEvent.setup().click(button('View its accounts'));

    expect(app.setDialog).toHaveBeenCalledWith({ kind: 'bank', sessionId: 'sess-b' });
    expect(app.setView).toHaveBeenCalledWith('overview');
    expect(app.connect).not.toHaveBeenCalled();
    expect(app.renew).not.toHaveBeenCalled();
  });

  it.each([
    ['ended', ENDED],
    ['was revoked before its end date', REVOKED],
  ])('renews it once its consent %s', async (_, more) => {
    const app = fakeApp({ connections: [connected(more)] });
    renderIn(<AddBankView app={app} />);
    await choose();

    expect(note()).toBe(
      'Boursorama is already connected, but its consent has ended. Nothing is imported until it is renewed.',
    );
    await userEvent.setup().click(button('Renew'));

    expect(app.renew).toHaveBeenCalledWith('sess-b');
    expect(app.connect).not.toHaveBeenCalled();
  });

  it('cannot renew it without a return address', async () => {
    renderIn(<AddBankView app={fakeApp({ connections: [connected(ENDED)], redirectUrl: '' })} />);
    await choose();

    expect(button('Renew')).toHaveProperty('disabled', true);
  });

  it('follows the bank list while it is open: added, renewed, ended, removed', async () => {
    const { rerender } = render(in_(fakeApp()));
    await choose();
    expect(openButton().textContent).toBe('Open Boursorama');

    rerender(in_(fakeApp({ connections: [connected(ENDED)] })));
    expect(button('Renew')).toBeTruthy();

    const renewed = fakeApp({ connections: [connected({ sessionId: 'sess-new' })] });
    rerender(in_(renewed));
    await userEvent.setup().click(button('View its accounts'));
    expect(renewed.setDialog).toHaveBeenCalledWith({ kind: 'bank', sessionId: 'sess-new' });

    // The consent ends with the clock alone.
    rerender(in_(fakeApp({ connections: [connected()], now: Date.parse('2027-03-01T00:00:01Z') })));
    expect(button('Renew')).toBeTruthy();

    rerender(in_(fakeApp()));
    expect(openButton().textContent).toBe('Open Boursorama');
    expect(screen.queryByText('Already connected')).toBeNull();
  });

  it('shows its badge in its own color, and a bank not connected in the one it would get', async () => {
    const list = [connected({ color: BANK_COLORS[4] })];
    renderIn(<AddBankView app={fakeApp({ connections: list })} />);
    const ink = async (name: RegExp) =>
      (await screen.findByRole('radio', { name }))
        .closest('label')!
        .querySelector<SVGElement>('.ebs-mark')!
        .style.getPropertyValue('--bank-ink');

    expect(await ink(/Boursorama/)).toBe(BANK_COLORS[4]);
    expect(await ink(/Société Générale/)).toBe(BANK_COLORS[1]);
  });

  it('tints its label in the color of its badge', async () => {
    renderIn(<AddBankView app={fakeApp({ connections: [connected({ color: BANK_COLORS[4] })] })} />);
    const label = await screen.findByText('Already connected');

    expect(label.style.getPropertyValue('--bank-fill')).toBe(bankTint(BANK_COLORS[4]).fill);
    expect(label.style.getPropertyValue('--bank-text')).toBe(bankTint(BANK_COLORS[4]).text);
  });

  it('marks only what opens the browser with the external link icon', async () => {
    renderIn(<AddBankView app={fakeApp({ connections: [connected()] })} />);
    await choose(/Société Générale/);
    expect(openButton().querySelector('svg')).toBeTruthy();

    await choose();
    expect(button('View its accounts').querySelector('svg')).toBeNull();
  });
});

describe('Add a bank: the page', () => {
  it('titles each step under the title of the page, above its card, with a way back at the start of the line', async () => {
    renderIn(<AddBankView app={fakeApp()} />);

    expect(screen.getAllByRole('heading').map((h) => `${h.tagName} ${h.textContent}`)).toEqual([
      'H1 Add a bank',
      'H2 Choose the bank',
    ]);
    const step = screen.getByRole('heading', { level: 2 });
    expect(step.closest('.ebs-card')).toBeNull();
    const back = screen.getByRole('button', { name: 'Back' });
    expect(back.className).toContain('ebs-btn-ghost');
    expect(back.compareDocumentPosition(openButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(banks()).toHaveLength(3));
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
    const said = screen.getAllByRole('status').map((status) => status.textContent);
    expect(said).toContainEqual(expect.stringMatching(/^The sign-in did not finish within 10 minutes/));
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
  const historyOf = (account: string) =>
    screen.queryByRole('combobox', { name: `What to import for ${account} · EUR` });
  const pickHistory = async (user: User, account: string, option: 'Full history' | 'Starting from') => {
    await user.click(historyOf(account)!);
    await user.click(await screen.findByRole('option', { name: option }));
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
  };
  const dateGroup = () => screen.queryByRole('group', { name: 'Import transactions booked from' });
  const CHANGED =
    'This account changed while this page was open. What is saved replaced your change: check it, then make your change again if you still want to.';
  const HISTORY_HINT = '“Full history” is all your bank agrees to give, sometimes the last 90 days only.';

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

  it('says under its menu that an account linked before is archived, or that its account was deleted', async () => {
    const user = userEvent.setup();
    const accounts = [
      { ...FOUND.accounts[0], accountId: 'wf-old', absent: 'archived' as const },
      { ...FOUND.accounts[1], absent: 'deleted' as const },
    ];
    renderIn(<AddBankView app={found({ connections: [{ ...FOUND, accounts }] })} />);

    expect(menuOf('JANE DOE').textContent).toBe('Closed');
    expect(screen.getByText(/^This account is archived in Wealthfolio/)).toBeTruthy();
    expect(screen.getByText(/^The Wealthfolio account linked to it was deleted/)).toBeTruthy();
    const notes = [...document.querySelectorAll('.ebs-found-more .ebs-warn')];
    expect(notes.map((note) => note.querySelectorAll('.ebs-sentence').length)).toEqual([2, 2]);
    await pick(user, 'JANE DOE', 'Checking');
    expect(screen.queryByText(/^This account is archived in Wealthfolio/)).toBeNull();
    await pick(user, 'JANE DOE CARD', "Don't import");
    expect(screen.queryByText(/^The Wealthfolio account linked to it was deleted/)).toBeNull();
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

    const menus = ['0189', '0422'].map((end) =>
      screen.getByRole('combobox', { name: `Wealthfolio account for JANE DOE · EUR · FR76 •••• •••• ${end}` }),
    );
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

  it('shows what the bank says of each account, and names every menu apart', () => {
    const holder = { name: 'JANE DOE', currency: 'EUR' };
    const described: Connection = {
      ...FOUND,
      accounts: [
        { ...holder, uid: 'u1', details: 'Livret A', kind: 'SVGS' },
        { ...holder, uid: 'u2', name: 'JOHN DOE', details: 'Livret A', kind: 'SVGS' },
        { ...holder, uid: 'u3', details: 'Visa', kind: 'CARD', otherId: '4821' },
        { ...holder, uid: 'u4' },
        { ...holder, uid: 'u5', kind: 'NEW' },
      ],
    };
    renderIn(<AddBankView app={found({ connections: [described] })} />);

    expect(
      screen.getAllByRole('listitem').map((row) => row.querySelector('.ebs-found-who > div')!.textContent),
    ).toEqual([
      'JANE DOE · EURSavings · Livret A',
      'JOHN DOE · EURSavings',
      'Visa · EURCard · JANE DOE•••• 4821',
      'JANE DOE 1 · EUR',
      'JANE DOE 2 · EUR',
    ]);
    const names = screen.getAllByRole('combobox').map((menu) => menu.getAttribute('aria-label'));
    expect(names[1]).toBe('Wealthfolio account for JOHN DOE · EUR');
    expect(new Set(names).size).toBe(5);
    expect(screen.getByText(/^Demo Bank does not say enough to tell some of its accounts apart/)).toBeTruthy();
  });

  it('says once, under the list, that the bank sends no currency', () => {
    const accounts = ['JANE DOE', 'JOHN DOE'].map((name, n) => ({ uid: `u${n}`, name, currency: '' }));
    renderIn(<AddBankView app={found({ connections: [{ ...FOUND, accounts }] })} />);
    expect(screen.getAllByText('The bank sends no currency: the addon assumes it is the euro.')).toHaveLength(1);
    expect(screen.getByText('JANE DOE · EUR')).toBeTruthy();
  });

  it('asks again for an account chosen that Wealthfolio no longer offers', async () => {
    const user = userEvent.setup();
    const app = found();
    const { rerender } = renderIn(<AddBankView app={app} />);
    await pick(user, 'JANE DOE', 'Checking');
    expect(linkButton()).toHaveProperty('disabled', false);
    rerender(
      <FormattingProvider locale="en-US" uiLocale="en">
        <AddBankView app={{ ...app, accounts: [{ ...app.accounts[0], isArchived: true }] }} />
      </FormattingProvider>,
    );
    expect(menuOf('JANE DOE').textContent).not.toContain('Checking');
    expect(linkButton()).toHaveProperty('disabled', true);
  });

  it('shows the account saved again when the one chosen instead is archived, and links that one', async () => {
    const user = userEvent.setup();
    const linkAccounts = vi.fn(async () => ({ outcome: 'saved', written: {} }));
    const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
    const [first, ...others] = FOUND.accounts;
    const app = found({
      suggestImportStart: vi.fn(async () => ({ suggested: '2026-12-02', last: '2026-12-01', count: 3 })),
      linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'],
      connections: [{ ...FOUND, accounts: [{ ...first, accountId: 'wf-1' }, ...others] }],
      accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings')] as BankSync['accounts'],
    });
    const { rerender } = renderIn(<AddBankView app={app} />);
    await pick(user, 'JANE DOE', 'Savings');
    rerender(
      <FormattingProvider locale="en-US" uiLocale="en">
        <AddBankView app={{ ...app, accounts: [app.accounts[0]] }} />
      </FormattingProvider>,
    );
    expect(menuOf('JANE DOE').textContent).toContain('Checking');
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));
    await user.click(linkButton());
    expect(linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: first.uid, patch: { accountId: 'wf-1', importFrom: undefined } }),
    ]);
  });

  it('leaves the start typed with the account archived, and proposes that of the next one', async () => {
    const user = userEvent.setup();
    const linkAccounts = vi.fn(async () => ({ outcome: 'saved', written: {} }));
    const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
    const app = found({
      suggestImportStart: vi.fn(async () => ({ suggested: '2026-12-02', last: '2026-12-01', count: 3 })),
      linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'],
      accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings')] as BankSync['accounts'],
    });
    const { rerender } = renderIn(<AddBankView app={app} />, 'en-US');
    await pick(user, 'JANE DOE', 'Savings');
    const date = await screen.findByRole('group', { name: 'Import transactions booked from' });
    await user.click(within(date).getAllByRole('spinbutton')[0]);
    await user.keyboard('06012026');
    rerender(
      <FormattingProvider locale="en-US" uiLocale="en">
        <AddBankView app={{ ...app, accounts: [app.accounts[0]] }} />
      </FormattingProvider>,
    );
    await pick(user, 'JANE DOE', 'Checking');
    await waitFor(() => expect(linkButton()).toHaveProperty('disabled', false));
    await user.click(linkButton());
    expect(linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ patch: { accountId: 'wf-1', importFrom: '2026-12-02' } }),
    ]);
  });

  it('keeps the account saved once the one archived is restored, with no start read for that one', async () => {
    const user = userEvent.setup();
    let answer = (_start: unknown) => {};
    const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
    const linkAccounts = vi.fn(async () => ({ outcome: 'saved', written: {} }));
    const [first, ...others] = FOUND.accounts;
    const app = found({
      linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'],
      suggestImportStart: vi.fn(
        () => new Promise((resolve) => (answer = resolve)),
      ) as unknown as BankSync['suggestImportStart'],
      connections: [{ ...FOUND, accounts: [{ ...first, accountId: 'wf-1' }, ...others] }],
      accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings')] as BankSync['accounts'],
    });
    const { rerender } = renderIn(<AddBankView app={app} />);
    const show = (accounts: BankSync['accounts']) =>
      rerender(
        <FormattingProvider locale="en-US" uiLocale="en">
          <AddBankView app={{ ...app, accounts }} />
        </FormattingProvider>,
      );
    await pick(user, 'JANE DOE', 'Savings');
    show([app.accounts[0]]);
    await act(async () => answer({ suggested: '2026-12-02', last: '2026-12-01', count: 3 }));
    show(app.accounts);
    expect(menuOf('JANE DOE').textContent).toContain('Checking');
    await user.click(linkButton());
    expect(linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ patch: { accountId: 'wf-1', importFrom: undefined } }),
    ]);
  });

  it('follows what is saved after the account chosen is archived, such as a link made in another tab', async () => {
    const user = userEvent.setup();
    const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
    const [first, ...others] = FOUND.accounts;
    const linkedTo = (accountId: string) => [{ ...FOUND, accounts: [{ ...first, accountId }, ...others] }];
    const app = found({
      connections: linkedTo('wf-1'),
      accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings'), wf('wf-3', 'Joint')] as BankSync['accounts'],
    });
    const { rerender } = renderIn(<AddBankView app={app} />);
    const show = (more: Partial<BankSync>) =>
      rerender(
        <FormattingProvider locale="en-US" uiLocale="en">
          <AddBankView app={{ ...app, accounts: [app.accounts[0], app.accounts[2]], ...more }} />
        </FormattingProvider>,
      );
    await pick(user, 'JANE DOE', 'Savings');
    show({});
    expect(menuOf('JANE DOE').textContent).toContain('Checking');
    show({ connections: linkedTo('wf-3') });
    expect(menuOf('JANE DOE').textContent).toContain('Joint');
  });

  it('keeps the link and the start saved in another tab when the start of the archived account is read late', async () => {
    const user = userEvent.setup();
    const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
    const linkAccounts = vi.fn(async () => ({ outcome: 'saved', written: {} }));
    const answers: Array<(start: unknown) => void> = [];
    const [first, ...others] = FOUND.accounts;
    const linkedTo = (accountId: string, importFrom: string) => [
      { ...FOUND, accounts: [{ ...first, accountId, importFrom }, ...others] },
    ];
    const app = found({
      linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'],
      suggestImportStart: vi.fn(
        () => new Promise((resolve) => answers.push(resolve)),
      ) as unknown as BankSync['suggestImportStart'],
      connections: linkedTo('wf-1', '2026-05-01'),
      accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings'), wf('wf-3', 'Joint')] as BankSync['accounts'],
    });
    const { rerender } = renderIn(<AddBankView app={app} />);
    const show = (more: Partial<BankSync>) =>
      rerender(
        <FormattingProvider locale="en-US" uiLocale="en">
          <AddBankView app={{ ...app, accounts: [app.accounts[0], app.accounts[2]], ...more }} />
        </FormattingProvider>,
      );
    await pick(user, 'JANE DOE', 'Savings');
    show({});
    show({ connections: linkedTo('wf-3', '2026-06-01') });
    expect(answers).toHaveLength(1);
    await act(async () =>
      answers.forEach((answer) => answer({ suggested: '2026-12-02', last: '2026-12-01', count: 3 })),
    );
    expect(menuOf('JANE DOE').textContent).toContain('Joint');
    await user.click(linkButton());
    expect(linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ patch: { accountId: 'wf-3', importFrom: '2026-06-01' } }),
    ]);
  });

  it('names in its menu an account linked already that Wealthfolio archived', () => {
    const [first, ...others] = FOUND.accounts;
    renderIn(
      <AddBankView
        app={found({ connections: [{ ...FOUND, accounts: [{ ...first, accountId: 'wf-old' }, ...others] }] })}
      />,
    );
    expect(menuOf('JANE DOE').textContent).toContain('Closed');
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
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'new', importFrom: undefined, name: 'Daily' } }),
      expect.objectContaining({ uid: 'uid-2', patch: { ignored: true } }),
    ]);
  });

  it('proposes the start of the Wealthfolio account chosen, which the link carries', async () => {
    const user = userEvent.setup();
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    const app = found({ suggestImportStart });
    renderIn(<AddBankView app={app} />);

    await pick(user, 'JANE DOE', 'Checking');

    expect(
      await screen.findByText(/^Up to .+, Checking already holds 214 transactions imported another way/),
    ).toBeTruthy();
    expect((document.querySelector('input[name="importFrom-uid-1"]') as HTMLInputElement).value).toBe('2026-12-01');
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: '2026-12-01' } }),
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

  it('imports the full history of an account linked, new or not, unless told otherwise, and says what it is', async () => {
    const user = userEvent.setup();
    const app = found();
    renderIn(<AddBankView app={app} />);
    expect(historyOf('JANE DOE')).toBeNull();
    expect(screen.queryByText(HISTORY_HINT)).toBeNull();

    await pick(user, 'JANE DOE CARD', "Don't import");
    expect(historyOf('JANE DOE CARD')).toBeNull();
    for (const target of ['Create a Wealthfolio account', 'Checking']) {
      await pick(user, 'JANE DOE', target);
      expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
      expect(screen.getByText(HISTORY_HINT)).toBeTruthy();
      expect(dateGroup()).toBeNull();
    }
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: undefined } }),
      expect.objectContaining({ uid: 'uid-2', patch: { ignored: true } }),
    ]);
  });

  it.each([
    ['Checking', { accountId: 'wf-1' }],
    ['Create a Wealthfolio account', { accountId: 'new', name: 'Demo Bank JANE DOE' }],
  ])('starts from the date asked for with %s, and keeps Link off until it is whole', async (target, patch) => {
    const user = userEvent.setup();
    const app = found();
    renderIn(<AddBankView app={app} />, 'en-US');
    await pick(user, 'JANE DOE', target);
    await waitFor(() => expect(linkButton()).toHaveProperty('disabled', false));
    await pickHistory(user, 'JANE DOE', 'Starting from');
    expect(linkButton()).toHaveProperty('disabled', true);
    expect(screen.queryByText(HISTORY_HINT)).toBeNull();
    await user.click(within(dateGroup()!).getAllByRole('spinbutton')[0]);
    await user.keyboard('0601');
    expect(linkButton()).toHaveProperty('disabled', true);
    await user.keyboard('2026');
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { ...patch, importFrom: '2026-06-01' } }),
    ]);
  });

  it('goes back to the full history by the same menu, a start proposed included', async () => {
    const user = userEvent.setup();
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    const app = found({ suggestImportStart });
    renderIn(<AddBankView app={app} />);
    await pick(user, 'JANE DOE', 'Checking');
    expect(await screen.findByText(/^Up to .+, Checking already holds 214 transactions/)).toBeTruthy();
    expect(historyOf('JANE DOE')!.textContent).toContain('Starting from');

    await pickHistory(user, 'JANE DOE', 'Full history');
    expect(dateGroup()).toBeNull();
    expect(screen.queryByText(/^Up to .+, Checking already holds 214 transactions/)).toBeNull();
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: undefined } }),
    ]);
  });

  it('still proposes the start of another account chosen after the full history', async () => {
    const user = userEvent.setup();
    const suggestImportStart = vi.fn(async () => ({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    const app = found({ suggestImportStart });
    renderIn(<AddBankView app={app} />);
    await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
    await pickHistory(user, 'JANE DOE', 'Starting from');
    await pickHistory(user, 'JANE DOE', 'Full history');
    await pick(user, 'JANE DOE', 'Checking');
    expect(await screen.findByText(/^Up to .+, Checking already holds 214 transactions/)).toBeTruthy();
    await user.click(linkButton());
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: '2026-12-01' } }),
    ]);
  });

  it('keeps the full history chosen while the start to propose is read', async () => {
    const user = userEvent.setup();
    let answer = (_found: unknown) => {};
    const suggestImportStart = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    renderIn(<AddBankView app={found({ suggestImportStart } as Partial<BankSync>)} />);
    await pick(user, 'JANE DOE', 'Checking');
    await pickHistory(user, 'JANE DOE', 'Full history');
    expect(linkButton()).toHaveProperty('disabled', false);
    await act(async () => answer({ suggested: '2026-12-01', last: '2026-11-30', count: 214 }));
    expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
    expect(dateGroup()).toBeNull();
  });

  it('keeps the field, and Link off, while the date is erased', async () => {
    const user = userEvent.setup();
    const [first, ...others] = FOUND.accounts;
    const saved = { ...FOUND, accounts: [{ ...first, accountId: 'wf-1', importFrom: '2026-06-01' }, ...others] };
    renderIn(<AddBankView app={found({ connections: [saved] })} />, 'en-US');
    for (const part of within(dateGroup()!).getAllByRole('spinbutton')) {
      await user.click(part);
      await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
    }
    expect(dateGroup()).toBeTruthy();
    expect(linkButton()).toHaveProperty('disabled', true);
  });

  describe('the start of each Wealthfolio account', () => {
    type Read = { suggested: string; last: string; count: number } | 'unread' | undefined;
    const SAVINGS = { suggested: '2026-12-01', last: '2026-11-30', count: 214 };
    const JOINT = { suggested: '2026-10-15', last: '2026-10-14', count: 1 };
    const [first, ...others] = FOUND.accounts;
    /** JANE DOE feeds Checking from June 1, unless told otherwise. */
    const setUp = (suggestImportStart: (id: string) => Promise<Read>, account: object = { accountId: 'wf-1' }) => {
      const app = found({
        connections: [{ ...FOUND, accounts: [{ ...first, importFrom: '2026-06-01', ...account }, ...others] }],
        accounts: ['Checking', 'Savings', 'Joint'].map((name, n) => ({
          id: `wf-${n + 1}`,
          name,
          isActive: true,
          isArchived: false,
        })) as BankSync['accounts'],
        suggestImportStart: vi.fn(suggestImportStart),
      });
      renderIn(<AddBankView app={app} />, 'en-US');
      return { user: userEvent.setup(), app };
    };
    const read = async (id: string): Promise<Read> => (id === 'wf-2' ? SAVINGS : JOINT);
    const date = () => document.querySelector<HTMLInputElement>('input[name="importFrom-uid-1"]')?.value;
    const linkOn = () => waitFor(() => expect(linkButton()).toHaveProperty('disabled', false));

    it('leaves the saved one with its account, and proposes that of the next one', async () => {
      const { user, app } = setUp(read);
      await pick(user, 'JANE DOE', 'Savings');
      await linkOn();
      expect(date()).toBe('2026-12-01');
      expect(app.suggestImportStart).toHaveBeenCalledExactlyOnceWith('wf-2');
      await user.click(linkButton());
      expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
        expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-2', importFrom: '2026-12-01' } }),
      ]);
    });

    it('asks for the full history of a new account, then shows the saved one again on the account linked', async () => {
      const { user, app } = setUp(read);
      await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
      expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
      await pick(user, 'JANE DOE', 'Checking');
      expect(date()).toBe('2026-06-01');
      expect(app.suggestImportStart).not.toHaveBeenCalled();
    });

    it('shows again on each account the one typed for it, or the full history asked for', async () => {
      const { user, app } = setUp(read);
      await pickHistory(user, 'JANE DOE', 'Full history');
      await pick(user, 'JANE DOE', 'Savings');
      await linkOn();
      await user.click(within(dateGroup()!).getAllByRole('spinbutton')[0]);
      await user.keyboard('08012026');
      await pick(user, 'JANE DOE', 'Joint');
      await waitFor(() => expect(date()).toBe('2026-10-15'));

      await pick(user, 'JANE DOE', 'Checking');
      expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
      await pick(user, 'JANE DOE', 'Savings');
      expect(date()).toBe('2026-08-01');
      expect(app.suggestImportStart).toHaveBeenCalledTimes(2);
    });

    it('keeps Link off again on an account whose date was erased, never taken for the full history', async () => {
      const { user } = setUp(read);
      for (const part of within(dateGroup()!).getAllByRole('spinbutton')) {
        await user.click(part);
        await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
      }
      expect(linkButton()).toHaveProperty('disabled', true);
      await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
      expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
      expect(linkButton()).toHaveProperty('disabled', false);
      await pick(user, 'JANE DOE', 'Checking');
      expect(historyOf('JANE DOE')!.textContent).toContain('Starting from');
      expect(linkButton()).toHaveProperty('disabled', true);
    });

    it('keeps the one shown last when the account chosen cannot be read, as none would import everything', async () => {
      const { user } = setUp(async (id) => (id === 'wf-3' ? 'unread' : SAVINGS));
      await pick(user, 'JANE DOE', 'Savings');
      await linkOn();
      await pick(user, 'JANE DOE', 'Joint');
      await linkOn();
      expect(date()).toBe('2026-06-01');
    });

    const wrap = (app: BankSync) => (
      <FormattingProvider locale="en-US" uiLocale="en">
        <AddBankView app={app} />
      </FormattingProvider>
    );
    const at = (state: object) => [
      { ...FOUND, accounts: [{ ...first, importFrom: '2026-06-01', ...state }, ...others] },
    ];
    /** An account left out from June 1, for which a first try creates and links wf-9, then stops at a later account. */
    const firstTry = () => {
      const app = found({
        connections: at({ ignored: true }),
        linkAccounts: vi.fn(async () => {
          rerender(wrap({ ...app, connections: at({ accountId: 'wf-9' }) }));
          return {
            outcome: 'failed',
            uid: 'uid-2',
            written: { 'uid-1': { target: 'wf-9', syncEnabled: true, importFrom: '2026-06-01' } },
          };
        }) as unknown as BankSync['linkAccounts'],
      });
      const { rerender } = renderIn(<AddBankView app={app} />);
      return app;
    };

    it('keeps one saved without a link on a new account that a first try linked, for the next try', async () => {
      const app = firstTry();
      const user = userEvent.setup();
      await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
      await user.click(linkButton());
      expect(menuOf('JANE DOE').textContent).toContain('Create a Wealthfolio account');
      expect(date()).toBe('2026-06-01');
      expect(screen.queryByRole('status')).toBeNull();
      await user.click(linkButton());
      expect(app.linkAccounts).toHaveBeenLastCalledWith('session-1', [
        {
          uid: 'uid-1',
          patch: { accountId: 'new', importFrom: '2026-06-01', name: 'Demo Bank JANE DOE' },
          shown: { target: 'wf-9', importFrom: '2026-06-01' },
        },
      ]);
    });

    it.each([
      ['gives way to the one saved with the same link elsewhere', { ignored: true }, ['Savings'], '2026-09-01'],
      [
        'leaves with the account chosen again, as before, once another is linked elsewhere',
        { accountId: 'wf-1' },
        ['Savings', 'Checking'],
        '2026-09-01',
      ],
    ])('%s', async (_, before, choices, expected) => {
      const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
      const app = found({
        connections: at(before),
        accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings')] as BankSync['accounts'],
        suggestImportStart: vi.fn(read),
      });
      const { rerender } = renderIn(<AddBankView app={app} />);
      const user = userEvent.setup();
      for (const name of choices) await pick(user, 'JANE DOE', name);
      expect(date()).toBe('2026-06-01');
      rerender(wrap({ ...app, connections: at({ accountId: 'wf-2', importFrom: '2026-09-01' }) }));
      expect(date()).toBe(expected);
    });

    it('takes a date erased for no start when the next account cannot be read: the one saved stays', async () => {
      const { user } = setUp(async () => 'unread');
      for (const part of within(dateGroup()!).getAllByRole('spinbutton')) {
        await user.click(part);
        await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}');
      }
      await pick(user, 'JANE DOE', 'Joint');
      await linkOn();
      expect(date()).toBe('2026-06-01');
    });

    it('keeps the one on screen, not that of an account archived, when the next one cannot be read', async () => {
      const wf = (id: string, name: string) => ({ id, name, isActive: true, isArchived: false });
      const app = found({
        connections: at({ accountId: 'wf-1' }),
        accounts: [wf('wf-1', 'Checking'), wf('wf-2', 'Savings'), wf('wf-3', 'Joint')] as BankSync['accounts'],
        suggestImportStart: vi.fn(async (id: string) => (id === 'wf-3' ? ('unread' as const) : SAVINGS)),
      });
      const { rerender } = renderIn(<AddBankView app={app} />);
      const user = userEvent.setup();
      await pick(user, 'JANE DOE', 'Savings');
      await linkOn();
      await pickHistory(user, 'JANE DOE', 'Full history');
      rerender(wrap({ ...app, accounts: app.accounts.filter((x) => x.id !== 'wf-2') }));
      expect(date()).toBe('2026-06-01');
      await pick(user, 'JANE DOE', 'Joint');
      await linkOn();
      expect(date()).toBe('2026-06-01');
    });

    it('gives up the one proposed when the account is left out of imports elsewhere, and says so', async () => {
      const app = found({
        connections: at({ accountId: 'wf-1' }),
        accounts: ['Checking', 'Savings'].map((name, n) => ({
          id: `wf-${n + 1}`,
          name,
          isActive: true,
          isArchived: false,
        })) as BankSync['accounts'],
        suggestImportStart: vi.fn(read),
      });
      const { rerender } = renderIn(<AddBankView app={app} />);
      await pick(userEvent.setup(), 'JANE DOE', 'Savings');
      await waitFor(() => expect(date()).toBe('2026-12-01'));
      rerender(wrap({ ...app, connections: at({ ignored: true }) }));
      expect(menuOf('JANE DOE').textContent).toContain("Don't import");
      expect(date()).toBeUndefined();
      expect(screen.getByRole('status').textContent).toBe(CHANGED);
    });

    it('keeps one saved without a link on a new account chosen again after a first try linked it', async () => {
      firstTry();
      const user = userEvent.setup();
      await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
      await user.click(linkButton());
      await pick(user, 'JANE DOE', "Don't import");
      await pick(user, 'JANE DOE', 'Create a Wealthfolio account');
      expect(date()).toBe('2026-06-01');
    });

    describe('an account changed elsewhere', () => {
      const wfAccounts = ['Checking', 'Savings', 'Joint'].map((name, n) => ({
        id: `wf-${n + 1}`,
        name,
        isActive: true,
        isArchived: false,
      })) as BankSync['accounts'];
      /** JANE DOE feeds Checking from June 1; `now` gives it as another tab saved it. */
      const live = (more: Partial<BankSync> = {}) => {
        const app = found({
          connections: at({ accountId: 'wf-1' }),
          accounts: wfAccounts,
          suggestImportStart: vi.fn(read),
          ...more,
        });
        const { rerender } = renderIn(<AddBankView app={app} />, 'en-US');
        const now = (state: object, rest: Partial<BankSync> = {}) =>
          rerender(wrap({ ...app, connections: at(state), ...rest }));
        return { user: userEvent.setup(), app, now };
      };
      const shows = (target: string, start: string | undefined) =>
        expect([menuOf('JANE DOE').textContent, date()]).toEqual([target, start]);
      const note = () => screen.queryByRole('status')?.textContent;

      it('never brings back a start of the choice that went, however often it changes', async () => {
        const { user, now } = live();
        await pick(user, 'JANE DOE', 'Savings');
        await waitFor(() => shows('Savings', '2026-12-01'));
        now({ accountId: 'wf-2', importFrom: '2026-09-01' });
        shows('Savings', '2026-09-01');
        now({ accountId: 'wf-3', importFrom: '2026-10-01' });
        shows('Joint', '2026-10-01');
        expect(note()).toBe(CHANGED);
      });

      it.each<[string, Read]>([
        ['fails', 'unread'],
        ['proposes one', SAVINGS],
      ])('fills nothing from a start still being read as it changes, when that read %s', async (_, answered) => {
        let answer = (_start: Read) => {};
        const suggestImportStart = vi.fn(() => new Promise<Read>((resolve) => (answer = resolve)));
        const { user, app, now } = live({ suggestImportStart });
        await pick(user, 'JANE DOE', 'Savings');
        now({ accountId: 'wf-1', importFrom: '2026-09-01' });
        await act(async () => answer(answered));
        shows('Checking', '2026-09-01');
        expect(linkButton()).toHaveProperty('disabled', false);
        await user.click(linkButton());
        expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
          {
            uid: 'uid-1',
            patch: { accountId: 'wf-1', importFrom: '2026-09-01' },
            shown: { target: 'wf-1', importFrom: '2026-09-01' },
          },
        ]);
      });

      it('follows it without a word when nothing was chosen here, or the same was', async () => {
        const { user, now } = live();
        now({ accountId: 'wf-3', importFrom: '2026-10-01' });
        shows('Joint', '2026-10-01');
        expect(note()).toBeUndefined();
        await pick(user, 'JANE DOE', 'Savings');
        await waitFor(() => shows('Savings', '2026-12-01'));
        now({ accountId: 'wf-2', importFrom: '2026-12-01' });
        shows('Savings', '2026-12-01');
        expect(note()).toBeUndefined();
      });

      it('keeps the choice through a sync or a pause, which its line does not show', async () => {
        const { user, app, now } = live();
        await pick(user, 'JANE DOE', 'Savings');
        await waitFor(() => shows('Savings', '2026-12-01'));
        now({ accountId: 'wf-1', lastSyncedAt: 5, syncEnabled: false });
        shows('Savings', '2026-12-01');
        expect(note()).toBeUndefined();
        await user.click(linkButton());
        expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
          {
            uid: 'uid-1',
            patch: { accountId: 'wf-2', importFrom: '2026-12-01' },
            shown: { target: 'wf-1', importFrom: '2026-06-01' },
          },
        ]);
      });

      it('says that a start asked for without its date yet went', async () => {
        const { user, now } = live({ connections: at({ accountId: 'wf-1', importFrom: undefined }) });
        await pickHistory(user, 'JANE DOE', 'Starting from');
        now({ accountId: 'wf-3', importFrom: undefined });
        expect(historyOf('JANE DOE')!.textContent).toContain('Full history');
        expect(note()).toBe(CHANGED);
      });

      it('leaves the choices of the other accounts, and tells the change on its own line', async () => {
        const { user, now } = live();
        await pick(user, 'JANE DOE', 'Savings');
        await pick(user, 'JANE DOE CARD', 'Joint');
        await waitFor(() => shows('Savings', '2026-12-01'));
        now({ accountId: 'wf-1', importFrom: '2026-09-01' });
        shows('Checking', '2026-09-01');
        expect(menuOf('JANE DOE CARD').textContent).toContain('Joint');
        const [first, second] = screen.getAllByRole('listitem');
        expect(first.textContent).toContain(CHANGED);
        expect(second.textContent).not.toContain(CHANGED);
      });

      it('shows it once the save it stopped ends, says so, and brings the user to its menu', async () => {
        let end = (_outcome: unknown) => {};
        const linkAccounts = vi.fn(() => new Promise((resolve) => (end = resolve)));
        const { user, now } = live({ linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'] });
        await pick(user, 'JANE DOE', 'Savings');
        await linkOn();
        await user.click(linkButton());
        now({ accountId: 'wf-3', importFrom: '2026-10-01' });
        shows('Savings', '2026-12-01');
        expect(note()).toBeUndefined();

        await act(async () => end({ outcome: 'changed', uid: 'uid-1', written: {} }));
        shows('Joint', '2026-10-01');
        expect(note()).toBe(CHANGED);
        await waitFor(() => expect(document.activeElement).toBe(menuOf('JANE DOE')));
        const described = menuOf('JANE DOE').getAttribute('aria-describedby')!.split(' ');
        expect(described.map((d) => document.getElementById(d)?.textContent)).toContain(CHANGED);
        // Still true once another choice is made, as in the account dialog.
        await pick(user, 'JANE DOE', 'Checking');
        expect(note()).toBe(CHANGED);
      });

      it('says so even once the account is back to what its line showed, the other choices kept', async () => {
        const linkAccounts = vi.fn(async () => ({ outcome: 'changed', uid: 'uid-1', others: ['uid-2'], written: {} }));
        const { user } = live({ linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'] });
        await pick(user, 'JANE DOE', 'Savings');
        await pick(user, 'JANE DOE CARD', 'Joint');
        await linkOn();
        await user.click(linkButton());

        await waitFor(() => expect(note()).toBe(CHANGED));
        shows('Checking', '2026-06-01');
        expect(menuOf('JANE DOE CARD').textContent).toContain('Joint');
      });

      it('tells the save it stopped once the user left the page, naming the account', async () => {
        let end = (_outcome: unknown) => {};
        const linkAccounts = vi.fn(() => new Promise((resolve) => (end = resolve)));
        const { user, app } = live({ linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'] });
        await pick(user, 'JANE DOE', 'Savings');
        await linkOn();
        await user.click(linkButton());
        cleanup();
        await act(async () => end({ outcome: 'changed', uid: 'uid-1', written: {} }));
        expect(app.api.toast.warning).toHaveBeenCalledExactlyOnceWith(
          'JANE DOE · EUR changed elsewhere, so your change was not saved: check it, then make your change again if you still want to.',
        );
      });

      it('names with it the other accounts it left unsaved', async () => {
        let end = (_outcome: unknown) => {};
        const linkAccounts = vi.fn(() => new Promise((resolve) => (end = resolve)));
        const { user, app } = live({ linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'] });
        await pick(user, 'JANE DOE', 'Savings');
        await linkOn();
        await user.click(linkButton());
        cleanup();
        await act(async () => end({ outcome: 'changed', uid: 'uid-1', others: ['uid-2'], written: {} }));
        expect(app.api.toast.warning).toHaveBeenCalledExactlyOnceWith(
          'JANE DOE · EUR changed elsewhere, so your change was not saved: check it, then make your change again if you still want to. Not saved either: JANE DOE CARD · EUR.',
        );
      });

      it('tells a change that came after its own save from that save', async () => {
        const written = { 'uid-1': { target: 'wf-2', syncEnabled: true, importFrom: '2026-12-01' } };
        let end = (_outcome: unknown) => {};
        const linkAccounts = vi.fn(() => new Promise((resolve) => (end = resolve)));
        const { user, now } = live({ linkAccounts: linkAccounts as unknown as BankSync['linkAccounts'] });
        await pick(user, 'JANE DOE', 'Savings');
        await linkOn();
        await user.click(linkButton());
        now({ accountId: 'wf-2', importFrom: '2026-12-01' });
        await act(async () => end({ outcome: 'failed', uid: 'uid-2', written }));
        shows('Savings', '2026-12-01');
        expect(note()).toBeUndefined();
        now({ accountId: 'wf-3', importFrom: '2026-10-01' });
        shows('Joint', '2026-10-01');
      });

      it('gives up the choice when the Wealthfolio account linked is deleted meanwhile, as the account dialog does', async () => {
        const { user, now } = live();
        await pick(user, 'JANE DOE', 'Savings');
        await waitFor(() => shows('Savings', '2026-12-01'));
        now({ absent: 'deleted' });
        expect(menuOf('JANE DOE').textContent).toBe('Choose an account');
        expect(note()).toBe(CHANGED);
      });
    });

    it("keeps one saved without a link, as after Don't import, on the account chosen", async () => {
      const { user, app } = setUp(read, { ignored: true });
      await pick(user, 'JANE DOE', 'Savings');
      expect(date()).toBe('2026-06-01');
      expect(app.suggestImportStart).not.toHaveBeenCalled();
    });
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
    expect(screen.getByText(/^Demo Bank does not say enough to tell some of its accounts apart/)).toBeTruthy();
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

  it('tells a bank whose accounts cannot be read, without the steps in the Control Panel', () => {
    renderIn(<AddBankView app={fakeApp({ flow: { step: 'unreadable', bank: BANK, renewal: false } })} />);

    expect(screen.getByRole('heading', { name: 'Demo Bank sent no account that can be read' })).toBeTruthy();
    expect(screen.getByText('This happens when an account is blocked or closed at the bank.')).toBeTruthy();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open the Control Panel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reopen Demo Bank' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose another bank' })).toBeTruthy();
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
      { step: 'unreadable', bank: BANK, renewal: true },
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
