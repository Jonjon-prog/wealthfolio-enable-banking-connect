import type { AddonContext } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { wealthfolio } from '../test-utils/wealthfolio';
import { createSyncDeps } from './api-deps';
import { msg, wordingOf } from './message';
import type { Connection, LinkedAccount } from './state';
import { AccountsUnreadError } from './sync';

vi.mock('./token', () => ({ ensureToken: async () => 'eb-jwt' }));

function api(getAll: () => Promise<object[]>) {
  const warn = vi.fn();
  return {
    warn,
    api: {
      storage: { get: async () => null, set: async () => {}, delete: async () => {} },
      accounts: { getAll: vi.fn(getAll) },
      activities: {},
      logger: { warn },
    } as unknown as AddonContext['api'],
  };
}

describe('createSyncDeps', () => {
  it('gives each sync the types of the accounts as Wealthfolio holds them then', async () => {
    let accountType = 'CASH';
    const host = api(async () => [{ id: 'wf-1', name: 'Card', accountType }]);
    expect((await createSyncDeps(host.api)).accountTypes?.get('wf-1')).toBe('CASH');
    accountType = 'CREDIT_CARD';
    expect((await createSyncDeps(host.api)).accountTypes?.get('wf-1')).toBe('CREDIT_CARD');
  });

  it('stops the sync when the accounts cannot be read, without the words of Wealthfolio', async () => {
    const host = api(async () => Promise.reject(new Error('Database is locked')));
    const failure = await createSyncDeps(host.api).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AccountsUnreadError);
    expect(wordingOf(failure)).toEqual(msg('errors.accountsUnread'));
    expect(host.warn).toHaveBeenCalledExactlyOnceWith('The Wealthfolio accounts could not be read: nothing syncs');
  });

  describe('with accounts archived or deleted in Wealthfolio', () => {
    const proven = { on: '2026-12-10', at: 5, since: '2026-01-01' };
    const linked = (accountId: string): LinkedAccount => ({
      uid: `u-${accountId}`,
      name: 'JANE',
      currency: 'EUR',
      accountId,
      lastSyncedAt: 5,
      lastSyncedOn: '2026-12-10',
      wholeRead: proven,
    });
    const setup = () => {
      const accounts = [
        { id: 'wf-1', name: 'Main', accountType: 'CASH', isArchived: false },
        { id: 'wf-2', name: 'Old', accountType: 'CREDIT_CARD', isArchived: true },
      ];
      const bank = {
        sessionId: 's',
        aspsp: { name: 'Bank', country: 'FR' },
        validUntil: '2027-06-01T00:00:00Z',
        accounts: ['wf-1', 'wf-2', 'wf-gone'].map(linked),
      };
      const store = new Map([['eb-connections', JSON.stringify([bank])]]);
      const wf = wealthfolio(accounts);
      const set = vi.fn(async (k: string, v: string) => void store.set(k, v));
      const host = {
        storage: { get: async (k: string) => store.get(k) ?? null, set, delete: async () => {} },
        accounts: { getAll: wf.getAll },
        activities: { getAll: wf.getActivities, checkImport: wf.checkImport, import: wf.importActivities },
        logger: { warn: vi.fn() },
      } as unknown as AddonContext['api'];
      const saved = () => (JSON.parse(store.get('eb-connections')!) as Connection[])[0].accounts;
      return { host, accounts, saved, set };
    };

    it('tells the sync which ones no import may go into, with their names and types all the same', async () => {
      const { host } = setup();
      const deps = await createSyncDeps(host);
      expect(Object.fromEntries(deps.absent!)).toEqual({ 'wf-2': 'archived', 'wf-gone': 'deleted' });
      expect(deps.accountTypes?.get('wf-2')).toBe('CREDIT_CARD');
      expect((await deps.accountNames!()).get('wf-2')).toBe('Old');
    });

    it('reads one of them again on demand, as it may be archived while its bank answers', async () => {
      const { host, accounts } = setup();
      const deps = await createSyncDeps(host);
      expect(await deps.absenceOf!('wf-1')).toBeUndefined();
      accounts[0].isArchived = true;
      expect(await deps.absenceOf!('wf-1')).toBe('archived');
      accounts.splice(0, 1);
      expect(await deps.absenceOf!('wf-1')).toBe('deleted');
    });

    it('writes nothing but the proof of an archived one, dropped once', async () => {
      const { host, saved, set } = setup();
      await createSyncDeps(host);
      const { wholeRead: _, ...rest } = linked('wf-2');
      expect(saved()).toEqual([linked('wf-1'), rest, linked('wf-gone')]);
      await createSyncDeps(host);
      expect(set).toHaveBeenCalledTimes(1);
    });
  });
});
