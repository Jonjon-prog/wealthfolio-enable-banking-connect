import { describe, expect, it, vi } from 'vitest';
import type { CheckedApplication } from './credentials';
import {
  accountsChip,
  backToWelcome,
  guideNext,
  guideOver,
  guideScreen,
  headerMotion,
  headerStates,
  headerWires,
  keepSetupDone,
  linkedBanks,
  loadSetupDone,
  pointsLeft,
  setupAside,
  type AsideInput,
  type HeaderStates,
  type SavedSetup,
} from './setup-guide';
import { setupProgress } from './setup';
import type { Connection, LinkedAccount } from './state';

const URL_A = 'https://example.org/return';

const application = (over: Partial<CheckedApplication> = {}): CheckedApplication => ({
  kid: 'app',
  name: 'My app',
  environment: 'PRODUCTION',
  active: true,
  redirectUrls: [URL_A],
  checkedOn: '2026-12-15',
  ...over,
});

const bank = (...accounts: Array<Partial<LinkedAccount>>): Connection => ({
  sessionId: 's1',
  aspsp: { name: 'Mock ASPSP', country: 'FI' },
  validUntil: '2027-01-01',
  accounts: accounts.map((a, i) => ({ uid: `u${i}`, name: 'Current', currency: 'EUR', ...a })),
});
const SYNCED = bank({ accountId: 'w1', lastSyncedAt: 1 });

const saved = (over: Partial<SavedSetup> = {}): SavedSetup => ({
  configured: true,
  application: application(),
  redirectUrl: URL_A,
  connections: [],
  ...over,
});

describe('guideOver', () => {
  it('leaves the guide open until a linked account has synced', () => {
    expect(guideOver({ connections: [], setupDone: false })).toBe(false);
    expect(guideOver({ connections: [bank({ accountId: 'w1' }, {})], setupDone: false })).toBe(false);
  });

  it('is over once one linked account synced, whatever else is left', () => {
    expect(guideOver({ connections: [bank({ accountId: 'w1', lastSyncedAt: 1 }, {})], setupDone: false })).toBe(true);
    expect(guideOver({ connections: [bank({ accountId: 'w1', lastSyncedOn: '2026-11-01' })], setupDone: false })).toBe(
      true,
    );
  });

  it('stays over with every bank removed once it was', () => {
    expect(guideOver({ connections: [], setupDone: true })).toBe(true);
  });

  it('never opens on a list, or a record, that could not be read', () => {
    expect(guideOver({ connections: undefined, setupDone: false })).toBe(true);
    expect(guideOver({ connections: [], setupDone: undefined })).toBe(true);
  });
});

describe('guideScreen', () => {
  it('welcomes who has neither a return address nor credentials', () => {
    expect(guideScreen(saved({ configured: false, application: undefined, redirectUrl: '' }))).toBe('welcome');
  });

  it('opens on the first step not done', () => {
    expect(guideScreen(saved({ redirectUrl: '' }))).toBe(1);
    expect(guideScreen(saved({ configured: false, application: undefined }))).toBe(2);
    expect(guideScreen(saved({ application: undefined }))).toBe(2);
    expect(guideScreen(saved({ application: application({ redirectUrls: [] }) }))).toBe(2);
    expect(guideScreen(saved({ application: application({ active: false }) }))).toBe(2);
    expect(guideScreen(saved({ refusedAt: 5 }))).toBe(2);
    expect(guideScreen(saved({ apiHost: { approved: false, readAt: 1 } }))).toBe(2);
  });

  it('opens on the bank while no account is linked, a bank connected or not', () => {
    expect(guideScreen(saved())).toBe(3);
    expect(guideScreen(saved({ connections: [bank({})] }))).toBe(3);
    expect(guideScreen(saved({ connections: [bank({ ignored: true })] }))).toBe(3);
  });

  it('opens on the import once an account is linked', () => {
    expect(guideScreen(saved({ connections: [bank({ accountId: 'w1' }, {})] }))).toBe(4);
  });

  it('has nothing to open for an account that synced while the rest was read', () => {
    const connections = [bank({ accountId: 'w1', lastSyncedAt: 5 })];
    expect(guideScreen(saved({ connections, application: undefined }))).toBeUndefined();
    expect(guideScreen(saved({ connections, redirectUrl: '' }))).toBeUndefined();
    expect(guideScreen(saved({ connections, redirectUrl: undefined }))).toBeUndefined();
  });

  it('opens on step 1 when the address could not be read, never on the welcome', () => {
    expect(guideScreen(saved({ redirectUrl: undefined }))).toBe(1);
    expect(guideScreen(saved({ redirectUrl: undefined, configured: false }))).toBe(1);
  });

  it('opens where the credentials are asked when they could not be read', () => {
    expect(guideScreen(saved({ configured: undefined, application: undefined }))).toBe(2);
    expect(guideScreen(saved({ configured: undefined, application: undefined, redirectUrl: '' }))).toBe(1);
  });
});

