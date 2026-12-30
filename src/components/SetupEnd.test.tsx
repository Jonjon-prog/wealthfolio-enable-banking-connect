// @vitest-environment jsdom
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { importLines, NO_STARTS, type FirstImport, type ImportProgress } from '../lib/first-import';
import { msg } from '../lib/message';
import type { Connection, LinkedAccount } from '../lib/state';
import { BankSyncApp } from '../pages/BankSyncApp';
import { installTestI18n } from '../test-utils/i18n';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const RELAY = 'https://example.com/wf-callback';
const BANK: Connection = {
  sessionId: 'session-1',
  aspsp: { name: 'Demo Bank', country: 'FR' },
  validUntil: '2027-05-01T00:00:00Z',
  accounts: ['1', '2', '3'].map((n) => ({
    uid: `uid-${n}`,
    name: `ACCOUNT ${n}`,
    currency: 'EUR',
    accountId: `wf-${n}`,
    lastSyncedAt: NOW,
  })),
};
const done = (imported: number, duplicates = 0): ImportProgress => ({ state: 'done', imported, duplicates });
const over = (...progress: ImportProgress[]): FirstImport => ({
  stage: 'over',
  lines: importLines([BANK]).map((line, i) => ({ ...line, progress: progress[i] })),
});

/** The hook, whose state a test changes as the host or another tab would. */
const store = vi.hoisted(() => ({ app: {} as object, listeners: new Set<() => void>() }));
vi.mock('../hooks/useBankSync', () => ({
  useBankSync: () =>
    useSyncExternalStore(
      (listener) => {
        store.listeners.add(listener);
        return () => store.listeners.delete(listener);
      },
      () => store.app,
    ),
}));
const update = (over: Partial<BankSync>) => {
  store.app = { ...store.app, ...over };
  store.listeners.forEach((listener) => listener());
};

const finishImport = vi.fn((end?: 'shown' | 'told') => {
  const lines = (store.app as BankSync).firstImport?.lines ?? [];
  const imported = lines.some(({ progress }) => progress.state === 'done');
  update({
    view: 'overview',
    guideOpen: false,
    reopened: false,
    firstImport: undefined,
    ...(end === 'told' &&
      imported && {
        arrival: {
          kind: 'ready',
          ending: {
            total: lines.reduce((sum, { progress: p }) => sum + (p.state === 'done' ? p.imported : 0), 0),
            known: false,
            accounts: [],
          },
        },
      }),
  });
});

let calm = false;
let hidden = false;
/** The accounts jsdom, which lays nothing out, is told to be on screen. */
let onScreen: string[] = [];

beforeAll(() => installTestI18n());

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
  });
  calm = false;
  hidden = false;
  onScreen = ['ACCOUNT 1', 'ACCOUNT 2', 'ACCOUNT 3'];
  window.innerWidth = 1024;
  window.innerHeight = 768;
  finishImport.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: calm && query.includes('reduce') }));
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const line = this.closest('.ebs-acct');
    const seen = this.matches('.ebs-cnt') && onScreen.some((name) => line?.textContent?.includes(name));
    return seen ? new DOMRect(500, 100, 80, 20) : new DOMRect(0, 0, 0, 0);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const page = (visit: unknown) => <BankSyncApp ctx={{} as AddonContext} search="" visit={visit} />;

function open(progress: ImportProgress[], overrides: Partial<BankSync> = {}) {
  store.app = {
    view: 'guide',
    guideOpen: true,
    guide: 4,
    flow: { step: 'choose' },
    configured: true,
    savedAppId: 'app-1',
    application: { kid: 'app-1', active: true, redirectUrls: [RELAY], checkedOn: '2026-12-14', checkedAt: 1 },
    redirectUrl: RELAY,
    connections: [BANK],
    accounts: [],
    accountNames: new Map(),
    spending: null,
    settings: { autoSync: false, intervalHours: 6, rewrites: [] },
    settingsLoaded: true,
    now: NOW,
    log: [],
    waiting: [],
    leftOpen: [],
    dialog: null,
    busy: null,
    progress: [],
    stats: Object.fromEntries(
      progress.map((p, i) => [
        `uid-${i + 1}`,
        { imported: p.state === 'done' ? p.imported + p.duplicates : 0, recent: 0 },
      ]),
    ),
    warningFor: () => null,
    setView: vi.fn(),
    finishImport,
    firstImport: over(...progress),
    api: { toast: {} },
    ...overrides,
  };
  return render(page('first'));
}

