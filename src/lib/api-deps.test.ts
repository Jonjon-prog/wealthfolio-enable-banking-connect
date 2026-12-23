import type { AddonContext } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { createSyncDeps } from './api-deps';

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

  it('still syncs when the accounts cannot be read', async () => {
    const host = api(async () => Promise.reject(new Error('Database is locked')));
    expect((await createSyncDeps(host.api)).accountTypes?.size).toBe(0);
    expect(host.warn).toHaveBeenCalledTimes(1);
  });
});