describe('backToWelcome', () => {
  const nothing = { fromSettings: false, redirectUrl: '', redirectUnread: false, configured: false };

  it('leads back to the welcome of a first setup only while nothing is saved', () => {
    expect(backToWelcome(nothing)).toBe(true);
    expect(backToWelcome({ ...nothing, redirectUrl: URL_A })).toBe(false);
    expect(backToWelcome({ ...nothing, redirectUnread: true })).toBe(false);
    expect(backToWelcome({ ...nothing, configured: true })).toBe(false);
    expect(backToWelcome({ ...nothing, configured: undefined })).toBe(false);
  });

  it('always does in a guide opened from Settings, which starts there', () => {
    const fromSettings = { ...nothing, fromSettings: true };
    expect(backToWelcome(fromSettings)).toBe(true);
    expect(backToWelcome({ ...fromSettings, redirectUrl: URL_A, configured: true })).toBe(true);
    expect(backToWelcome({ ...fromSettings, redirectUnread: true, configured: undefined })).toBe(true);
  });
});

describe('setupAside', () => {
  const state = (over: Partial<AsideInput> = {}): AsideInput => ({
    configured: true,
    application: application(),
    redirectUrl: URL_A,
    connections: [],
    setupUnfinished: true,
    guideOpen: false,
    savedUnread: false,
    redirectUnread: false,
    credentialsUnread: false,
    ...over,
  });

  it('counts the steps done and leads to the first one that is not', () => {
    expect(setupAside(state())).toEqual({ done: 2, next: 3 });
    expect(setupAside(state({ connections: [bank({ accountId: 'w1' })] }))).toEqual({ done: 3, next: 4 });
    expect(setupAside(state({ configured: false, application: undefined }))).toEqual({ done: 1, next: 2 });
  });

  it('leads to step 1, past the welcome, while nothing is done', () => {
    const nothing = state({ configured: false, application: undefined, redirectUrl: '' });
    expect(setupAside(nothing)).toEqual({ done: 0, next: 1 });
  });

  it('counts a later step done even where an earlier one is to do again', () => {
    const connections = [bank({ accountId: 'w1' })];
    expect(setupAside(state({ connections, apiHost: { approved: false, readAt: 1 } }))).toEqual({ done: 2, next: 2 });
  });

  it('is gone once a linked account synced', () => {
    expect(setupAside(state({ connections: [SYNCED] }))).toBeUndefined();
  });

  it('never shows once the setup was over, nor before that is known', () => {
    expect(setupAside(state({ setupUnfinished: false }))).toBeUndefined();
  });

  it('never shows over what is unread, or could not be read', () => {
    for (const unread of ['savedUnread', 'redirectUnread', 'credentialsUnread'] as const) {
      expect(setupAside(state({ [unread]: true })), unread).toBeUndefined();
    }
    expect(setupAside(state({ configured: undefined }))).toBeUndefined();
  });

  it('does not show while the guide is open, or not known to be closed', () => {
    expect(setupAside(state({ guideOpen: true }))).toBeUndefined();
    expect(setupAside(state({ guideOpen: undefined }))).toBeUndefined();
  });
});

