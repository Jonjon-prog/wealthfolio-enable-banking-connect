import { describe, expect, it, vi } from 'vitest';
import type { CheckedApplication } from './credentials';
import {
  guideNext,
  guideOver,
  guideScreen,
  headerMotion,
  headerStates,
  headerWires,
  keepSetupDone,
  loadSetupDone,
  pointsLeft,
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

  it('has no screen of its own from the bank on', () => {
    expect(guideScreen(saved())).toBeUndefined();
    expect(guideScreen(saved({ connections: [bank({ accountId: 'w1' })] }))).toBeUndefined();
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

describe('guideNext', () => {
  it('goes from the welcome to step 1, then 2, then the choice of a bank', () => {
    expect(guideNext('welcome', [])).toBe(1);
    expect(guideNext(1, [])).toBe(2);
    expect(guideNext(2, [])).toBe('add');
  });

  it('goes to the overview once a bank is there, to link its accounts or sync them', () => {
    expect(guideNext(2, [bank({})])).toBe('overview');
    expect(guideNext(1, [bank({})])).toBe(2);
  });

  it('closes on the next step once an account synced meanwhile', () => {
    expect(guideNext(1, [SYNCED])).toBe('overview');
    expect(guideNext(2, [SYNCED])).toBe('overview');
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
  const at = (screen: 1 | 2, over: Partial<SavedSetup> = {}, more: { working?: boolean; failed?: boolean } = {}) =>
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
