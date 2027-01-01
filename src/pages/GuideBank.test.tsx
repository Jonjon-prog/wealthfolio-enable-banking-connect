// @vitest-environment jsdom
import { FormattingProvider } from '@wealthfolio/ui';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, Flow } from '../hooks/useBankSync';
import { importLines, type FirstImport, type ImportProgress } from '../lib/first-import';
import { msg } from '../lib/message';
import type { GuideScreen } from '../lib/setup-guide';
import type { Connection, LinkedAccount } from '../lib/state';
import { installTestI18n } from '../test-utils/i18n';
import { GuideView as View } from './GuideView';

/** The guide as the page shows it, without the end screen that Finish opens. */
const GuideView = ({ app }: { app: BankSync }) => (
  <View app={app} covered={false} onFinish={() => app.finishImport()} />
);

beforeAll(() => installTestI18n());

afterEach(cleanup);

const RELAY = 'https://example.com/wf-callback';
const BANK = { name: 'Demo Bank', country: 'FR' };
const OTHER = { name: 'Example Savings', country: 'FR' };
const NOW = Date.parse('2026-12-23T10:00:00Z');
const FIRST: LinkedAccount = { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' };
const SECOND: LinkedAccount = { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' };
const bankWith = (accounts: LinkedAccount[], more: Partial<Connection> = {}): Connection => ({
  sessionId: 'session-1',
  aspsp: BANK,
  validUntil: '2027-03-01T00:00:00Z',
  accounts,
  ...more,
});
const TO_LINK = bankWith([FIRST, SECOND]);
const LINKED = bankWith([
  { ...FIRST, accountId: 'wf-1' },
  { ...SECOND, accountId: 'wf-2' },
]);
/** The import under way, over, and failed for one account or for all, each cause with its own way out. */
const IMPORTS: FirstImport[] = (
  [
    [{ state: 'running' }, { state: 'waiting' }],
    [
      { state: 'done', imported: 1, duplicates: 0 },
      { state: 'done', imported: 0, duplicates: 0 },
    ],
    ...(['bank', 'consent', 'credentials', 'hostNotApproved', 'unreachable', 'noCredentials'] as const).flatMap(
      (cause): ImportProgress[][] => [
        [
          { state: 'failed', failure: { cause } },
          { state: 'done', imported: 1, duplicates: 0 },
        ],
        [
          { state: 'failed', failure: { cause } },
          { state: 'failed', failure: { cause: 'bank' } },
        ],
      ],
    ),
  ] satisfies ImportProgress[][]
).map((progress, i) => ({
  stage: i ? 'over' : 'running',
  lines: importLines([LINKED]).map((line, n) => ({ ...line, progress: progress[n] })),
}));
const WAITING: Partial<BankSync> = {
  flow: { step: 'signIn' },
  authBank: BANK,
  authUrl: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc',
  authStatus: 'opened',
  authMode: 'flow',
};
const REFUSED: Partial<BankSync> = {
  ...WAITING,
  authStatus: 'refused',
  canReopen: true,
  authNote: { message: msg('auth.refused.accessDenied'), detail: 'User canceled', tone: 'alert' },
};

/** The guide on the bank's step unless told otherwise, its first two steps done. */
function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    view: 'add',
    guideOpen: true,
    guide: 3,
    flow: { step: 'choose' },
    linking: undefined,
    configured: true,
    savedAppId: 'app-1',
    application: { kid: 'app-1', active: true, redirectUrls: [RELAY], checkedOn: '2026-12-14', checkedAt: 1 },
    redirectUrl: RELAY,
    redirectUnread: false,
    connections: [],
    accounts: [
      { id: 'wf-1', name: 'Checking', isActive: true, isArchived: false },
      { id: 'wf-2', name: 'Card', isActive: true, isArchived: false },
    ],
    accountNames: new Map(),
    waiting: [],
    leftOpen: [],
    busy: null,
    progress: [],
    askHostRedirectUri: vi.fn(async () => undefined),
    now: NOW,
    setView: vi.fn(),
    setFlow: vi.fn(),
    setDialog: vi.fn(),
    openGuide: vi.fn(),
    continueGuide: vi.fn(),
    continueFromBank: vi.fn(),
    startImport: vi.fn(async () => {}),
    connect: vi.fn(async () => {}),
    renew: vi.fn(async () => {}),
    cancelSignIn: vi.fn(async () => {}),
    reopenAuth: vi.fn(async () => {}),
    linkAccounts: vi.fn(async () => ({ outcome: 'saved', written: {} })),
    leaveFoundAccounts: vi.fn(),
    loadCountries: vi.fn(async () => ['FR']),
    loadBanks: vi.fn(async () => [BANK, OTHER]),
    warningFor: () => null,
    wfAccountName: () => undefined,
    suggestImportStart: vi.fn(async () => undefined),
    api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}

const page = (app: BankSync) => (
  <FormattingProvider locale="fr-FR" uiLocale="en">
    <GuideView app={app} />
  </FormattingProvider>
);
const show = (overrides: Partial<BankSync> = {}) => {
  const app = fakeApp(overrides);
  render(page(app));
  return app;
};

/** The page over a hook that moves as the real one does. */
function Live({ start }: { start: Partial<BankSync> }) {
  const [state, setState] = useState<Partial<BankSync>>(start);
  return page(
    fakeApp({
      openGuide: ((guide: GuideScreen) =>
        setState((s) => ({ ...s, guide, view: guide === 3 ? 'add' : 'guide' }))) as BankSync['openGuide'],
      setFlow: ((flow: Flow) => setState((s) => ({ ...s, flow }))) as BankSync['setFlow'],
      ...state,
    }),
  );
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const step = (n: number) => button(new RegExp(`^Step ${n} of 4: `));
const stateOf = (n: number) => step(n).getAttribute('aria-label')!.replace(/^.*, /, '');
const filled = () => screen.queryAllByRole('button').filter((b) => b.className.includes('ebs-btn-primary'));
const pick = async (account: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: `Wealthfolio account for ${account} · EUR` }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
};

describe('GuideView: step 3, the bank to choose', () => {
  it('lists the banks under the header, opens the one chosen, and goes back to the key', async () => {
    const app = show();
    expect(title()).toBe('Connect your bank');
    expect(stateOf(3)).toBe('In progress');
    await userEvent.click(await screen.findByRole('radio', { name: /Example Savings/ }));
    await userEvent.click(button('Open Example Savings'));
    expect(app.connect).toHaveBeenCalledWith(OTHER);
    await userEvent.click(button('Back'));
    expect(app.openGuide).toHaveBeenCalledWith(2);
    expect(app.setView).not.toHaveBeenCalled();
  });

  it('starts from a bank whose accounts are left to link, and shows them in the guide', async () => {
    const app = show({ connections: [TO_LINK] });
    expect(await screen.findByRole<HTMLInputElement>('radio', { name: /Demo Bank/ })).toHaveProperty('checked', true);
    expect(screen.getByText('Demo Bank is already connected: 2 accounts left to link.')).toBeTruthy();
    await userEvent.click(button('View its accounts'));
    expect(app.setFlow).toHaveBeenCalledWith({ step: 'accounts', sessionId: 'session-1' });
    expect(app.setDialog).not.toHaveBeenCalled();
    expect(app.setView).not.toHaveBeenCalled();
  });

  it('says so when no account of the bank is imported', async () => {
    show({ connections: [bankWith([{ ...FIRST, ignored: true }])] });
    expect(
      await screen.findByText('Demo Bank is already connected, but none of its accounts is imported.'),
    ).toBeTruthy();
  });

  it('lists the banks of the country of that bank, even with another one added after it elsewhere', async () => {
    const abroad = bankWith([{ ...FIRST, uid: 'uid-9', ignored: true }], {
      sessionId: 's9',
      aspsp: { name: 'Beispielbank', country: 'DE' },
    });
    const app = show({ connections: [TO_LINK, abroad], loadCountries: vi.fn(async () => ['FR', 'DE']) });
    await waitFor(() => expect(app.loadBanks).toHaveBeenCalled());
    expect(app.loadBanks).toHaveBeenCalledWith('FR');
    expect(app.loadBanks).not.toHaveBeenCalledWith('DE');
  });

  it('chooses no bank for the user once they chose another one', async () => {
    const app = show({ connections: [TO_LINK] });
    await userEvent.click(await screen.findByRole('radio', { name: /Example Savings/ }));
    await userEvent.click(button('Open Example Savings'));
    expect(app.connect).toHaveBeenCalledWith(OTHER);
  });

  it('leads to the step to fix, never to Settings, without credentials or a return address', async () => {
    const app = show({ configured: false, savedAppId: undefined, application: undefined });
    await userEvent.click(button('Connect the addon'));
    expect(app.openGuide).toHaveBeenLastCalledWith(2);
    cleanup();
    const other = show({ redirectUrl: '' });
    await userEvent.click(button('Create the application'));
    expect(other.openGuide).toHaveBeenLastCalledWith(1);
    expect(app.setView).not.toHaveBeenCalled();
    expect(other.setView).not.toHaveBeenCalled();
  });
});

describe('GuideView: step 3, the wait and its stops', () => {
  it('shows the wait on the header too, which Cancel ends', async () => {
    const app = show(WAITING);
    expect(title()).toBe('Waiting for Demo Bank');
    expect(stateOf(3)).toBe('Waiting');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(button('Cancel'));
    expect(app.cancelSignIn).toHaveBeenCalled();
    expect(app.setView).not.toHaveBeenCalled();
  });

  it('no longer waits on the header once the host stopped waiting', () => {
    show({ ...WAITING, authStatus: 'manual' });
    expect(stateOf(3)).toBe('In progress');
  });

  it('ends the sign-in under way on Skip for now', async () => {
    const app = show(WAITING);
    await userEvent.click(button('Skip for now'));
    expect(app.cancelSignIn).toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledWith('overview');
  });

  it('keeps the session that is opening on Skip for now', async () => {
    const app = show({ flow: { step: 'connecting' } });
    expect(stateOf(3)).toBe('Waiting');
    await userEvent.click(button('Skip for now'));
    expect(app.cancelSignIn).not.toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledWith('overview');
  });

  it('fails the step on a refusal, with a new try and another bank', async () => {
    const app = show(REFUSED);
    expect(title()).toBe('Demo Bank did not give authorization');
    expect(stateOf(3)).toBe('Failed');
    await userEvent.click(button('Try again'));
    expect(app.reopenAuth).toHaveBeenCalled();
    await userEvent.click(button('Choose another bank'));
    expect(app.cancelSignIn).toHaveBeenCalled();
  });

  it('fails the step on an answer lost, but not on a bank that sent no account', () => {
    show({ flow: { step: 'spent', bank: BANK, renewal: false } });
    expect(stateOf(3)).toBe('Failed');
    cleanup();
    show({ flow: { step: 'notSaved', bank: BANK, renewal: false } });
    expect(stateOf(3)).toBe('Failed');
    cleanup();
    show({ flow: { step: 'noAccounts', bank: BANK, renewal: false } });
    expect(stateOf(3)).toBe('In progress');
  });

  it('has a way back from a renewal that stopped, as it has no arrow of its own there', async () => {
    const app = show({ view: 'renew', connections: [TO_LINK], ...REFUSED });
    expect(screen.queryByRole('button', { name: 'Choose another bank' })).toBeNull();
    await userEvent.click(button('Back'));
    expect(app.cancelSignIn).toHaveBeenCalled();
  });
});

describe('GuideView: step 3, the accounts found', () => {
  const found: Partial<BankSync> = { flow: { step: 'accounts', sessionId: 'session-1' }, connections: [TO_LINK] };

  it('counts the accounts chosen on the wire, then links them and goes on, without a word of a sync', async () => {
    const app = show(found);
    expect(title()).toBe('2 accounts found at Demo Bank');
    expect(screen.queryByRole('button', { name: /to confirm$/ })).toBeNull();
    await pick('JANE DOE', 'Checking');
    const chip = button('1 account to link, to confirm');
    expect(chip.disabled).toBe(true);
    await pick('JANE DOE CARD', 'Card');
    expect(button('2 accounts to link, to confirm')).toBeTruthy();
    await pick('JANE DOE CARD', "Don't import");
    await userEvent.click(button('Link 1 account and continue'));
    expect(app.linkAccounts).toHaveBeenCalledWith('session-1', [
      expect.objectContaining({ uid: 'uid-1', patch: { accountId: 'wf-1', importFrom: undefined } }),
      expect.objectContaining({ uid: 'uid-2', patch: { ignored: true } }),
    ]);
  });

  describe('another Wealthfolio account for a bank account linked before', () => {
    const from = (importFrom: string): Partial<BankSync> => ({
      ...found,
      connections: [bankWith([{ ...FIRST, accountId: 'wf-1', importFrom }])],
      suggestImportStart: vi.fn(async (id: string) =>
        id === 'wf-1'
          ? { count: 2, last: '2026-12-20', suggested: '2026-12-21' }
          : { count: 3, last: '2026-06-30', suggested: '2026-07-01' },
      ),
      wfAccountName: (id?: string) => (id === 'wf-2' ? 'Card' : 'Checking'),
    });
    const linkedFrom = (app: BankSync) => vi.mocked(app.linkAccounts).mock.lastCall![1][0].patch;

    it('replaces the start of the first one, and says why', async () => {
      const app = show(from('2026-12-21'));
      await pick('JANE DOE', 'Card');
      expect(await screen.findByText(/^Up to .+, Card already holds 3 transactions/)).toBeTruthy();
      await userEvent.click(button('Link 1 account and continue'));
      expect(linkedFrom(app)).toEqual({ accountId: 'wf-2', importFrom: '2026-07-01' });
    });

    it('drops it when the new one holds nothing', async () => {
      const app = show({
        ...from('2026-12-21'),
        suggestImportStart: vi.fn(async (id: string) =>
          id === 'wf-1' ? { count: 2, last: '2026-12-20', suggested: '2026-12-21' } : undefined,
        ),
      });
      await pick('JANE DOE', 'Card');
      await waitFor(() => expect(button('Link 1 account and continue').disabled).toBe(false));
      await userEvent.click(button('Link 1 account and continue'));
      expect(linkedFrom(app)).toEqual({ accountId: 'wf-2', importFrom: undefined });
    });

    it('keeps it, still on screen, when the transactions of the new one cannot be read', async () => {
      const app = show({ ...from('2026-12-21'), suggestImportStart: vi.fn(async () => 'unread' as const) });
      await pick('JANE DOE', 'Card');
      await waitFor(() => expect(button('Link 1 account and continue').disabled).toBe(false));
      expect(document.querySelector<HTMLInputElement>('input[name="importFrom-uid-1"]')!.value).toBe('2026-12-21');
      await userEvent.click(button('Link 1 account and continue'));
      expect(linkedFrom(app)).toEqual({ accountId: 'wf-2', importFrom: '2026-12-21' });
    });

    it('proposes no start when the transactions of the only account ever chosen cannot be read', async () => {
      const app = show({ ...found, suggestImportStart: vi.fn(async () => 'unread' as const) });
      await pick('JANE DOE', 'Card');
      await waitFor(() => expect(button('Link 1 account and continue').disabled).toBe(false));
      await userEvent.click(button('Link 1 account and continue'));
      expect(linkedFrom(app)).toEqual({ accountId: 'wf-2', importFrom: undefined });
    });

    it('leaves a date the user had saved with the first one, and shows it again there', async () => {
      const app = show(from('2026-11-05'));
      await pick('JANE DOE', 'Card');
      expect(await screen.findByText(/^Up to .+, Card already holds 3 transactions/)).toBeTruthy();
      await pick('JANE DOE', 'Checking');
      await userEvent.click(button('Link 1 account and continue'));
      expect(linkedFrom(app)).toEqual({ accountId: 'wf-1', importFrom: '2026-11-05' });
    });
  });

  it('goes back to the banks, this one still chosen, without leaving the guide', async () => {
    render(<Live start={found} />);
    await userEvent.click(button('Back'));
    expect(title()).toBe('Connect your bank');
    expect(await screen.findByRole('radio', { name: /Demo Bank/ })).toHaveProperty('checked', true);
  });

  it('locks every way out while the accounts are saved', () => {
    show({ ...found, connections: [LINKED], linking: 'session-1' });
    for (const b of [step(1), step(2), button('Skip for now')]) expect(b.disabled).toBe(true);
  });

  it('locks its own ways on and back too, on the session or the choice another tab left on screen meanwhile', () => {
    show({ ...found, connections: [LINKED], linking: 'session-0' });
    expect(button('Back').disabled).toBe(true);
    expect(button('Link 2 accounts and continue').disabled).toBe(true);
    cleanup();
    show({ linking: 'session-0' });
    expect(button('Back').disabled).toBe(true);
    cleanup();
    show({ ...found, connections: [LINKED] });
    expect(button('Back').disabled).toBe(false);
    expect(button('Link 2 accounts and continue').disabled).toBe(false);
  });

  it('keeps the bank, its accounts to link, on Skip for now', async () => {
    const app = show(found);
    await userEvent.click(button('Skip for now'));
    expect(app.leaveFoundAccounts).toHaveBeenCalledWith('session-1');
    expect(app.linkAccounts).not.toHaveBeenCalled();
  });
});

describe('GuideView: a sign-in left waiting', () => {
  const waiting = [{ state: 's1', at: NOW - 60_000, bank: OTHER }];
  const NOTE = "A sign-in to Example Savings is still waiting for the bank's answer.";
  const ready: Partial<BankSync> = { view: 'guide', guide: 4, connections: [LINKED], waiting };

  it('is told above the choice of a bank, with its own buttons outlined', () => {
    show({ waiting });
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(button('Reopen Example Savings').className).toBe('ebs-btn');
    expect(document.querySelectorAll('button.ebs-btn-primary')).toHaveLength(1);
  });

  it('shows on no other step or screen, but as a line before the import, which leads to its card', async () => {
    const app = show(ready);
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reopen Example Savings' })).toBeNull();
    expect(document.querySelectorAll('button.ebs-btn-primary')).toHaveLength(1);
    await userEvent.click(button('Connect your bank'));
    expect(app.setFlow).toHaveBeenCalledWith({ step: 'choose' });
    expect(app.openGuide).toHaveBeenCalledWith(3);
    cleanup();

    for (const state of [
      { ...WAITING, waiting },
      { ...ready, firstImport: IMPORTS[0] },
      { ...ready, firstImport: IMPORTS[1] },
      { view: 'guide', guide: 1, waiting } as const,
      { view: 'guide', guide: 2, waiting } as const,
    ]) {
      show(state);
      expect(screen.queryByText(NOTE)).toBeNull();
      cleanup();
    }
  });

  it('never leads away from a sign-in under way, which holds step 3', () => {
    show({ ...WAITING, ...ready });
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});

describe('GuideView: step 4', () => {
  const ready: Partial<BankSync> = { view: 'guide', guide: 4, connections: [LINKED] };

  it('says what is linked and where, and starts the first sync', async () => {
    const app = show(ready);
    expect(title()).toBe('Import');
    expect(screen.getByText('Everything is in place: 2 accounts linked at Demo Bank.')).toBeTruthy();
    expect([1, 2, 3, 4].map(stateOf)).toEqual(['Done', 'Done', 'Done', 'In progress']);
    await userEvent.click(button('Start the first sync'));
    expect(app.startImport).toHaveBeenCalledTimes(1);
  });

  it('names only the banks with an account linked', () => {
    const untouched = bankWith([{ ...FIRST, uid: 'uid-9' }], { sessionId: 's9', aspsp: OTHER });
    show({ ...ready, connections: [LINKED, untouched] });
    expect(screen.getByText('Everything is in place: 2 accounts linked at Demo Bank.')).toBeTruthy();
  });

  it('goes back to the accounts by Back and by the wire', async () => {
    for (const way of ['Back', '2 accounts linked, back to their linking']) {
      render(<Live start={ready} />);
      await userEvent.click(button(way));
      expect(title()).toBe('2 accounts found at Demo Bank');
      cleanup();
    }
  });

  it('goes back to the accounts of the bank just linked, not of the last one of the list', async () => {
    const last = bankWith([{ ...FIRST, uid: 'uid-9', accountId: 'wf-9' }], { sessionId: 's9', aspsp: OTHER });
    const connections = [LINKED, last];
    const setFlow = vi.fn();
    const view = render(page(fakeApp({ flow: { step: 'accounts', sessionId: 'session-1' }, connections })));
    view.rerender(page(fakeApp({ ...ready, connections, setFlow })));
    await userEvent.click(button('Back'));
    expect(setFlow).toHaveBeenLastCalledWith({ step: 'accounts', sessionId: 'session-1' });

    // Its session is gone meanwhile, renewed in another tab.
    const renewed = [last, { ...LINKED, sessionId: 'session-2' }];
    view.rerender(page(fakeApp({ ...ready, connections: renewed, setFlow })));
    await userEvent.click(button('Back'));
    expect(setFlow).toHaveBeenLastCalledWith({ step: 'accounts', sessionId: 'session-2' });
  });

  it('never replaces a sign-in still waiting with accounts linked before', async () => {
    const other: Partial<BankSync> = { ...WAITING, authBank: OTHER, connections: [LINKED] };
    const app = show(other);
    expect(button(/^2 accounts linked/).disabled).toBe(true);
    cleanup();
    const back = show({ ...other, view: 'guide', guide: 4 });
    expect(button(/^2 accounts linked/).disabled).toBe(true);
    await userEvent.click(button('Back'));
    expect(back.openGuide).toHaveBeenCalledWith(3);
    expect(back.setFlow).not.toHaveBeenCalled();
    expect(app.setFlow).not.toHaveBeenCalled();
    cleanup();
    show({ ...REFUSED, connections: [LINKED] });
    expect(button(/^2 accounts linked/).disabled).toBe(false);
  });

  it('keeps the first steps done while what is saved is still read, as the sign-in answered needed both', () => {
    const unread: Partial<BankSync> = {
      flow: { step: 'connecting' },
      redirectUrl: '',
      configured: undefined,
      application: undefined,
      savedUnread: true,
    };
    show(unread);
    expect([1, 2, 3, 4].map(stateOf)).toEqual(['Done', 'Done', 'Waiting', 'To come']);
    cleanup();
    show({ ...unread, savedUnread: false });
    expect([1, 2].map(stateOf)).toEqual(['To come', 'To come']);
  });

  it('goes back to the choice of a bank by its step', async () => {
    const app = show(ready);
    expect(step(3).disabled).toBe(false);
    await userEvent.click(step(3));
    expect(app.openGuide).toHaveBeenCalledWith(3);
  });
});

describe('GuideView: steps 3 and 4 as a page', () => {
  it('have one filled button on each screen at most', async () => {
    const states: Array<Partial<BankSync>> = [
      {},
      { connections: [TO_LINK] },
      WAITING,
      { ...WAITING, authStatus: 'manual' },
      { ...WAITING, authStatus: 'stopped' as BankSync['authStatus'], authMode: 'web-host' },
      REFUSED,
      { flow: { step: 'connecting' } },
      { flow: { step: 'noAccounts', bank: BANK, renewal: false } },
      { flow: { step: 'notSaved', bank: BANK, renewal: false } },
      { flow: { step: 'spent', bank: BANK, renewal: false } },
      { flow: { step: 'accounts', sessionId: 'session-1' }, connections: [TO_LINK] },
      { view: 'guide', guide: 4, connections: [LINKED] },
      ...IMPORTS.map((firstImport): Partial<BankSync> => ({
        view: 'guide',
        guide: 4,
        connections: [LINKED],
        firstImport,
      })),
    ];
    for (const state of states) {
      show(state);
      // The banks load meanwhile: the way on changes with them.
      if (!state.flow && !state.guide) await screen.findByRole('radio', { name: /Demo Bank/ });
      expect(filled().length, JSON.stringify(state)).toBeLessThanOrEqual(1);
      expect(screen.getAllByRole('heading', { level: 1 }), JSON.stringify(state)).toHaveLength(1);
      cleanup();
    }
  });

  it('give the focus to the title again when another tab renewed the bank whose accounts are on screen', async () => {
    const on = (sessionId: string) =>
      page(fakeApp({ flow: { step: 'accounts', sessionId }, connections: [{ ...TO_LINK, sessionId }] }));
    const view = render(on('session-1'));
    screen.getAllByRole('combobox')[0].focus();
    view.rerender(on('session-2'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
  });

  it('give the focus to the title of each screen of the bank as it comes, but take none as the page opens', async () => {
    const view = render(page(fakeApp()));
    await screen.findByRole('radio', { name: /Demo Bank/ });
    expect(document.activeElement).toBe(document.body);
    const screens: Array<[Partial<BankSync>, string]> = [
      [WAITING, 'Waiting for Demo Bank'],
      [REFUSED, 'Demo Bank did not give authorization'],
      [{ flow: { step: 'accounts', sessionId: 'session-1' }, connections: [TO_LINK] }, '2 accounts found at Demo Bank'],
      [{ view: 'guide', guide: 4, connections: [LINKED] }, 'Import'],
    ];
    for (const [state, name] of screens) {
      view.rerender(page(fakeApp(state)));
      await waitFor(() => expect(document.activeElement?.textContent).toBe(name));
    }
  });
});

describe('GuideView: step 3 of a guide reopened from Settings', () => {
  const reopened: Partial<BankSync> = { reopened: true, connections: [LINKED] };
  const outlined = (name: string) => {
    expect(button(name).className).not.toContain('ebs-btn-primary');
    return button(name);
  };

  it('chooses no bank for the user, and goes on as things are', async () => {
    const app = show(reopened);
    const radios = await screen.findAllByRole<HTMLInputElement>('radio');
    expect(radios.map((r) => r.checked)).toEqual([false, false]);
    expect(screen.getByText('Already connected')).toBeTruthy();
    expect(filled().map((b) => b.textContent)).toEqual(['Continue']);
    await userEvent.click(button('Continue'));
    expect(app.continueFromBank).toHaveBeenCalledTimes(1);
    expect(app.connect).not.toHaveBeenCalled();
  });

  it('puts what the bank chosen allows first, Continue still there in outline', async () => {
    const app = show(reopened);
    await userEvent.click(await screen.findByRole('radio', { name: /Demo Bank/ }));
    expect(filled().map((b) => b.textContent)).toEqual(['View its accounts']);
    await userEvent.click(outlined('Continue'));
    expect(app.continueFromBank).toHaveBeenCalledTimes(1);
    await userEvent.click(button('View its accounts'));
    expect(app.setFlow).toHaveBeenCalledWith({ step: 'accounts', sessionId: 'session-1' });

    await userEvent.click(screen.getByRole('radio', { name: /Example Savings/ }));
    expect(filled().map((b) => b.textContent)).toEqual(['Open Example Savings']);
    outlined('Continue');
    cleanup();

    show({ ...reopened, connections: [{ ...LINKED, validUntil: '2026-12-01T00:00:00Z' }] });
    await userEvent.click(await screen.findByRole('radio', { name: /Demo Bank/ }));
    expect(filled().map((b) => b.textContent)).toEqual(['Renew']);
    outlined('Continue');
  });

  it('goes no further while no account is linked', async () => {
    show({ ...reopened, connections: [TO_LINK] });
    await screen.findAllByRole('radio');
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(filled()).toHaveLength(1);
    expect(button('Open the bank').disabled).toBe(true);
  });

  it('is left for Settings, a sign-in under way ended', async () => {
    const app = show({ ...reopened, ...WAITING });
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull();
    await userEvent.click(button('Leave the guide'));
    expect(app.cancelSignIn).toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledExactlyOnceWith('settings');
  });

  it('is left for the overview while the session of a new bank opens, where its accounts then show', async () => {
    const app = show({ ...reopened, flow: { step: 'connecting' } });
    await userEvent.click(button('Leave the guide'));
    expect(app.setFlow).not.toHaveBeenCalled();
    expect(app.setView).toHaveBeenCalledExactlyOnceWith('overview');
    cleanup();
    const renewal = show({ ...reopened, view: 'renew', flow: { step: 'connecting', bank: BANK } });
    await userEvent.click(button('Leave the guide'));
    expect(renewal.setView).toHaveBeenCalledExactlyOnceWith('settings');
  });

  describe('the accounts of a bank', () => {
    const on = (connection: Connection): Partial<BankSync> => ({
      reopened: true,
      flow: { step: 'accounts', sessionId: 'session-1' },
      connections: [connection],
    });

    it('go on without a write while nothing changes', async () => {
      const app = show(on(LINKED));
      expect(filled().map((b) => b.textContent)).toEqual(['Continue']);
      await userEvent.click(button('Continue'));
      expect(app.continueFromBank).toHaveBeenCalledTimes(1);
      expect(app.linkAccounts).not.toHaveBeenCalled();
    });

    it('are saved once one changes, and go on without a write once it is back as it was', async () => {
      const app = show(on(LINKED));
      await pick('JANE DOE CARD', "Don't import");
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
      await userEvent.click(button('Link 1 account and continue'));
      expect(app.linkAccounts).toHaveBeenCalledTimes(1);
      await pick('JANE DOE CARD', 'Card');
      await waitFor(() => expect(button('Continue').disabled).toBe(false));
    });

    it('go on without a write once a change made elsewhere took the place of the choice', async () => {
      const { rerender } = render(page(fakeApp(on(LINKED))));
      await pick('JANE DOE CARD', "Don't import");
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
      const [one, two] = LINKED.accounts;
      rerender(page(fakeApp(on({ ...LINKED, accounts: [one, { ...two, importFrom: '2026-09-01' }] }))));
      expect(screen.getByRole('status').textContent).toContain('This account changed while this page was open.');
      expect(button('Continue').disabled).toBe(false);
    });

    it('wait for the date of a start asked for, and go on once back to the full history', async () => {
      const history = async (option: string) => {
        await userEvent.click(screen.getByRole('combobox', { name: 'What to import for JANE DOE · EUR' }));
        await userEvent.click(await screen.findByRole('option', { name: option }));
        await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      };
      show(on(LINKED));
      await history('Starting from');
      expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
      expect(button('Link 2 accounts and continue').disabled).toBe(true);
      await history('Full history');
      expect(button('Continue').disabled).toBe(false);
    });

    it('are to link first while one of them is', () => {
      show(on(bankWith([{ ...FIRST, accountId: 'wf-1' }, SECOND])));
      expect(filled().map((b) => b.textContent)).toEqual(['Link 1 account and continue']);
    });

    it('go on with every one left out, only with another bank linked', () => {
      const out = bankWith([{ ...FIRST, ignored: true }]);
      show(on(out));
      expect(button('Link 0 accounts and continue').disabled).toBe(true);
      cleanup();
      show({ ...on(out), connections: [out, { ...LINKED, sessionId: 's9', aspsp: OTHER }] });
      expect(button('Continue').disabled).toBe(false);
      expect(screen.queryByText(/at least one/i)).toBeNull();
    });

    it('are left for Settings, or for the overview, which tells them, while one is to link', async () => {
      const app = show(on(LINKED));
      await userEvent.click(button('Leave the guide'));
      expect(app.setFlow).toHaveBeenCalledWith({ step: 'choose' });
      expect(app.setView).toHaveBeenCalledExactlyOnceWith('settings');
      cleanup();
      const toLink = show(on(TO_LINK));
      await userEvent.click(button('Leave the guide'));
      expect(toLink.setFlow).toHaveBeenCalledWith({ step: 'choose' });
      expect(toLink.setView).toHaveBeenCalledExactlyOnceWith('overview');
      expect(toLink.leaveFoundAccounts).not.toHaveBeenCalled();
    });
  });

  it('comes back from step 4 to the banks, or to the accounts seen on the way', async () => {
    const importStep: Partial<BankSync> = { ...reopened, view: 'guide', guide: 4 };
    const app = show(importStep);
    await userEvent.click(button('Back'));
    expect(app.setFlow).toHaveBeenCalledExactlyOnceWith({ step: 'choose' });
    expect(app.openGuide).toHaveBeenCalledExactlyOnceWith(3);
    cleanup();

    const setFlow = vi.fn();
    const view = render(page(fakeApp({ ...reopened, flow: { step: 'accounts', sessionId: 'session-1' } })));
    view.rerender(page(fakeApp({ ...importStep, setFlow })));
    await userEvent.click(button('Back'));
    expect(setFlow).toHaveBeenCalledExactlyOnceWith({ step: 'accounts', sessionId: 'session-1' });
    cleanup();

    const waiting = show({ ...importStep, ...WAITING, authBank: OTHER, view: 'guide', guide: 4 });
    await userEvent.click(button('Back'));
    expect(waiting.setFlow).not.toHaveBeenCalled();
    expect(waiting.openGuide).toHaveBeenCalledExactlyOnceWith(3);
  });
});