describe('guideNext', () => {
  it('goes from the welcome to step 1, then 2, then the bank', () => {
    expect(guideNext('welcome', [])).toBe(1);
    expect(guideNext(1, [])).toBe(2);
    expect(guideNext(2, [])).toBe(3);
  });

  it('stays on the bank until an account is linked, then goes on to the import', () => {
    expect(guideNext(2, [bank({})])).toBe(3);
    expect(guideNext(3, [bank({ ignored: true })])).toBe(3);
    expect(guideNext(3, [bank({}, { accountId: 'w1' })])).toBe(4);
    expect(guideNext(2, [bank({ accountId: 'w1' })])).toBe(4);
    expect(guideNext(1, [bank({ accountId: 'w1' })])).toBe(2);
  });

  it('closes on the next step once an account synced meanwhile', () => {
    expect(guideNext(1, [SYNCED])).toBe('overview');
    expect(guideNext(2, [SYNCED])).toBe('overview');
    expect(guideNext(3, [SYNCED])).toBe('overview');
  });

  it('goes back to the import while the guide runs it, as an account that failed is left to import', () => {
    expect(guideNext(2, [SYNCED], { importing: true })).toBe(4);
    expect(guideNext(3, [SYNCED], { importing: true })).toBe(4);
    expect(guideNext(1, [SYNCED], { importing: true })).toBe(2);
  });

  it('shows each step in turn once reopened, the bank included, whatever synced', () => {
    const reopened = { reopened: true };
    expect(guideNext('welcome', [SYNCED], reopened)).toBe(1);
    expect(guideNext(1, [SYNCED], reopened)).toBe(2);
    expect(guideNext(2, [SYNCED], reopened)).toBe(3);
    expect(guideNext(3, [SYNCED], reopened)).toBe(4);
    expect(guideNext(3, [], reopened)).toBe(3);
    expect(guideNext(3, [bank({}, { ignored: true })], reopened)).toBe(3);
  });
});

describe('the record that the setup is done', () => {
  const store = (value: string | null) => ({ get: vi.fn(async () => value), set: vi.fn(async () => {}) });

  it('is kept once', async () => {
    const fresh = store(null);
    expect(await loadSetupDone(fresh)).toBe(false);
    await keepSetupDone(fresh);
    expect(fresh.set).toHaveBeenCalledExactlyOnceWith('eb-setup-done', '1');
    const kept = store('1');
    expect(await loadSetupDone(kept)).toBe(true);
    await keepSetupDone(kept);
    expect(kept.set).not.toHaveBeenCalled();
  });
});

const list = (s: HeaderStates) => [s[1], s[2], s[3], s[4]];
const states = (...s: [HeaderStates[1], HeaderStates[2], HeaderStates[3], HeaderStates[4]]): HeaderStates => ({
  1: s[0],
  2: s[1],
  3: s[2],
  4: s[3],
});

describe('headerStates', () => {
  const at = (
    screen: 1 | 2 | 3 | 4,
    over: Partial<SavedSetup> = {},
    more: { working?: boolean; failed?: boolean } = {},
  ) =>
    list(
      headerStates({
        screen,
        progress: setupProgress({ ...saved(over), redirectUrl: over.redirectUrl ?? URL_A }),
        ...more,
      }),
    );
  const nothing = { configured: false, application: undefined };

  it('shows the step on screen as the current one, and what follows to come', () => {
    expect(at(1, { ...nothing, redirectUrl: '' })).toEqual(['current', 'todo', 'todo', 'todo']);
    expect(at(2, nothing)).toEqual(['done', 'current', 'todo', 'todo']);
  });

  it('keeps the key current once it is checked, until the user goes on', () => {
    expect(at(2)).toEqual(['done', 'current', 'todo', 'todo']);
  });

  it('waits while a check runs, and fails on what it found', () => {
    expect(at(2, {}, { failed: true, working: true })).toEqual(['done', 'wait', 'todo', 'todo']);
    expect(at(2, {}, { failed: true })).toEqual(['done', 'fail', 'todo', 'todo']);
  });

  it('keeps a key already checked done, seen from step 1', () => {
    expect(at(1)).toEqual(['current', 'done', 'todo', 'todo']);
  });

  it('shows a key saved with a problem as one to fix, seen from step 1', () => {
    for (const problem of [
      { application: application({ redirectUrls: [] }) },
      { application: application({ active: false }) },
      { refusedAt: 5 },
    ]) {
      expect(at(1, problem)).toEqual(['current', 'redo', 'todo', 'todo']);
    }
    expect(at(1, { application: undefined })).toEqual(['current', 'todo', 'todo', 'todo']);
  });
});

