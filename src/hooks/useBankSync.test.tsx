// @vitest-environment jsdom
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHostUiI18n } from '../../demo/host-ui-i18n';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import { savePending } from '../lib/pending';
import type { Connection } from '../lib/state';
import { useBankSync } from './useBankSync';

const createSession = vi.fn();
const deleteSession = vi.fn();

vi.mock('../lib/api-deps', () => ({
  createClient: async () => ({ createSession, deleteSession }),
  createSyncDeps: async () => ({}),
}));

// The language the host runtime answers in; changing it gives the hook new callbacks.
let language = 'en';
const translators = new Map<string, (key: string, options?: Record<string, unknown>) => string>();
function translatorFor(lang: string) {
  let t = translators.get(lang);
  if (!t) {
    t = (key, options) => translate(resources, lang, key, options);
    translators.set(lang, t);
  }
  return t;
}

beforeAll(() => {
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: () => {},
    useAddonTranslation: () => ({ t: translatorFor(language), language }),
  };
  installHostUiI18n('en');
});

beforeEach(() => {
  language = 'en';
  createSession.mockReset();
  deleteSession.mockReset();
  createSession.mockResolvedValue({
    session_id: 'sess-1',
    access: { valid_until: '2027-03-01T00:00:00Z' },
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
  });
});

afterEach(cleanup);

/**
 * A minimal host context: in-memory storage and secrets, empty accounts and spending.
 * `holdFirstConnectionsRead` keeps the first read of the stored connections pending until `release()`,
 * as a slow host would, so the mount load and the bank answer can overlap.
 */
function makeCtx(options: { holdFirstConnectionsRead?: boolean } = {}) {
  const data = new Map<string, string>();
  let release = () => {};
  let held = options.holdFirstConnectionsRead ?? false;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const storage = {
    get: vi.fn(async (key: string) => {
      // A slow read answers with what the store held when it started.
      const value = data.get(key) ?? null;
      if (held && key === 'eb-connections') {
        held = false;
        await gate;
      }
      return value;
    }),
    set: vi.fn(async (key: string, value: string) => void data.set(key, value)),
    delete: vi.fn(async (key: string) => void data.delete(key)),
  };
  const secrets = new Map([
    ['eb-app-id', 'app-id'],
    ['eb-private-key', 'key'],
  ]);
  const api = {
    storage,
    secrets: {
      get: vi.fn(async (key: string) => secrets.get(key) ?? null),
      set: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
    },
    accounts: { getAll: vi.fn(async () => []) },
    spending: { getContext: vi.fn(async () => null) },
    activities: { getAll: vi.fn(async () => []) },
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  };
  return { ctx: { api } as unknown as AddonContext, api, data, release };
}

const DEMO = { name: 'Demo Bank', country: 'FR' };
const stored = (data: Map<string, string>) => JSON.parse(data.get('eb-connections') ?? '[]') as Connection[];

describe('useBankSync: the bank answer read on load', () => {
  it('finishes a valid answer once: session, pending state, connection, toast and view', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(api.toast.success).toHaveBeenCalledTimes(1));
    expect(api.toast.success).toHaveBeenCalledWith('Connected Demo Bank. Link its accounts below.');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession).toHaveBeenCalledWith('c');
    expect(data.has('eb-pending:s')).toBe(false);
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(stored(data)[0].aspsp).toEqual(DEMO);
    await waitFor(() => expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-1']));
    expect(result.current.view).toBe('add');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  // Known defect, kept visible: `reload` (useBankSync.ts:101-113) reads the stored connections, then sets
  // them (:103-104) after the await. When that read resolves after the answer was saved (`persist`, :154),
  // it overwrites the new connection in the hook state and in `connectionsRef`, while storage keeps it.
  it.fails('keeps the new connection in the hook state when the mount load reads storage late', async () => {
    const { ctx, api, data, release } = makeCtx({ holdFirstConnectionsRead: true });
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(api.toast.success).toHaveBeenCalledTimes(1));
    expect(stored(data)).toHaveLength(1);
    release();
    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-1']);
  });

  it('does not consume the same answer again when the callbacks change', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { rerender } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(api.toast.success).toHaveBeenCalledTimes(1));

    // A new language gives `text`, `fail` and `completeAuthorization` new identities.
    // The pending state is saved again, so only the guard can stop a second sign-in.
    await savePending(api.storage, 's', DEMO);
    language = 'fr';
    rerender();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(api.toast.success).toHaveBeenCalledTimes(1);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('shows the bank error and keeps the pending connection', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    renderHook(() => useBankSync(ctx, '?error=access_denied&error_description=User%20canceled'));

    await waitFor(() => expect(api.toast.error).toHaveBeenCalledTimes(1));
    expect(api.toast.error).toHaveBeenCalledWith('Bank authorization failed: access_denied: User canceled');
    expect(createSession).not.toHaveBeenCalled();
    expect(data.has('eb-pending:s')).toBe(true);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('rejects a state it never issued', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    renderHook(() => useBankSync(ctx, '?code=c&state=other'));

    await waitFor(() => expect(api.toast.error).toHaveBeenCalledTimes(1));
    expect(api.toast.error).toHaveBeenCalledWith('Unknown authorization state; start the connection again');
    expect(createSession).not.toHaveBeenCalled();
    expect(data.has('eb-pending:s')).toBe(true);
  });

  it.each([
    ['an empty search', ''],
    ['a code without a state', '?code=c'],
  ])('does nothing with %s', async (_label, search) => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, search));

    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(createSession).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(data.has('eb-pending:s')).toBe(true);
    expect(result.current.view).toBe('overview');
  });

  it('shows the API failure and records what happens to the pending state', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValue(new Error('Session refused'));

    renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(api.toast.error).toHaveBeenCalledTimes(1));
    expect(api.toast.error).toHaveBeenCalledWith('Session refused');
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    // Current behavior (P4.5 will change it): the state is consumed before the call, so a retry is impossible.
    expect(data.has('eb-pending:s')).toBe(false);
  });
});
