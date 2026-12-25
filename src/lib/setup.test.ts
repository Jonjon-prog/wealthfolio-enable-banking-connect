import { describe, expect, it } from 'vitest';
import type { CheckedApplication } from './credentials';
import { isSynced, redirectUndeclared, setupProgress, type SetupInput } from './setup';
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

const account = (over: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u1',
  name: 'Current',
  currency: 'EUR',
  ...over,
});

const bank = (accounts: LinkedAccount[], sessionId = 's1'): Connection => ({
  sessionId,
  aspsp: { name: 'Mock ASPSP', country: 'FI' },
  validUntil: '2027-01-01',
  accounts,
});

const input = (over: Partial<SetupInput> = {}): SetupInput => ({
  configured: true,
  application: application(),
  redirectUrl: URL_A,
  connections: [],
  ...over,
});

const statuses = (p: ReturnType<typeof setupProgress>) => [1, 2, 3, 4].map((n) => p.steps[n as 1 | 2 | 3 | 4].status);

describe('setupProgress', () => {
  it('starts at step 1 on a blank install', () => {
    const p = setupProgress({ configured: false, application: undefined, redirectUrl: '', connections: [] });
    expect(p.mode).toBe('guide');
    expect(p.current).toBe(1);
    expect(statuses(p)).toEqual(['current', 'upcoming', 'upcoming', 'upcoming']);
    expect(p.steps[2].reason).toBe('noCredentials');
    expect(p.steps[3].reason).toBe('noBank');
    expect(p.linkedAccounts).toBe(0);
  });

  it('finishes step 1 with the address alone', () => {
    const p = setupProgress(input({ configured: false, application: undefined }));
    expect(p.current).toBe(2);
    expect(statuses(p)).toEqual(['done', 'current', 'upcoming', 'upcoming']);
    expect(p.steps[2].reason).toBe('noCredentials');
  });

  it('asks for a check when credentials were never verified', () => {
    const p = setupProgress(input({ application: undefined }));
    expect(p.current).toBe(2);
    expect(p.steps[2].reason).toBe('notChecked');
  });

  it('flags an address the application does not declare', () => {
    const p = setupProgress(input({ application: application({ redirectUrls: ['https://other.example'] }) }));
    expect(p.current).toBe(2);
    expect(p.steps[2].reason).toBe('undeclared');
  });

  it('compares the address exactly', () => {
    for (const declared of [`${URL_A}/`, URL_A.toUpperCase()]) {
      const p = setupProgress(input({ application: application({ redirectUrls: [declared] }) }));
      expect(p.steps[2].reason).toBe('undeclared');
    }
  });

  it('flags an inactive application', () => {
    const p = setupProgress(input({ application: application({ active: false }) }));
    expect(p.current).toBe(2);
    expect(p.steps[2].reason).toBe('inactive');
  });

  it('orders the reasons of step 2', () => {
    const base = { application: application({ active: false, redirectUrls: [] }) };
    expect(setupProgress(input({ ...base, configured: false })).steps[2].reason).toBe('noCredentials');
    expect(setupProgress(input({ ...base, configured: false, application: undefined })).steps[2].reason).toBe(
      'noCredentials',
    );
    expect(setupProgress(input({ ...base, application: undefined })).steps[2].reason).toBe('notChecked');
    expect(setupProgress(input(base)).steps[2].reason).toBe('undeclared');
  });

  it('says first that Wealthfolio blocks Enable Banking, whatever is saved', () => {
    const blocked = { approved: false, readAt: 1 };
    expect(setupProgress(input({ apiHost: blocked })).steps[2]).toEqual({
      status: 'current',
      reason: 'hostNotApproved',
    });
    const p = setupProgress(input({ apiHost: blocked, configured: false, application: undefined }));
    expect(p.steps[2].reason).toBe('hostNotApproved');
  });

  it('says nothing of the host while it is approved, or not known', () => {
    expect(setupProgress(input({ apiHost: { approved: true, readAt: 1 } })).steps[2].reason).toBeUndefined();
    expect(setupProgress(input({ apiHost: undefined })).steps[2].reason).toBeUndefined();
  });

  it('flags credentials Enable Banking refuses, checked before or never', () => {
    expect(setupProgress(input({ refusedAt: 5 })).steps[2].reason).toBe('refused');
    expect(setupProgress(input({ refusedAt: 5, application: undefined })).steps[2].reason).toBe('refused');
    expect(setupProgress(input({ refusedAt: 5, configured: false })).steps[2].reason).toBe('noCredentials');
  });

  it('reports step 2 undeclared when no address is saved', () => {
    const p = setupProgress(input({ redirectUrl: '' }));
    expect(p.current).toBe(1);
    expect(p.steps[2].reason).toBe('undeclared');
  });

  it('is ready for a bank once the application is set up', () => {
    const p = setupProgress(input());
    expect(p.current).toBe(3);
    expect(statuses(p)).toEqual(['done', 'done', 'current', 'upcoming']);
    expect(p.steps[2].reason).toBeUndefined();
    expect(p.steps[3].reason).toBe('noBank');
  });

  it('flags a bank that returned no account', () => {
    const p = setupProgress(input({ connections: [bank([])] }));
    expect(p.current).toBe(3);
    expect(p.steps[3].reason).toBe('noAccounts');
  });

  it('flags accounts that are not linked', () => {
    const p = setupProgress(input({ connections: [bank([account(), account({ uid: 'u2' })])] }));
    expect(p.current).toBe(3);
    expect(p.steps[3].reason).toBe('toLink');
    expect(p.linkedAccounts).toBe(0);
  });

  it('does not count an account left out of imports as linked', () => {
    const left = account({ uid: 'u2', ignored: true, lastSyncedAt: 1 });
    const p = setupProgress(input({ connections: [bank([left])] }));
    expect(p.steps[3].reason).toBe('toLink');
    expect(p.linkedAccounts).toBe(0);
    expect(p.mode).toBe('guide');
  });

  it('flags unlinked accounts next to a bank with none', () => {
    const p = setupProgress(input({ connections: [bank([], 's1'), bank([account()], 's2')] }));
    expect(p.steps[3].reason).toBe('toLink');
  });

  it('moves to step 4 with a linked account never synced', () => {
    const p = setupProgress(input({ connections: [bank([account({ accountId: 'w1' })])] }));
    expect(p.mode).toBe('guide');
    expect(p.current).toBe(4);
    expect(statuses(p)).toEqual(['done', 'done', 'done', 'current']);
    expect(p.steps[3].reason).toBeUndefined();
    expect(p.linkedAccounts).toBe(1);
  });

  it('switches to daily after a sync that imported nothing', () => {
    const p = setupProgress(input({ connections: [bank([account({ accountId: 'w1', lastSyncedAt: 1 })])] }));
    expect(p.mode).toBe('daily');
    expect(p.current).toBeUndefined();
    expect(statuses(p)).toEqual(['done', 'done', 'done', 'done']);
  });

  it('keeps an old user who synced without eb-application in daily', () => {
    const p = setupProgress({
      configured: true,
      application: undefined,
      redirectUrl: '',
      connections: [bank([account({ accountId: 'w1', lastSyncedAt: 1 })])],
    });
    expect(p.mode).toBe('daily');
    expect(p.steps[1].status).toBe('current');
    expect(p.steps[2]).toEqual({ status: 'upcoming', reason: 'notChecked' });
    expect(p.steps[4].status).toBe('done');
  });

  it('counts a renewed account that kept lastSyncedAt', () => {
    const renewed = bank([account({ uid: 'new', accountId: 'w1', lastSyncedAt: 5, lastSyncedOn: '2026-12-01' })], 's2');
    expect(setupProgress(input({ connections: [renewed] })).mode).toBe('daily');
  });

  it('ignores a synced account that was unlinked', () => {
    const p = setupProgress(input({ connections: [bank([account({ lastSyncedAt: 1, lastSyncedOn: '2026-12-01' })])] }));
    expect(p.mode).toBe('guide');
    expect(p.current).toBe(3);
    expect(p.steps[3].reason).toBe('toLink');
  });

  it('does not let another account sync count for a linked one', () => {
    const p = setupProgress(
      input({ connections: [bank([account({ accountId: 'w1' }), account({ uid: 'u2', lastSyncedAt: 1 })])] }),
    );
    expect(p.mode).toBe('guide');
    expect(p.current).toBe(4);
  });

  it('accepts lastSyncedOn alone, as older versions wrote it', () => {
    const p = setupProgress(input({ connections: [bank([account({ accountId: 'w1', lastSyncedOn: '2026-11-01' })])] }));
    expect(p.mode).toBe('daily');
  });

  it('goes back to step 3 once every bank is removed', () => {
    const p = setupProgress(input({ connections: [] }));
    expect(p.mode).toBe('guide');
    expect(p.current).toBe(3);
    expect(statuses(p)).toEqual(['done', 'done', 'current', 'upcoming']);
  });

  it('counts linked accounts across banks', () => {
    const p = setupProgress(
      input({
        connections: [
          bank([account({ accountId: 'w1' }), account({ uid: 'u2' })], 's1'),
          bank([account({ uid: 'u3', accountId: 'w2' })], 's2'),
        ],
      }),
    );
    expect(p.linkedAccounts).toBe(2);
  });
});