describe('headerStates: the bank and the import', () => {
  const at = (
    screen: 3 | 4,
    connections: Connection[],
    more: { working?: boolean; failed?: boolean; over?: boolean; importing?: boolean } = {},
  ) =>
    list(headerStates({ screen, progress: setupProgress({ ...saved({ connections }), redirectUrl: URL_A }), ...more }));

  it('waits for the bank, and fails on its refusal', () => {
    expect(at(3, [])).toEqual(['done', 'done', 'current', 'todo']);
    expect(at(3, [], { working: true })).toEqual(['done', 'done', 'wait', 'todo']);
    expect(at(3, [], { failed: true })).toEqual(['done', 'done', 'fail', 'todo']);
  });

  it('has the bank done once an account is linked, the import being next', () => {
    expect(at(4, [bank({ accountId: 'w1' })])).toEqual(['done', 'done', 'done', 'current']);
  });

  it('has every step done once the import is over, whatever the last check left to say', () => {
    expect(at(4, [SYNCED], { over: true })).toEqual(['done', 'done', 'done', 'done']);
    const { redirectUrl: _url, ...unchecked } = saved({ connections: [SYNCED], application: undefined });
    const progress = setupProgress({ ...unchecked, redirectUrl: URL_A });
    expect(list(headerStates({ screen: 4, progress, over: true }))).toEqual(['done', 'done', 'done', 'done']);
  });

  it('keeps the import to come, seen from the step before, while an account that failed is left', () => {
    expect(at(3, [SYNCED])).toEqual(['done', 'done', 'current', 'done']);
    expect(at(3, [SYNCED], { importing: true })).toEqual(['done', 'done', 'current', 'todo']);
  });
});

describe('headerStates, once the guide is reopened', () => {
  const at = (screen: 1 | 2 | 3 | 4, left: boolean, more: { working?: boolean; failed?: boolean } = {}) =>
    list(
      headerStates({
        screen,
        progress: setupProgress({ ...saved({ connections: [SYNCED] }), redirectUrl: URL_A }),
        left,
        ...more,
      }),
    );

  it('has the import done, on its own step too, with nothing left to import', () => {
    expect(at(1, false)).toEqual(['current', 'done', 'done', 'done']);
    expect(at(3, false)).toEqual(['done', 'done', 'current', 'done']);
    expect(at(4, false)).toEqual(['done', 'done', 'done', 'done']);
  });

  it('has it to come, then current, while an account never synced is left', () => {
    expect(at(1, true)).toEqual(['current', 'done', 'done', 'todo']);
    expect(at(4, true)).toEqual(['done', 'done', 'done', 'current']);
  });

  it('keeps what its import shows, whatever an auto sync brought meanwhile', () => {
    expect(at(4, false, { failed: true })).toEqual(['done', 'done', 'done', 'fail']);
    expect(at(4, false, { working: true })).toEqual(['done', 'done', 'done', 'wait']);
    expect(at(3, false, { failed: true })).toEqual(['done', 'done', 'fail', 'done']);
  });

  it('still shows a step to fix', () => {
    const progress = setupProgress({ ...saved({ connections: [SYNCED], refusedAt: 5 }), redirectUrl: URL_A });
    expect(list(headerStates({ screen: 4, progress, left: false }))).toEqual(['done', 'redo', 'done', 'done']);
  });
});

describe('accountsChip', () => {
  it('counts the accounts being linked while they are chosen, still to confirm', () => {
    expect(accountsChip({ screen: 3, linked: 0, chosen: 3 })).toEqual({ count: 3, done: false });
    expect(accountsChip({ screen: 3, linked: 2, chosen: 1 })).toEqual({ count: 1, done: false });
  });

  it('does not show without an account to count', () => {
    expect(accountsChip({ screen: 3, linked: 0, chosen: 0 })).toBeUndefined();
    expect(accountsChip({ screen: 3, linked: 0, chosen: undefined })).toBeUndefined();
    expect(accountsChip({ screen: 1, linked: 0, chosen: undefined })).toBeUndefined();
  });

  it('counts the accounts linked, from every step', () => {
    for (const screen of [1, 2, 3, 4] as const) {
      expect(accountsChip({ screen, linked: 2, chosen: undefined })).toEqual({ count: 2, done: true });
    }
  });
});

describe('linkedBanks', () => {
  it('holds the banks with a linked account, in the order of the list', () => {
    const linked = { ...bank({ accountId: 'w1' }), sessionId: 'a' };
    const left = { ...bank({}, { ignored: true }), sessionId: 'b' };
    const last = { ...bank({}, { accountId: 'w2' }), sessionId: 'c' };
    expect(linkedBanks([linked, left, last]).map((c) => c.sessionId)).toEqual(['a', 'c']);
    expect(linkedBanks([left])).toEqual([]);
  });
});

