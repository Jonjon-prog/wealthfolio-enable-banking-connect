// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Arrival, BankSync } from '../hooks/useBankSync';
import type { LogEntry } from '../lib/log';
import { msg } from '../lib/message';
import { DEFAULT_SETTINGS } from '../lib/settings';
import type { FailureCause } from '../lib/api-problem';
import type { Connection, LinkedAccount, StoredFailure } from '../lib/state';
import { installTestI18n } from '../test-utils/i18n';
import { OverviewView } from './OverviewView';

beforeAll(() => installTestI18n());

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = Date.parse('2026-12-16T12:00:00Z');
const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

const account = (over: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u1',
  name: 'JANE DOE',
  currency: 'EUR',
  accountId: 'wf1',
  ...over,
});

const bank = (over: Partial<Connection> = {}): Connection => ({
  sessionId: 'session-1',
  aspsp: { name: 'Example Bank', country: 'FR' },
  validUntil: iso(NOW + 89 * DAY),
  consentStart: iso(NOW - DAY),
  accounts: [account()],
  ...over,
});

type Step = BankSync['progress'][number]['progress'];
/** A sync under way over the accounts of `connections`, by uid. */
const syncingApp = (connections: Connection[], steps: Record<string, Step>): Partial<BankSync> => ({
  connections,
  busy: 'all',
  progress: connections.flatMap(({ sessionId, accounts }) =>
    accounts.flatMap(({ uid, accountId }) =>
      accountId && steps[uid] ? [{ run: 1, sessionId, uid, accountId, progress: steps[uid] }] : [],
    ),
  ),
});

const entry = (i: number): LogEntry => ({
  at: NOW - (i + 1) * 3_600_000,
  kind: 'manual',
  ok: true,
  title: `Run ${i + 1}`,
  detail: 'New: 0, already in Wealthfolio: 12',
});

function appWith(over: Partial<BankSync> = {}): BankSync {
  return {
    connections: [bank()],
    stats: {},
    settings: DEFAULT_SETTINGS,
    lastAutoRun: undefined,
    now: NOW,
    log: [],
    busy: null,
    progress: [],
    spending: null,
    configured: true,
    redirectUrl: 'https://example.test/return',
    guideOpen: false,
    setupUnfinished: false,
    savedUnread: false,
    redirectUnread: false,
    credentialsUnread: false,
    openGuide: vi.fn(),
    warningFor: () => null,
    wfAccountName: (id?: string) => (id === 'wf1' ? 'Current account' : undefined),
    accountNames: new Map([['wf1', 'Current account']]),
    api: { navigation: { navigate: vi.fn(async () => {}) } },
    openAddons: vi.fn(async () => {}),
    setView: vi.fn(),
    setDialog: vi.fn(),
    sync: vi.fn(),
    connect: vi.fn(async () => {}),
    renew: vi.fn(async () => {}),
    waiting: [],
    leftOpen: [],
    reopenPending: vi.fn(async () => {}),
    abandonPending: vi.fn(async () => {}),
    submitReturnUrl: vi.fn(async () => true),
    updateSettings: vi.fn(),
    ...over,
  } as unknown as BankSync;
}

/** The filled buttons on screen, by name: the page has one at most. */
const filled = () =>
  [...document.querySelectorAll('button.ebs-btn-primary')].map((b) => b.getAttribute('aria-label') ?? b.textContent);

const bandButton = () => document.querySelector<HTMLButtonElement>('.ebs-band-btn');

