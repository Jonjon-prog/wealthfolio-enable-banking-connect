// @vitest-environment jsdom
import { FormattingProvider } from '@wealthfolio/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { importedStarts, importLines, NO_STARTS, type FirstImport, type ImportProgress } from '../lib/first-import';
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
const JANE: LinkedAccount = {
  uid: 'uid-1',
  name: 'JANE DOE',
  currency: 'EUR',
  accountId: 'wf-1',
  importFrom: '2026-12-01',
};
const CARD: LinkedAccount = { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR', accountId: 'wf-2' };
const bankWith = (accounts: LinkedAccount[]): Connection => ({
  sessionId: 'session-1',
  aspsp: { name: 'Demo Bank', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts,
});
const BANK = bankWith([JANE, CARD]);
const done = (imported: number, duplicates = 0): ImportProgress => ({ state: 'done', imported, duplicates });
const DOWN: ImportProgress = {
  state: 'failed',
  failure: { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' },
};
const imports = (stage: FirstImport['stage'], ...progress: ImportProgress[]): FirstImport => ({
  stage,
  lines: importLines([BANK]).map((line, i) => ({ ...line, progress: progress[i] })),
});

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    view: 'guide',
    guideOpen: true,
    guide: 4,
    flow: { step: 'choose' },
    configured: true,
    savedAppId: 'app-1',
    application: { kid: 'app-1', active: true, redirectUrls: [RELAY], checkedOn: '2026-12-14', checkedAt: 1 },
    redirectUrl: RELAY,
    redirectUnread: false,
    connections: [BANK],
    starts: NO_STARTS,
    accounts: [],
    accountNames: new Map([
      ['wf-1', 'Checking'],
      ['wf-2', 'Card'],
    ]),
    spending: { enabled: true, accountIds: ['wf-1'] },
    settings: { autoSync: false, intervalHours: 6, rewrites: [] },
    settingsLoaded: true,
    waiting: [],
    leftOpen: [],
    now: Date.parse('2026-12-23T10:00:00Z'),
    setView: vi.fn(),
    setFlow: vi.fn(),
    openGuide: vi.fn(),
    openSpending: vi.fn(async () => {}),
    openAddons: vi.fn(async () => {}),
    startImport: vi.fn(async () => {}),
    resumeImport: vi.fn(async () => {}),
    resuming: false,
    busy: null,
    leaveImport: vi.fn(),
    finishImport: vi.fn(),
    turnAutoSync: vi.fn(async () => {}),
    updateSettings: vi.fn(async () => true),
    renew: vi.fn(async () => {}),
    askHostRedirectUri: vi.fn(async () => {}),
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
  return { app, ...render(page(app)) };
};

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const noButton = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull();
const title = () => screen.getByRole('heading', { level: 1 });
const stateOf = (n: number) =>
  button(new RegExp(`^Step ${n} of 4: `))
    .getAttribute('aria-label')!
    .replace(/^.*, /, '');
const filled = () =>
  screen
    .queryAllByRole('button')
    .filter((b) => b.className.includes('ebs-btn-primary'))
    .map((b) => b.textContent);
const row = (name: string | RegExp) => screen.getByText(name).closest('li')!;

describe('GuideView: the import, before it starts', () => {
  it('says which accounts Spending tracks, and opens its tracker', async () => {
    const { app } = show();
    expect(title().textContent).toBe('Import');
    expect(screen.getByText('Optional')).toBeDefined();
    expect(within(row('Checking')).getByText('Tracked by Spending')).toBeDefined();
    expect(within(row('Card')).getByText('Not tracked')).toBeDefined();
    expect(screen.getByText(/^Spending does not track new accounts/)).toBeDefined();
    await userEvent.click(button('Open Spending tracker'));
    expect(app.openSpending).toHaveBeenCalledTimes(1);
    expect(filled()).toEqual(['Start the first sync']);
  });

  it('leaves out of what Spending tracks an account it cannot track', () => {
    show({ accounts: [{ id: 'wf-2', name: 'Card', accountType: 'SECURITIES' }] as BankSync['accounts'] });
    const card = screen.getByRole('heading', { name: 'Tracking in Spending' }).closest('section')!;
    expect(within(card).getByText('Checking')).toBeDefined();
    expect(within(card).queryByText('Card')).toBeNull();
    noButton('Open Spending tracker');
  });

  it('warns that the whole history is only given for a while, unless each start leaves it out', () => {
    const warning =
      'Many banks give their whole history only for about an hour after the sign-in, then only the last 90 days.';
    show();
    expect(screen.getByText(warning)).toBeDefined();
    cleanup();
    show({ connections: [bankWith([JANE])] });
    expect(screen.queryByText(warning)).toBeNull();
  });

  it('says when every linked account is paused, and resumes them only by a button that tells it', async () => {
    const paused = (accounts: LinkedAccount[]) => ({
      connections: [bankWith(accounts.map((a) => ({ ...a, syncEnabled: false })))],
    });
    const { app } = show(paused([JANE, CARD]));
    expect(screen.getByText('Your linked accounts are paused: nothing can be imported.')).toBeDefined();
    expect(screen.queryByText(/^Everything is in place/)).toBeNull();
    // The bank still gives the whole history for a while: resuming is what brings it.
    expect(screen.getByText(/^Many banks give/)).toBeDefined();
    expect(filled()).toEqual(['Resume and import']);
    await userEvent.click(button('Resume and import'));
    expect(app.resumeImport).toHaveBeenCalledTimes(1);
    expect(app.startImport).not.toHaveBeenCalled();
    cleanup();

    show(paused([JANE]));
    expect(screen.getByText('Your linked account is paused: nothing can be imported.')).toBeDefined();
  });

  describe('with an account archived in Wealthfolio', () => {
    const archived = { ...CARD, absent: 'archived' as const };
    const OUT =
      '1 linked account is not imported: its Wealthfolio account is archived or not found. Restore it, or link another one.';

    /** The page's words, each sentence in a block of its own. */
    const told = () =>
      [...document.querySelectorAll('.ebs-sentence, p span')].map((s) => s.textContent!.trim()).join(' ');

    it('imports the others, and says so', () => {
      show({ connections: [bankWith([JANE, archived])] });
      expect(told()).toContain(`Everything is in place: 1 account linked at Demo Bank. ${OUT}`);
      expect(screen.queryByText('Card')).toBeNull();
      expect(filled()).toEqual(['Start the first sync']);
    });

    it('resumes the others when they are all paused', () => {
      show({ connections: [bankWith([{ ...JANE, syncEnabled: false }, archived])] });
      expect(screen.getByText(/^Your linked account is paused/)).toBeDefined();
      expect(filled()).toEqual(['Resume and import']);
    });

    it('has nothing to import once it is the only one, and leads back to the accounts', async () => {
      const { app } = show({ connections: [bankWith([archived])] });
      expect(title().textContent).toBe('Nothing to import for now');
      expect(told()).toContain(OUT);
      expect(filled()).toEqual([]);
      expect(screen.queryByText('Optional')).toBeNull();
      noButton('Start the first sync');
      noButton('Finish');
      await userEvent.click(button('Back'));
      expect(app.setFlow).toHaveBeenCalledWith({ step: 'accounts', sessionId: 'session-1' });
    });
  });

  it('keeps the usual import while one account is not paused', () => {
    show({ connections: [bankWith([{ ...JANE, syncEnabled: false }, CARD])] });
    expect(filled()).toEqual(['Start the first sync']);
  });

  it('has no way out while the pauses are lifted', () => {
    show({ connections: [bankWith([{ ...CARD, syncEnabled: false }])], resuming: true });
    for (const name of ['Resume and import', 'Back', 'Skip for now']) expect(button(name).disabled).toBe(true);
  });

  it('keeps the line of a sign-in left waiting from leading away meanwhile', () => {
    const waiting = [{ state: 's1', at: 0, bank: { name: 'Example Savings', country: 'FR' } }];
    show({ connections: [bankWith([{ ...CARD, syncEnabled: false }])], resuming: true, waiting });
    expect(button('Connect your bank').disabled).toBe(true);
  });

  it('starts nothing over a sync under way', () => {
    show({ busy: 'all' });
    expect(button('Start the first sync').disabled).toBe(true);
  });

  it('has nothing to open once every account is tracked, and no card while Spending is unknown', () => {
    const { app, rerender } = show({ spending: { enabled: true, accountIds: ['wf-1', 'wf-2'] } });
    expect(row('Card').textContent).toContain('Tracked by Spending');
    noButton('Open Spending tracker');
    rerender(page({ ...app, spending: null }));
    expect(screen.queryByText('Optional')).toBeNull();
    expect(button('Start the first sync').disabled).toBe(false);
  });

  it('shows the way in again after Back from a failure', () => {
    show({ firstImport: imports('ready', DOWN, done(49)) });
    expect(title().textContent).toBe('Import');
    expect(stateOf(4)).toBe('In progress');
    expect(filled()).toEqual(['Start the first sync']);
  });
});

describe('GuideView: the import under way', () => {
  it('tells where each account is, with no way out', () => {
    show({ firstImport: imports('running', done(79), { state: 'running' }) });
    expect(title().textContent).toBe('Import in progress');
    expect(row('JANE DOE · EUR').textContent).toContain('79 transactions');
    expect(row('JANE DOE CARD · EUR').textContent).toContain('In progress');
    expect(stateOf(4)).toBe('Waiting');
    expect(filled()).toEqual([]);
    noButton('Back');
    noButton('Skip for now');
    for (const n of [1, 2, 3]) expect(button(new RegExp(`^Step ${n} of 4: `)).disabled).toBe(true);
    expect(button(/accounts linked/).disabled).toBe(true);
    // Read aloud as it moves on.
    expect(screen.getByRole('status').textContent).toContain('JANE DOE');
  });

  it('says so of an account that waits, and of one that failed meanwhile', () => {
    show({ firstImport: imports('running', DOWN, { state: 'waiting' }) });
    expect(row('JANE DOE · EUR').textContent).toContain('Not synced: the bank did not answer');
    expect(row('JANE DOE CARD · EUR').textContent).toContain('Waiting');
  });

  it('gives the focus to each title as it comes, unless the user is elsewhere in Wealthfolio', () => {
    const { app, rerender } = show();
    rerender(page({ ...app, firstImport: imports('running', { state: 'running' }, { state: 'waiting' }) }));
    expect(document.activeElement).toBe(title());
    (document.activeElement as HTMLElement).blur();
    const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    try {
      rerender(page({ ...app, firstImport: imports('over', done(1), done(1)) }));
      expect(document.activeElement).toBe(document.body);
    } finally {
      away.mockRestore();
    }
  });

  it('gives it to the title of another step even while the page has no focus, as the user just asked for it', () => {
    const { app, rerender } = show();
    const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    try {
      rerender(page({ ...app, guide: 1 }));
      expect(document.activeElement).toBe(title());
    } finally {
      away.mockRestore();
    }
  });
});

describe('GuideView: the import over', () => {
  it('counts the transactions, leads to them, and gives the detail of each account', async () => {
    const { app } = show({ firstImport: imports('over', done(1_079), done(49)) });
    expect(title().textContent).toMatch(/^1\s128 transactions imported$/);
    for (const n of [1, 2, 3, 4]) expect(stateOf(n)).toBe('Done');
    expect(filled()).toEqual(['Finish']);
    noButton('Back');
    noButton('Skip for now');
    await userEvent.click(button('View transactions'));
    expect(app.setView).toHaveBeenCalledWith('entries');

    const details = button('Details by account');
    expect(details.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('JANE DOE · EUR → Checking')).toBeNull();
    await userEvent.click(details);
    expect(details.getAttribute('aria-expanded')).toBe('true');
    expect(row('JANE DOE · EUR → Checking').textContent).toMatch(/1\s079 since 01\/12\/2026|1\s079 since 1 déc/);
    expect(row('JANE DOE CARD · EUR → Card').textContent).toMatch(/49$/);

    await userEvent.click(button('Finish'));
    expect(app.finishImport).toHaveBeenCalledTimes(1);
  });

  it('offers the auto sync, off until chosen, and its frequency once on', async () => {
    const { app, rerender } = show({ firstImport: imports('over', done(1), done(1)) });
    const toggle = screen.getByRole('switch', { name: 'Sync automatically' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('group', { name: 'Frequency' })).toBeNull();
    await userEvent.click(toggle);
    expect(app.turnAutoSync).toHaveBeenCalledWith(true);
    rerender(page({ ...app, settings: { autoSync: true, intervalHours: 6, rewrites: [] } }));
    expect(button('Every 6 hours').getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button('Every 24 hours'));
    expect(app.updateSettings).toHaveBeenCalledWith({ intervalHours: 24 });
  });

  it('offers no auto sync before the settings are read, as writing them would replace the saved ones', () => {
    show({ firstImport: imports('over', done(1), done(1)), settingsLoaded: false });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(button('Finish').disabled).toBe(false);
  });

  it('is a success with nothing to import, and says why', () => {
    const { app, rerender } = show({ firstImport: imports('over', done(0), done(0)) });
    expect(title().textContent).toBe('Import successful, 0 transactions');
    expect(screen.getByText(/^No transaction to import at Demo Bank since the dates chosen\./)).toBeDefined();
    expect(stateOf(4)).toBe('Done');
    noButton('View transactions');
    noButton('Details by account');
    expect(screen.getByRole('switch')).toBeDefined();
    rerender(page({ ...app, firstImport: imports('over', done(0, 12), done(0)) }));
    expect(screen.getByText('Everything was already in Wealthfolio.')).toBeDefined();
  });
});

describe('GuideView: transactions Wealthfolio refused', () => {
  const refused = (imported: number, count: number): ImportProgress => ({
    state: 'done',
    imported,
    duplicates: 3,
    refused: count,
  });

  it('are counted together under the total', () => {
    show({ firstImport: imports('over', refused(4, 1), refused(5, 2)) });
    expect(title().textContent).toBe('9 transactions imported');
    expect(screen.getByText('Wealthfolio refused 3 transactions.')).toBeDefined();
  });

  it('are told beside an account not imported', () => {
    show({ firstImport: imports('over', refused(4, 1), DOWN) });
    expect(within(screen.getByRole('alert')).getByText('Wealthfolio refused 1 transaction.')).toBeDefined();
  });

  it('are told as well when the addon could not read them', () => {
    const unread: ImportProgress = { state: 'done', imported: 4, duplicates: 0, unreadable: 1 };
    show({ firstImport: imports('over', unread, refused(5, 2)) });
    const lede = screen.getByText('Wealthfolio refused 2 transactions.').closest('p')!;
    expect([...lede.querySelectorAll('.ebs-sentence')].map((s) => s.textContent)).toEqual([
      'Wealthfolio refused 2 transactions.',
      '1 unreadable transaction was not imported.',
    ]);
  });
});

describe('GuideView: a history the bank limits', () => {
  const LIMITED = 'The bank limits how far back it goes, so the oldest transactions were not fetched.';
  const limited = (imported: number): ImportProgress => ({ state: 'done', imported, duplicates: 0, limited: true });

  it.each([
    ['with transactions', [limited(3), done(1)]],
    ['with none', [limited(0), done(0)]],
    ['next to a failure', [limited(3), DOWN]],
  ])('is told %s', (_, progress) => {
    show({ firstImport: imports('over', ...progress) });
    expect(screen.getByText(LIMITED)).toBeDefined();
  });

  it('is not told of a whole one', () => {
    show({ firstImport: imports('over', done(3), done(1)) });
    expect(screen.queryByText(LIMITED)).toBeNull();
  });
});

describe('GuideView: the import that failed', () => {
  it('names the account and why, keeps the others, and tries again', async () => {
    const { app } = show({ firstImport: imports('over', DOWN, done(49)) });
    expect(title().textContent).toBe('Could not sync 1 account');
    expect(screen.getByRole('alert').textContent).toContain(
      'Demo Bank (JANE DOE · EUR): the bank did not answer, or refused the request.',
    );
    expect(row('JANE DOE · EUR').textContent).toContain('Not synced: the bank did not answer');
    expect(row('JANE DOE CARD · EUR').textContent).toContain('+49');
    expect(stateOf(4)).toBe('Failed');
    await userEvent.click(button('Details'));
    expect(screen.getByText('error 400, Error interacting with ASPSP')).toBeDefined();
    expect(filled()).toEqual(['Retry']);
    await userEvent.click(button('Retry'));
    expect(app.startImport).toHaveBeenCalledTimes(1);
    await userEvent.click(button('Back'));
    expect(app.leaveImport).toHaveBeenCalledTimes(1);
    // What was imported is enough to go on: the overview tells the rest.
    noButton('Skip for now');
    await userEvent.click(button('Finish'));
    expect(app.finishImport).toHaveBeenCalledTimes(1);
  });

  it('keeps the steps before it a click away, until every account is imported', async () => {
    const steps = () => [1, 2, 3].map((n) => button(new RegExp(`^Step ${n} of 4: `)).disabled);
    const { app, rerender } = show({ firstImport: imports('over', DOWN, done(49)) });
    expect(steps()).toEqual([false, false, false]);
    await userEvent.click(button(/^Step 1 of 4: /));
    expect(app.openGuide).toHaveBeenCalledWith(1);
    rerender(page({ ...app, firstImport: imports('over', done(1), done(49)) }));
    expect(steps()).toEqual([true, true, true]);
  });

  it('can only be skipped when nothing was imported', () => {
    show({ firstImport: imports('over', DOWN, DOWN) });
    expect(title().textContent).toBe('Could not sync 2 accounts');
    noButton('Finish');
    expect(button('Skip for now').disabled).toBe(false);
    expect(filled()).toEqual(['Retry']);
  });

  it('leads refused credentials to the key, and an unapproved host to the add-ons', async () => {
    const refused: ImportProgress = { state: 'failed', failure: { cause: 'credentials', status: 401 } };
    const { app, rerender } = show({ firstImport: imports('over', refused, refused) });
    expect(title().textContent).toBe('Enable Banking refuses your credentials');
    expect(filled()).toEqual(['Connect the addon']);
    noButton('Retry');
    await userEvent.click(button('Connect the addon'));
    expect(app.openGuide).toHaveBeenCalledWith(2);
    const blocked: ImportProgress = { state: 'failed', failure: { cause: 'hostNotApproved' } };
    rerender(page({ ...app, firstImport: imports('over', blocked, blocked) }));
    expect(filled()).toEqual(['Open Add-ons']);
    await userEvent.click(button('Open Add-ons'));
    expect(app.openAddons).toHaveBeenCalledTimes(1);
  });

  it('renews a consent that ended, and keeps Retry for the other accounts', async () => {
    const ended: ImportProgress = { state: 'failed', failure: { cause: 'consent' } };
    const { app } = show({ firstImport: imports('over', ended, DOWN) });
    expect(filled()).toEqual(['Renew']);
    expect(button('Retry').className).not.toContain('ebs-btn-primary');
    await userEvent.click(button('Renew'));
    expect(app.renew).toHaveBeenCalledWith('session-1');
  });

  it('tries again first when Enable Banking was not reached, the add-ons one click away', () => {
    const unreached: ImportProgress = { state: 'failed', failure: { cause: 'unreachable' } };
    show({ firstImport: imports('over', unreached, unreached) });
    expect(filled()).toEqual(['Retry']);
    expect(button('Open Add-ons')).toBeDefined();
  });

  it('marks the header once as every account is imported, never as the step opens on it nor after a failure', () => {
    const header = () => document.querySelector('.ebs-gh')!.classList;
    const { rerender, unmount } = show({ firstImport: imports('running', done(79), { state: 'running' }) });
    expect(header()).not.toContain('over');
    rerender(page(fakeApp({ firstImport: imports('over', done(79), done(0)) })));
    expect(header()).toContain('over');
    unmount();
    const opened = show({ firstImport: imports('over', done(79), done(0)) });
    expect(header()).not.toContain('over');
    opened.unmount();
    const failed = show({ firstImport: imports('running', done(79), { state: 'running' }) });
    failed.rerender(page(fakeApp({ firstImport: imports('over', done(79), DOWN) })));
    expect(header()).not.toContain('over');
  });
});

describe('GuideView: the import of a guide reopened from Settings', () => {
  const synced = (a: LinkedAccount): LinkedAccount => ({ ...a, lastSyncedAt: 1, lastSyncedOn: '2026-12-20' });
  const again = (accounts: LinkedAccount[], more: Partial<BankSync> = {}) =>
    show({ reopened: true, connections: [bankWith(accounts)], ...more });

  it('says that everything is already imported, and only leads out', async () => {
    const { app } = again([synced(JANE), synced(CARD)]);
    expect(title().textContent).toBe('Everything is already imported');
    expect(
      screen.getByText('Your 2 linked accounts have already synced: the guide has nothing to import.'),
    ).toBeDefined();
    expect([1, 2, 3, 4].map(stateOf)).toEqual(['Done', 'Done', 'Done', 'Done']);
    expect(screen.queryByText(/^Many banks give/)).toBeNull();
    expect(filled()).toEqual(['Finish']);
    noButton('Start the first sync');
    noButton('Skip for now');
    await userEvent.click(button('Finish'));
    expect(app.finishImport).toHaveBeenCalledTimes(1);
    await userEvent.click(button('Leave the guide'));
    expect(app.setView).toHaveBeenCalledExactlyOnceWith('settings');
    expect(app.startImport).not.toHaveBeenCalled();
  });

  it('offers to import only what never synced', async () => {
    const { app } = again([synced(JANE), CARD]);
    expect(title().textContent).toBe('Import');
    expect(screen.getByText('1 linked account left to import at Demo Bank.')).toBeDefined();
    expect(screen.getByText(/^Many banks give/)).toBeDefined();
    expect(stateOf(4)).toBe('In progress');
    expect(filled()).toEqual(['Start the first sync']);
    await userEvent.click(button('Start the first sync'));
    expect(app.startImport).toHaveBeenCalledTimes(1);
  });

  it('offers a synced account again once its start moved back', () => {
    const starts = importedStarts(NO_STARTS, [], [bankWith([synced(JANE)])]);
    again([synced({ ...JANE, importFrom: '2025-01-01' })], { starts });
    expect(screen.getByText('1 linked account left to import at Demo Bank.')).toBeDefined();
    expect(screen.getByText(/^Many banks give/)).toBeDefined();
    expect(stateOf(4)).toBe('In progress');
    expect(filled()).toEqual(['Start the first sync']);
  });

  it('tells a paused one apart, resumed only by a button in outline', async () => {
    const { app } = again([synced(JANE), { ...CARD, syncEnabled: false }]);
    expect(title().textContent).toBe('Nothing to import for now');
    expect(screen.getByText('1 linked account has never synced, as it is paused.')).toBeDefined();
    expect(filled()).toEqual(['Finish']);
    await userEvent.click(button('Resume and import'));
    expect(app.resumeImport).toHaveBeenCalledTimes(1);
    expect(app.startImport).not.toHaveBeenCalled();
  });

  it('keeps that screen while the pause is lifted, with no way out', () => {
    const { app, rerender } = again([synced(JANE), { ...CARD, syncEnabled: false }]);
    rerender(page({ ...app, resuming: true, connections: [bankWith([synced(JANE), CARD])] }));
    expect(title().textContent).toBe('Nothing to import for now');
    for (const name of ['Resume and import', 'Finish', 'Back', 'Leave the guide'])
      expect(button(name).disabled).toBe(true);
  });

  it('has nothing more to leave once an account is imported', () => {
    again([synced(JANE), synced(CARD)], { firstImport: imports('over', done(3), DOWN) });
    noButton('Leave the guide');
    expect(button('Finish')).toBeDefined();
  });
});