describe('headerWires', () => {
  it('leads to the step to do, and rests beyond', () => {
    expect(headerWires(states('current', 'todo', 'todo', 'todo'))).toEqual({
      key: 'idle',
      bank: 'idle',
      import: 'idle',
      first: undefined,
      second: undefined,
    });
    expect(headerWires(states('done', 'current', 'todo', 'todo'))).toMatchObject({
      key: 'armed',
      bank: 'idle',
      first: 'stopmid',
    });
  });

  it('keeps its points moving the same way while a check runs', () => {
    expect(headerWires(states('done', 'wait', 'todo', 'todo'))).toMatchObject({ key: 'wait', first: 'stopmid' });
  });

  it('bounces off a key that fails or is to fix', () => {
    expect(headerWires(states('done', 'fail', 'todo', 'todo'))).toMatchObject({ key: 'fail', first: 'bouncemid' });
    expect(headerWires(states('done', 'redo', 'todo', 'todo'))).toMatchObject({ key: 'redo', first: 'bouncemid' });
  });

  it('goes past a checked key to the bank', () => {
    const first = (bankState: HeaderStates[3], imported: HeaderStates[4] = 'todo') =>
      headerWires(states('done', 'done', bankState, imported)).first;
    expect(first('todo')).toBe('stopmid');
    expect(first('current')).toBe('stopend');
    expect(first('wait')).toBe('ping');
    expect(first('fail')).toBe('bounceend');
    expect(first('done', 'current')).toBe('through');
  });

  it('goes on from the bank to the import', () => {
    const second = (s: HeaderStates[4]) => headerWires(states('done', 'done', 'done', s)).second;
    expect(second('current')).toBe('stopend');
    expect(second('wait')).toBe('rush');
    expect(second('fail')).toBe('bounceend');
    expect(second('redo')).toBe('bounceend');
  });

  it('has no point left once all is done', () => {
    expect(headerWires(states('done', 'done', 'done', 'done'))).toEqual({
      key: 'live',
      bank: 'live',
      import: 'live',
      first: undefined,
      second: undefined,
    });
  });
});

describe('headerMotion', () => {
  const one = { screen: 1 as const, states: states('current', 'todo', 'todo', 'todo') };
  const two = { screen: 2 as const, states: states('done', 'current', 'todo', 'todo') };
  const three = { screen: 3 as const, states: states('done', 'done', 'current', 'todo') };

  it('confirms the step done, then lights the next one', () => {
    expect(headerMotion(one, two)).toEqual({ done: [1], lit: [2], run: [] });
    expect(headerMotion(two, three)).toEqual({ done: [2], lit: [3], run: ['key'] });
  });

  it('moves nothing on the way back, nor while the step on screen stays', () => {
    expect(headerMotion(two, { screen: 1, states: states('current', 'done', 'todo', 'todo') })).toBeUndefined();
    expect(headerMotion(two, { screen: 2, states: states('done', 'fail', 'todo', 'todo') })).toBeUndefined();
  });

  it('marks the end once, as the import brings every account in on its own step', () => {
    const running = { screen: 4 as const, states: states('done', 'done', 'done', 'wait') };
    const over = { screen: 4 as const, states: states('done', 'done', 'done', 'done') };
    expect(headerMotion(running, over)).toEqual({ done: [], lit: [], run: [], over: true });
    expect(headerMotion({ ...over, states: states('done', 'done', 'done', 'fail') }, over)).toMatchObject({
      over: true,
    });
    expect(headerMotion(over, over)).toBeUndefined();
    expect(headerMotion(running, { ...over, states: states('done', 'done', 'done', 'fail') })).toBeUndefined();
  });

  it('marks no end when another sync leaves the reopened guide nothing to import', () => {
    const progress = setupProgress({ ...saved({ connections: [SYNCED] }), redirectUrl: URL_A });
    const view = (left: boolean) => ({ screen: 4 as const, states: headerStates({ screen: 4, progress, left }) });
    expect(view(false).states[4]).toBe('done');
    expect(headerMotion(view(true), view(false))).toBeUndefined();
  });

  it('does not light again a step already done', () => {
    const back = { screen: 1 as const, states: states('current', 'done', 'todo', 'todo') };
    expect(headerMotion(back, two)).toEqual({ done: [1], lit: [], run: [] });
  });
});

describe('pointsLeft', () => {
  it('counts what the last check found', () => {
    expect(pointsLeft(saved())).toBe(0);
    expect(pointsLeft(saved({ application: application({ redirectUrls: [] }) }))).toBe(1);
    expect(pointsLeft(saved({ application: application({ active: false }) }))).toBe(1);
    expect(pointsLeft(saved({ application: application({ active: false, redirectUrls: [] }) }))).toBe(2);
  });

  it('counts refused credentials alone, as nothing else is known then', () => {
    expect(pointsLeft(saved({ refusedAt: 5, application: application({ active: false }) }))).toBe(1);
  });

  it('counts nothing before a check', () => {
    expect(pointsLeft(saved({ application: undefined }))).toBe(0);
  });
});
