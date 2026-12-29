// @vitest-environment jsdom
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { expect, it, vi } from 'vitest';

const createSyncDeps = vi.hoisted(() => vi.fn());
vi.mock('./lib/api-deps', () => ({ createSyncDeps }));
vi.mock('./pages/BankSyncApp', () => ({ BankSyncApp: () => null }));

import enable from './addon';

const CLAIM = 'eb-auto-sync-claim';

it('claims the auto sync it runs, and takes the claim back when Wealthfolio stops it halfway', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-29T12:00:00Z') });
  let answer: ((transactions: never[]) => void) | undefined;
  try {
    const account = { uid: 'u', name: 'A', currency: 'EUR', accountId: 'wf' };
    const bank = { sessionId: 's', aspsp: { name: 'Demo', country: 'FR' }, validUntil: '2027-06-01T00:00:00Z' };
    const store = new Map([
      ['eb-settings', JSON.stringify({ autoSync: true, intervalHours: 6 })],
      ['eb-connections', JSON.stringify([{ ...bank, accounts: [account] }])],
    ]);
    const getTransactions = vi.fn(() => new Promise<never[]>((r) => (answer = r)));
    createSyncDeps.mockResolvedValue({ getTransactions, today: () => '2026-12-29' });
    const stops: Array<() => unknown> = [];
    const ctx = {
      router: { add: vi.fn() },
      onDisable: (stop: () => unknown) => stops.push(stop),
      api: {
        storage: {
          get: async (k: string) => store.get(k) ?? null,
          set: async (k: string, v: string) => void store.set(k, v),
          delete: async (k: string) => void store.delete(k),
        },
        network: { getApprovedHosts: async () => ['api.enablebanking.com'] },
        logger: { warn: vi.fn(), error: vi.fn() },
      },
    };
    void enable(ctx as unknown as AddonContext);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(store.has(CLAIM)).toBe(true);
    expect(getTransactions).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(getTransactions).toHaveBeenCalledTimes(1);

    // Wealthfolio waits for what this returns, then drops the frame.
    await Promise.all(stops.map((stop) => stop()));
    expect(store.has(CLAIM)).toBe(false);
  } finally {
    answer?.([]);
    vi.useRealTimers();
  }
});