describe('OverviewView: the accounts', () => {
  it('calls an account the bank gives no name an unnamed account, never by its id', () => {
    const connections = [bank({ accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }] })];

    render(<OverviewView app={appWith({ connections })} />);

    expect(screen.getByText('Unnamed account · EUR')).toBeTruthy();
    expect(document.body.textContent).not.toContain('acc-7f3e');
  });

  it('titles a linked account by its Wealthfolio account, the bank account under it, with its total', () => {
    render(<OverviewView app={appWith({ stats: { u1: { imported: 79, recent: 3 } } })} />);

    expect(screen.getByText('Current account')).toBeTruthy();
    expect(screen.getByText('JANE DOE · EUR')).toBeTruthy();
    expect(screen.getByText('79 transactions')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sync Current account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit Current account' })).toBeTruthy();
  });

  it('formats a total as the user formats numbers', () => {
    render(<OverviewView app={appWith({ stats: { u1: { imported: 1250, recent: 3 } } })} />);

    expect(screen.getByText('1,250 transactions')).toBeTruthy();
  });

  it('offers to link an account not linked, which opens its editor', () => {
    const app = appWith({ connections: [bank({ accounts: [account({ accountId: undefined })] })] });
    render(<OverviewView app={app} />);

    expect(screen.getByText('To link')).toBeTruthy();
    expect(screen.queryByText('Not linked')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Link JANE DOE · EUR to a Wealthfolio account' }));

    expect(app.setDialog).toHaveBeenCalledWith({ kind: 'account', sessionId: 'session-1', uid: 'u1' });
  });

  it.each([
    ['archived', 'Archived', 'Not synced: account archived in Wealthfolio'],
    ['unknown', 'Not found', 'Not synced: account not found in Wealthfolio'],
  ] as const)('tells an account %s in Wealthfolio, without a total, its pause nor a sync', (absent, tag, why) => {
    const lastResult = { at: NOW, accountId: 'wf1', imported: 3, refused: 1 };
    const connections = [bank({ accounts: [account({ absent, syncEnabled: false, lastSyncedAt: NOW, lastResult })] })];
    const app = appWith({
      connections,
      stats: { u1: { imported: 79, recent: 3 } },
    });
    render(<OverviewView app={app} />);

    const line = screen.getByText('Current account').closest('li')!;
    expect(line.className).toContain('warn');
    expect(line.textContent).toBe(`Current account${why}${tag}`);
    expect(line.querySelectorAll('.ebs-badge')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Sync Current account' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Current account' }));
    expect(app.setDialog).toHaveBeenCalledWith({ kind: 'account', sessionId: 'session-1', uid: 'u1' });
  });

  it('does not spin on an account archived while the others sync', () => {
    render(
      <OverviewView
        app={appWith({ busy: 'all', connections: [bank({ accounts: [account({ absent: 'archived' })] })] })}
      />,
    );
    expect(document.querySelector('.ebs-acct .ebs-spin')).toBeNull();
  });

  it('says that the Wealthfolio account of one to link was deleted', () => {
    const accounts = [account({ accountId: undefined, absent: 'deleted' })];
    render(<OverviewView app={appWith({ connections: [bank({ accounts })] })} />);
    const line = screen.getByText('JANE DOE · EUR').closest('li')!;
    expect(line.textContent).toContain('Its Wealthfolio account was deleted · its transactions are not imported');
    expect(line.textContent).toContain('To link');
    expect(screen.getByRole('button', { name: 'Link JANE DOE · EUR to a Wealthfolio account' })).toBeTruthy();
  });

  it('leaves out an account the user left out of imports, and says how many of all the bank accounts it shows', () => {
    const left = (uid: string, name: string) => account({ uid, name, accountId: undefined, ignored: true });
    const connections = [
      bank({
        accounts: [
          account(),
          account({ uid: 'u2', name: 'SAVINGS', accountId: undefined }),
          left('u3', 'SHARES'),
          left('u4', 'PEA'),
          left('u5', 'A VERY LONG ACCOUNT NAME'),
        ],
      }),
    ];
    render(<OverviewView app={appWith({ connections })} />);

    expect(screen.getByText('France · 2 accounts of 5')).toBeTruthy();
    expect(screen.getByText('SAVINGS · EUR')).toBeTruthy();
    for (const name of ['SHARES', 'PEA', 'A VERY LONG ACCOUNT NAME']) {
      expect(document.body.textContent).not.toContain(name);
    }
    expect(screen.getByText('1 item needs attention')).toBeTruthy();
  });

  it('counts every account in the subtitle when none is left out, and the subtitle is no button', () => {
    render(<OverviewView app={appWith()} />);
    const meta = screen.getByText('France · 1 account');
    expect(meta.closest('button')).toBeNull();
  });

  it('numbers the accounts without a name among all of the bank, those left out included', () => {
    const connections = [
      bank({
        accounts: [
          account({ uid: 'u1', name: '', accountId: undefined, ignored: true }),
          account({ uid: 'u2', name: '', accountId: undefined }),
        ],
      }),
    ];
    render(<OverviewView app={appWith({ connections })} />);

    expect(screen.getByText('Unnamed account 2 · EUR')).toBeTruthy();
    expect(screen.queryByText('Unnamed account 1 · EUR')).toBeNull();
  });

  it('marks a paused account and does not sync it', () => {
    render(<OverviewView app={appWith({ connections: [bank({ accounts: [account({ syncEnabled: false })] })] })} />);

    expect(screen.getByText('Paused')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Sync Current account' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('OverviewView: the status band and its buttons', () => {
  it('leaves the band its filled Sync while every consent runs', () => {
    render(<OverviewView app={appWith()} />);

    expect(filled()).toEqual(['Sync']);
    expect(screen.getByRole('button', { name: 'Renew' }).className).toContain('ebs-link');
  });

  it('outlines Renew within 14 days of the end, the band keeping its filled Sync', () => {
    render(<OverviewView app={appWith({ connections: [bank({ validUntil: iso(NOW + 6 * DAY) })] })} />);

    expect(filled()).toEqual(['Sync']);
    expect(screen.getByRole('button', { name: 'Renew' }).className).toMatch(/^ebs-btn ebs-btn-sm$/);
  });

  it('makes Renew the one filled button once a consent has expired, even during a sync', () => {
    const connections = [
      bank({ validUntil: iso(NOW - 3 * DAY) }),
      bank({ sessionId: 'session-2', aspsp: { name: 'Demo Credit Union', country: 'DE' } }),
    ];
    const { rerender } = render(<OverviewView app={appWith({ connections })} />);

    expect(filled()).toEqual(['Renew']);
    expect(bandButton()!.textContent).toBe('Sync');

    rerender(<OverviewView app={appWith({ connections, busy: 'all' })} />);

    expect(filled()).toEqual(['Renew']);
    expect(bandButton()!.textContent).toBe('Syncing…');
    expect(bandButton()!.disabled).toBe(true);
  });

  it('fills the Renew of the first expired consent only, and outlines the others', () => {
    const connections = [
      bank({ validUntil: iso(NOW - 3 * DAY) }),
      bank({ sessionId: 'session-2', aspsp: { name: 'Demo Credit Union', country: 'DE' }, validUntil: iso(NOW - DAY) }),
    ];
    render(<OverviewView app={appWith({ connections })} />);

    expect(filled()).toEqual(['Renew']);
    const [first, second] = screen.getAllByRole('button', { name: 'Renew' });
    expect(first.className).toContain('ebs-btn-primary');
    expect(second.className).toMatch(/^ebs-btn ebs-btn-sm$/);
  });

  it('disables Sync only when nothing can sync', () => {
    render(<OverviewView app={appWith({ connections: [bank({ accounts: [account({ syncEnabled: false })] })] })} />);

    expect(bandButton()!.disabled).toBe(true);
  });

  it('renews the bank on its own page with Renew', () => {
    const app = appWith({ connections: [bank({ validUntil: iso(NOW - 3 * DAY) })] });
    render(<OverviewView app={app} />);

    fireEvent.click(screen.getByRole('button', { name: 'Renew' }));

    expect(app.renew).toHaveBeenCalledWith('session-1');
    expect(app.setDialog).not.toHaveBeenCalled();
  });
});

describe('OverviewView: what a sign-in brought', () => {
  it('tells it once in the band, in place of the last sync', () => {
    const arrival: Arrival = { kind: 'renewed', sessionId: 's1', bank: 'Demo Bank', linked: 0, toLink: 1, lost: [] };
    render(<OverviewView app={appWith({ arrival })} />);

    expect(document.querySelector('.ebs-band')!.textContent).toContain('Demo Bank reconnected. 1 account to link.');
  });
});

describe('OverviewView: the schedule in the band', () => {
  const MINUTE = 60_000;
  const schedule = (lastAutoRun: number | undefined) => {
    render(
      <OverviewView
        app={appWith({ lastAutoRun, settings: { ...DEFAULT_SETTINGS, autoSync: true, intervalHours: 6 } })}
      />,
    );
    return document.querySelector('.ebs-auto')?.textContent;
  };

  it('says the whole interval right after a sync, then rounds to the nearest hour', () => {
    expect(schedule(NOW)).toBe('Auto sync every 6 hours · next in 6 hours');
    cleanup();
    expect(schedule(NOW + 5_000)).toBe('Auto sync every 6 hours · next in 6 hours');
    cleanup();
    expect(schedule(NOW - 3_600_000)).toBe('Auto sync every 6 hours · next in 5 hours');
    cleanup();
    expect(schedule(NOW - 29 * MINUTE)).toBe('Auto sync every 6 hours · next in 6 hours');
    cleanup();
    expect(schedule(NOW - 31 * MINUTE)).toBe('Auto sync every 6 hours · next in 5 hours');
    cleanup();
    expect(schedule(NOW - 6 * 3_600_000 + 12 * MINUTE)).toBe('Auto sync every 6 hours · next in 12 minutes');
    cleanup();
    expect(schedule(NOW - 6 * 3_600_000 + 20_000)).toBe('Auto sync every 6 hours · next in 1 minute');
  });

  it('keeps the past as it was: the hour begun is not counted', () => {
    render(
      <OverviewView
        app={appWith({ connections: [bank({ accounts: [account({ lastSyncedAt: NOW - 59 * MINUTE })] })] })}
      />,
    );

    expect(document.body.textContent).toContain('59 minutes ago');
  });
});

describe('OverviewView: a failed sync', () => {
  const NAMES = new Map([
    ['wf1', 'Current account'],
    ['wf2', 'Joint account'],
    ['wf3', 'Card account'],
  ]);
  /** A linked account whose last sync failed for `cause`, with what Enable Banking answered, if anything. */
  const failing = (uid: string, cause: FailureCause, answer: Omit<StoredFailure, 'cause'> = {}): LinkedAccount =>
    account({
      uid,
      accountId: `wf${uid.slice(1)}`,
      lastResult: { at: NOW - 3_600_000, accountId: `wf${uid.slice(1)}`, failure: { cause, ...answer } },
    });
  const synced = (uid: string) => account({ uid, accountId: `wf${uid.slice(1)}` });
  const ASPSP = { status: 400, apiMessage: 'Error interacting with ASPSP' };
  const failedApp = (accounts: LinkedAccount[], over: Partial<BankSync> = {}) =>
    appWith({ connections: [bank({ accounts })], accountNames: NAMES, ...over });
  const details = () => screen.queryAllByRole('button', { name: 'Details' });

  it('tells the accounts and their cause in an alert, with Retry as the one filled button', () => {
    const app = failedApp([failing('u1', 'bank', ASPSP), failing('u2', 'bank', ASPSP), synced('u3')]);
    render(<OverviewView app={app} />);

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Could not sync 2 accounts: Example Bank (Current account and Joint account).');
    expect(alert.textContent).toContain('The bank did not answer, or refused the request.');
    expect(filled()).toEqual(['Retry']);
    expect(document.querySelector('.ebs-band .ebs-auto')).toBeNull();
    expect(screen.getAllByText('Not synced: the bank did not answer')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(app.sync).toHaveBeenCalledWith({}, 'manual');
  });

  it('folds what Enable Banking answered under Details, in the band only for the cause it tells', () => {
    render(<OverviewView app={failedApp([failing('u1', 'bank', ASPSP), synced('u2')])} />);

    expect(details()).toHaveLength(1);
    const [toggle] = details();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('error 400, Error interacting with ASPSP')).toBeNull();

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('error 400, Error interacting with ASPSP').tagName).toBe('CODE');
  });

  it('gives a line its own Details for a cause the band does not tell, and counts it in the band', () => {
    const app = failedApp([
      failing('u1', 'bank', ASPSP),
      failing('u2', 'rateLimit', { status: 429, apiMessage: 'Rate limit exceeded' }),
      synced('u3'),
    ]);
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('1 other account could not be synced: its line says why.');
    const line = screen.getByText('Not synced: too many requests').closest('li')!;
    expect(details()).toHaveLength(2);

    fireEvent.click(line.querySelector('button[aria-expanded]')!);

    expect(line.querySelector('code')!.textContent).toBe('error 429, Rate limit exceeded');
  });

  it('has no band button for too many requests: each line retries its own account', () => {
    render(<OverviewView app={failedApp([failing('u1', 'rateLimit'), synced('u2')])} />);

    expect(screen.getByRole('alert').textContent).toContain('The bank received too many requests. Try again later.');
    expect(bandButton()).toBeNull();
    expect(filled()).toEqual([]);
    expect((screen.getByRole('button', { name: 'Sync Current account' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('renews the bank from the band, its consent line in alert with an outlined Renew', () => {
    const app = failedApp([failing('u1', 'consent', { status: 422, apiMessage: 'Session is expired' })]);
    render(<OverviewView app={app} />);

    expect(screen.getByText('Consent expired or revoked')).toBeTruthy();
    expect(screen.getByText('Nothing is imported until it is renewed.')).toBeTruthy();
    expect(document.querySelector('.ebs-gauge')).toBeNull();
    expect(filled()).toEqual(['Renew']);
    const [band, line] = screen.getAllByRole('button', { name: 'Renew' });
    expect(band.className).toContain('ebs-band-btn');
    expect(line.className).toMatch(/^ebs-btn ebs-btn-sm$/);

    fireEvent.click(band);

    expect(app.renew).toHaveBeenCalledWith('session-1');
  });

  it('sends refused credentials to the settings, without a line of its own', () => {
    const app = failedApp([failing('u1', 'credentials', { status: 401, apiMessage: 'Unauthorized' })]);
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Enable Banking refuses your credentials');
    expect(screen.queryByText(/^Not synced/)).toBeNull();
    expect(filled()).toEqual(['Open settings']);

    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(app.setView).toHaveBeenCalledWith('settings');
  });

  it('sends an unreached Enable Banking to the add-ons, with no Details since nothing answered', () => {
    const app = failedApp([failing('u1', 'unreachable')]);
    render(<OverviewView app={app} />);

    expect(details()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Open Add-ons' }));

    expect(app.openAddons).toHaveBeenCalled();
  });

  it('offers Retry for Enable Banking unreached once the host is known to be approved', () => {
    const app = failedApp([failing('u1', 'unreachable')], { apiHost: { approved: true, readAt: NOW } });
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Could not reach Enable Banking');
    expect(screen.queryByRole('button', { name: 'Open Add-ons' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(app.sync).toHaveBeenCalledWith({}, 'manual');
  });

  it('tells a host known to be unapproved before any sync, pauses the schedule and keeps every line from syncing', () => {
    const app = failedApp([synced('u1')], {
      apiHost: { approved: false, readAt: NOW },
      settings: { ...DEFAULT_SETTINGS, autoSync: true },
    });
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Wealthfolio blocks the requests to Enable Banking');
    expect(screen.getByText('Paused: api.enablebanking.com not approved.')).toBeTruthy();
    expect(filled()).toEqual(['Open Add-ons']);
    expect((screen.getByRole('button', { name: 'Sync Current account' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Open Add-ons' }));
    expect(app.openAddons).toHaveBeenCalled();
  });

  it('shows no band for a refusal of the host recorded before the addon loaded with it approved', () => {
    const app = failedApp([failing('u1', 'hostNotApproved')], { apiHost: { approved: true, readAt: NOW } });
    render(<OverviewView app={app} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(filled()).toEqual(['Sync']);
  });

  it('tells missing credentials, pauses the schedule and keeps every line from syncing', () => {
    const app = failedApp([synced('u1')], { configured: false, settings: { ...DEFAULT_SETTINGS, autoSync: true } });
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Enable Banking credentials missing');
    expect(screen.getByText('Paused: Enable Banking credentials missing.')).toBeTruthy();
    expect(filled()).toEqual(['Open settings']);
    expect((screen.getByRole('button', { name: 'Sync Current account' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says nothing of the credentials before they are read', () => {
    render(<OverviewView app={failedApp([synced('u1')], { configured: undefined })} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(filled()).toEqual(['Sync']);
  });

  it('outlines the band button while the Renew of an expired consent is the filled one', () => {
    const connections = [
      bank({ validUntil: iso(NOW - 3 * DAY) }),
      bank({
        sessionId: 'session-2',
        aspsp: { name: 'Demo Credit Union', country: 'DE' },
        accounts: [failing('u2', 'bank', ASPSP)],
      }),
    ];
    render(<OverviewView app={appWith({ connections, accountNames: NAMES })} />);

    expect(bandButton()!.textContent).toBe('Retry');
    expect(filled()).toEqual(['Renew']);
  });

  it('shows a line syncing again, not failed, and keeps its own Details for later', () => {
    const accounts = [failing('u1', 'bank', ASPSP), synced('u2')];
    const { connections } = failedApp(accounts);
    render(<OverviewView app={failedApp(accounts, syncingApp(connections, { u1: { state: 'running' } }))} />);

    expect(screen.queryByText('Not synced: the bank did not answer')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('forgets credentials refused once Settings checked the saved ones', () => {
    const refused = [failing('u1', 'credentials', { status: 401, apiMessage: 'Unauthorized' })];
    const checked = {
      kid: 'app-id',
      name: 'My app',
      environment: 'SANDBOX',
      active: true,
      redirectUrls: [],
      checkedOn: '2026-12-11',
      checkedAt: NOW - 60_000,
    };
    render(<OverviewView app={failedApp(refused, { application: checked })} />);

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the Details of a line that is not syncing while another one does', () => {
    const accounts = [failing('u1', 'bank', ASPSP), failing('u2', 'bank', ASPSP)];
    const { connections } = failedApp(accounts);
    render(<OverviewView app={failedApp(accounts, syncingApp(connections, { u1: { state: 'running' } }))} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByText('Not synced: the bank did not answer')).toHaveLength(1);
    expect(details()).toHaveLength(1);
  });
});

describe('OverviewView: the history', () => {
  it('has no button while it holds four entries or fewer', () => {
    render(<OverviewView app={appWith({ log: [0, 1, 2, 3].map(entry) })} />);

    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Full history' })).toBeNull();
  });

  it('unfolds in place and folds back', () => {
    render(<OverviewView app={appWith({ log: [0, 1, 2, 3, 4, 5].map(entry) })} />);
    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(4);

    const toggle = screen.getByRole('button', { name: 'Full history' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);

    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(6);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Show less');
    expect(screen.queryByText('Only the 20 most recent are kept.')).toBeNull();

    fireEvent.click(toggle);
    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(4);
  });

  it('shows an entry once when the list unfolds while a new one pushes it out', () => {
    vi.useFakeTimers({ now: NOW });
    const log = [0, 1, 2, 3, 4].map(entry);
    const { rerender } = render(<OverviewView app={appWith({ log })} />);
    const newer: LogEntry = { ...entry(0), at: NOW, title: 'Run 0' };

    rerender(<OverviewView app={appWith({ log: [newer, ...log] })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Full history' }));

    expect(screen.getAllByText('Run 4')).toHaveLength(1);
    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(6);
  });

  it('says older entries are gone once the unfolded list is full', () => {
    render(<OverviewView app={appWith({ log: Array.from({ length: 20 }, (_, i) => entry(i)) })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Full history' }));

    expect(screen.getAllByText(/^Run \d+$/)).toHaveLength(20);
    expect(screen.getByText('Only the 20 most recent are kept.')).toBeTruthy();
  });
});

describe('OverviewView: transactions left out', () => {
  const LEFT_OUT = ['Wealthfolio refused 2 transactions.', '1 unreadable transaction was not imported.'];
  const connections = [
    bank({
      accounts: [
        account({
          lastSyncedAt: NOW,
          lastResult: { at: NOW, accountId: 'wf1', imported: 3, refused: 2, unreadable: 1 },
        }),
      ],
    }),
  ];

  it('are told on the line of their account, a block for each sentence, until it syncs again', () => {
    const { rerender } = render(<OverviewView app={appWith({ connections })} />);
    const line = screen.getByText(LEFT_OUT[0]!).closest('li')!;
    expect(line.textContent).toContain('JANE DOE');
    expect([...line.querySelectorAll('.ebs-sentence')].map((s) => s.textContent)).toEqual(LEFT_OUT);
    rerender(<OverviewView app={appWith(syncingApp(connections, { u1: { state: 'waiting' } }))} />);
    for (const sentence of LEFT_OUT) expect(screen.queryByText(sentence)).toBeNull();
  });
});

describe('OverviewView: while a sync runs', () => {
  const NAMES = new Map([
    ['wf1', 'Current account'],
    ['wf2', 'Joint account'],
    ['wf3', 'Card account'],
    ['wf4', 'Savings'],
  ]);
  const four = [1, 2, 3, 4].map((n) => account({ uid: `u${n}`, accountId: `wf${n}` }));
  const connections = [bank({ accounts: four })];
  const stats = Object.fromEntries(four.map(({ uid }) => [uid, { imported: 12, recent: 3 }]));
  const lineOf = (name: string) => screen.getByText(name).closest('li')!;
  const statusText = () => screen.getByRole('status').textContent;
  const app = (steps: Record<string, Step>, over: Partial<BankSync> = {}) =>
    appWith({ ...syncingApp(over.connections ?? connections, steps), stats, accountNames: NAMES, ...over });
  const mixed: Record<string, Step> = {
    u1: { state: 'done', imported: 2 },
    u2: { state: 'failed', failure: { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' } },
    u3: { state: 'running' },
    u4: { state: 'waiting' },
  };

  it('shows where each account stands, on its own line, and names it for a screen reader', () => {
    render(<OverviewView app={app(mixed)} />);

    for (const name of [
      'Current account: synced',
      'Joint account: not synced',
      'Card account: syncing',
      'Savings: waiting to sync',
    ]) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
    expect([...document.querySelectorAll('.ebs-acct .ebs-spin')].map((i) => i.closest('li'))).toEqual([
      lineOf('Card account'),
    ]);
    expect(lineOf('Current account').textContent).toContain('+2 · imported just now');
    expect(lineOf('Savings').textContent).toContain('12 transactions');
  });

  it('gives one reason for a failure, and leaves what Enable Banking answered for the end', () => {
    render(<OverviewView app={app(mixed)} />);

    const failed = lineOf('Joint account');
    expect(failed.classList.contains('bad')).toBe(true);
    expect(failed.textContent!.match(/Not synced/g)).toHaveLength(1);
    expect(failed.textContent).toContain('Not synced: the bank did not answer');
    expect(failed.textContent).not.toContain('ASPSP');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says only that an account did not sync for a cause that stops every bank, which the band tells at the end', () => {
    render(<OverviewView app={app({ u1: { state: 'failed', failure: { cause: 'credentials', status: 401 } } })} />);
    expect(screen.getByText('Not synced')).toBeTruthy();
  });

  it('keeps the total of an account that brought nothing', () => {
    render(<OverviewView app={app({ u1: { state: 'done', imported: 0 } })} />);

    expect(lineOf('Current account').textContent).toContain('12 transactions');
    expect(screen.queryByText(/imported just now/)).toBeNull();
  });

  it('counts the accounts done, a failure included, without announcing each one', () => {
    render(<OverviewView app={app(mixed)} />);

    const count = screen.getByText('2 accounts of 4 done');
    expect(count.closest('[aria-hidden="true"]')).toBeTruthy();
    expect(statusText()).toContain('Syncing');
    expect(screen.queryByText(/Previous sync|Not synced yet/)).toBeNull();
  });

  it('keeps the last sync in the band when a single account syncs', () => {
    render(<OverviewView app={app({ u1: { state: 'running' } })} />);

    expect(statusText()).toBe('SyncingNot synced yet');
    expect(document.querySelector('.ebs-band-m [aria-hidden="true"]')).toBeNull();
  });

  it('leaves alone the lines of the accounts it does not sync', () => {
    const paused = account({ uid: 'u2', accountId: 'wf2', syncEnabled: false });
    const list = [bank({ accounts: [four[0], paused] })];
    render(<OverviewView app={app({ u1: { state: 'running' }, u2: { state: 'waiting' } }, { connections: list })} />);

    expect(lineOf('Joint account').textContent).toContain('Paused');
    expect(screen.getByRole('button', { name: 'Sync Joint account' })).toBeTruthy();
    expect(screen.queryByText(/accounts? of/)).toBeNull();
  });

  it('keeps what an account brought from its end to 4 seconds after the sync, without a second motion', () => {
    vi.useFakeTimers({ now: NOW });
    const list = [bank({ accounts: four.slice(0, 2) })];
    const done: Record<string, Step> = { u1: { state: 'done', imported: 2 }, u2: { state: 'running' } };
    const { rerender } = render(<OverviewView app={app(done, { connections: list })} />);
    const told = screen.getByText('+2 · imported just now');
    act(() => void vi.advanceTimersByTime(90_000));
    expect(told.isConnected).toBe(true);

    const at = NOW + 90_000;
    const results = [
      bank({
        accounts: [
          { ...four[0], lastSyncedAt: NOW, lastResult: { at: NOW, accountId: 'wf1', imported: 2 } },
          { ...four[1], lastSyncedAt: at, lastResult: { at, accountId: 'wf2', imported: 0 } },
        ],
      }),
    ];
    const after = { u1: { imported: 14, recent: 3 }, u2: { imported: 12, recent: 3 } };
    rerender(<OverviewView app={app(done, { connections: results })} />);
    rerender(<OverviewView app={appWith({ connections: results, stats: after, accountNames: NAMES })} />);
    expect(told.isConnected).toBe(true);

    act(() => void vi.advanceTimersByTime(4_000));
    expect(told.isConnected).toBe(false);
    expect(screen.getByText('14 transactions')).toBeTruthy();
  });

  it.each<[string, Step]>([
    ['waits', { state: 'waiting' }],
    ['brought nothing', { state: 'done', imported: 0 }],
    ['failed', { state: 'failed', failure: { cause: 'bank' } }],
  ])('drops what the sync before just imported once a new one starts, on a line that %s', (_name, step) => {
    vi.useFakeTimers({ now: NOW });
    const at = (time: number, imported: number) => [
      bank({ accounts: [account({ lastSyncedAt: time, lastResult: { at: time, accountId: 'wf1', imported } })] }),
    ];
    const { rerender } = render(<OverviewView app={appWith({ connections: at(NOW - DAY, 1), stats })} />);
    rerender(<OverviewView app={appWith({ connections: at(NOW - 500, 3), stats })} />);
    expect(screen.getByText('+3 · imported just now')).toBeTruthy();

    rerender(<OverviewView app={app({ u1: step }, { connections: at(NOW - 500, 3) })} />);

    expect(screen.queryByText(/imported just now/)).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();

    // Nor does it come back once the new sync is over, within its 4 seconds.
    act(() => void vi.advanceTimersByTime(500));
    rerender(<OverviewView app={appWith({ connections: at(NOW + 500, 0), stats })} />);
    expect(screen.queryByText(/imported just now/)).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();
  });

  it('still shows where each account stands once the user is back on the page', () => {
    const { unmount } = render(<OverviewView app={app(mixed)} />);
    unmount();
    render(<OverviewView app={app(mixed)} />);

    expect(lineOf('Current account').textContent).toContain('+2 · imported just now');
    expect(screen.getByText('2 accounts of 4 done')).toBeTruthy();
  });
});

describe('OverviewView: what a sync just imported', () => {
  const synced = (at: number, imported: number) =>
    bank({ accounts: [account({ lastSyncedAt: at, lastResult: { at, accountId: 'wf1', imported } })] });

  it('shows nothing new at mount, even for a sync a moment ago', () => {
    vi.useFakeTimers({ now: NOW });
    render(
      <OverviewView
        app={appWith({ connections: [synced(NOW - 1_000, 3)], stats: { u1: { imported: 12, recent: 3 } } })}
      />,
    );

    expect(screen.queryByText(/imported just now/)).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();
  });

  it('shows what a sync imported for 4 seconds, then the total', () => {
    vi.useFakeTimers({ now: NOW });
    const stats = { u1: { imported: 12, recent: 3 } };
    const { rerender } = render(<OverviewView app={appWith({ connections: [synced(NOW - DAY, 2)], stats })} />);

    rerender(<OverviewView app={appWith({ connections: [synced(NOW - 500, 3)], stats })} />);

    expect(screen.getByText('+3 · imported just now')).toBeTruthy();
    expect(screen.queryByText('12 transactions')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(4_000);
    });

    expect(screen.queryByText('+3 · imported just now')).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();
  });

  it('brings the total back on time even when the list changes meanwhile', () => {
    vi.useFakeTimers({ now: NOW });
    const stats = { u1: { imported: 12, recent: 3 } };
    const { rerender } = render(<OverviewView app={appWith({ connections: [synced(NOW - DAY, 2)], stats })} />);
    rerender(<OverviewView app={appWith({ connections: [synced(NOW - 500, 3)], stats })} />);

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    rerender(<OverviewView app={appWith({ connections: [synced(NOW - 500, 3)], stats })} />);
    act(() => {
      vi.advanceTimersByTime(3_000);
    });

    expect(screen.queryByText('+3 · imported just now')).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();
  });
});

describe('OverviewView: what two syncs in a row imported', () => {
  const result = (uid: string, accountId: string, at: number, imported: number) =>
    account({ uid, accountId, lastSyncedAt: at, lastResult: { at, accountId, imported } });
  const twoAccounts = (a: LinkedAccount, b: LinkedAccount) => [bank({ accounts: [a, b] })];
  const stats = { u1: { imported: 12, recent: 3 }, u2: { imported: 40, recent: 1 } };

  it('keeps each account on its own 4 seconds', () => {
    vi.useFakeTimers({ now: NOW });
    const oldA = result('u1', 'wf1', NOW - DAY, 1);
    const oldB = result('u2', 'wf2', NOW - DAY, 1);
    const { rerender } = render(<OverviewView app={appWith({ connections: twoAccounts(oldA, oldB), stats })} />);

    const newA = result('u1', 'wf1', NOW - 500, 3);
    rerender(<OverviewView app={appWith({ connections: twoAccounts(newA, oldB), stats })} />);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    const newB = result('u2', 'wf2', NOW + 1_500, 5);
    rerender(<OverviewView app={appWith({ connections: twoAccounts(newA, newB), stats })} />);

    expect(screen.getByText('+3 · imported just now')).toBeTruthy();
    expect(screen.getByText('+5 · imported just now')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(screen.queryByText('+3 · imported just now')).toBeNull();
    expect(screen.getByText('12 transactions')).toBeTruthy();
    expect(screen.getByText('+5 · imported just now')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(screen.queryByText('+5 · imported just now')).toBeNull();
    expect(screen.getByText('40 transactions')).toBeTruthy();
  });
});

describe('OverviewView: with no bank', () => {
  it('sends to the settings while the credentials are missing', () => {
    const app = appWith({ connections: [], configured: false });
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Enable Banking credentials missing');
    expect(screen.getByRole('alert').textContent).toContain('No bank can be connected.');
    expect(screen.getAllByText(/credentials/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));

    expect(app.setView).toHaveBeenCalledWith('settings');
    expect(filled()).toEqual(['Open settings']);
  });

  it('tells a host not approved once, in the band, with the way to approve it', () => {
    const app = appWith({ connections: [], apiHost: { approved: false, readAt: 1 } });
    render(<OverviewView app={app} />);

    expect(screen.getByRole('alert').textContent).toContain('Wealthfolio blocks the requests to Enable Banking');
    expect(filled()).toEqual(['Open Add-ons']);
    expect(document.querySelector('.ebs-empty button')).toBeNull();
    expect(document.querySelector('.ebs-empty')!.textContent).toContain('Connect a first bank');
  });

  it('says nothing is missing while the credentials and the address are read', () => {
    render(
      <OverviewView app={appWith({ connections: [], configured: undefined, redirectUrl: '', savedUnread: true })} />,
    );

    expect(screen.queryByText(/missing/)).toBeNull();
    expect(filled()).toEqual(['Add a bank']);
  });

  it('sends to Settings when the credentials could not be read', () => {
    render(<OverviewView app={appWith({ connections: [], configured: undefined, credentialsUnread: true })} />);

    expect(screen.getByText('The saved credentials could not be read.')).toBeTruthy();
    expect(filled()).toEqual(['Open settings']);
  });

  it('sends to the settings while the return address is missing', () => {
    render(<OverviewView app={appWith({ connections: [], redirectUrl: '' })} />);

    expect(screen.getByText('Enable Banking return address is missing.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open settings' })).toBeTruthy();
  });

  it('asks for a first bank, or for a bank again once a sync took place', () => {
    const app = appWith({ connections: [] });
    const { rerender } = render(<OverviewView app={app} />);

    expect(screen.getByText('Connect a first bank to import its transactions into Wealthfolio.')).toBeTruthy();
    expect(screen.getByText('No bank connected', { selector: 'h2' })).toBeTruthy();
    expect(filled()).toEqual(['Add a bank']);
    fireEvent.click(screen.getByRole('button', { name: 'Add a bank' }));
    expect(app.setView).toHaveBeenCalledWith('add');

    rerender(<OverviewView app={appWith({ connections: [], log: [entry(0)] })} />);

    const again = document.querySelector('.ebs-empty p')!;
    expect(again.textContent).toBe(
      'Transactions already imported stay in Wealthfolio. Connect a bank to resume importing.',
    );
    expect([...again.querySelectorAll('.ebs-sentence')].map((s) => s.textContent)).toEqual([
      'Transactions already imported stay in Wealthfolio.',
      'Connect a bank to resume importing.',
    ]);
  });
});

describe('OverviewView: the setup set aside', () => {
  const CHECKED = {
    kid: 'app-1',
    name: 'Demo',
    environment: 'PRODUCTION' as const,
    active: true,
    redirectUrls: ['https://example.test/return'],
    checkedOn: '2026-12-14',
  };
  const setAside = (over: Partial<BankSync> = {}) =>
    appWith({ setupUnfinished: true, application: CHECKED, connections: [], ...over });
  const card = () => document.querySelector('.ebs-aside');

  it('tells how far it went above the band, and Continue leads to the first step to do', () => {
    const app = setAside();
    render(<OverviewView app={app} />);

    expect(card()!.nextElementSibling!.className).toContain('ebs-band');
    expect(card()!.textContent).toContain('Getting started · 2 of 4');
    expect(card()!.textContent).toContain('You set the setup aside. It picks up where you left off.');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(app.openGuide).toHaveBeenLastCalledWith(3);
  });

  it('waits for a sync under way, whose accounts the import would ask for again', () => {
    const connections = [bank()];
    const { rerender } = render(<OverviewView app={setAside({ connections, busy: 'all' })} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);

    rerender(<OverviewView app={setAside({ connections })} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(false);
  });

  it('is not there once the setup is over', () => {
    render(<OverviewView app={setAside({ setupUnfinished: false })} />);

    expect(card()).toBeNull();
  });

  it('warns that the whole history is only given for a while, for the first hour alone', () => {
    const at = (ago: number) => setAside({ connections: [bank({ consentStart: iso(NOW - ago) })] });
    const { rerender } = render(<OverviewView app={at(20 * 60_000)} />);
    expect(card()!.textContent).toContain('Many banks give their whole history only for about an hour');

    rerender(<OverviewView app={at(61 * 60_000)} />);
    expect(card()!.textContent).not.toContain('Many banks');
  });

  it('warns of it with every account paused too, as Continue leads to resuming them', () => {
    const paused = bank({ consentStart: iso(NOW - 20 * 60_000), accounts: [account({ syncEnabled: false })] });
    render(<OverviewView app={setAside({ connections: [paused] })} />);
    expect(card()!.textContent).toContain('Many banks give their whole history only for about an hour');
  });

  it.each<[string, Partial<BankSync>]>([
    ['no bank', {}],
    ['nothing saved', { configured: false, application: undefined, redirectUrl: '' }],
    ['no credentials', { configured: false, application: undefined }],
    ['no return address', { redirectUrl: '' }],
    ['a host not approved', { apiHost: { approved: false, readAt: 1 } }],
    ['accounts never synced', { connections: [bank()] }],
    ['a sync under way', { connections: [bank()], busy: 'all' }],
    ['a consent expired', { connections: [bank({ validUntil: iso(NOW - DAY) })] }],
    [
      'a sync that failed',
      {
        connections: [
          bank({
            accounts: [
              account({ lastResult: { at: NOW - 60_000, accountId: 'wf1', failure: { cause: 'bank', status: 400 } } }),
            ],
          }),
        ],
      },
    ],
    [
      'a consent the bank revoked',
      {
        connections: [
          bank({ accounts: [account({ lastResult: { at: NOW, accountId: 'wf1', failure: { cause: 'consent' } } })] }),
        ],
      },
    ],
    ['a sign-in left waiting', { waiting: [{ state: 's1', at: NOW, bank: { name: 'Demo Bank', country: 'FR' } }] }],
  ])('has the one filled button of the page with %s', (_, over) => {
    render(<OverviewView app={setAside(over)} />);

    expect(filled()).toEqual(['Continue']);
  });

  it('tells what blocks once: the host in the band, missing credentials there too, without a button', () => {
    const { rerender } = render(<OverviewView app={setAside({ apiHost: { approved: false, readAt: 1 } })} />);
    expect(bandButton()!.textContent).toBe('Open Add-ons');
    expect(document.querySelector('.ebs-empty button')).toBeNull();

    rerender(<OverviewView app={setAside({ configured: false, application: undefined })} />);
    expect(screen.getAllByText('Enable Banking credentials are missing.')).toHaveLength(1);
    expect(document.querySelector('.ebs-band')!.textContent).toContain('Enable Banking credentials are missing.');
    expect(bandButton()).toBeNull();
    expect(document.querySelector('.ebs-empty button')).toBeNull();

    rerender(<OverviewView app={setAside({ redirectUrl: '' })} />);
    expect(screen.getAllByText('Enable Banking return address is missing.')).toHaveLength(1);
    expect(document.querySelector('.ebs-empty button')).toBeNull();
  });
});

describe('OverviewView: accounts linked that never synced', () => {
  it('says no sync took place, with the schedule and a filled Sync once the setup is over', () => {
    render(<OverviewView app={appWith()} />);

    const band = document.querySelector('.ebs-band')!;
    expect(band.textContent).toContain('No sync yet');
    expect(band.textContent).toContain('The account is linked, nothing is imported yet.');
    expect(band.querySelector('.ebs-auto')).not.toBeNull();
    expect(filled()).toEqual(['Sync']);
  });

  it('does not say nothing is imported beside the total of an account linked again', () => {
    render(<OverviewView app={appWith({ stats: { u1: { imported: 79, recent: 0 } } })} />);

    expect(document.body.textContent).not.toContain('nothing is imported yet');
  });
});

describe('OverviewView: an account Spending does not track', () => {
  const untracked = (id?: string) => (id === 'wf1' ? msg('spending.untracked') : null);

  it('puts a button that opens the Spending tracker next to the tag, named by the account', () => {
    const app = appWith({ warningFor: untracked, openSpending: vi.fn(async () => {}) });
    render(<OverviewView app={app} />);

    expect(screen.getByText('Not tracked by Spending')).toBeTruthy();
    const button = screen.getByRole('button', { name: "Open Wealthfolio's Spending tracker, for Current account" });
    expect(button.textContent).toBe('Open Spending tracker');
    expect(button.className).toBe('ebs-btn ebs-btn-sm');
    expect(button.querySelector('svg')).toBeNull();
    expect(filled()).toEqual(['Sync']);

    fireEvent.click(button);
    expect(app.openSpending).toHaveBeenCalledTimes(1);
  });

  it('shows no button for a tracked account', () => {
    render(<OverviewView app={appWith({ openSpending: vi.fn(async () => {}) })} />);

    expect(screen.queryByRole('button', { name: /Spending tracker/ })).toBeNull();
  });
});

describe('OverviewView: the consent line', () => {
  it('puts what an ending consent means on a line of its own, under its date', () => {
    render(<OverviewView app={appWith({ connections: [bank({ validUntil: '2026-12-24T10:00:00Z' })] })} />);

    expect(screen.getByText('Until Dec 24, 2026')).toBeTruthy();
    expect(screen.getByText('After that, nothing is imported.')).toBeTruthy();
  });

  it('puts what an expired consent means on a line of its own, under its date', () => {
    render(<OverviewView app={appWith({ connections: [bank({ validUntil: '2026-12-12T10:00:00Z' })] })} />);

    expect(screen.getByText('Ended on Dec 12, 2026')).toBeTruthy();
    expect(screen.getByText('Since then, nothing is imported.')).toBeTruthy();
  });

  it('says only the date of a consent that runs, with Renew as a small link', () => {
    render(
      <OverviewView app={appWith({ connections: [bank({ accounts: [account({ lastSyncedAt: NOW - DAY })] })] })} />,
    );

    expect(screen.queryByText(/nothing is imported/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Renew' }).className).toBe('ebs-link ebs-renew');
  });
});

describe('OverviewView: the last sync of an account not up to date', () => {
  const HOUR = 3_600_000;
  const failedAt = (over: Partial<LinkedAccount> = {}) =>
    account({
      lastSyncedAt: NOW - 7 * HOUR - 1000,
      lastResult: { at: NOW - HOUR, accountId: 'wf1', failure: { cause: 'bank' } },
      ...over,
    });
  // ICU may put a no-break space between a number and its unit.
  const last = () => document.querySelector('.ebs-last')?.textContent?.replace(/\s/g, ' ');

  it('tells a failed account when it last succeeded', () => {
    render(<OverviewView app={appWith({ connections: [bank({ accounts: [failedAt()] })] })} />);

    expect(last()).toBe('Last success 7 hr. ago');
    expect(document.querySelector('.ebs-acct.has-last')).toBeTruthy();
  });

  it('tells a paused account, or one of an expired consent, when it last synced', () => {
    const paused = account({ syncEnabled: false, lastSyncedAt: NOW - 12 * DAY - HOUR });
    const { rerender } = render(<OverviewView app={appWith({ connections: [bank({ accounts: [paused] })] })} />);

    expect(last()).toBe('Synced 12 days ago');

    const ended = bank({ validUntil: iso(NOW - 2 * DAY), accounts: [account({ lastSyncedAt: NOW - 3 * DAY })] });
    rerender(<OverviewView app={appWith({ connections: [ended] })} />);

    expect(last()).toBe('Synced 3 days ago');
  });

  it('says nothing on an account up to date', () => {
    render(
      <OverviewView app={appWith({ connections: [bank({ accounts: [account({ lastSyncedAt: NOW - HOUR })] })] })} />,
    );

    expect(last()).toBeUndefined();
    expect(document.querySelector('.has-last')).toBeNull();
  });

  it('says nothing on a line while it syncs again', () => {
    const connections = [bank({ accounts: [failedAt()] })];
    render(<OverviewView app={appWith(syncingApp(connections, { u1: { state: 'running' } }))} />);

    expect(last()).toBeUndefined();
  });
});

describe('OverviewView: the bank cards', () => {
  const second = bank({ sessionId: 'session-2', aspsp: { name: 'Demo Credit Union', country: 'DE' } });

  it('marks a single bank, whose card takes the whole column, and keeps the banks in their order', () => {
    const { rerender } = render(<OverviewView app={appWith()} />);

    expect(document.querySelector('.ebs-ov-banks.ebs-n1')).toBeTruthy();

    rerender(<OverviewView app={appWith({ connections: [second, bank()] })} />);

    expect(document.querySelector('.ebs-ov-banks.ebs-n1')).toBeNull();
    expect([...document.querySelectorAll('.ebs-bank h2')].map((h) => h.textContent)).toEqual([
      'Demo Credit Union',
      'Example Bank',
    ]);
  });
});

describe('OverviewView: sentences set as blocks', () => {
  it('sets each sentence of the band as a block of its own', () => {
    const failed = account({ lastResult: { at: NOW - 3_600_000, accountId: 'wf1', failure: { cause: 'rateLimit' } } });
    render(<OverviewView app={appWith({ connections: [bank({ accounts: [failed] })] })} />);

    const blocks = [...screen.getByRole('alert').querySelectorAll('.ebs-sentence')].map((s) => s.textContent);
    expect(blocks).toContain('The bank received too many requests.');
    expect(blocks).toContain('Try again later.');
  });
});

describe('OverviewView: sign-ins left waiting', () => {
  const waiting = [{ state: 's1', at: NOW - 60_000, bank: { name: 'Demo Bank', country: 'FR' } }];

  it('tells them first in the banks column, never in the band', () => {
    render(<OverviewView app={appWith({ waiting })} />);

    const column = document.querySelector('.ebs-ov-banks')!;
    expect(column.firstElementChild!.className).toContain('ebs-pending');
    expect(column.firstElementChild!.textContent).toContain(
      "A sign-in to Demo Bank is still waiting for the bank's answer.",
    );
    expect(document.querySelector('.ebs-band')!.textContent).not.toContain('Demo Bank');
    expect(filled()).toEqual(['Sync']);
  });

  it('tells them with no bank connected yet, above the empty card', () => {
    render(<OverviewView app={appWith({ connections: [], waiting })} />);

    const column = document.querySelector('.ebs-ov-banks')!;
    expect(column.firstElementChild!.className).toContain('ebs-pending');
    expect(column.querySelector('.ebs-empty')).not.toBeNull();
  });
});

describe('OverviewView: nothing moves as the page opens', () => {
  it('shows the saved schedule without sliding there from the default, and keeps the focus', async () => {
    const toggle = () => screen.getByRole('switch', { name: 'Sync automatically' });
    const still = () => toggle().closest('.ebs-still') !== null;
    const app = appWith({ settingsLoaded: false });
    const view = render(<OverviewView app={app} />);
    act(() => toggle().focus());
    expect(still()).toBe(true);
    const settings = { ...DEFAULT_SETTINGS, autoSync: true };
    view.rerender(<OverviewView app={{ ...app, settings, settingsLoaded: true } as BankSync} />);

    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(toggle());
    await waitFor(() => expect(still()).toBe(false));
  });

  it('draws the one icon of the band', () => {
    render(<OverviewView app={appWith()} />);
    expect(document.querySelectorAll('.ebs-band-ic svg')).toHaveLength(1);
  });
});