const finish = () => fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const cover = () => document.querySelector<HTMLElement>('.ebs-end');
const pills = () => [...document.querySelectorAll('.ebs-end-pill')].map((p) => p.textContent);
const counts = () => [...document.querySelectorAll('.ebs-ov .ebs-cnt')].map((c) => c.textContent);
const said = () => document.querySelector('.ebs > [role="status"]')!.textContent;
const overview = () => document.querySelector<HTMLElement>('.ebs-ov');
const whole = ['79 transactions', '0 transactions', '49 transactions'];

/** The overview as it always is: nothing over it, its numbers whole, usable, and the focus on its title. */
function expectOverview(numbers = whole) {
  expect(cover()).toBeNull();
  expect(document.querySelector('.ebs-end-bg')).toBeNull();
  expect(overview()!.hasAttribute('inert')).toBe(false);
  expect(counts()).toEqual(numbers);
  expect(finishImport).toHaveBeenCalledTimes(1);
}

describe('the end of the setup guide', () => {
  it('covers the guide, says what came, then opens on the overview whose numbers go up, in three seconds', async () => {
    open([done(79), done(0), done(49)]);
    expect(cover()).toBeNull();
    finish();
    expect(cover()).not.toBeNull();
    expect(overview()).toBeNull();
    expect(document.querySelector('.ebs-guide')!.hasAttribute('inert')).toBe(true);

    await wait(700);
    expect(finishImport).toHaveBeenCalledWith('shown');
    expect(cover()!.textContent).toContain("You're all set · 128 transactions");
    expect(pills()).toEqual(['+79', '+49']);
    expect(overview()!.hasAttribute('inert')).toBe(true);
    expect(counts()).toEqual(['0 transactions', '0 transactions', '0 transactions']);

    await wait(550 + 1_200);
    const [first, , third] = counts().map((c) => parseInt(c!));
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(79);
    // What a pill lost, its account has.
    expect(pills()).toEqual([`+${79 - first}`, `+${49 - third}`]);

    await wait(549);
    expect(cover()).not.toBeNull();
    await wait(1);
    expectOverview();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('adds what came to what the account already had', async () => {
    open([done(10, 5), done(0), done(0)]);
    finish();
    await wait(700);
    expect(counts()[0]).toBe('5 transactions');
    await wait(2_300);
    expect(counts()[0]).toBe('15 transactions');
  });

  it('gives both lines of one Wealthfolio account the same number', async () => {
    const shared = { ...BANK, accounts: BANK.accounts.map((a) => ({ ...a, accountId: 'wf-1' })) };
    const total = { imported: 15, recent: 0 };
    const lines = importLines([shared]).map((line, i) => ({ ...line, progress: done([10, 5, 0][i]) }));
    open([], {
      connections: [shared],
      stats: { 'uid-1': total, 'uid-2': total, 'uid-3': total },
      firstImport: { stage: 'over', lines },
    });
    finish();
    await wait(2_600);
    expect(new Set(counts()).size).toBe(1);
    await wait(400);
    expect(counts()).toEqual(Array(3).fill('15 transactions'));
  });

  it('leaves whole the number of an account off the screen, whose transactions join the last pill', async () => {
    onScreen = ['ACCOUNT 1'];
    open([done(79), done(0), done(49)]);
    finish();
    await wait(700);
    expect(pills()).toEqual(['+79', '+49']);
    expect(document.querySelectorAll('.ebs-end-pill.own')).toHaveLength(1);
    expect(counts()).toEqual(['0 transactions', '0 transactions', '49 transactions']);
  });

  it('shows no pill when nothing came, and says why', async () => {
    open([done(0), done(0), done(0)]);
    finish();
    await wait(700);
    expect(cover()!.textContent).toBe("You're all set · 0 transactions for now");
    expect(pills()).toEqual([]);
    await wait(1_000);
    expect(cover()!.classList).not.toContain('open');
    await wait(1_300);
    expectOverview(['0 transactions', '0 transactions', '0 transactions']);
  });

  it('never says 0 transactions when Wealthfolio already had them all', async () => {
    open([done(0, 79), done(0), done(0, 49)]);
    finish();
    await wait(700);
    expect(cover()!.textContent).toBe("You're all set Everything was already in Wealthfolio.");
    expect(counts()).toEqual(whole);
  });

  it('says the sentence once to a screen reader, without the pills nor the countdown', async () => {
    open([done(79), done(0), done(49)]);
    expect(said()).toBe('');
    finish();
    expect(said()).toBe("You're all set · 128 transactions");
    await wait(2_500);
    expect(said()).toBe("You're all set · 128 transactions");
    expect(cover()!.querySelector('[aria-hidden="true"]')!.textContent).toBe(cover()!.textContent);
    await wait(500);
    expect(said()).toBe('');
  });

  it('stays over the guide for a double-click on Finish', () => {
    open([done(79), done(0), done(49)]);
    finish();
    fireEvent.click(cover()!, { detail: 2 });
    expect(cover()).not.toBeNull();
  });

  // Before the overview is under the screen, then once it opens.
  describe.each([300, 900, 2_300])('cut short after %i ms', (at) => {
    const start = async () => {
      const shown = open([done(79), done(0), done(49)]);
      finish();
      await wait(at);
      return shown;
    };

    it.each([
      ['a click', () => fireEvent.click(cover()!, { detail: 1 })],
      ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
      [
        'a new width',
        () => {
          window.innerWidth = 0;
          fireEvent(window, new Event('resize'));
        },
      ],
      [
        'a new height',
        () => {
          window.innerHeight = 900;
          fireEvent(window, new Event('resize'));
        },
      ],
      [
        'the page hidden',
        () => {
          hidden = true;
          fireEvent(document, new Event('visibilitychange'));
        },
      ],
      ['a sync that starts', () => act(() => update({ busy: 'all' }))],
      [
        'a consent another tab could not close',
        () => {
          const consent = { sessionId: 's', bank: { name: 'Demo Bank', country: 'FR' }, validUntil: '2099-01-01' };
          act(() => update({ leftOpen: [consent] }));
        },
      ],
    ])('by %s, shows the overview at once', async (_by, cut) => {
      await start();
      cut();
      expectOverview();
      expect(document.querySelector('.land')).toBeNull();
      // Nothing left behind plays later.
      await wait(5_000);
      expectOverview();
    });

    it('by a bank removed in another tab, shows what is left', async () => {
      await start();
      act(() => update({ connections: [{ ...BANK, accounts: BANK.accounts.slice(0, 1) }] }));
      expectOverview(['79 transactions']);
    });

    it('by a total an auto sync changed, shows the new one', async () => {
      await start();
      const { stats } = store.app as BankSync;
      act(() => update({ stats: { ...stats, 'uid-1': { imported: 80, recent: 0 } } }));
      expectOverview(['80 transactions', '0 transactions', '49 transactions']);
    });

    // Read again when the user comes back: a longer name or a tag can move the lines.
    it.each<[string, Partial<BankSync>]>([
      ['an account renamed in Wealthfolio', { accountNames: new Map([['wf-1', 'A much longer name']]) }],
      [
        'an account Spending no longer tracks',
        { warningFor: (id) => (id === 'wf-3' ? msg('spending.untracked') : null) },
      ],
    ])('by %s', async (_by, change) => {
      await start();
      act(() => update(change));
      expectOverview();
    });

    it('not by a read that changes nothing on the overview', async () => {
      await start();
      act(() => update({ accountNames: new Map([['wf-elsewhere', 'Savings']]), warningFor: () => null }));
      expect(cover()).not.toBeNull();
    });

    it('by the page shown again by Wealthfolio', async () => {
      const { rerender } = await start();
      rerender(page('again'));
      expectOverview();
    });
  });

  // React renders the end of a hidden page a moment later, and a timer can come in between.
  it.each([
    ['the message', 0, 700],
    ['the opening', 700, 550],
  ])('stays whole when the page is hidden just before %s', async (_step, at, next) => {
    open([done(79), done(0), done(49)]);
    finish();
    await wait(at);
    await act(async () => {
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(next);
    });
    expectOverview();
    expect(document.querySelector('.land')).toBeNull();
    await wait(5_000);
    expectOverview();
  });

  it.each([
    ['at its end', false, () => wait(3_000)],
    ['cut short over the guide', false, async () => void fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['where nothing may move', true, async () => {}],
  ])('shows the overview from its top, %s', async (_when, still, end) => {
    calm = still;
    const { container } = open([done(79), done(0), done(49)]);
    container.scrollTop = 400;
    finish();
    await end();
    expectOverview();
    expect(container.scrollTop).toBe(0);
  });

  it('opens at its top another page that cuts it short, and leaves it the focus', async () => {
    const { container } = open([done(79), done(0), done(49)]);
    container.scrollTop = 400;
    finish();
    await wait(300);
    const title = vi.spyOn(HTMLHeadingElement.prototype, 'focus');
    act(() => update({ view: 'settings', guideOpen: false }));
    expect(container.scrollTop).toBe(0);
    expect(title).not.toHaveBeenCalled();
  });

  it('keeps the focus where the user is, elsewhere in Wealthfolio', async () => {
    open([done(79), done(0), done(49)]);
    finish();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    await wait(3_000);
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('leaves the focus alone on the next overview when another page cut it short', async () => {
    open([done(79), done(0), done(49)]);
    finish();
    await wait(300);
    act(() => update({ view: 'settings', guideOpen: false }));
    expect(cover()).toBeNull();
    expect(finishImport).not.toHaveBeenCalled();
    act(() => update({ view: 'overview' }));
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('ends even when no frame comes, as on a page the host holds back', async () => {
    vi.stubGlobal('requestAnimationFrame', () => 0);
    open([done(79), done(0), done(49)]);
    finish();
    await wait(3_000);
    expectOverview();
  });

  it('lights up the lines that received something, then nothing is left of it', async () => {
    open([done(79), done(0), done(49)]);
    finish();
    await wait(1_300);
    expect(document.querySelectorAll('.ebs-acct.land')).toHaveLength(2);
    await wait(2_600);
    expect(document.querySelector('.land')).toBeNull();
  });

  it('plays only from Finish: not on View transactions, nor when the overview shows again', async () => {
    open([done(79), done(0), done(49)]);
    fireEvent.click(screen.getByRole('button', { name: 'View transactions' }));
    expect(cover()).toBeNull();
    act(() => update({ view: 'overview', guideOpen: false, firstImport: undefined }));
    expect(cover()).toBeNull();
    act(() => update({ view: 'settings' }));
    act(() => update({ view: 'overview' }));
    expect(cover()).toBeNull();
  });

  it('plays nothing after a partial failure', () => {
    open([done(79), { state: 'failed', failure: { cause: 'bank' } }, done(49)]);
    finish();
    expect(cover()).toBeNull();
    expect(finishImport).toHaveBeenCalledWith();
  });

  describe('where nothing may move', () => {
    beforeEach(() => {
      calm = true;
    });

    it('only fades the overview in, and tells it in the band', () => {
      open([done(79), done(0), done(49)]);
      finish();
      expect(finishImport).toHaveBeenCalledWith('told');
      expectOverview();
      expect(overview()!.classList).toContain('calm');
      expect(document.querySelector('.ebs-band-m')!.textContent).toBe(
        "All up to dateYou're all set · 128 transactions",
      );
      expect(said()).toBe("You're all set · 128 transactions");
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    });

    it('fades once, not each time the overview shows again', () => {
      open([done(79), done(0), done(49)]);
      finish();
      act(() => update({ view: 'settings' }));
      act(() => update({ view: 'overview' }));
      expect(overview()!.classList).not.toContain('calm');
    });

    it('lets the page opened next open at its top', () => {
      const { container } = open([done(79), done(0), done(49)]);
      finish();
      container.scrollTop = 400;
      act(() => update({ view: 'settings' }));
      expect(container.scrollTop).toBe(0);
    });

    it('leaves out "all set" beside an account to link', () => {
      const toLink = { uid: 'uid-4', name: 'ACCOUNT 4', currency: 'EUR' };
      open([done(79), done(0), done(49)], { connections: [{ ...BANK, accounts: [...BANK.accounts, toLink] }] });
      finish();
      const band = document.querySelector('.ebs-band-m')!.textContent;
      expect(band).toContain('1 item needs attention');
      expect(band).toContain('128 transactions imported');
      expect(band).not.toContain('all set');
    });
  });

  describe('in a guide reopened from Settings', () => {
    /** The guide on its import, not started, over `accounts`. */
    const idle = (accounts: LinkedAccount[] = BANK.accounts, overrides: Partial<BankSync> = {}) =>
      open([done(79), done(0), done(49)], {
        reopened: true,
        starts: NO_STARTS,
        firstImport: undefined,
        connections: [{ ...BANK, accounts }],
        ...overrides,
      });
    const [first, second, third] = BANK.accounts;
    const never = { ...third, lastSyncedAt: undefined };
    const synced = "You're all setYour linked accounts have already synced.";
    const title = () =>
      cover()!
        .querySelector('.ebs-end-h p')!
        .textContent!.replace(/(set|finished) /, '$1');

    it('plays the end of a first setup after an import, its pills included', async () => {
      open([done(79), done(0), done(49)], { reopened: true, starts: NO_STARTS });
      finish();
      await wait(700);
      expect(finishImport).toHaveBeenCalledWith('shown');
      expect(cover()!.textContent).toContain("You're all set · 128 transactions");
      expect(pills()).toEqual(['+79', '+49']);
      await wait(2_300);
      expectOverview();
    });

    it('says that all is synced when it had nothing to import, without a pill nor a number', async () => {
      idle();
      finish();
      expect(said()).toBe("You're all set. Your linked accounts have already synced.");
      await wait(700);
      expect(title()).toBe(synced);
      expect(pills()).toEqual([]);
      expect(counts()).toEqual(whole);
      await wait(1_000);
      expect(cover()!.classList).not.toContain('open');
      await wait(1_299);
      expect(cover()).not.toBeNull();
      await wait(1);
      expectOverview();
      expect(said()).toBe('');
      expect(document.querySelector('.land')).toBeNull();
    });

    it.each<[string, LinkedAccount[], string[]]>([
      ['paused and never synced', [first, second, { ...never, syncEnabled: false }], ['79', '0', '49']],
      ['archived in Wealthfolio', [{ ...first, absent: 'archived' }], []],
      ['not found there', [{ ...first, absent: 'unknown' }], []],
      ['archived beside others that synced', [first, second, { ...third, absent: 'archived' }], ['79', '0']],
    ])('never says that all is set with an account %s', async (_which, accounts, numbers) => {
      idle(accounts);
      finish();
      expect(said()).toBe('Guide finished. Nothing to import for now.');
      await wait(700);
      expect(title()).toBe('Guide finishedNothing to import for now');
      await wait(2_300);
      expectOverview(numbers.map((n) => `${n} transactions`));
    });

    it('says what came before a failure, once another sync brought the rest', async () => {
      const [a, b, c] = over(done(79), done(0), { state: 'failed', failure: { cause: 'bank' } }).lines;
      idle(undefined, { firstImport: { stage: 'ready', lines: [a, b, c] } });
      finish();
      await wait(700);
      expect(cover()!.textContent).toContain("You're all set · 79 transactions");
      expect(pills()).toEqual(['+79']);
      await wait(2_300);
      expectOverview();
    });

    it.each([
      ['with an import', () => open([done(79), done(0), done(49)], { reopened: true, starts: NO_STARTS })],
      ['without one', () => idle()],
    ])('gives the focus to the title of the overview once, as the screen goes, %s', async (_how, show) => {
      const { container } = show();
      const focused: string[] = [];
      container.addEventListener('focusin', (e) => {
        const { className, tagName } = e.target as HTMLElement;
        if (tagName !== 'BUTTON') focused.push(tagName === 'H1' ? 'title' : className.split(' ')[0]);
      });
      container.scrollTop = 400;
      finish();
      await wait(2_999);
      expect(focused).toEqual(['ebs-end']);
      await wait(1);
      expectOverview();
      expect(focused).toEqual(['ebs-end', 'title']);
      expect(container.scrollTop).toBe(0);
    });

    it('plays once for a double-click on Finish', async () => {
      idle();
      const button = screen.getByRole('button', { name: 'Finish' });
      fireEvent.click(button, { detail: 1 });
      fireEvent.click(button, { detail: 2 });
      fireEvent.click(cover()!, { detail: 2 });
      expect(cover()).not.toBeNull();
      await wait(3_000);
      expectOverview();
    });

    // Before the overview is under the screen, then once it is, then as it opens.
    describe.each([300, 900, 2_300])('cut short after %i ms, nothing imported', (at) => {
      it.each([
        ['a click', () => fireEvent.click(cover()!, { detail: 1 })],
        ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
        [
          'the page hidden',
          () => {
            hidden = true;
            fireEvent(document, new Event('visibilitychange'));
          },
        ],
        ['a sync that starts', () => act(() => update({ busy: 'all' }))],
      ])('by %s, shows the overview at once', async (_by, cut) => {
        idle();
        finish();
        await wait(at);
        const title = vi.spyOn(HTMLHeadingElement.prototype, 'focus');
        cut();
        expectOverview();
        expect(title).toHaveBeenCalledTimes(1);
        await wait(5_000);
        expectOverview();
        expect(title).toHaveBeenCalledTimes(1);
      });

      it('by the page shown again by Wealthfolio', async () => {
        const { rerender } = idle();
        finish();
        await wait(at);
        rerender(page('again'));
        expectOverview();
      });
    });

    it('plays nothing after a partial failure, nor on the way out', () => {
      open([done(79), { state: 'failed', failure: { cause: 'bank' } }, done(49)], {
        reopened: true,
        starts: NO_STARTS,
      });
      finish();
      expect(cover()).toBeNull();
      expect(finishImport).toHaveBeenCalledWith();
      cleanup();

      const setView = vi.fn();
      idle(undefined, { setView, setFlow: vi.fn() });
      fireEvent.click(screen.getByRole('button', { name: 'Leave the guide' }));
      expect(cover()).toBeNull();
      expect(said()).toBe('');
      expect(setView).toHaveBeenCalledWith('settings');
    });

    it.each([
      ['an import', true, "You're all set · 128 transactions"],
      ['nothing to import', false, "You're all set. Your linked accounts have already synced."],
    ])('only fades the overview in where nothing may move, after %s', (_what, imported, sentence) => {
      calm = true;
      const { container } = imported
        ? open([done(79), done(0), done(49)], { reopened: true, starts: NO_STARTS })
        : idle();
      const title = vi.spyOn(HTMLHeadingElement.prototype, 'focus');
      container.scrollTop = 400;
      finish();
      expect(finishImport).toHaveBeenCalledExactlyOnceWith('told');
      expectOverview();
      expect(overview()!.classList).toContain('calm');
      expect(said()).toBe(sentence);
      expect(document.querySelector('.ebs-band-m')!.textContent!.includes(sentence)).toBe(imported);
      expect(title).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
      expect(container.scrollTop).toBe(0);
    });
  });
});