describe('redirectUndeclared', () => {
  it('is false without a check or without an address', () => {
    expect(redirectUndeclared(undefined, URL_A)).toBe(false);
    expect(redirectUndeclared(application(), '')).toBe(false);
  });

  it('is true when the address is missing from the declared ones', () => {
    expect(redirectUndeclared(application({ redirectUrls: [] }), URL_A)).toBe(true);
    expect(redirectUndeclared(application(), URL_A)).toBe(false);
  });
});

describe('isSynced', () => {
  const synced = account({ accountId: 'w1', lastSyncedAt: 9 });

  it('holds once a sync succeeded, by its moment or by the day older versions kept', () => {
    expect(isSynced(synced)).toBe(true);
    expect(isSynced(account({ accountId: 'w1', lastSyncedOn: '2026-11-20' }))).toBe(true);
    expect(isSynced(account({ accountId: 'w1' }))).toBe(false);
  });

  it('does not hold for a sync that fed another Wealthfolio account, as an earlier version kept its date', () => {
    expect(isSynced({ ...synced, lastResult: { at: 9, accountId: 'w0', imported: 4 } })).toBe(false);
    expect(isSynced({ ...synced, lastResult: { at: 9, accountId: 'w1', imported: 4 } })).toBe(true);
  });

  it('reads a result of another shape as saying nothing', () => {
    for (const lastResult of [null, 'x', {}]) {
      expect(isSynced({ ...synced, lastResult } as unknown as LinkedAccount)).toBe(true);
    }
  });
});
