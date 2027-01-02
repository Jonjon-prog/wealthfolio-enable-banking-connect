import type { Aspsp } from '../lib/client';
// @vitest-environment jsdom
import type { ActivityImport, AddonContext } from '@wealthfolio/addon-sdk';
import { FormattingProvider } from '@wealthfolio/ui';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import { savedSettings } from '../lib/account-draft';
import { autoSyncIfDue } from '../lib/auto-sync';
import type { LogEntry } from '../lib/log';
import { ApiError, TransactionsPeriodError, UnreachableError } from '../lib/client';
import { formatEnglish, msg } from '../lib/message';
import { bandState, consentGauge } from '../lib/overview';
import { banksIn } from '../lib/countries';
import type { RestoreOutcome } from '../lib/entry-correct';
import type { AloneOutcome } from '../lib/entry-detail';
import type { EntryItem } from '../lib/entry-list';
import { cancelPending, listPending, saveConnected, savePending, saveRefused, SIGN_IN_STOPPED } from '../lib/pending';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { setupAside } from '../lib/setup-guide';
import { AccountsUnreadError } from '../lib/sync';
import { MissingCredentialsError } from '../lib/token';
import { leftToImport } from '../lib/first-import';
import { updateAccount } from '../lib/bank';
import { refreshConnections, updateConnections, type Connection, type LinkedAccount } from '../lib/state';
import { leaveSteps } from '../components/BankSteps';
import { installTestI18n } from '../test-utils/i18n';
import { wealthfolio } from '../test-utils/wealthfolio';
import { useBankSync, type AccountChoice, type BankSync, type Dialog } from './useBankSync';

const createSession = vi.fn();
const deleteSession = vi.fn();
const startAuth = vi.fn();
const listAspsps = vi.fn();
const getSession = vi.fn();
const getTransactions = vi.fn();
const getApplication = vi.fn();
let syncDeps: object = {};

vi.mock('../lib/api-deps', () => ({
  createClient: async () => ({
    createSession,
    deleteSession,
    startAuth,
    listAspsps,
    getSession,
    getTransactions,
    getApplication,
  }),
  createSyncDeps: async () => {
    if (syncDeps instanceof Error) throw syncDeps;
    return syncDeps;
  },
}));

// The watchers of the bank list still subscribed, so a test sees the hook stop watching.
const watching = new Set<unknown>();
vi.mock('../lib/state', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/state')>();
  return {
    ...actual,
    watchConnections: (watcher: Parameters<typeof actual.watchConnections>[0]) => {
      watching.add(watcher);
      const stop = actual.watchConnections(watcher);
      return () => {
        watching.delete(watcher);
        stop();
      };
    },
  };
});

// Enable Banking says nothing of a session unless a test answers: a renewal then goes on at once, rather than after the
// ten seconds it gives the hashes of its accounts, but where a test is about them.
let hashesWait: number | undefined = 0;
vi.mock('../lib/session-accounts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/session-accounts')>();
  return {
    ...actual,
    get HASHES_WAIT_MS() {
      return hashesWait ?? actual.HASHES_WAIT_MS;
    },
  };
});

// The check signs with the key it is given; the token names both, so a test sees which key was used.
vi.mock('../lib/jwt', () => ({
  signJwt: async ({ applicationId, privateKeyPem }: { applicationId: string; privateKeyPem: string }) =>
    `jwt(${applicationId},${privateKeyPem})`,
}));

// The watchers of the log still subscribed, so a test sees the hook stop watching.
const watchingLog = new Set<unknown>();
vi.mock('../lib/log', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/log')>();
  return {
    ...actual,
    watchLog: (watcher: Parameters<typeof actual.watchLog>[0]) => {
      watchingLog.add(watcher);
      const stop = actual.watchLog(watcher);
      return () => {
        watchingLog.delete(watcher);
        stop();
      };
    },
  };
});

// The language the host runtime answers in; changing it gives the hook new callbacks.
let language = 'en';

beforeAll(() => installTestI18n(() => language));

beforeEach(() => {
  language = 'en';
  createSession.mockReset();
  deleteSession.mockReset();
  startAuth.mockReset();
  listAspsps.mockReset();
  listAspsps.mockResolvedValue([]);
  // A stored bank without the start of its consent is asked for it once per session: unanswered unless a test
  // answers, so the other tests see neither the call nor a change.
  getSession.mockReset();
  getSession.mockImplementation(() => new Promise(() => {}));
  getTransactions.mockReset();
  getTransactions.mockResolvedValue([]);
  getApplication.mockReset();
  getApplication.mockResolvedValue({ ...APPLICATION, countries: ['FR', 'DE'] });
  syncDeps = {};
  createSession.mockResolvedValue({
    session_id: 'sess-1',
    access: { valid_until: '2027-03-01T00:00:00Z' },
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
  });
});

afterEach(cleanup);

/**
 * A minimal host context: in-memory storage and secrets, empty accounts and spending.
 * `holdConnectionsRead()` keeps the next read of the stored connections pending until the function it returns
 * is called, as a slow host would, so a read and a write can overlap. `holdFirstConnectionsRead` does it for
 * the first read, the mount load's, released by `release()`. The setup guide is done unless `newUser`, so it stays
 * out of the tests about anything else.
 */
/** What the screen shows of an account, as it hands it over with a change. */
const shownOf = (app: BankSync, sessionId: string, uid: string) =>
  savedSettings(
    app.connections.find((c) => c.sessionId === sessionId)?.accounts.find((a) => a.uid === uid) ?? {
      uid,
      name: '',
      currency: 'EUR',
    },
  );
type Patch = AccountChoice['patch'];
const save = (app: BankSync, sessionId: string, uid: string, patch: Patch) =>
  app.saveAccount(sessionId, uid, patch, shownOf(app, sessionId, uid));
const link = (app: BankSync, sessionId: string, choices: ReadonlyArray<{ uid: string; patch: Patch }>) =>
  app.linkAccounts(
    sessionId,
    choices.map(({ uid, patch }) => {
      const { target, importFrom } = shownOf(app, sessionId, uid);
      return { uid, patch, shown: { target, importFrom } };
    }),
  );

/** Runs `answer`, then waits until the change it asks for has read the list, and had the time to write it. */
async function listReadAfter(api: ReturnType<typeof makeCtx>['api'], answer: () => unknown) {
  const reads = () => api.storage.get.mock.calls.filter(([key]) => key === 'eb-connections').length;
  const before = reads();
  await answer();
  await waitFor(() => expect(reads()).toBeGreaterThan(before));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

function makeCtx(
  options: {
    holdFirstConnectionsRead?: boolean;
    navigation?: object;
    getApprovedHosts?: () => Promise<unknown>;
    /** Nobody finished the setup guide here: it may open. */
    newUser?: boolean;
  } = {},
) {
  const data = new Map<string, string>(options.newUser ? [] : [['eb-setup-done', '1']]);
  let hold: Promise<void> | undefined;
  const holdConnectionsRead = () => {
    let release = () => {};
    hold = new Promise<void>((resolve) => (release = resolve));
    return release;
  };
  const release = options.holdFirstConnectionsRead ? holdConnectionsRead() : () => {};
  const storage = {
    get: vi.fn(async (key: string) => {
      // A slow read answers with what the store held when it started.
      const value = data.get(key) ?? null;
      if (hold && key === 'eb-connections') {
        const gate = hold;
        hold = undefined;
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
  const sent: Array<string | undefined> = [];
  const network: { reply: () => Reply | Promise<Reply> } = {
    reply: () => ({ status: 200, headers: {}, body: JSON.stringify(APPLICATION) }),
  };
  const api = {
    storage,
    secrets: {
      get: vi.fn(async (key: string) => secrets.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => void secrets.set(key, value)),
      delete: vi.fn(async (key: string) => void secrets.delete(key)),
    },
    // Enable Banking, for the credentials check; the token secret is read when the request goes out.
    network: {
      request: vi.fn(async (req: { auth: { secretKey: string } }) => {
        sent.push(secrets.get(req.auth.secretKey));
        return await network.reply();
      }),
      ...(options.getApprovedHosts && { getApprovedHosts: options.getApprovedHosts }),
    },
    accounts: {
      // Every account linked or created is there, under no name: a test on the names gives its own.
      getAll: vi.fn(async (): Promise<object[]> => {
        const list = JSON.parse(data.get('eb-connections') ?? '[]') as Connection[];
        const linked = new Set(list.flatMap((c) => c.accounts.flatMap((a) => a.accountId ?? [])));
        for (const made of api.accounts.create.mock.settledResults)
          if (made.type === 'fulfilled') linked.add(made.value.id);
        return [...linked].map((id) => ({ id, name: '', accountType: 'CASH', isArchived: false }));
      }),
      create: vi.fn(async (payload: { name: string }) => ({ id: 'wf-new', name: payload.name })),
    },
    spending: { getContext: vi.fn(async () => null) },
    activities: {
      getAll: vi.fn(async (): Promise<object[]> => []),
      // An account no list holds is a deleted one.
      checkImport: vi.fn(async (rows: ActivityImport[]) => {
        const known = (await api.accounts.getAll()) as Array<{ id: string }>;
        return rows.map((row) =>
          known.some((a) => a.id === row.accountId)
            ? row
            : { ...row, isValid: false, errors: { general: ['Validation failed: account not found'] } },
        );
      }),
    },
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
    logger: { warn: vi.fn() },
    navigation: options.navigation,
  };
  return { ctx: { api } as unknown as AddonContext, api, data, release, holdConnectionsRead, secrets, sent, network };
}

type Reply = { status: number; headers: Record<string, string>; body: string };
const DEMO = { name: 'Demo Bank', country: 'FR' };
// Without a key id, the check takes the one it asked for, as Enable Banking would answer it.
const APPLICATION = {
  name: 'My app',
  environment: 'SANDBOX',
  redirect_urls: ['https://example.com/wf-callback'],
  active: true,
};
/** Waits for a sign-in to finish here: a new bank shows its accounts, a renewal the overview's sentence. */
const landed = (result: { current: BankSync }) =>
  waitFor(() => expect(result.current.flow.step === 'accounts' || result.current.arrival !== undefined).toBe(true));
/** Opens Transactions and waits for its list. */
const openEntries = async (result: { current: BankSync }) => {
  act(() => result.current.setView('entries'));
  await waitFor(() => expect(result.current.entries.pending).toBe(false));
  return result.current.entries.items;
};
/** For the lists cut to a period: the transactions of these tests are of December 2026. */
const pinClock = () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-15T12:00:00Z'), toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());
};
const stored = (data: Map<string, string>) => JSON.parse(data.get('eb-connections') ?? '[]') as Connection[];
/** A bank connected earlier: its first account linked, the second not. */
const BANK_A: Connection = {
  sessionId: 'sess-a',
  aspsp: { name: 'Bank A', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  color: '#35500a',
  accounts: [
    { uid: 'a-1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' },
    { uid: 'a-2', name: 'Savings', currency: 'EUR' },
  ],
};
const BANK_B: Connection = { ...BANK_A, sessionId: 'sess-b', aspsp: { name: 'Bank B', country: 'FR' }, accounts: [] };
const SYNCED_AT = Date.parse('2026-12-13T08:00:00Z');

/** The host's storage refuses one key, as when its store is in error. */
const refuseWrites = (api: ReturnType<typeof makeCtx>['api'], refused: string) => {
  const write = api.storage.set.getMockImplementation()!;
  api.storage.set.mockImplementation(async (key: string, value: string) => {
    if (key === refused) throw new Error('Storage unavailable');
    return write(key, value);
  });
};

/** Holds the writes of `held` until the function it returns is called. */
const holdWrite = (api: ReturnType<typeof makeCtx>['api'], held: string) => {
  const write = api.storage.set.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  api.storage.set.mockImplementation(async (key: string, value: string) => {
    if (key === held) await gate;
    return write(key, value);
  });
  return release;
};

/** Sync deps whose bank answers wait until `release()`. */
function heldSync() {
  const waiting: Array<() => void> = [];
  const deps = {
    getTransactions: vi.fn(() => new Promise<never[]>((resolve) => waiting.push(() => resolve([])))),
    getActivities: vi.fn(async () => []),
    checkImport: vi.fn(async (rows: unknown[]) => rows),
    importActivities: vi.fn(async () => ({ summary: { imported: 0, duplicates: 0, skipped: 0 } })),
    today: () => '2026-12-13',
    now: () => SYNCED_AT,
  };
  return { deps, release: () => waiting.splice(0).forEach((answer) => answer()) };
}
/** What a check of a Sandbox application leaves in storage. */
const SANDBOX_CHECK = {
  kid: 'new-id',
  name: 'My app',
  environment: 'SANDBOX',
  active: true,
  redirectUrls: ['https://example.com/wf-callback'],
  checkedOn: '2026-12-01',
};

describe('useBankSync: the bank answer read on load', () => {
  it('finishes a valid answer once: session, pending state, connection and the accounts to link', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(createSession).toHaveBeenCalledTimes(1);
    expect(createSession).toHaveBeenCalledWith('c');
    expect(data.has('eb-pending:s')).toBe(false);
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(stored(data)[0].aspsp).toEqual(DEMO);
    expect(JSON.parse(data.get('eb-connected')!)).toEqual(['s']);
    // A tab waiting for this sign-in reads the log once it sees the record: the entry is already there.
    const written = api.storage.set.mock.calls.map(([key]) => key);
    expect(written.indexOf('eb-sync-log')).toBeLessThan(written.indexOf('eb-connected'));
    await waitFor(() => expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-1']));
    expect(result.current.view).toBe('add');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  // The mount load reads the stored list before the bank answer is saved, and gets it back after: that older
  // read must not replace the new connection on screen, nor in the copy the next change would start from.
  it('keeps the new connection in the hook state when the mount load reads storage late', async () => {
    const { ctx, api, data, release } = makeCtx({ holdFirstConnectionsRead: true });
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(stored(data)).toHaveLength(1);
    release();
    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-1']);
  });

  it('does not consume the same answer again when Wealthfolio changes language', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { result, rerender } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await landed(result);

    // The pending state is saved again, so nothing but the hook itself can stop a second sign-in.
    await savePending(api.storage, 's', DEMO);
    language = 'fr';
    rerender();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('explains the bank refusal in the user language, without the bank text, and keeps the pending connection', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    language = 'fr';

    renderHook(() => useBankSync(ctx, '?error=access_denied&error_description=User%20canceled&state=s'));

    await waitFor(() => expect(api.toast.warning).toHaveBeenCalledTimes(1));
    expect(api.toast.warning).toHaveBeenCalledWith(translate(resources, 'fr', 'auth.refused.accessDenied'));
    expect(api.toast.warning).not.toHaveBeenCalledWith(expect.stringContaining('User canceled'));
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
    expect(data.has('eb-pending:s')).toBe(true);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('gives the Sandbox cause of invalid_request when the saved application is a Sandbox one', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));

    renderHook(() => useBankSync(ctx, '?error=invalid_request&state=s'));

    await waitFor(() => expect(api.toast.warning).toHaveBeenCalledTimes(1));
    expect(api.toast.warning).toHaveBeenCalledWith(
      'The Sandbox bank refused the sign-in request. Mock ASPSP does this when no test account was added: add one before you authorize, then open your bank again.',
    );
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

  it('keeps only the bank name and country in the connection, not the consent length of the sign-in', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', { ...DEMO, maximum_consent_validity: 2_592_000 });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(stored(data)[0].aspsp).toEqual(DEMO);
  });

  it('stores the name the bank gives, else its details, else the IBAN, and never the account id', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({
      session_id: 'sess-1',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [
        { uid: 'u-a', name: '', details: 'Joint account', currency: 'EUR' },
        { uid: 'u-b', name: '', details: '', account_id: { iban: 'FR7600000000000000000000009' }, currency: 'EUR' },
        { uid: 'u-c', currency: 'EUR' },
      ],
    });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(stored(data)[0].accounts.map((a) => a.name)).toEqual(['Joint account', 'FR7600000000000000000000009', '']);
  });

  it('assumes no currency for an account the bank sends without one, so a renewal does not link it by EUR', async () => {
    const { ctx, api, data } = makeCtx();
    const iban = 'FR7600000000000000000000001';
    const pockets: Connection = {
      sessionId: 'sess-0',
      aspsp: DEMO,
      validUntil: '2026-12-20T00:00:00Z',
      accounts: [
        { uid: 'o-eur', name: 'Multi', iban, currency: 'EUR', accountId: 'wf-1' },
        { uid: 'o-usd', name: 'Multi', iban, currency: 'USD', accountId: 'wf-2' },
      ],
    };
    data.set('eb-connections', JSON.stringify([pockets]));
    createSession.mockResolvedValue({
      session_id: 'sess-1',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [
        { uid: 'n-none', name: 'Multi', account_id: { iban } },
        { uid: 'n-usd', name: 'Multi', account_id: { iban }, currency: 'USD' },
      ],
    });
    await savePending(api.storage, 's', DEMO);

    renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(stored(data)[0]?.sessionId).toBe('sess-1'));
    const [none, usd] = stored(data)[0].accounts;
    expect(none).toEqual({ uid: 'n-none', name: 'Multi', iban, currency: '' });
    expect(usd.accountId).toBe('wf-2');
  });

  it('shows the failure to reach Enable Banking and keeps the answer, so pasting it again connects the bank', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValueOnce(new Error('Session refused'));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(api.toast.error).toHaveBeenCalledTimes(1));
    expect(api.toast.error).toHaveBeenCalledWith('Session refused');
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(data.has('eb-connected')).toBe(false);
    // Consumed before the call, so a second answer cannot be handled meanwhile, then put back.
    await waitFor(() => expect(data.has('eb-pending:s')).toBe(true));
    expect(JSON.parse(data.get('eb-pending:s')!)).toEqual(DEMO);

    await act(async () => {
      await expect(result.current.submitReturnUrl(`${RELAY}?code=c&state=s`)).resolves.toBe(true);
    });

    expect(createSession).toHaveBeenCalledTimes(2);
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(data.has('eb-pending:s')).toBe(false);
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
  });

  it('stops on an answer Enable Banking refused, which cannot be used again, and drops it', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValue(
      new ApiError({
        status: 422,
        method: 'POST',
        path: '/sessions?code=c-secret',
        apiMessage: 'Wrong authorization code',
      }),
    );

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'spent', bank: DEMO, renewal: false }));
    expect(result.current.view).toBe('add');
    expect(api.toast.error).not.toHaveBeenCalled();
    // The route alone: no query, so nothing of the call reaches the log.
    expect(api.logger.warn).toHaveBeenCalledWith("Enable Banking POST /sessions refused the bank's answer (422)");
    expect(data.has('eb-pending:s')).toBe(false);
    expect(stored(data)).toEqual([]);
  });
});

describe('useBankSync: a session the bank list could not record', () => {
  pinClock();

  it('closes the session, tells the bank was not saved, and keeps the sign-in from waiting', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-connections');

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'notSaved', bank: DEMO, renewal: false }));
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(stored(data)).toEqual([]);
    expect(result.current.connections).toEqual([]);
    expect(api.toast.success).not.toHaveBeenCalled();
    // The code is spent: the key stays gone, so no second answer opens another session.
    expect(data.has('eb-pending:s')).toBe(false);
    expect(data.has('eb-connected')).toBe(false);
    expect(createSession).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.submitReturnUrl(`${RELAY}?code=c&state=s`);
    });
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('tells the consent stays open, and logs it, when closing the session fails too', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-connections');
    deleteSession.mockRejectedValue(new Error('Bank unreachable'));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'notSaved' }));
    expect(api.toast.error).toHaveBeenCalledTimes(1);
    expect(api.toast.error).toHaveBeenCalledWith(
      'The consent at Demo Bank could not be closed. You can try again from the overview.',
    );
    const log = JSON.parse(data.get('eb-sync-log')!) as Array<{ ok: boolean; detail: string }>;
    expect(log).toHaveLength(1);
    expect(log[0].ok).toBe(false);
    expect(log[0].detail).toBe('Demo Bank; consent not closed: Bank unreachable');
  });

  it('still tells the bank was not saved when the log cannot be written either', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const write = api.storage.set.getMockImplementation()!;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-connections' || key === 'eb-sync-log') throw new Error('Storage unavailable');
      return write(key, value);
    });
    deleteSession.mockRejectedValue(new Error('Bank unreachable'));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'notSaved' }));
    expect(api.toast.error).toHaveBeenCalledWith(
      'The consent at Demo Bank could not be closed. You can try again from the overview.',
    );
    expect(stored(data)).toEqual([]);
  });

  it('finishes the sign-in as a success when the log cannot be written after the list', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-sync-log');

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(deleteSession).not.toHaveBeenCalled();
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(JSON.parse(data.get('eb-connected')!)).toEqual(['s']);
    expect(result.current.view).toBe('add');
    expect(result.current.authStatus).toBeUndefined();
  });

  it('publishes the sign-in marker and shows the log entry without reading the log back', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const read = api.storage.get.getMockImplementation()!;
    let readBack = 0;
    api.storage.get.mockImplementation(async (key: string) => {
      // A read once the entry is written would only be for the display, which the log watcher feeds.
      if (key === 'eb-sync-log' && data.has('eb-sync-log')) readBack++;
      return read(key);
    });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(JSON.parse(data.get('eb-connected')!)).toEqual(['s']);
    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'bank', title: 'Bank connected' })]);
    expect(readBack).toBe(0);
  });

  it('keeps the bank and revokes nothing when eb-connected cannot be written after the list', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-connected');

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(deleteSession).not.toHaveBeenCalled();
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
  });

  it('still tells the previous consent stayed open when the log cannot be written', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-sync-log');
    deleteSession.mockRejectedValue(new Error('Bank unreachable'));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(api.toast.error).toHaveBeenCalledTimes(1);
    expect(api.toast.error).toHaveBeenCalledWith(
      'The consent at Demo Bank could not be closed. You can try again from the overview.',
    );
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(JSON.parse(data.get('eb-connected')!)).toEqual(['s']);
  });

  it('keeps the new bank when closing the previous consent fails', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    deleteSession.mockRejectedValue(new Error('Bank unreachable'));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(deleteSession).toHaveBeenCalledWith('old');
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
  });
});

describe('useBankSync: every change applies to the stored bank list', () => {
  const RENEWED_ELSEWHERE =
    'The consent for Bank A was renewed in another tab, so nothing was removed. Check the new consent, then remove the bank again if you still want to.';

  /** The hook on screen with Bank A loaded and its dialog open. */
  async function managing() {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.connections).toHaveLength(1));
    act(() => hook.result.current.setDialog({ kind: 'bank', sessionId: 'sess-a' }));
    return { ...made, ...hook };
  }

  it('removes nothing when another tab renewed the bank, and asks again on its new consent', async () => {
    const { result, api, data } = await managing();
    const renewed = { ...BANK_A, sessionId: 'sess-a2', validUntil: '2027-06-01T00:00:00Z' };
    data.set('eb-connections', JSON.stringify([renewed]));

    await act(() => result.current.removeBank('sess-a'));

    expect(deleteSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([renewed]);
    expect(result.current.connections).toEqual([renewed]);
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a2' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_ELSEWHERE);
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('asks again when another tab renews the bank while its consent is being closed', async () => {
    const { result, api, data } = await managing();
    let closed = () => {};
    deleteSession.mockImplementationOnce(() => new Promise<void>((resolve) => (closed = resolve)));
    const renewed = { ...BANK_A, sessionId: 'sess-a2' };

    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeBank('sess-a');
    });
    await waitFor(() => expect(deleteSession).toHaveBeenCalled());
    data.set('eb-connections', JSON.stringify([renewed]));
    await act(async () => {
      closed();
      await removing;
    });

    expect(stored(data)).toEqual([renewed]);
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a2' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_ELSEWHERE);
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('closes the dialog without a log entry when another tab already removed the bank', async () => {
    const { result, api, data } = await managing();
    data.set('eb-connections', '[]');

    await act(() => result.current.removeBank('sess-a'));

    expect(deleteSession).not.toHaveBeenCalled();
    expect(result.current.connections).toEqual([]);
    expect(result.current.dialog).toBeNull();
    expect(data.has('eb-sync-log')).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('logs no removal it could not save, and a new try saves it without closing the consent twice', async () => {
    const { result, api, data } = await managing();
    const set = api.storage.set.getMockImplementation()!;
    let full = true;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-connections' && full) {
        full = false;
        throw new Error('Storage is full');
      }
      return set(key, value);
    });

    await act(() => result.current.removeBank('sess-a'));

    expect(api.toast.error).toHaveBeenCalledWith('Storage is full');
    expect(stored(data)).toEqual([BANK_A]);
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a' });
    expect(data.has('eb-sync-log')).toBe(false);

    await act(() => result.current.removeBank('sess-a'));

    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(stored(data)).toEqual([]);
    expect(result.current.dialog).toBeNull();
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Bank removed', detail: 'Bank A' })]);
  });

  it('stops watching the bank list once unmounted', async () => {
    const { ctx } = makeCtx();
    const { result, unmount } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(watching.size).toBe(1);

    unmount();

    expect(watching.size).toBe(0);
  });

  it('keeps a bank connected while an auto sync runs, and the sync it recorded', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    await savePending(api.storage, 's', DEMO);
    const { deps, release } = heldSync();
    // On the web, the bank comes back to a new tab, whose load starts the auto sync when it is due.
    const autoSync = autoSyncIfDue({
      storage: api.storage,
      createSyncDeps: async () => deps as never,
      now: () => SYNCED_AT,
      log: vi.fn(),
    });
    await waitFor(() => expect(deps.getTransactions).toHaveBeenCalled());

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await landed(result);
    await act(async () => {
      release();
      await autoSync;
    });

    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-a', 'sess-1']);
    expect(stored(data)[0].accounts[0]).toMatchObject({ lastSyncedOn: '2026-12-13', lastSyncedAt: SYNCED_AT });
    expect(result.current.connections).toEqual(stored(data));
  });

  it('tells the result of a manual sync when the log cannot be written', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { deps, release } = heldSync();
    syncDeps = deps;
    refuseWrites(api, 'eb-sync-log');
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    let syncing: Promise<void> = Promise.resolve();
    act(() => {
      syncing = result.current.sync({}, 'manual');
    });
    await waitFor(() => expect(deps.getTransactions).toHaveBeenCalled());
    await act(async () => {
      release();
      await syncing;
    });

    expect(api.toast.success).toHaveBeenCalledTimes(1);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(stored(data)[0].accounts[0]).toMatchObject({ lastSyncedOn: '2026-12-13' });
    expect(result.current.busy).toBeNull();
  });

  it('removes a bank without an unhandled rejection when the log cannot be written', async () => {
    const { result, api, data } = await managing();
    refuseWrites(api, 'eb-sync-log');

    await expect(act(() => result.current.removeBank('sess-a'))).resolves.toBeUndefined();

    expect(stored(data)).toEqual([]);
    expect(deleteSession).toHaveBeenCalledWith('sess-a');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('keeps a link made while a manual sync runs, and the sync it recorded', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { deps, release } = heldSync();
    syncDeps = deps;
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    let syncing: Promise<void> = Promise.resolve();
    act(() => {
      syncing = result.current.sync({}, 'manual');
    });
    await waitFor(() => expect(deps.getTransactions).toHaveBeenCalled());
    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'wf-2' }));
    await act(async () => {
      release();
      await syncing;
    });

    const [bank] = stored(data);
    expect(bank.accounts[0]).toMatchObject({ accountId: 'wf-1', lastSyncedOn: '2026-12-13', lastSyncedAt: SYNCED_AT });
    expect(bank.accounts[1]).toEqual({ ...BANK_A.accounts[1], accountId: 'wf-2' });
    expect(result.current.connections).toEqual(stored(data));
  });

  it.each<[string, (app: BankSync) => Promise<unknown>, Connection[]]>([
    [
      'links an account',
      (app) => save(app, 'sess-a', 'a-2', { accountId: 'wf-2' }),
      [{ ...BANK_A, accounts: [BANK_A.accounts[0], { ...BANK_A.accounts[1], accountId: 'wf-2' }] }, BANK_B],
    ],
    [
      'pauses an account',
      (app) => save(app, 'sess-a', 'a-1', { syncEnabled: false }),
      [{ ...BANK_A, accounts: [{ ...BANK_A.accounts[0], syncEnabled: false }, BANK_A.accounts[1]] }, BANK_B],
    ],
    ['changes a color', (app) => app.setColor('sess-a', '#8a1c14'), [{ ...BANK_A, color: '#8a1c14' }, BANK_B]],
    ['removes a bank', (app) => app.removeBank('sess-a'), [BANK_B]],
  ])('keeps the bank another tab connected when this one %s', async (_label, change, expected) => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    // Another tab connected a bank: this one still shows the list it loaded.
    data.set('eb-connections', JSON.stringify([BANK_A, BANK_B]));

    await act(() => change(result.current));

    expect(stored(data)).toEqual(expected);
    expect(result.current.connections).toEqual(expected);
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: what an auto sync leaves on screen', () => {
  // The consent of BANK_A ends on 2027-03-01, after which the auto sync would wait.
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-13T10:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('shows its log entry, when it ran and the totals it imported, once it ends', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    const ranAt = Date.now() - 60_000;
    const deps = {
      ...heldSync().deps,
      getTransactions: vi.fn(async () => []),
      importActivities: vi.fn(async () => {
        // Wealthfolio holds the imported rows once the import answers.
        api.activities.getAll.mockResolvedValue(
          ['r1', 'r2', 'r3'].map((ref) => ({
            date: new Date(ranAt).toISOString(),
            sourceRecordId: `addon:enable-banking-connect:${ref}`,
          })),
        );
        return { summary: { imported: 3, duplicates: 0, skipped: 0 } };
      }),
    };

    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => deps as never,
        now: () => ranAt,
        log: vi.fn(),
      }),
    );

    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 3, recent: 3 }));
    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'auto', ok: true, at: ranAt })]);
    expect(result.current.lastAutoRun).toBe(ranAt);
  });

  it('keeps the log on screen and only warns when what the auto sync did cannot be read back', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toBeDefined());
    api.activities.getAll.mockRejectedValue(new Error('Database is locked'));

    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: Date.now,
        log: vi.fn(),
      }),
    );

    await waitFor(() => expect(api.logger.warn).toHaveBeenCalledWith('What the auto sync did could not be read back'));
    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'auto' })]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('reads when it ran and the totals again even when its log entry cannot be written', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    refuseWrites(api, 'eb-sync-log');
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    const ranAt = Date.now() - 60_000;
    api.activities.getAll.mockResolvedValue([
      { date: new Date(ranAt).toISOString(), sourceRecordId: 'addon:enable-banking-connect:r1' },
    ] as never);

    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: () => ranAt,
        log: vi.fn(),
      }).catch(() => {}),
    );

    await waitFor(() => expect(result.current.lastAutoRun).toBe(ranAt));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 }));
    expect(result.current.log).toEqual([]);
  });

  it('reads the totals again even when the time of the run cannot be read', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    api.activities.getAll.mockResolvedValue([
      { date: new Date().toISOString(), sourceRecordId: 'addon:enable-banking-connect:r1' },
    ] as never);
    // The screen's own read of when the auto sync ran fails; the auto sync reads its storage apart.
    const get = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-last-auto-sync') throw new Error('Storage is locked');
      return get(key);
    });
    const storage = {
      get: async (k: string) => data.get(k) ?? null,
      set: async (k: string, v: string) => void data.set(k, v),
    };

    await act(() =>
      autoSyncIfDue({
        storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: Date.now,
        log: vi.fn(),
      }),
    );

    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 }));
    expect(api.logger.warn).toHaveBeenCalledWith('What the auto sync did could not be read back');
  });

  it('keeps a log entry written while the stored log is read', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    // The first read of the log, on load, gets the log as it was and answers late.
    const get = api.storage.get.getMockImplementation()!;
    let answerRead: () => void = () => {};
    let held = true;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key !== 'eb-sync-log' || !held) return get(key);
      held = false;
      const before = await get(key);
      await new Promise<void>((resolve) => (answerRead = resolve));
      return before;
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(api.storage.get).toHaveBeenCalledWith('eb-sync-log'));
    const storage = {
      get: async (k: string) => data.get(k) ?? null,
      set: async (k: string, v: string) => void data.set(k, v),
    };
    await act(() =>
      autoSyncIfDue({
        storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: Date.now,
        log: vi.fn(),
      }),
    );
    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'auto' })]);

    await act(async () => answerRead());

    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'auto' })]);
  });

  it('keeps the totals an earlier read got when a later one fails', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    const row = { date: new Date().toISOString(), sourceRecordId: 'addon:enable-banking-connect:r1' };
    let answerFirst: () => void = () => {};
    api.activities.getAll
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = () => resolve([row] as never))))
      .mockRejectedValueOnce(new Error('Database is locked'));
    const pass = (at: number) =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: () => at,
        log: vi.fn(),
      });
    await act(() => pass(Date.now()));
    await act(() => pass(Date.now() + 7 * 3_600_000));
    await waitFor(() => expect(api.logger.warn).toHaveBeenCalledWith('What the auto sync did could not be read back'));

    await act(async () => answerFirst());

    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 }));
  });

  it('reads the totals again once an account is linked elsewhere, over a read still under way', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        date: new Date().toISOString(),
        sourceRecordId: `addon:enable-banking-connect:r${i}`,
      }));
    // The auto sync's read of the former account answers late.
    let answerFormer: () => void = () => {};
    api.activities.getAll.mockImplementation((async (accountId: string) =>
      accountId === 'wf-2' ? rows(2) : []) as never);
    api.activities.getAll.mockImplementationOnce(
      () => new Promise((resolve) => (answerFormer = () => resolve(rows(5) as never))),
    );
    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: Date.now,
        log: vi.fn(),
      }),
    );

    await act(() => save(result.current, 'sess-a', 'a-1', { accountId: 'wf-2' }));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 2, recent: 2 }));
    await act(async () => answerFormer());

    expect(result.current.stats['a-1']).toEqual({ imported: 2, recent: 2 });
  });

  it('keeps the totals of a later read when an earlier one ends after it', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        date: new Date().toISOString(),
        sourceRecordId: `addon:enable-banking-connect:r${i}`,
      }));
    // The auto sync's read of the totals is slow and gets the rows as they were.
    let answerSlowRead: () => void = () => {};
    api.activities.getAll.mockImplementationOnce(
      () => new Promise((resolve) => (answerSlowRead = () => resolve(rows(1) as never))),
    );
    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: Date.now,
        log: vi.fn(),
      }),
    );
    await waitFor(() => expect(api.activities.getAll).toHaveBeenCalledTimes(2));
    // A manual sync then imports more, and its own read ends first.
    api.activities.getAll.mockResolvedValue(rows(4) as never);
    syncDeps = { ...heldSync().deps, getTransactions: vi.fn(async () => []) };
    await act(() => result.current.sync({}, 'manual'));
    await waitFor(() => expect(result.current.stats['a-1']?.imported).toBe(4));

    await act(async () => answerSlowRead());

    expect(result.current.stats['a-1']?.imported).toBe(4);
  });

  it('shows the entry of a manual sync without asking for the stored log again', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const held = heldSync();
    syncDeps = held.deps;
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    const logReads = () => api.storage.get.mock.calls.filter(([key]) => key === 'eb-sync-log').length;
    const before = logReads();

    let syncing: Promise<void> = Promise.resolve();
    act(() => {
      syncing = result.current.sync({}, 'manual');
    });
    await waitFor(() => expect(held.deps.getTransactions).toHaveBeenCalled());
    await act(async () => {
      held.release();
      await syncing;
    });

    expect(result.current.log).toEqual([expect.objectContaining({ kind: 'manual', ok: true })]);
    // One read: the append's own, before it writes.
    expect(logReads() - before).toBe(1);
  });

  it('stops watching the log and the auto sync once unmounted', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    const { result, unmount } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toBeDefined());
    expect(watchingLog.size).toBe(1);

    unmount();
    const reads = api.activities.getAll.mock.calls.length;
    const deps = { ...heldSync().deps, getTransactions: vi.fn(async () => []) };
    await autoSyncIfDue({
      storage: api.storage,
      createSyncDeps: async () => deps as never,
      now: Date.now,
      log: vi.fn(),
    });

    expect(deps.getTransactions).toHaveBeenCalled();
    expect(watchingLog.size).toBe(0);
    expect(api.activities.getAll.mock.calls.length).toBe(reads);
  });
});

describe('useBankSync: an auto sync another tab ran', () => {
  const EARLIER = Date.parse('2026-12-29T06:00:00Z');
  const LATER = Date.parse('2026-12-29T12:00:00Z');
  const ENTRY: LogEntry = { at: LATER, kind: 'auto', ok: true, title: 'Auto sync', detail: '1 new' };
  const row = { date: new Date().toISOString(), sourceRecordId: 'addon:enable-banking-connect:r1' };
  const TOTALS_UNREAD = 'What the auto sync did could not be read back';

  /** The overview on screen since before that pass, which left its trace in storage alone. */
  async function shownBefore() {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    made.data.set('eb-last-auto-sync', String(EARLIER));
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), { initialProps: { visit: {} } });
    await waitFor(() => expect(hook.result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 }));
    await waitFor(() => expect(hook.result.current.lastAutoRun).toBe(EARLIER));
    const passElsewhere = () => {
      made.data.set('eb-last-auto-sync', String(LATER));
      made.data.set('eb-sync-log', JSON.stringify([ENTRY]));
      made.api.activities.getAll.mockImplementation(async () => [row] as never);
    };
    const comeBack = (how: 'focus' | 'visibilitychange' | 'visit') =>
      act(async () => {
        if (how === 'visit') hook.rerender({ visit: {} });
        else (how === 'focus' ? window : document).dispatchEvent(new Event(how));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    return { ...made, ...hook, passElsewhere, comeBack };
  }

  it.each(['focus', 'visibilitychange', 'visit'] as const)(
    'shows its history, its time and its totals once the user comes back: %s',
    async (how) => {
      const { result, passElsewhere, comeBack } = await shownBefore();
      passElsewhere();
      await comeBack(how);
      expect(result.current.log).toEqual([ENTRY]);
      expect(result.current.lastAutoRun).toBe(LATER);
      expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 });
    },
  );

  it('does not read the activities again when no pass ran meanwhile', async () => {
    const { api, comeBack } = await shownBefore();
    const reads = api.activities.getAll.mock.calls.length;
    await comeBack('focus');
    expect(api.activities.getAll.mock.calls.length).toBe(reads);
  });

  it('reads the totals at the next return when they could not be read', async () => {
    const { result, api, passElsewhere, comeBack } = await shownBefore();
    passElsewhere();
    api.activities.getAll.mockRejectedValueOnce(new Error('Database is locked'));
    await comeBack('focus');
    expect(api.logger.warn).toHaveBeenCalledWith(TOTALS_UNREAD);
    expect(result.current.log).toEqual([ENTRY]);
    expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 });

    await comeBack('focus');
    expect(result.current.lastAutoRun).toBe(LATER);
    expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 });
  });

  it.each(['focus', 'visit'] as const)(
    'reads the bank list with it, so the totals are those of the banks as they are now: %s',
    async (how) => {
      const { result, data, passElsewhere, comeBack } = await shownBefore();
      const accounts = [{ ...BANK_A.accounts[0], uid: 'a2-1', lastSyncedAt: LATER }];
      data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'sess-a2', accounts }]));
      passElsewhere();
      await comeBack(how);
      expect(result.current.connections[0].accounts[0]).toMatchObject({ uid: 'a2-1', lastSyncedAt: LATER });
      expect(result.current.stats).toEqual({ 'a2-1': { imported: 1, recent: 1 } });
    },
  );

  it('reads the totals at the next return when they could not be read on load, without a pass meanwhile', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    made.data.set('eb-last-auto-sync', String(EARLIER));
    made.api.activities.getAll.mockRejectedValueOnce(new Error('Database is locked'));
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.lastAutoRun).toBe(EARLIER));
    await waitFor(() => expect(made.api.activities.getAll).toHaveBeenCalled());
    expect(result.current.stats).toEqual({});

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current.stats['a-1']).toEqual({ imported: 0, recent: 0 });
  });

  it('keeps the time of a pass of this tab that ends while the one of the other tab is read', async () => {
    const { result, api, data, passElsewhere, comeBack } = await shownBefore();
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    passElsewhere();
    let answer: () => void = () => {};
    const get = api.storage.get.getMockImplementation()!;
    let held = false;
    api.storage.get.mockImplementation((key: string) => {
      if (key !== 'eb-last-auto-sync' || held) return get(key);
      held = true;
      return new Promise((resolve) => (answer = () => resolve(String(LATER))));
    });
    await comeBack('focus');
    const own = LATER + 7 * 3_600_000;
    await act(() =>
      autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) }) as never,
        now: () => own,
        log: vi.fn(),
      }),
    );
    await waitFor(() => expect(result.current.lastAutoRun).toBe(own));
    await act(async () => answer());
    expect(result.current.lastAutoRun).toBe(own);
  });
});

describe('useBankSync: a change on a bank another tab renewed or removed', () => {
  const RENEWED_TEXT =
    'The consent for Bank A was renewed in another tab, so nothing was changed: check the new consent, then make your change again if you still want to.';
  /** Bank A as another tab renewed it: a new session and new uids, the links carried over by IBAN or name. */
  const RENEWED: Connection = {
    ...BANK_A,
    sessionId: 'sess-a2',
    validUntil: '2027-06-01T00:00:00Z',
    accounts: [
      { uid: 'a2-2', name: 'Savings', currency: 'EUR' },
      { uid: 'a2-1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' },
    ],
  };

  /** The hook on screen with Bank A loaded and `dialog` open. */
  async function showing(dialog: Dialog) {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.connections).toHaveLength(1));
    act(() => hook.result.current.setDialog(dialog));
    return { ...made, ...hook };
  }

  const comeBack = (...events: Array<'focus' | 'visibilitychange'>) =>
    act(async () => {
      for (const event of events) {
        if (event === 'focus') window.dispatchEvent(new Event('focus'));
        else document.dispatchEvent(new Event('visibilitychange'));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  it.each<[string, string, Patch, string]>([
    ['links', 'a-2', { accountId: 'wf-2' }, 'a2-2'],
    ['unlinks', 'a-1', { accountId: undefined }, 'a2-1'],
    ['pauses', 'a-1', { syncEnabled: false }, 'a2-1'],
    ['sets the start date of', 'a-1', { importFrom: '2026-12-01' }, 'a2-1'],
  ])(
    '%s nothing on a consent renewed in another tab, and reopens the editor on the new one',
    async (_label, uid, patch, next) => {
      const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid });
      data.set('eb-connections', JSON.stringify([RENEWED]));

      let outcome: unknown;
      await act(async () => {
        outcome = await save(result.current, 'sess-a', uid, patch);
      });

      expect(outcome).toBe('gone');
      expect(stored(data)).toEqual([RENEWED]);
      expect(result.current.connections).toEqual([RENEWED]);
      expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: next });
      expect(api.toast.warning).toHaveBeenCalledTimes(1);
      expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
      expect(api.toast.error).not.toHaveBeenCalled();
    },
  );

  it('closes a dialog only while the hook still shows it', async () => {
    const { result } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    const moved = { kind: 'account', sessionId: 'sess-a2', uid: 'a2-1' } as const;
    act(() => result.current.setDialog(moved));

    act(() => result.current.closeDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' }));
    expect(result.current.dialog).toEqual(moved);
    act(() => result.current.closeDialog({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-2' }));
    expect(result.current.dialog).toEqual(moved);
    act(() => result.current.closeDialog({ kind: 'bank', sessionId: 'sess-a2' }));
    expect(result.current.dialog).toEqual(moved);

    act(() => result.current.closeDialog(moved));
    expect(result.current.dialog).toBeNull();
  });

  it('goes back to Manage bank from an account dialog opened there, and closes one opened from the overview', async () => {
    const { result } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1', from: 'bank' });

    act(() => result.current.closeDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-1', from: 'bank' }));
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a' });

    act(() => result.current.setDialog({ kind: 'remove', sessionId: 'sess-a' }));
    act(() => result.current.closeDialog({ kind: 'remove', sessionId: 'sess-a' }));
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a' });

    act(() => result.current.setDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' }));
    act(() => result.current.closeDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' }));
    expect(result.current.dialog).toBeNull();
  });

  it('closes a dialog and Manage bank behind it when the user leaves for another page, only while it shows', async () => {
    const fromBank = { kind: 'account', sessionId: 'sess-a', uid: 'a-1', from: 'bank' } as const;
    const { result } = await showing(fromBank);

    act(() => result.current.leaveDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' }));
    expect(result.current.dialog).toEqual(fromBank);

    act(() => result.current.leaveDialog(fromBank));
    expect(result.current.dialog).toBeNull();
  });

  it('keeps an account dialog opened from Manage bank on its way back there once another tab renewed the bank', async () => {
    const { result, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1', from: 'bank' });
    data.set('eb-connections', JSON.stringify([RENEWED]));

    await act(() => save(result.current, 'sess-a', 'a-1', { syncEnabled: false }));

    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-1', from: 'bank' });
  });

  it('goes back to Manage bank of the renewed bank when it left out the account opened from there', async () => {
    const { result, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2', from: 'bank' });
    data.set('eb-connections', JSON.stringify([{ ...RENEWED, accounts: [RENEWED.accounts[1]] }]));

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'wf-2' }));

    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a2' });
  });

  it('moves the removal to the renewed bank, to be confirmed again there', async () => {
    const { result, data } = await showing({ kind: 'remove', sessionId: 'sess-a' });
    data.set('eb-connections', JSON.stringify([RENEWED]));

    await act(() => result.current.removeBank('sess-a'));

    expect(stored(data)).toEqual([RENEWED]);
    expect(result.current.dialog).toEqual({ kind: 'remove', sessionId: 'sess-a2' });
  });

  it.each<[string, Array<'focus' | 'visibilitychange'>, boolean]>([
    ['as the user comes back', ['focus', 'visibilitychange'], false],
    ['as the click on Remove brings the focus back', ['focus'], true],
  ])('says once that nothing was removed, %s', async (_label, events, confirmed) => {
    const { result, api, data } = await showing({ kind: 'remove', sessionId: 'sess-a' });
    data.set('eb-connections', JSON.stringify([RENEWED]));

    const back = comeBack(...events);
    if (confirmed) await act(() => result.current.removeBank('sess-a'));
    await back;

    expect(result.current.dialog).toEqual({ kind: 'remove', sessionId: 'sess-a2' });
    expect(stored(data)).toEqual([RENEWED]);
    expect(deleteSession).not.toHaveBeenCalled();
    expect(api.toast.warning.mock.calls).toEqual([
      [
        'The consent for Bank A was renewed in another tab, so nothing was removed. Check the new consent, then remove the bank again if you still want to.',
      ],
    ]);
  });

  it('changes nothing and closes the editor once another tab removed the bank', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    data.set('eb-connections', JSON.stringify([BANK_B]));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { syncEnabled: false });
    });

    expect(outcome).toBe('gone');
    expect(stored(data)).toEqual([BANK_B]);
    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith('Bank A was removed in another tab, so nothing was changed.');
  });

  it('changes nothing and closes the editor when the renewed consent left the account out', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    const without = { ...RENEWED, accounts: [RENEWED.accounts[1]] };
    data.set('eb-connections', JSON.stringify([without]));

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'wf-2' }));

    expect(stored(data)).toEqual([without]);
    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Savings · EUR is not part of the renewed consent for Bank A, so nothing was changed.',
    );
  });

  it('creates a cash account and links it when the bank is unchanged', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });

    expect(outcome).toBe('saved');
    expect(api.accounts.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bank A Savings' }));
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('names the created account as the user typed it, and stores no name on the bank account', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });

    await act(async () => {
      await save(result.current, 'sess-a', 'a-2', { accountId: 'new', name: 'Daily savings' });
    });

    expect(api.accounts.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Daily savings' }));
    expect(stored(data)[0].accounts[1]).toMatchObject({ accountId: 'wf-new', name: 'Savings' });
  });

  it('creates no account for a consent renewed in another tab before "create and link"', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    data.set('eb-connections', JSON.stringify([RENEWED]));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });

    expect(outcome).toBe('gone');
    expect(api.accounts.create).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([RENEWED]);
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-2' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
  });

  it('names the account it created when the consent was renewed in another tab meanwhile', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    let created = () => {};
    api.accounts.create.mockImplementationOnce(
      (payload) => new Promise((resolve) => (created = () => resolve({ id: 'wf-new', name: payload.name }))),
    );
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-new', name: 'Bank A Savings', isActive: true }]);

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalled());
    data.set('eb-connections', JSON.stringify([RENEWED]));
    let outcome: unknown;
    await act(async () => {
      created();
      outcome = await saving;
    });

    expect(outcome).toBe('gone');
    expect(stored(data)).toEqual([RENEWED]);
    expect(result.current.accounts).toEqual([expect.objectContaining({ id: 'wf-new' })]);
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-2' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Bank A Savings was created in Wealthfolio but not linked, as Bank A changed in another tab.',
    );
  });

  it('tells why the editor moved when the change it waited for then fails', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    let failed = () => {};
    api.accounts.create.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (failed = () => reject(new Error('Account limit reached')))),
    );

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalled());
    data.set('eb-connections', JSON.stringify([RENEWED]));
    await comeBack('focus');
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-2' });
    let outcome: unknown;
    await act(async () => {
      failed();
      outcome = await saving;
    });

    expect(outcome).toBe('failed');
    expect(api.toast.error).toHaveBeenCalledWith('Account limit reached');
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
  });

  it('names the account it created when the editor moved and the link then fails', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    let failed = () => {};
    api.accounts.getAll.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (failed = () => reject(new Error('Wealthfolio is busy')))),
    );

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    await waitFor(() => expect(api.accounts.getAll).toHaveBeenCalledTimes(2));
    data.set('eb-connections', JSON.stringify([RENEWED]));
    await comeBack('focus');
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-2' });
    let outcome: unknown;
    await act(async () => {
      failed();
      outcome = await saving;
    });

    expect(outcome).toBe('failed');
    expect(api.toast.error).toHaveBeenCalledWith('Wealthfolio is busy');
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Bank A Savings was created in Wealthfolio but not linked, as Bank A changed in another tab.',
    );
  });

  it('does not deny a save that landed just before another tab renewed the consent', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    let answered = () => {};
    api.spending.getContext.mockImplementationOnce(() => new Promise((resolve) => (answered = () => resolve(null))));

    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = save(result.current, 'sess-a', 'a-1', { syncEnabled: false });
    });
    await waitFor(() => expect(stored(data)[0].accounts[0].syncEnabled).toBe(false));
    // The renewal there read the saved pause and carried it.
    data.set(
      'eb-connections',
      JSON.stringify([{ ...RENEWED, accounts: [RENEWED.accounts[0], { ...RENEWED.accounts[1], syncEnabled: false }] }]),
    );
    await comeBack('focus');
    let outcome: unknown;
    await act(async () => {
      answered();
      outcome = await saving;
    });

    expect(outcome).toBe('saved');
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-1' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Bank A changed in another tab just after your change was saved: check that it still applies.',
    );
  });

  it('creates one account for two saves that overlap, as from a dialog closed and reopened meanwhile', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    let create: () => void = () => {};
    api.accounts.create.mockImplementationOnce(
      (payload: { name: string }) =>
        new Promise((resolve) => (create = () => resolve({ id: 'wf-new', name: payload.name }))),
    );

    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalledTimes(1));
    act(() => {
      second = save(result.current, 'sess-a', 'a-2', { accountId: 'new', name: 'Typed again' });
    });
    // The second save reaches the creation while the first one still waits on it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      create();
      await Promise.all([first, second]);
    });

    expect(await first).toBe('saved');
    expect(await second).toBe('saved');
    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  it('links the account it already created when a new try follows a failed save', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    api.storage.set.mockRejectedValueOnce(new Error('Storage is full'));

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new' }));
    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });

    expect(outcome).toBe('saved');
    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  /** Bank A once another tab changed its account `uid`. */
  const elsewhere = (uid: string, change: Partial<LinkedAccount>): Connection[] => [
    { ...BANK_A, accounts: BANK_A.accounts.map((a) => (a.uid === uid ? { ...a, ...change } : a)) },
  ];

  it('writes nothing over an account changed in another tab, and shows what is saved there', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    const other = elsewhere('a-1', { accountId: 'wf-2', importFrom: '2026-09-01' });
    data.set('eb-connections', JSON.stringify(other));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { accountId: 'wf-1', syncEnabled: false });
    });

    expect(outcome).toBe('changed');
    expect(stored(data)).toEqual(other);
    expect(api.storage.set).not.toHaveBeenCalledWith('eb-connections', expect.anything());
    expect(result.current.connections).toEqual(other);
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    // The dialog says it, beside what is saved.
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('saves over a sync another tab recorded meanwhile, which it keeps', async () => {
    const { result, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    data.set('eb-connections', JSON.stringify(elsewhere('a-1', { lastSyncedAt: SYNCED_AT })));

    await act(() => save(result.current, 'sess-a', 'a-1', { accountId: 'wf-1', syncEnabled: false }));

    expect(stored(data)[0].accounts[0]).toMatchObject({ syncEnabled: false, lastSyncedAt: SYNCED_AT });
  });

  it('creates no Wealthfolio account for one linked in another tab first', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    const other = elsewhere('a-2', { accountId: 'wf-2' });
    data.set('eb-connections', JSON.stringify(other));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });

    expect(outcome).toBe('changed');
    expect(api.accounts.create).not.toHaveBeenCalled();
    expect(stored(data)).toEqual(other);
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('names the account it created when another tab linked the bank account meanwhile, and links it on a new try', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    const other = elsewhere('a-2', { accountId: 'wf-2' });
    api.accounts.create.mockImplementationOnce(async (payload) => {
      data.set('eb-connections', JSON.stringify(other));
      return { id: 'wf-new', name: payload.name };
    });

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });

    expect(outcome).toBe('changed');
    expect(stored(data)).toEqual(other);
    expect(api.toast.warning).toHaveBeenCalledExactlyOnceWith(
      'Bank A Savings was created in Wealthfolio but not linked, as Bank A changed in another tab.',
    );

    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    expect(outcome).toBe('saved');
    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  it('still links the account created after a save that left the bank account as it was', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    api.accounts.create.mockImplementationOnce(async (payload) => {
      data.set('eb-connections', JSON.stringify(elsewhere('a-2', { accountId: 'wf-2' })));
      return { id: 'wf-new', name: payload.name };
    });
    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new' }));
    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'wf-2' }));

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new' }));

    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  /** Creating a Wealthfolio account for a-2, `wf-x`, whose link is refused: another tab linked a-2 meanwhile. */
  const refusedCreate = async () => {
    const made = await showing(null);
    made.api.accounts.create.mockImplementationOnce(async (payload) => {
      made.data.set('eb-connections', JSON.stringify(elsewhere('a-2', { accountId: 'wf-2' })));
      return { id: 'wf-x', name: payload.name };
    });
    await act(() => save(made.result.current, 'sess-a', 'a-2', { accountId: 'new' }));
    return made;
  };

  it.each([
    ['deleted', []],
    ['archived', [{ id: 'wf-x', name: 'Bank A Savings', isArchived: true }]],
  ])('creates another account once the one left without a link was %s in Wealthfolio', async (_, left) => {
    const { result, api, data } = await refusedCreate();
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: '' }, { id: 'wf-2', name: '' }, ...left]);

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new', name: 'Fresh' }));

    expect(api.accounts.create).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Fresh' }));
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  it.each(['here', 'in another tab'])(
    'creates another account once the one left without a link was linked to another bank account %s',
    async (where) => {
      const { result, api, data } = await refusedCreate();
      if (where === 'here') await act(() => save(result.current, 'sess-a', 'a-1', { accountId: 'wf-x' }));
      else {
        const [bank] = stored(data);
        const accounts = bank.accounts.map((a) => (a.uid === 'a-1' ? { ...a, accountId: 'wf-x' } : a));
        data.set('eb-connections', JSON.stringify([{ ...bank, accounts }]));
      }

      await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new', name: 'Savings' }));

      expect(api.accounts.create).toHaveBeenCalledTimes(2);
      expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-x', 'wf-new']);
    },
  );

  /** The account `wf-x` left without a link, and a-2 to link again. */
  const leftAlone = async () => {
    const made = await refusedCreate();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    await act(() => refreshConnections(made.api.storage));
    return made;
  };
  const accountsOf = (...ids: string[]) => ids.map((id) => ({ id, name: '', accountType: 'CASH', isArchived: false }));

  it('creates no second account when two saves link the one left without a link at the same time', async () => {
    const { result, api, data } = await leftAlone();
    const app = result.current;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    api.accounts.getAll
      .mockResolvedValueOnce(accountsOf('wf-1', 'wf-x'))
      .mockImplementationOnce(() => held.then(() => accountsOf('wf-1', 'wf-x')));

    try {
      await act(async () => {
        const first = save(app, 'sess-a', 'a-2', { accountId: 'new' });
        const second = save(app, 'sess-a', 'a-2', { accountId: 'new' });
        await first;
        release();
        await second;
      });
    } finally {
      release();
    }

    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-x');
  });

  it('creates one account for two saves at the same time once the one left was deleted, a late read included', async () => {
    const { result, api, data } = await leftAlone();
    const app = result.current;
    let late: () => void = () => {};
    let after: () => void = () => {};
    const lateRead = new Promise<void>((resolve) => (late = resolve));
    const readAfter = new Promise<void>((resolve) => (after = resolve));
    api.accounts.getAll
      .mockResolvedValueOnce(accountsOf('wf-1'))
      .mockImplementationOnce(() => lateRead.then(() => accountsOf('wf-1')))
      .mockImplementationOnce(() => readAfter.then(() => accountsOf('wf-1', 'wf-new')));

    try {
      await act(async () => {
        const saves = [1, 2].map(() => save(app, 'sess-a', 'a-2', { accountId: 'new' }));
        await waitFor(() => expect(api.accounts.create).toHaveBeenCalledTimes(2));
        await listReadAfter(api, late);
        after();
        await Promise.all(saves);
      });
    } finally {
      late();
      after();
    }

    expect(api.accounts.create).toHaveBeenCalledTimes(2);
    expect(stored(data)[0].accounts[1].accountId).toBe('wf-new');
  });

  it('creates another account once another tab linked the one left while the Wealthfolio accounts were read', async () => {
    const { result, api, data } = await leftAlone();
    api.accounts.getAll.mockImplementationOnce(async () => {
      data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-x' })));
      return accountsOf('wf-1', 'wf-x');
    });

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'new' }));

    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-x', 'wf-new']);
  });

  it('keeps the account left without a link for a new try when the click that chose it for another one is refused', async () => {
    const { result, api, data } = await leftAlone();
    const app = result.current;
    data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-9' })));
    const create = { uid: 'a-2', patch: { accountId: 'new' } };
    await act(() => link(app, 'sess-a', [create, { uid: 'a-1', patch: { accountId: 'wf-x' } }]));

    await act(() => link(result.current, 'sess-a', [create]));

    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-9', 'wf-x']);
  });

  /** Holds the next read of the list, which gives what storage held as it started, or holds as it ends. */
  const heldRead = ({ api, data }: Pick<ReturnType<typeof makeCtx>, 'api' | 'data'>, gives: 'start' | 'end') => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const asked = new Promise<void>((resolve) => {
      api.storage.get.mockImplementationOnce(async (key) => {
        const before = data.get(key) ?? null;
        resolve();
        await held;
        return gives === 'start' ? before : (data.get(key) ?? null);
      });
    });
    return { asked, release: () => release() };
  };

  it('reads the totals of the link shown after a save with nothing to write that a later read overtook', async () => {
    const made = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    const { result, api, data } = made;
    const row = { date: SYNCED_AT, sourceRecordId: 'addon:enable-banking-connect:r1' };
    api.activities.getAll.mockImplementation(async (id?: string) => (id === 'wf-3' ? [row, row, row] : [row]) as never);
    data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-2' })));
    const { asked, release } = heldRead(made, 'start');

    try {
      await act(async () => {
        const saving = save(result.current, 'sess-a', 'a-1', { accountId: 'wf-2' });
        await asked;
        data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-3' })));
        await refreshConnections(api.storage);
        release();
        expect(await saving).toBe('saved');
      });
    } finally {
      release();
    }

    expect(result.current.connections[0].accounts[0].accountId).toBe('wf-3');
    await waitFor(() => expect(api.activities.getAll).toHaveBeenLastCalledWith('wf-3'));
    await waitFor(() => expect(result.current.stats['a-1']?.imported).toBe(3));
  });

  it('shows what refused a save even when a read that started after it ended first', async () => {
    const made = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    const { result, api, data } = made;
    const { asked, release } = heldRead(made, 'end');

    try {
      await act(async () => {
        const saving = save(result.current, 'sess-a', 'a-1', { accountId: 'wf-2' });
        await asked;
        await refreshConnections(api.storage);
        data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-3' })));
        release();
        expect(await saving).toBe('changed');
      });
    } finally {
      release();
    }

    expect(result.current.connections[0].accounts[0].accountId).toBe('wf-3');
  });

  it('creates another account when the one left is chosen for another bank account in the same click', async () => {
    const { result, data } = await leftAlone();

    await act(() =>
      link(result.current, 'sess-a', [
        { uid: 'a-2', patch: { accountId: 'new' } },
        { uid: 'a-1', patch: { accountId: 'wf-x' } },
      ]),
    );

    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-x', 'wf-new']);
  });

  it('names the account an earlier try created once the bank is renewed in another tab before the next one', async () => {
    const { result, api, data } = await showing(null);
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-a' }));
    api.storage.set.mockRejectedValueOnce(new Error('Storage is full'));
    const choices = [
      { uid: 'a-1', patch: { accountId: 'wf-1' } },
      { uid: 'a-2', patch: { accountId: 'new' } },
    ];
    await act(() => link(result.current, 'sess-a', choices));
    data.set('eb-connections', JSON.stringify([RENEWED]));

    let outcome: unknown;
    await act(async () => {
      outcome = await link(result.current, 'sess-a', choices);
    });

    expect(outcome).toMatchObject({ outcome: 'gone', written: {} });
    expect(stored(data)).toEqual([RENEWED]);
    expect(api.toast.warning).toHaveBeenCalledExactlyOnceWith(
      'Bank A Savings was created in Wealthfolio but not linked, as Bank A changed in another tab.',
    );
  });

  it('gives the start of the second of two saves that waited for the same creation to the account created', async () => {
    const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-2' });
    let create: () => void = () => {};
    api.accounts.create.mockImplementationOnce(
      (payload: { name: string }) =>
        new Promise((resolve) => (create = () => resolve({ id: 'wf-new', name: payload.name }))),
    );
    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = save(result.current, 'sess-a', 'a-2', { accountId: 'new' });
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalledTimes(1));
    act(() => {
      second = save(result.current, 'sess-a', 'a-2', { accountId: 'new', importFrom: '2026-06-01' });
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      create();
      await Promise.all([first, second]);
    });

    expect([await first, await second]).toEqual(['saved', 'saved']);
    expect(api.accounts.create).toHaveBeenCalledTimes(1);
    expect(stored(data)[0].accounts[1]).toMatchObject({ accountId: 'wf-new', importFrom: '2026-06-01' });
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('links again an account whose Wealthfolio account was deleted, whose link storage still holds', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-2', name: 'Savings', accountType: 'CASH' }]);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections[0]?.accounts[0].absent).toBe('deleted'));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { accountId: 'wf-2' });
    });

    expect(outcome).toBe('saved');
    expect(stored(data)[0].accounts[0].accountId).toBe('wf-2');
  });

  it('writes and creates nothing for several accounts once one of them changed in another tab', async () => {
    const { result, api, data } = await showing(null);
    const other = elsewhere('a-2', { accountId: 'wf-9' });
    data.set('eb-connections', JSON.stringify(other));

    let outcome: unknown;
    await act(async () => {
      outcome = await link(result.current, 'sess-a', [
        { uid: 'a-1', patch: { accountId: 'new' } },
        { uid: 'a-2', patch: { accountId: 'wf-2' } },
      ]);
    });

    expect(outcome).toEqual({ outcome: 'changed', uid: 'a-2', others: ['a-1'], written: {} });
    expect(api.accounts.create).not.toHaveBeenCalled();
    expect(stored(data)).toEqual(other);
    expect(result.current.busy).toBeNull();
    expect(result.current.arrival).toBeUndefined();
  });

  it('stops at an account changed in another tab while the first one is saved, and says what it wrote', async () => {
    const { result, api, data } = await showing(null);
    api.spending.getContext.mockImplementationOnce(async () => {
      const [bank] = stored(data);
      const accounts = bank.accounts.map((a) => (a.uid === 'a-2' ? { ...a, accountId: 'wf-9' } : a));
      data.set('eb-connections', JSON.stringify([{ ...bank, accounts }]));
      return null;
    });

    let outcome: unknown;
    await act(async () => {
      outcome = await link(result.current, 'sess-a', [
        { uid: 'a-1', patch: { accountId: 'wf-1', importFrom: '2026-01-01' } },
        { uid: 'a-2', patch: { accountId: 'wf-2' } },
      ]);
    });

    expect(outcome).toEqual({
      outcome: 'changed',
      uid: 'a-2',
      others: [],
      written: { 'a-1': { target: 'wf-1', syncEnabled: true, importFrom: '2026-01-01' } },
    });
    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-1', 'wf-9']);
    expect(result.current.busy).toBeNull();
  });

  it('leaves alone an account the user did not touch, changed in another tab, and links the others', async () => {
    const { result, data } = await showing(null);
    syncDeps = async () => {
      throw new Error('Not in this test');
    };
    data.set('eb-connections', JSON.stringify(elsewhere('a-1', { accountId: 'wf-9', syncEnabled: false })));

    let outcome: unknown;
    await act(async () => {
      outcome = await link(result.current, 'sess-a', [
        { uid: 'a-1', patch: { accountId: 'wf-1' } },
        { uid: 'a-2', patch: { accountId: 'wf-2' } },
      ]);
    });

    expect(outcome).toMatchObject({ outcome: 'saved' });
    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-9', 'wf-2']);
  });

  it('writes nothing when the list cannot be read before the choices are saved', async () => {
    const { result, api, data } = await showing(null);
    api.storage.get.mockRejectedValueOnce(new Error('Storage unavailable'));

    let outcome: unknown;
    await act(async () => {
      outcome = await link(result.current, 'sess-a', [{ uid: 'a-2', patch: { accountId: 'wf-2' } }]);
    });

    expect(outcome).toEqual({ outcome: 'failed', written: {} });
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith('Storage unavailable');
    expect(stored(data)).toEqual([BANK_A]);
    expect(result.current.linking).toBeUndefined();
  });

  it('keeps the color of a consent renewed in another tab, and reopens the bank on the new one', async () => {
    const { result, api, data } = await showing({ kind: 'bank', sessionId: 'sess-a' });
    data.set('eb-connections', JSON.stringify([RENEWED]));

    await act(() => result.current.setColor('sess-a', '#8a1c14'));

    expect(stored(data)).toEqual([RENEWED]);
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-a2' });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
  });

  it('says it saved, and leaves the editor to close itself', async () => {
    const { result, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { syncEnabled: false });
    });

    expect(outcome).toBe('saved');
    expect(stored(data)[0].accounts[0].syncEnabled).toBe(false);
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
  });

  it('says it failed when the list cannot be written, and keeps the editor where it is', async () => {
    const { result, api } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    api.storage.set.mockRejectedValueOnce(new Error('Storage is full'));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { syncEnabled: false });
    });

    expect(outcome).toBe('failed');
    expect(api.toast.error).toHaveBeenCalledWith('Storage is full');
    expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('says nothing was linked from the add bank view, which then shows the new consent', async () => {
    const { result, api, data } = await showing(null);
    data.set('eb-connections', JSON.stringify([RENEWED]));

    await act(() => save(result.current, 'sess-a', 'a-2', { accountId: 'wf-2' }));

    expect(stored(data)).toEqual([RENEWED]);
    expect(result.current.connections).toEqual([RENEWED]);
    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
  });

  it.each(['focus', 'visibilitychange'] as const)(
    'reads the list again when the user comes back (%s), and the open editor follows the new consent',
    async (event) => {
      const { result, api, data } = await showing({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' });
      data.set('eb-connections', JSON.stringify([RENEWED]));

      await comeBack(event);

      expect(result.current.connections).toEqual([RENEWED]);
      expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'sess-a2', uid: 'a2-1' });
      expect(api.toast.warning).toHaveBeenCalledTimes(1);
      expect(api.toast.warning).toHaveBeenCalledWith(RENEWED_TEXT);
    },
  );

  it('closes an open bank dialog with a word when the list read again no longer has the bank', async () => {
    const { result, api, data } = await showing({ kind: 'bank', sessionId: 'sess-a' });
    data.set('eb-connections', '[]');

    await act(() => refreshConnections(api.storage));

    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
  });

  it('reads the list once when the focus and the visibility change arrive together', async () => {
    const { api, data } = await showing(null);
    data.set('eb-connections', JSON.stringify([RENEWED]));
    const reads = () => api.storage.get.mock.calls.filter(([key]) => key === 'eb-connections').length;
    const before = reads();

    await comeBack('visibilitychange', 'focus');

    expect(reads() - before).toBe(1);
  });

  it('closes the bank dialog without a warning once its own renewal is saved', async () => {
    const { result, api, data } = await showing({ kind: 'bank', sessionId: 'sess-a' });
    await savePending(api.storage, 's', BANK_A.aspsp);

    await act(() => result.current.submitReturnUrl('https://example.com/wf-callback?code=c&state=s'));

    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).not.toHaveBeenCalled();
  });
});

const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
/** What a web-host sign-in shows once the host gave up waiting. */
const TIMED_OUT_NOTE = {
  message: msg('auth.timedOutRestart'),
  detail: 'The sign-in did not complete in time',
  tone: 'alert',
};
const BANK = { name: 'Demo Bank', country: 'FR', maximum_consent_validity: 7_776_000 };

describe('useBankSync: the return address', () => {
  it('reads the address the host expects once, on load', async () => {
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const { ctx } = makeCtx({ navigation: { getRedirectUri } });

    const { result, rerender } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.hostRedirectUri).toBe(WEB_RETURN));
    rerender();
    await act(() => result.current.reload());
    expect(getRedirectUri).toHaveBeenCalledTimes(1);
  });

  it('has no host address on a host that rejects the method', async () => {
    const getRedirectUri = vi
      .fn()
      .mockRejectedValue(new Error("Unknown addon host API method 'navigation.getRedirectUri'"));
    const { ctx, api } = makeCtx({ navigation: { getRedirectUri } });

    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(getRedirectUri).toHaveBeenCalled());
    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(result.current.hostRedirectUri).toBeUndefined();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('refuses to connect without a saved address, before asking Enable Banking', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await act(() => result.current.connect(BANK));

    expect(startAuth).not.toHaveBeenCalled();
    expect(api.toast.error).toHaveBeenCalledWith('Enable Banking return address is missing.');
    expect(result.current.authUrl).toBeUndefined();
  });

  it('saves the address alone, without touching the credentials', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await act(async () => {
      await expect(result.current.saveRedirectUrl(WEB_RETURN)).resolves.toBe(true);
    });

    expect(data.get('eb-redirect-url')).toBe(WEB_RETURN);
    expect(result.current.redirectUrl).toBe(WEB_RETURN);
    expect(api.secrets.set).not.toHaveBeenCalled();
    expect(api.toast.success).toHaveBeenCalledWith('Return address saved');
  });

  it('saves the credentials without the address', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-redirect-url', WEB_RETURN);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(WEB_RETURN));

    await act(async () => {
      await expect(result.current.saveCredentials({ appId: 'app-id', privateKey: 'pem' })).resolves.toBe('saved');
    });

    expect(api.secrets.set).toHaveBeenCalledWith('eb-private-key', 'pem');
    expect(api.storage.set).not.toHaveBeenCalledWith('eb-redirect-url', expect.anything());
    expect(data.get('eb-redirect-url')).toBe(WEB_RETURN);
  });

  it('decides the return mode from the address read on load, then opens the bank', async () => {
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi.fn(() => new Promise(() => {}));
    const { ctx, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow } });
    data.set('eb-redirect-url', WEB_RETURN);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(WEB_RETURN));

    void result.current.connect(BANK);

    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.authMode).toBe('web-host'));
    expect(result.current.authStatus).toBe('waiting');
    expect(startAuth).toHaveBeenCalledWith(expect.objectContaining({ redirectUrl: WEB_RETURN }));
    expect(getRedirectUri).toHaveBeenCalledTimes(1);
  });

  it('keeps the waiting sign-in on screen, with its stop, when its replacement fails to start', async () => {
    let stop = (_error: Error) => {};
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi.fn(() => new Promise((_resolve, reject) => (stop = reject)));
    const { ctx, api, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow } });
    data.set('eb-redirect-url', WEB_RETURN);
    startAuth.mockResolvedValueOnce({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=first' });
    startAuth.mockRejectedValueOnce(new Error('Enable Banking is down'));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(WEB_RETURN));

    void result.current.connect(BANK);
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    await act(() => result.current.reopenAuth());
    expect(api.toast.error).toHaveBeenCalledWith('Enable Banking is down');

    await act(async () => stop(new Error('The sign-in did not complete in time')));

    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    expect(result.current.authNote).toEqual(TIMED_OUT_NOTE);
  });

  it('asks the host again at the next sign-in when the address lookup failed', async () => {
    const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';
    const getRedirectUri = vi
      .fn()
      .mockRejectedValueOnce(new Error('Something went wrong'))
      .mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi.fn(() => new Promise(() => {}));
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const { ctx, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow, openExternal } });
    data.set('eb-redirect-url', OLD_ROUTE);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getRedirectUri).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.redirectUrl).toBe(OLD_ROUTE));
    expect(result.current.hostRedirectUri).toBeUndefined();

    await act(() => result.current.connect(BANK));

    // The saved address is not the host's page: the bank opens in the browser, not in a flow waiting elsewhere.
    expect(result.current.authMode).toBe('web-elsewhere');
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(startRedirectFlow).not.toHaveBeenCalled();
    expect(result.current.hostRedirectUri).toBe(WEB_RETURN);
  });

  it('shows the stop of the sign-in on screen while its replacement is on its way, and after it fails', async () => {
    let stop = (_error: Error) => {};
    let refuse = (_error: Error) => {};
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi.fn(() => new Promise((_resolve, reject) => (stop = reject)));
    const { ctx, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow } });
    data.set('eb-redirect-url', WEB_RETURN);
    startAuth.mockResolvedValueOnce({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=first' });
    startAuth.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(WEB_RETURN));

    void result.current.connect(BANK);
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    void result.current.reopenAuth();
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    // The first sign-in stops while the replacement still waits for Enable Banking: it still owns the screen.
    await act(async () => stop(new Error('The sign-in did not complete in time')));
    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    await act(async () => refuse(new Error('Enable Banking is down')));

    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    expect(result.current.authNote).toEqual(TIMED_OUT_NOTE);
  });

  /** A web-host sign-in on screen, then each later startAuth held until the test settles it. */
  async function displayedThenHeld() {
    const flows: Array<{ stop: (error: Error) => void }> = [];
    const held: Array<{ resolve: (v: { url: string }) => void; reject: (e: Error) => void }> = [];
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi.fn(() => new Promise((_resolve, reject) => flows.push({ stop: reject })));
    const { ctx, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow } });
    data.set('eb-redirect-url', WEB_RETURN);
    startAuth.mockResolvedValueOnce({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=a' });
    startAuth.mockImplementation(() => new Promise((resolve, reject) => held.push({ resolve, reject })));
    const hook = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(WEB_RETURN));
    void hook.result.current.connect(BANK);
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    return { ...hook, flows, held, startRedirectFlow };
  }

  it('does not let an overtaken sign-in open the bank when the newest one fails', async () => {
    const { result, held, startRedirectFlow } = await displayedThenHeld();
    void result.current.connect({ ...BANK, name: 'Bank B' });
    void result.current.connect({ ...BANK, name: 'Bank C' });
    await waitFor(() => expect(held).toHaveLength(2));

    await act(async () => held[1].reject(new Error('Enable Banking is down')));
    await act(async () => held[0].resolve({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=b' }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(startRedirectFlow).toHaveBeenCalledTimes(1);
    expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/ais/start?sessionid=a');
    expect(result.current.authStatus).toBe('waiting');
  });

  it('shows the stop of the sign-in on screen when two replacements overlap and both fail', async () => {
    const { result, flows, held } = await displayedThenHeld();
    void result.current.connect(BANK);
    void result.current.connect(BANK);
    await waitFor(() => expect(held).toHaveLength(2));

    await act(async () => flows[0].stop(new Error('The sign-in did not complete in time')));
    await act(async () => held[0].reject(new Error('Enable Banking is down')));
    await act(async () => held[1].reject(new Error('Enable Banking is down')));

    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    expect(result.current.authNote).toEqual(TIMED_OUT_NOTE);
  });

  it('keeps a newer sign-in on screen when an older answer fails to complete late', async () => {
    let refuseSession = (_error: Error) => {};
    createSession.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuseSession = reject)));
    const getRedirectUri = vi.fn().mockResolvedValue(WEB_RETURN);
    const startRedirectFlow = vi
      .fn()
      .mockImplementationOnce(async ({ state }: { state: string }) => ({ code: 'c', state }))
      .mockImplementation(() => new Promise(() => {}));
    const { ctx, api, data } = makeCtx({ navigation: { getRedirectUri, startRedirectFlow } });
    data.set('eb-redirect-url', WEB_RETURN);
    startAuth
      .mockResolvedValueOnce({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=a' })
      .mockResolvedValueOnce({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=b' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(WEB_RETURN));

    void result.current.connect(BANK);
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    void result.current.connect(BANK);
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(2));
    await act(async () => refuseSession(new Error('Session refused')));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/ais/start?sessionid=b');
    expect(result.current.authStatus).toBe('waiting');
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: the approved hosts', () => {
  const REFUSED_AT = Date.parse('2026-12-13T08:00:00Z');
  /** Bank A, whose last sync Wealthfolio refused for an unapproved host. */
  const refusedBank = (): Connection => ({
    ...BANK_A,
    accounts: [
      {
        ...BANK_A.accounts[0],
        lastResult: { at: REFUSED_AT, accountId: 'wf-1', failure: { cause: 'hostNotApproved' } },
      },
      BANK_A.accounts[1],
    ],
  });

  it('reads them once, on load, and tells whether api.enablebanking.com is approved', async () => {
    const getApprovedHosts = vi.fn(async () => ['api.enablebanking.com', 'tilisy.enablebanking.com']);
    const { ctx } = makeCtx({ getApprovedHosts });

    const { result, rerender } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.apiHost).toMatchObject({ approved: true }));
    expect(result.current.approvals?.hosts).toEqual(['api.enablebanking.com', 'tilisy.enablebanking.com']);
    rerender();
    await act(() => result.current.reload());
    expect(getApprovedHosts).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['none is approved', [], false],
    ['a wildcard covers it', ['*.enablebanking.com'], true],
  ])('tells the host, when %s', async (_, hosts, approved) => {
    const { ctx } = makeCtx({ getApprovedHosts: async () => hosts });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.apiHost).toMatchObject({ approved }));
  });

  it.each([
    [
      'an older Wealthfolio rejects the method',
      () => Promise.reject(new Error("Unknown addon host API method 'network.getApprovedHosts'")),
    ],
    ['the host fails to answer', () => Promise.reject(new Error('Addon host call failed'))],
    ['the method is missing', undefined],
  ])('leaves them unknown, saying nothing, when %s', async (_, getApprovedHosts) => {
    const { ctx, api } = makeCtx({ getApprovedHosts });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));
    await act(async () => {});
    expect(result.current.approvals).toBeUndefined();
    expect(result.current.apiHost).toBeUndefined();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('clears the band of a refusal once the addon reloads with the host approved, and keeps it while unknown', async () => {
    const approved = makeCtx({ getApprovedHosts: async () => ['api.enablebanking.com'] });
    approved.data.set('eb-connections', JSON.stringify([refusedBank()]));
    const { result } = renderHook(() => useBankSync(approved.ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    await waitFor(() => expect(result.current.apiHost).toBeDefined());
    const band = bandState(result.current.connections, REFUSED_AT + 60_000, false, { apiHost: result.current.apiHost });
    expect(band.failure).toBeUndefined();

    const unknown = makeCtx();
    unknown.data.set('eb-connections', JSON.stringify([refusedBank()]));
    const older = renderHook(() => useBankSync(unknown.ctx, ''));
    await waitFor(() => expect(older.result.current.connections).toHaveLength(1));
    const kept = bandState(older.result.current.connections, REFUSED_AT + 60_000, false, {
      apiHost: older.result.current.apiHost,
    });
    expect(kept.failure?.cause).toBe('hostNotApproved');
  });

  it('opens the add-ons page, and only logs a refusal to open it', async () => {
    const navigate = vi.fn(async () => Promise.reject(new Error('Navigation failed')));
    const { ctx, api } = makeCtx({ navigation: { navigate } });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await act(() => result.current.openAddons());

    expect(navigate).toHaveBeenCalledWith('/settings/addons');
    expect(api.logger.warn).toHaveBeenCalledWith('Could not open the add-ons page: Navigation failed');
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: the credentials', () => {
  const SUMMARY = {
    kid: 'app-id',
    name: 'Saved app',
    environment: 'PRODUCTION',
    active: true,
    redirectUrls: [],
    checkedOn: '2026-12-01',
  };

  it('exposes the saved id and the summary of its last check on load', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-application', JSON.stringify(SUMMARY));
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    expect(result.current.application).toEqual(SUMMARY);
  });

  it('writes nothing when Enable Banking refuses the candidate', async () => {
    const { ctx, api, data, secrets, network } = makeCtx();
    network.reply = () => ({
      status: 403,
      headers: {},
      body: JSON.stringify({ message: 'Application does not exist' }),
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    let problem: unknown;
    await act(async () => {
      problem = await result.current.saveCredentials({ appId: 'new-id', privateKey: 'new-key' });
    });

    expect(problem).toEqual({ problem: msg('settings.checkError.unknownApplication') });
    // Refused as typed in the form: it says nothing of the saved credentials.
    expect(result.current.refusedAt).toBeUndefined();
    expect(secrets.get('eb-app-id')).toBe('app-id');
    expect(secrets.get('eb-private-key')).toBe('key');
    expect(api.secrets.set).not.toHaveBeenCalledWith('eb-app-id', expect.anything());
    expect(api.secrets.set).not.toHaveBeenCalledWith('eb-private-key', expect.anything());
    expect(data.has('eb-application')).toBe(false);
    expect(result.current.savedAppId).toBe('app-id');
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('puts the settings back and says so when they cannot be written', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const before = result.current.settings;
    api.storage.set.mockRejectedValueOnce(new Error('Storage unavailable'));

    await expect(
      act(() => result.current.updateSettings({ rewrites: [{ pattern: 'a', replacement: '' }] })),
    ).resolves.toBe(false);

    expect(result.current.settings).toEqual(before);
    expect(api.toast.error).toHaveBeenCalledTimes(1);
    await expect(act(() => result.current.updateSettings({ intervalHours: 24 }))).resolves.toBe(true);
  });

  it('goes back to the settings last written when writes that overlap fail', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const stored = result.current.settings.autoSync;
    const write = api.storage.set.getMockImplementation()!;
    const pending: Array<() => void> = [];
    api.storage.set.mockImplementation((key: string, value: string) =>
      key === 'eb-settings'
        ? new Promise<undefined>((_, reject) => pending.push(() => reject(new Error('Storage unavailable'))))
        : write(key, value),
    );

    let on!: Promise<boolean>;
    let off!: Promise<boolean>;
    act(() => {
      on = result.current.updateSettings({ autoSync: !stored });
    });
    act(() => {
      off = result.current.updateSettings({ autoSync: stored });
    });
    await act(async () => {
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      pending[0]();
      await on;
      await vi.waitFor(() => expect(pending).toHaveLength(2));
      pending[1]();
      await off;
    });

    expect(result.current.settings.autoSync).toBe(stored);
  });

  it('writes the settings one at a time, so a later write failing first leaves the screen as stored', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const stored = result.current.settings.autoSync;
    const write = api.storage.set.getMockImplementation()!;
    let finishFirst = () => {};
    let calls = 0;
    api.storage.set.mockImplementation((key: string, value: string) => {
      if (key !== 'eb-settings') return write(key, value);
      calls += 1;
      // The first write is slow and succeeds; the second fails at once.
      if (calls === 1)
        return new Promise<undefined>((resolve) => (finishFirst = () => void write(key, value).then(resolve)));
      return Promise.reject(new Error('Storage unavailable'));
    });

    let on!: Promise<boolean>;
    let off!: Promise<boolean>;
    act(() => {
      on = result.current.updateSettings({ autoSync: !stored });
    });
    act(() => {
      off = result.current.updateSettings({ autoSync: stored });
    });
    // The screen renders between the two answers, as it would while the first write is slow.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    await act(async () => {
      finishFirst();
      await on;
      await off;
    });

    const written = JSON.parse(data.get('eb-settings')!) as { autoSync: boolean };
    expect(written.autoSync).toBe(!stored);
    expect(result.current.settings.autoSync).toBe(written.autoSync);
  });

  it('adds a change to what storage holds, so a rule saved in another tab stays', async () => {
    const { ctx, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const rewrites = [{ pattern: 'a', replacement: 'b' }];
    data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, rewrites }));

    await act(() => result.current.updateSettings({ intervalHours: 24 }));

    const expected = { autoSync: false, intervalHours: 24, rewrites };
    expect(JSON.parse(data.get('eb-settings')!)).toEqual(expected);
    expect(result.current.settings).toEqual(expected);
  });

  it('keeps two changes made at once, whichever fails', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const write = api.storage.set.getMockImplementation()!;
    let failed = false;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-settings' && !failed) {
        failed = true;
        throw new Error('Storage unavailable');
      }
      return write(key, value);
    });

    await act(() =>
      Promise.all([
        result.current.updateSettings({ autoSync: true }),
        result.current.updateSettings({ intervalHours: 24 }),
      ]),
    );

    const expected = { ...DEFAULT_SETTINGS, intervalHours: 24 };
    expect(JSON.parse(data.get('eb-settings')!)).toEqual(expected);
    expect(result.current.settings).toEqual(expected);
  });

  it('writes nothing when the stored settings cannot be read first', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const stored = JSON.stringify({ ...DEFAULT_SETTINGS, rewrites: [{ pattern: 'a', replacement: 'b' }] });
    data.set('eb-settings', stored);
    const read = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-settings') throw new Error('Storage unavailable');
      return read(key);
    });

    await expect(act(() => result.current.updateSettings({ autoSync: true }))).resolves.toBe(false);

    expect(data.get('eb-settings')).toBe(stored);
    expect(result.current.settings.autoSync).toBe(false);
  });

  it('does not go back to settings read before a change was written', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const read = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    try {
      api.storage.get.mockImplementationOnce(async (key: string) => {
        const value = await read(key);
        await gate;
        return value;
      });
      let reading!: Promise<void>;
      act(() => {
        reading = result.current.rereadSettings();
      });
      await act(() => result.current.updateSettings({ autoSync: true }));
      release();
      await act(() => reading);
    } finally {
      release();
    }

    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: true });
    expect(result.current.settings.autoSync).toBe(true);
  });

  it('says the settings could not be read on load, and reads them again on Retry', async () => {
    const { ctx, api, data } = makeCtx();
    data.set(
      'eb-settings',
      JSON.stringify({ autoSync: false, intervalHours: 6, rewrites: [{ pattern: 'a', replacement: 'b' }] }),
    );
    const read = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-settings') throw new Error('Storage unavailable');
      return read(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.settingsUnread).toBe(true));
    expect(result.current.settingsLoaded).toBe(false);

    api.storage.get.mockImplementation(read);
    await act(() => result.current.rereadSettings());

    expect(result.current.settingsUnread).toBe(false);
    expect(result.current.settingsLoaded).toBe(true);
    expect(result.current.settings.rewrites).toEqual([{ pattern: 'a', replacement: 'b' }]);
  });

  it('reads the credentials and the settings on load even when an earlier read fails', async () => {
    const { ctx, api, data } = makeCtx();
    data.set(
      'eb-settings',
      JSON.stringify({ autoSync: false, intervalHours: 6, rewrites: [{ pattern: 'a', replacement: 'b' }] }),
    );
    api.accounts.getAll.mockRejectedValueOnce(new Error('Host busy'));
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(result.current.settingsLoaded).toBe(true);
    expect(result.current.settings.rewrites).toEqual([{ pattern: 'a', replacement: 'b' }]);
    expect(api.toast.error).toHaveBeenCalledTimes(1);
  });

  it('says the settings are not read while their read fails, so nothing replaces them', async () => {
    const { ctx, api } = makeCtx();
    const read = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-settings') throw new Error('Storage unavailable');
      return read(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(result.current.settingsLoaded).toBe(false);
  });

  it('replaces the key alone, keeping the saved id', async () => {
    const { ctx, secrets, sent } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));

    await act(() => result.current.saveCredentials({ appId: 'app-id', privateKey: 'new-key' }));

    expect(sent).toEqual(['jwt(app-id,new-key)']);
    expect(secrets.get('eb-app-id')).toBe('app-id');
    expect(secrets.get('eb-private-key')).toBe('new-key');
  });

  it('writes nothing for another application until the user confirms, and names both', async () => {
    const { ctx, api, data, secrets, sent } = makeCtx();
    data.set('eb-application', JSON.stringify(SUMMARY));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.application).toEqual(SUMMARY));
    const candidate = { appId: 'new-id', privateKey: 'new-key' };

    const outcome = await act(() => result.current.saveCredentials(candidate));

    expect(outcome).toEqual({
      other: {
        application: expect.objectContaining({ kid: 'new-id', name: 'My app' }),
        replaces: { kid: 'app-id', name: 'Saved app' },
      },
    });
    expect(secrets.get('eb-app-id')).toBe('app-id');
    expect(secrets.get('eb-private-key')).toBe('key');
    expect(JSON.parse(data.get('eb-application')!)).toEqual(SUMMARY);
    expect(result.current.application).toEqual(SUMMARY);

    if (typeof outcome !== 'object' || !('other' in outcome)) throw new Error('No other application');
    const confirmedAt = Date.now() + 60_000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(confirmedAt);
    try {
      await expect(act(() => result.current.saveCredentials(candidate, outcome.other))).resolves.toBe('saved');
    } finally {
      clock.mockRestore();
    }

    // Checked again when confirmed: a refusal of the saved credentials meanwhile does not outdate it.
    expect(sent).toEqual(['jwt(new-id,new-key)', 'jwt(new-id,new-key)']);
    expect(result.current.application?.checkedAt).toBe(confirmedAt);
    expect(secrets.get('eb-app-id')).toBe('new-id');
    expect(secrets.get('eb-private-key')).toBe('new-key');
    expect(result.current.savedAppId).toBe('new-id');
    expect(result.current.application).toEqual(expect.objectContaining({ kid: 'new-id', name: 'My app' }));
    expect(api.toast.success).toHaveBeenCalledWith('Application checked and credentials saved');
  });

  it('asks again when another tab saves other credentials just before the write', async () => {
    const { ctx, api, secrets } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    const candidate = { appId: 'new-id', privateKey: 'new-key' };
    const first = await act(() => result.current.saveCredentials(candidate));
    if (typeof first !== 'object' || !('other' in first)) throw new Error('No other application');
    // Read as the question is asked again, then another tab writes before this one does.
    const read = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      const value = await read(key);
      if (key === 'eb-application') secrets.set('eb-app-id', 'third-id');
      return value;
    });

    const second = await act(() => result.current.saveCredentials(candidate, first.other));

    expect(second).toMatchObject({ other: { replaces: { kid: 'third-id' } } });
    expect(secrets.get('eb-app-id')).toBe('third-id');
    expect(secrets.get('eb-private-key')).toBe('key');
    // Keeping it closes onto the application saved now.
    expect(result.current.savedAppId).toBe('third-id');
  });

  it('says the saved credentials could not be read, and reads them again on demand', async () => {
    const { ctx, api } = makeCtx();
    const get = api.secrets.get.getMockImplementation()!;
    api.secrets.get.mockImplementation(async (key: string) => {
      if (key === 'eb-app-id') throw new Error('The keychain is locked');
      return get(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.credentialsUnread).toBe(true));
    expect(result.current.configured).toBeUndefined();

    api.secrets.get.mockImplementation(get);
    await act(() => result.current.rereadCredentials());

    expect(result.current.credentialsUnread).toBe(false);
    expect(result.current.configured).toBe(true);
  });

  it('leaves the credentials free while the user thinks about another application', async () => {
    const { ctx, sent } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));

    await act(() => result.current.saveCredentials({ appId: 'new-id', privateKey: 'new-key' }));
    await expect(act(() => result.current.checkSavedCredentials())).resolves.toBe('ok');

    expect(sent).toEqual(['jwt(new-id,new-key)', 'jwt(app-id,key)']);
  });

  it('asks again when the saved application changed while the user was thinking', async () => {
    const { ctx, secrets } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    const candidate = { appId: 'new-id', privateKey: 'new-key' };
    const first = await act(() => result.current.saveCredentials(candidate));
    if (typeof first !== 'object' || !('other' in first)) throw new Error('No other application');
    // Another tab replaced it meanwhile.
    secrets.set('eb-app-id', 'third-id');

    const second = await act(() => result.current.saveCredentials(candidate, first.other));

    expect(second).toMatchObject({ other: { replaces: { kid: 'third-id' } } });
    expect(secrets.get('eb-app-id')).toBe('third-id');
    expect(secrets.get('eb-private-key')).toBe('key');
  });

  it('answers with the host message when the vault cannot say what is saved', async () => {
    const { ctx, api, secrets } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    api.secrets.get.mockRejectedValue(new Error('The secret store is unavailable'));

    await expect(
      act(() => result.current.saveCredentials({ appId: 'new-id', privateKey: 'new-key' })),
    ).resolves.toEqual({ problem: 'The secret store is unavailable' });
    expect(secrets.get('eb-app-id')).toBe('app-id');
  });

  it('shows what the vault holds once the previous credentials could not be put back', async () => {
    const { ctx, api, data, secrets } = makeCtx();
    data.set('eb-application', JSON.stringify(SUMMARY));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.application).toEqual(SUMMARY));
    api.secrets.set.mockImplementation(async (key: string, value: string) => {
      if (secrets.get('eb-private-key') === 'new-key') throw new Error('The secret store is unavailable');
      secrets.set(key, value);
    });

    const outcome = await act(() => result.current.saveCredentials({ appId: 'app-id', privateKey: 'new-key' }));

    expect(outcome).toEqual({
      problem: msg('settings.notRestored', { error: 'The secret store is unavailable' }),
    });
    // No check mark is left on a pair that may not go together.
    expect(result.current.application).toBeUndefined();
    expect(result.current.savedAppId).toBe('app-id');
  });

  it('runs one credentials check at a time, so two never share the check token', async () => {
    const { ctx, api, secrets, sent, network } = makeCtx();
    const ok = network.reply;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    network.reply = async () => {
      if (calls++ === 0) await gate;
      return ok();
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));

    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.saveCredentials({ appId: 'app-id', privateKey: 'k1' });
      second = result.current.saveCredentials({ appId: 'app-id', privateKey: 'k2' });
    });
    await waitFor(() => expect(api.network.request).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.network.request).toHaveBeenCalledTimes(1);

    release();
    await act(async () => {
      await Promise.all([first, second]);
    });
    expect(sent).toEqual(['jwt(app-id,k1)', 'jwt(app-id,k2)']);
    expect(secrets.get('eb-app-id')).toBe('app-id');
    expect(secrets.get('eb-private-key')).toBe('k2');
  });

  it('answers with the host message when the vault cannot be read, so Settings is not left waiting', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    api.secrets.get.mockRejectedValue(new Error('The secret store is unavailable'));

    await act(async () => {
      await expect(result.current.checkSavedCredentials()).resolves.toEqual({
        problem: 'The secret store is unavailable',
      });
    });
  });

  it('checks the id the vault holds when the check runs', async () => {
    const { ctx, secrets, sent } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    secrets.set('eb-app-id', 'other-id');

    await act(() => result.current.checkSavedCredentials());

    expect(sent).toEqual(['jwt(other-id,key)']);
    expect(result.current.savedAppId).toBe('other-id');
    expect(result.current.application).toEqual(expect.objectContaining({ kid: 'other-id' }));
  });

  it('checks the saved credentials again and keeps the summary when that fails', async () => {
    const { ctx, data, network } = makeCtx();
    data.set('eb-application', JSON.stringify(SUMMARY));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.application).toEqual(SUMMARY));

    await act(async () => {
      await expect(result.current.checkSavedCredentials()).resolves.toBe('ok');
    });
    expect(result.current.application).toEqual(expect.objectContaining({ kid: 'app-id', name: 'My app' }));

    network.reply = () => ({ status: 401, headers: {}, body: JSON.stringify({ message: 'Unauthorized' }) });
    await act(async () => {
      await expect(result.current.checkSavedCredentials()).resolves.toBe('refused');
    });
    expect(result.current.application).toEqual(expect.objectContaining({ name: 'My app' }));
  });

  const refuse = (network: ReturnType<typeof makeCtx>['network']) => {
    network.reply = () => ({ status: 401, headers: {}, body: JSON.stringify({ message: 'Unauthorized' }) });
  };

  it('keeps a refusal of the saved credentials over a reload, until Enable Banking accepts them', async () => {
    const { ctx, data, network } = makeCtx();
    const accept = network.reply;
    data.set('eb-application', JSON.stringify(SUMMARY));
    const first = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(first.result.current.application).toEqual(SUMMARY));
    refuse(network);
    await act(() => first.result.current.checkSavedCredentials());
    const at = first.result.current.refusedAt;
    expect(at).toBeTypeOf('number');
    first.unmount();

    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.refusedAt).toBe(at));

    network.reply = accept;
    await act(() => result.current.checkSavedCredentials());
    expect(result.current.refusedAt).toBeUndefined();
    expect(data.has('eb-credentials-refused')).toBe(false);
  });

  it('forgets the refusal once other credentials are saved', async () => {
    const { ctx, data, network } = makeCtx();
    const accept = network.reply;
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    refuse(network);
    await act(() => result.current.checkSavedCredentials());
    network.reply = accept;

    await act(() => result.current.saveCredentials({ appId: 'app-id', privateKey: 'new-key' }));

    expect(result.current.refusedAt).toBeUndefined();
    expect(data.has('eb-credentials-refused')).toBe(false);
  });

  it('forgets the refusal once Enable Banking accepts the saved credentials, even if their summary cannot be written', async () => {
    const { ctx, api, data, network } = makeCtx();
    const accept = network.reply;
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    refuse(network);
    await act(() => result.current.checkSavedCredentials());
    network.reply = accept;
    refuseWrites(api, 'eb-application');

    await expect(act(() => result.current.checkSavedCredentials())).resolves.toBe('ok');

    expect(result.current.refusedAt).toBeUndefined();
    expect(data.has('eb-credentials-refused')).toBe(false);
    expect(result.current.application).toEqual(expect.objectContaining({ kid: 'app-id' }));
  });

  it('forgets a kept refusal once a sync sent after it was accepted, so removing that bank does not bring it back', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-credentials-refused', JSON.stringify({ kid: 'app-id', at: SYNCED_AT - 1000 }));
    const synced = { uid: 'a-1', name: 'Checking', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: SYNCED_AT };
    const accepted = { ...synced, lastResult: { at: SYNCED_AT, accountId: 'wf-1', imported: 1 } };
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, accounts: [accepted] }]));
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(data.has('eb-credentials-refused')).toBe(false));
    expect(result.current.refusedAt).toBeUndefined();
  });

  it('never clears a refusal another tab kept after the one a sync outdated', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-credentials-refused', JSON.stringify({ kid: 'app-id', at: SYNCED_AT - 1000 }));
    const synced = { uid: 'a-1', name: 'Checking', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: SYNCED_AT };
    const accepted = { ...synced, lastResult: { at: SYNCED_AT, accountId: 'wf-1', imported: 1 } };
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, accounts: [accepted] }]));
    const read = api.storage.get.getMockImplementation()!;
    let reads = 0;
    const newer = JSON.stringify({ kid: 'app-id', at: SYNCED_AT + 1000 });
    api.storage.get.mockImplementation(async (key: string) => {
      // The load reads the outdated refusal; another tab keeps a newer one before the clearing reads it.
      if (key === 'eb-credentials-refused' && ++reads === 2) data.set(key, newer);
      return read(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(reads).toBe(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(data.get('eb-credentials-refused')).toBe(newer);
    expect(result.current.refusedAt).toBeUndefined();
  });

  it('keeps a refusal kept after the acceptance of a save', async () => {
    const { ctx, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    const later = JSON.stringify({ kid: 'app-id', at: Date.now() + 60_000 });
    data.set('eb-credentials-refused', later);

    await act(() => result.current.saveCredentials({ appId: 'app-id', privateKey: 'new-key' }));

    expect(data.get('eb-credentials-refused')).toBe(later);
  });

  it('dates the acceptance of a save once the new credentials sign the token, not at the check', async () => {
    const { ctx, api, data } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    let clock = Date.now();
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1));
    let signedAt = 0;
    const set = api.secrets.set.getMockImplementation()!;
    api.secrets.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-jwt') signedAt = clock;
      return set(key, value);
    });

    try {
      await act(() => result.current.saveCredentials({ appId: 'app-id', privateKey: 'new-key' }));
    } finally {
      now.mockRestore();
    }

    expect(signedAt).toBeGreaterThan(0);
    expect(result.current.application?.checkedAt).toBeGreaterThan(signedAt);
    expect(JSON.parse(data.get('eb-application')!)).toEqual(result.current.application);
  });

  it('shows a refusal that could not be written down, and warns without a detail', async () => {
    const { ctx, api, network } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    refuseWrites(api, 'eb-credentials-refused');
    refuse(network);

    await expect(act(() => result.current.checkSavedCredentials())).resolves.toBe('refused');

    expect(result.current.refusedAt).toBeTypeOf('number');
    expect(api.logger.warn).toHaveBeenCalledWith('The refusal of the credentials could not be kept');
  });

  it('keeps no refusal for a check that got no answer', async () => {
    const { ctx, data, network } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedAppId).toBe('app-id'));
    network.reply = () => Promise.reject(new Error('offline'));

    await expect(act(() => result.current.checkSavedCredentials())).resolves.toEqual({
      problem: msg('errors.unreachable'),
    });

    expect(result.current.refusedAt).toBeUndefined();
    expect(data.has('eb-credentials-refused')).toBe(false);
  });

  it("reads the bank's last texts from the linked accounts, without asking the bank", async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    api.activities.getAll.mockResolvedValue([
      {
        sourceRecordId: 'addon:enable-banking-connect:r1',
        date: '2026-12-01T12:00:00Z',
        // As Wealthfolio stores it, under the addon's id.
        metadata: {
          addons: {
            'enable-banking-connect': {
              raw: { credit_debit_indicator: 'DBIT', remittance_information: ['CARD PAYMENT'] },
            },
          },
        },
      },
    ]);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    api.activities.getAll.mockClear();

    await expect(result.current.readBankTexts()).resolves.toEqual([{ counterparty: '', remittance: 'CARD PAYMENT' }]);

    expect(api.activities.getAll.mock.calls).toEqual([['wf-1']]);
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('gives no text when Wealthfolio cannot read the activities', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    api.activities.getAll.mockRejectedValue(new Error('Database is locked'));

    await expect(result.current.readBankTexts()).resolves.toEqual([]);
    expect(api.logger.warn).toHaveBeenCalledWith('The last transactions could not be read for the preview');
  });
});

const RELAY = 'https://example.com/wf-callback';
const SIGN_IN_ENDED = 'This sign-in was given up or its bank was removed, so nothing was connected.';
const log = (data: Map<string, string>) =>
  JSON.parse(data.get('eb-sync-log') ?? '[]') as Array<{ ok: boolean; title: string; detail: string }>;

describe('useBankSync: a refusal stays on screen', () => {
  const ACCESS_DENIED =
    'Access was declined at your bank, so no account was connected. Open your bank again when you are ready to authorize.';

  /** A desktop host with a saved return page, whose redirect flow answers with `answer`. */
  async function signedInWith(answer: (state: string) => Promise<object>) {
    const startRedirectFlow = vi.fn(({ state }: { state: string }) => answer(state));
    const made = makeCtx({ navigation: { startRedirectFlow } });
    made.data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    return { ...made, ...hook, startRedirectFlow };
  }

  it('when the redirect flow brings it back: the explanation, the bank text apart, a new sign-in and the log', async () => {
    const { result, api, data } = await signedInWith(async (state) => ({
      state,
      error: 'server_error',
      errorDescription: 'Upstream bank unavailable',
    }));

    await act(() => result.current.connect(BANK));

    expect(result.current.authStatus).toBe('refused');
    expect(result.current.authUrl).toBeUndefined();
    expect(result.current.authNote).toEqual({
      message: msg('auth.refused.unavailable'),
      detail: 'server_error: Upstream bank unavailable',
      tone: 'alert',
    });
    expect(result.current.canReopen).toBe(true);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Your bank or Enable Banking did not answer the sign-in, so nothing was connected. Try again later.',
    );
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(createSession).not.toHaveBeenCalled();
    expect(log(data)[0]).toMatchObject({
      ok: false,
      title: 'Bank sign-in failed',
      detail: 'Demo Bank: server_error: Upstream bank unavailable',
    });

    await act(() => result.current.reopenAuth());
    expect(startAuth).toHaveBeenCalledTimes(2);
    expect(startAuth.mock.calls[1][0].aspsp).toEqual(BANK);
  });

  it('when read on load: the add bank view, and a new sign-in with the consent length the bank allows', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-redirect-url', RELAY);
    const bank = { ...DEMO, maximum_consent_validity: 2_592_000 };
    await savePending(api.storage, 's', bank);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });

    const { result } = renderHook(() =>
      useBankSync(ctx, '?error=access_denied&error_description=Denied%20data%20sharing%20consent&state=s'),
    );

    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.view).toBe('add');
    expect(result.current.authNote?.detail).toBe('access_denied: Denied data sharing consent');
    expect(result.current.canReopen).toBe(true);
    expect(api.toast.warning).toHaveBeenCalledWith(ACCESS_DENIED);
    expect(data.has('eb-pending:s')).toBe(true);
    await waitFor(() =>
      expect(result.current.log[0]?.detail).toBe('Demo Bank: access_denied: Denied data sharing consent'),
    );

    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
    const before = Date.now();
    await act(() => result.current.reopenAuth());
    const { aspsp, validUntil } = startAuth.mock.calls[0][0] as { aspsp: object; validUntil: Date };
    expect(aspsp).toEqual(bank);
    expect(validUntil.getTime() - before).toBeGreaterThanOrEqual(30 * 86_400_000 - 3_600_000);
    expect(validUntil.getTime() - before).toBeLessThan(31 * 86_400_000);
  });

  it('when read on load without a known sign-in: the explanation, without a new sign-in or a log entry', async () => {
    const { ctx, api, data } = makeCtx();

    const { result } = renderHook(() => useBankSync(ctx, '?error=access_denied'));

    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.canReopen).toBe(false);
    expect(api.toast.warning).toHaveBeenCalledWith(ACCESS_DENIED);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('when pasted: the field is cleared and the explanation replaces it', async () => {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const { ctx, api, data } = makeCtx({ navigation: { openExternal } });
    data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
    await act(() => result.current.connect(BANK));
    expect(result.current.authStatus).toBe('opened');
    const { state } = startAuth.mock.calls[0][0] as { state: string };

    let cleared = false;
    await act(async () => {
      cleared = await result.current.submitReturnUrl(`${RELAY}?error=invalid_request&state=${state}`);
    });

    expect(cleared).toBe(true);
    expect(result.current.authStatus).toBe('refused');
    expect(result.current.authNote?.message).toEqual(msg('auth.refused.invalidRequest'));
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(log(data)[0].detail).toBe('Demo Bank: invalid_request');
  });

  it('logs a host stop with its text, warns, and keeps the paste', async () => {
    const { result, api, data } = await signedInWith(async () => {
      throw new Error('The sign-in did not complete in time');
    });

    await act(() => result.current.connect(BANK));

    expect(result.current.authStatus).toBe('manual');
    expect(result.current.authNote).toEqual({
      message: msg('auth.timedOut'),
      detail: 'The sign-in did not complete in time',
      tone: 'alert',
    });
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(log(data)[0].detail).toBe('Demo Bank: The sign-in did not complete in time');
  });

  it('keeps the user own decline neutral and out of the log', async () => {
    const { result, api, data } = await signedInWith(async () => {
      throw new Error('The user declined to open the external URL');
    });

    await act(() => result.current.connect(BANK));

    expect(result.current.authNote?.tone).toBe('neutral');
    expect(api.toast.info).toHaveBeenCalledTimes(1);
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('keeps a sign-in started while the refusal of the previous one was being read', async () => {
    let releaseRead = () => {};
    let held = false;
    const { result, api, data, startRedirectFlow } = await signedInWith(async (state) => ({
      state,
      error: 'access_denied',
    }));
    startRedirectFlow.mockImplementationOnce(async ({ state }: { state: string }) => {
      // The refusal is read once the vault answers: hold it until a second sign-in is on screen.
      const get = api.secrets.get;
      api.secrets.get = vi.fn(async (key: string) => {
        held = true;
        await new Promise<void>((resolve) => (releaseRead = resolve));
        api.secrets.get = get;
        return get(key);
      });
      return { state, error: 'access_denied' };
    });
    startRedirectFlow.mockImplementationOnce(() => new Promise(() => {}));
    void result.current.connect(BANK);
    await waitFor(() => expect(held).toBe(true));
    void result.current.connect({ ...BANK, name: 'Bank B' });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(2));

    await act(async () => releaseRead());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current.authStatus).toBe('waiting');
    expect(result.current.authUrl).toBeDefined();
    expect(api.toast.warning).not.toHaveBeenCalled();
    // Kept all the same, then recorded for another tab that may still be waiting for it.
    expect(log(data).map((e) => e.detail)).toEqual(['Demo Bank: access_denied']);
    expect(JSON.parse(data.get('eb-refused')!)).toEqual([
      { state: startAuth.mock.calls[0][0].state, error: 'access_denied' },
    ]);
  });

  it('ignores a refusal for a sign-in no longer on screen', async () => {
    const answers: Array<(answer: object) => void> = [];
    const { result, api } = await signedInWith((state) =>
      new Promise((resolve) => answers.push(resolve)).then(() => ({ state, error: 'access_denied' })),
    );
    void result.current.connect(BANK);
    await waitFor(() => expect(answers).toHaveLength(1));
    void result.current.connect({ ...BANK, name: 'Bank B' });
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => answers[0]({}));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(result.current.authStatus).toBe('waiting');
    expect(api.toast.warning).not.toHaveBeenCalled();
  });
});

describe('useBankSync: a sign-in finished in another tab', () => {
  /** A web host with the addon route saved: the bank opens in a new tab and returns to yet another. */
  async function openedInBrowser(connections: Connection[] = []) {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: { openExternal } });
    made.data.set('eb-redirect-url', RELAY);
    if (connections.length) made.data.set('eb-connections', JSON.stringify(connections));
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    await act(() => hook.result.current.connect(BANK));
    expect(hook.result.current.authStatus).toBe('opened');
    const { state } = startAuth.mock.calls[0][0] as { state: string };
    return { ...made, ...hook, state, openExternal };
  }

  /** What the other tab leaves in storage once a sign-in connected a bank: the connection and its state. */
  const otherTab = (data: Map<string, string>, state: string, connection: Partial<Connection> = {}) => {
    data.set(
      'eb-connections',
      JSON.stringify([
        ...stored(data),
        {
          sessionId: 'sess-other',
          aspsp: DEMO,
          validUntil: '2027-03-01T00:00:00Z',
          color: '#234e78',
          accounts: [],
          ...connection,
        },
      ]),
    );
    data.delete(`eb-pending:${state}`);
    const connected = JSON.parse(data.get('eb-connected') ?? '[]') as string[];
    data.set('eb-connected', JSON.stringify([state, ...connected]));
  };

  const comeBack = (event: 'focus' | 'visibilitychange') =>
    act(async () => {
      if (event === 'focus') window.dispatchEvent(new Event('focus'));
      else document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  it.each(['focus', 'visibilitychange'] as const)(
    'closes the sign-in here once it connected the bank there (%s)',
    async (event) => {
      const { result, api, data, state } = await openedInBrowser();
      otherTab(data, state);

      await comeBack(event);

      expect(result.current.authUrl).toBeUndefined();
      expect(result.current.authStatus).toBeUndefined();
      expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-other']);
      expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-other' });
      expect(result.current.view).toBe('add');
      expect(api.toast.success).not.toHaveBeenCalled();
    },
  );

  it('announces a sign-in finished here once, when the user comes back while its marker is written', async () => {
    const { result, api, state } = await openedInBrowser();
    const write = api.storage.set.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let marked = false;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      await write(key, value);
      // A host store: the value is readable before its answer comes back.
      if (key === 'eb-connected' && !marked) {
        marked = true;
        await held;
      }
    });

    let submitting: Promise<boolean> = Promise.resolve(false);
    act(() => {
      submitting = result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`);
    });
    // The pending queue is shared by the module: a write left held would stall every later test.
    try {
      await waitFor(() => expect(marked).toBe(true));
      await comeBack('focus');
    } finally {
      release();
    }
    await act(() => submitting);

    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(result.current.authStatus).toBeUndefined();
  });

  it('announces a sign-in finished here once, when the user comes back while the log is read', async () => {
    const { result, api, data, state } = await openedInBrowser();
    const read = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let readBack = false;
    api.storage.get.mockImplementation(async (key: string) => {
      // The first read once the entry is written is the display's.
      if (key === 'eb-sync-log' && data.has('eb-sync-log') && !readBack) {
        readBack = true;
        await held;
      }
      return read(key);
    });

    let submitting: Promise<boolean> = Promise.resolve(false);
    act(() => {
      submitting = result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`);
    });
    // The log queue is shared by the module: a read left held would stall every later test.
    try {
      await waitFor(() => expect(data.get('eb-connected')).toBeDefined());
      await comeBack('focus');
    } finally {
      release();
    }
    await act(() => submitting);

    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(result.current.authStatus).toBeUndefined();
  });

  it('reads the bank list once when the focus and the visibility change arrive together', async () => {
    const { api } = await openedInBrowser();
    const reads = () => api.storage.get.mock.calls.filter(([key]) => key === 'eb-connections').length;
    const before = reads();

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(reads() - before).toBe(1);
  });

  it('closes the dialog of the bank it renewed there, without a warning', async () => {
    const current = { sessionId: 'sess-demo', aspsp: DEMO, validUntil: '2027-01-01T00:00:00Z', accounts: [] };
    const { result, api, data, state } = await openedInBrowser([current]);
    act(() => result.current.setDialog({ kind: 'bank', sessionId: 'sess-demo' }));
    // The other tab renewed the bank: its new session replaced this one.
    data.set('eb-connections', '[]');
    otherTab(data, state);

    await comeBack('focus');

    expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-other']);
    expect(result.current.dialog).toBeNull();
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-other', lost: [] });
    expect(result.current.view).toBe('overview');
  });

  it('still tells the bank it renewed there when the auto sync ran there too', async () => {
    const current = { sessionId: 'sess-demo', aspsp: DEMO, validUntil: '2027-01-01T00:00:00Z', accounts: [] };
    const { result, data, state } = await openedInBrowser([current]);
    data.set('eb-connections', '[]');
    otherTab(data, state);
    data.set('eb-last-auto-sync', String(Date.parse('2026-12-29T12:00:00Z')));

    await comeBack('focus');

    await waitFor(() => expect(result.current.lastAutoRun).toBe(Date.parse('2026-12-29T12:00:00Z')));
    expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-other' });
  });

  it('keeps Add a bank when the renewal finished there while a sign-in of Add a bank starts here', async () => {
    const current = { sessionId: 'sess-demo', aspsp: DEMO, validUntil: '2027-01-01T00:00:00Z', accounts: [] };
    const { result, data, state } = await openedInBrowser([current]);
    act(() => result.current.setView('add'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    data.set('eb-connections', '[]');
    otherTab(data, state);

    await comeBack('focus');
    expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-other' });
    expect(result.current.view).toBe('add');

    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=other' }));

    await waitFor(() => expect(result.current.authShown?.name).toBe('Other Bank'));
    expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/ais/start?sessionid=other');
    await waitFor(() => expect(result.current.authStatus).toBe('opened'));
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.view).toBe('add');
  });

  it('keeps an editor that already follows the renewed consent when the sign-in is told finished later', async () => {
    const current = { sessionId: 'sess-demo', aspsp: DEMO, validUntil: '2027-01-01T00:00:00Z', accounts: [] };
    const { result, data, state } = await openedInBrowser([current]);
    act(() => result.current.setDialog({ kind: 'bank', sessionId: 'sess-demo' }));
    // The other tab saved the renewal but has not recorded the sign-in yet: this tab reads the list first.
    data.set('eb-connections', '[]');
    otherTab(data, state);
    const receipt = data.get('eb-connected')!;
    data.delete('eb-connected');
    await comeBack('focus');
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-other' });

    data.set('eb-connected', receipt);
    await comeBack('focus');

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: 'sess-other' });
  });

  it('closes the sign-in even when another one connected after it', async () => {
    const { result, data, state } = await openedInBrowser();
    otherTab(data, state);
    otherTab(data, 'a-later-state', { sessionId: 'sess-later', aspsp: { name: 'Other Bank', country: 'FR' } });

    await comeBack('focus');

    expect(result.current.authStatus).toBeUndefined();
  });

  it('closes the sign-in without announcing a bank that was removed there meanwhile', async () => {
    const { result, api, data, state } = await openedInBrowser();
    otherTab(data, state);
    data.set('eb-connections', '[]');

    await comeBack('focus');

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.connections).toEqual([]);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('keeps a change made here while it reads what the other tab saved', async () => {
    const { result, data, state, holdConnectionsRead } = await openedInBrowser([BANK_A]);
    otherTab(data, state);
    const release = holdConnectionsRead();

    await comeBack('focus');
    await act(() => result.current.setColor('sess-a', '#8a1c14'));
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-other' });
    expect(stored(data).map((c) => [c.sessionId, c.color])).toEqual([
      ['sess-a', '#8a1c14'],
      ['sess-other', '#234e78'],
    ]);
    expect(result.current.connections).toEqual(stored(data));
  });

  it('keeps a bank removed there off the screen when two checks overlap', async () => {
    const { result, api, data, state, holdConnectionsRead } = await openedInBrowser();
    otherTab(data, state);
    const release = holdConnectionsRead();

    await comeBack('focus');
    // The other tab removes the bank while the first check still reads; a second check sees it gone.
    data.set('eb-connections', '[]');
    await comeBack('visibilitychange');
    expect(result.current.authStatus).toBeUndefined();
    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.connections).toEqual([]);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('says it once when the focus and the visibility change arrive together', async () => {
    const { result, data, state } = await openedInBrowser();
    otherTab(data, state);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-other' });
  });

  it('keeps the sign-in while nothing is connected, or when another sign-in connected the same bank', async () => {
    const { result, api, data, state } = await openedInBrowser();

    await comeBack('focus');
    // Its answer was taken there, and failed, while another sign-in connected the same bank.
    otherTab(data, 'another-state');
    data.delete(`eb-pending:${state}`);
    await comeBack('focus');

    expect(result.current.authStatus).toBe('opened');
    expect(result.current.authUrl).toBeDefined();
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('closes the sign-in even when the bank list was reloaded before the user came back', async () => {
    const { result, api, data, state } = await openedInBrowser();
    otherTab(data, state);
    await act(() => refreshConnections(api.storage));
    expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-other']);

    await comeBack('visibilitychange');

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-other' });
  });

  it('closes the sign-in once the other tab finishes saving the bank after the user came back', async () => {
    const { result, data, state } = await openedInBrowser();
    vi.useFakeTimers();
    try {
      // The other tab took the answer and is still saving the bank.
      data.delete(`eb-pending:${state}`);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(result.current.authStatus).toBe('opened');

      otherTab(data, state);
      await act(() => vi.advanceTimersByTimeAsync(2_000));

      expect(result.current.authStatus).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops reading storage a while after the user came back', async () => {
    const { result, api, data, state } = await openedInBrowser();
    vi.useFakeTimers();
    try {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(60_000);
      });
      const reads = api.storage.get.mock.calls.length;
      otherTab(data, state);
      await act(() => vi.advanceTimersByTimeAsync(60_000));

      expect(api.storage.get.mock.calls.length).toBe(reads);
      expect(result.current.authStatus).toBe('opened');
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a sign-in that was starting open the bank once the one on screen closed', async () => {
    const { result, data, state, openExternal } = await openedInBrowser();
    let release = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    void result.current.connect({ ...BANK, name: 'Bank B' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    otherTab(data, state);
    await comeBack('focus');
    expect(result.current.authUrl).toBeUndefined();
    await act(async () => release({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=b' }));

    await waitFor(() => expect(result.current.authStatus).toBe('opened'));
    expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/ais/start?sessionid=b');
    expect(openExternal).toHaveBeenCalledTimes(2);
  });
});

describe('useBankSync: a sign-in refused in another tab', () => {
  const ACCESS_DENIED =
    'Access was declined at your bank, so no account was connected. Open your bank again when you are ready to authorize.';

  /** A web host with the addon route saved: the bank opens in a new tab and returns to yet another. */
  async function openedInBrowser() {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: { openExternal } });
    made.data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    await act(() => hook.result.current.connect(BANK));
    expect(hook.result.current.authStatus).toBe('opened');
    const { state } = startAuth.mock.calls[0][0] as { state: string };
    return { ...made, ...hook, state, openExternal };
  }

  /** What the other tab leaves in storage once the bank refused a sign-in: its log entry, then the refusal. */
  const otherTab = (
    data: Map<string, string>,
    state: string,
    refusal: { error: string; description?: string } = { error: 'access_denied', description: 'User canceled' },
  ) => {
    const detail = `Demo Bank: ${refusal.description ? `${refusal.error}: ${refusal.description}` : refusal.error}`;
    data.set(
      'eb-sync-log',
      JSON.stringify([{ at: Date.now(), kind: 'bank', ok: false, title: 'Bank sign-in failed', detail }, ...log(data)]),
    );
    const refused = JSON.parse(data.get('eb-refused') ?? '[]') as object[];
    data.set('eb-refused', JSON.stringify([{ state, ...refusal }, ...refused]));
  };

  const comeBack = (event: 'focus' | 'visibilitychange') =>
    act(async () => {
      if (event === 'focus') window.dispatchEvent(new Event('focus'));
      else document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  it.each(['focus', 'visibilitychange'] as const)(
    'shows the refusal here once the bank refused the sign-in there (%s)',
    async (event) => {
      const { result, api, data, state } = await openedInBrowser();
      otherTab(data, state);

      await comeBack(event);

      expect(result.current.authStatus).toBe('refused');
      expect(result.current.authUrl).toBeUndefined();
      expect(result.current.authNote).toEqual({
        message: msg('auth.refused.accessDenied'),
        detail: 'access_denied: User canceled',
        tone: 'alert',
      });
      expect(result.current.canReopen).toBe(true);
      expect(api.toast.warning).toHaveBeenCalledTimes(1);
      expect(api.toast.warning).toHaveBeenCalledWith(ACCESS_DENIED);
      // The other tab logged it: nothing is logged twice, and the screen shows that entry.
      expect(api.storage.set).not.toHaveBeenCalledWith('eb-sync-log', expect.anything());
      expect(log(data)).toHaveLength(1);
      expect(result.current.log.map((e) => e.detail)).toEqual(['Demo Bank: access_denied: User canceled']);
      expect(result.current.view).toBe('add');
      expect(result.current.flow).toEqual({ step: 'signIn' });

      await act(() => result.current.reopenAuth());
      expect(startAuth).toHaveBeenCalledTimes(2);
      expect(startAuth.mock.calls[1][0].aspsp).toEqual(BANK);
    },
  );

  it('gives the Sandbox cause of invalid_request when the saved application is a Sandbox one', async () => {
    const { result, api, data, state } = await openedInBrowser();
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));
    otherTab(data, state, { error: 'invalid_request' });

    await comeBack('focus');

    expect(result.current.authNote).toEqual({
      message: msg('auth.refused.invalidRequestSandbox'),
      detail: 'invalid_request',
      tone: 'alert',
    });
    expect(api.toast.warning).toHaveBeenCalledWith(
      'The Sandbox bank refused the sign-in request. Mock ASPSP does this when no test account was added: add one before you authorize, then open your bank again.',
    );
  });

  it('keeps the sign-in while the refusal is for another one', async () => {
    const { result, api, data } = await openedInBrowser();
    otherTab(data, 'another-state');

    await comeBack('focus');

    expect(result.current.authStatus).toBe('opened');
    expect(result.current.authUrl).toBeDefined();
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('says it once when the focus and the visibility change arrive together', async () => {
    const { result, api, data, state } = await openedInBrowser();
    otherTab(data, state);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(result.current.authStatus).toBe('refused');
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal once the other tab writes it after the user came back', async () => {
    const { result, data, state } = await openedInBrowser();
    vi.useFakeTimers();
    try {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(result.current.authStatus).toBe('opened');

      otherTab(data, state);
      await act(() => vi.advanceTimersByTimeAsync(2_000));

      expect(result.current.authStatus).toBe('refused');
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a newer sign-in started here alone when the bank refused the older one there', async () => {
    const { result, api, data, state } = await openedInBrowser();
    await act(() => result.current.connect({ ...BANK, name: 'Bank B' }));
    otherTab(data, state);

    await comeBack('focus');

    expect(result.current.authStatus).toBe('opened');
    expect(result.current.authUrl).toBeDefined();
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('closes the sign-in as connected when both a connection and a refusal name it', async () => {
    const { result, api, data, state } = await openedInBrowser();
    otherTab(data, state);
    data.set(
      'eb-connections',
      JSON.stringify([{ sessionId: 'sess-other', aspsp: DEMO, validUntil: '2027-03-01T00:00:00Z', accounts: [] }]),
    );
    data.set('eb-connected', JSON.stringify([state]));

    await comeBack('focus');

    expect(result.current.authStatus).toBeUndefined();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-other' });
    expect(api.toast.warning).not.toHaveBeenCalled();
  });
});

describe('useBankSync: a refusal told to the tab waiting for it', () => {
  const refused = (data: Map<string, string>) => JSON.parse(data.get('eb-refused') ?? '[]') as object[];
  const writes = (api: ReturnType<typeof makeCtx>['api']) => api.storage.set.mock.calls.map(([key]) => key);

  it('records a refusal read on load, once it is logged', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    renderHook(() => useBankSync(ctx, '?error=access_denied&error_description=User%20canceled&state=s'));

    await waitFor(() =>
      expect(refused(data)).toEqual([{ state: 's', error: 'access_denied', description: 'User canceled' }]),
    );
    expect(writes(api).indexOf('eb-sync-log')).toBeLessThan(writes(api).indexOf('eb-refused'));
  });

  it('records a pasted refusal', async () => {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const { ctx, data } = makeCtx({ navigation: { openExternal } });
    data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
    await act(() => result.current.connect(BANK));
    const { state } = startAuth.mock.calls[0][0] as { state: string };

    await act(() => result.current.submitReturnUrl(`${RELAY}?error=invalid_request&state=${state}`));

    expect(refused(data)).toEqual([{ state, error: 'invalid_request' }]);
  });

  it('records a refusal the redirect flow brings back', async () => {
    const startRedirectFlow = vi.fn(async ({ state }: { state: string }) => ({ state, error: 'access_denied' }));
    const { ctx, data } = makeCtx({ navigation: { startRedirectFlow } });
    data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));

    await act(() => result.current.connect(BANK));

    const { state } = startAuth.mock.calls[0][0] as { state: string };
    expect(result.current.authStatus).toBe('refused');
    expect(refused(data)).toEqual([{ state, error: 'access_denied' }]);
  });

  it.each([
    ['an unknown state', '?error=access_denied&state=unknown'],
    ['no state', '?error=access_denied'],
  ])('records nothing for a refusal with %s', async (_label, search) => {
    const { ctx, api } = makeCtx();

    const { result } = renderHook(() => useBankSync(ctx, search));

    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(writes(api)).not.toContain('eb-refused');
  });

  it('keeps the refusal on screen and logged when it cannot be recorded', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const set = api.storage.set.getMockImplementation()!;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-refused') throw new Error('Storage is full');
      return set(key, value);
    });

    const { result } = renderHook(() => useBankSync(ctx, '?error=access_denied&state=s'));

    await waitFor(() => expect(writes(api)).toContain('eb-refused'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.authStatus).toBe('refused');
    expect(result.current.log.map((e) => e.detail)).toEqual(['Demo Bank: access_denied']);
    expect(log(data)).toHaveLength(1);
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: a refusal and the sign-in on screen', () => {
  /** A desktop host with a saved return page; each redirect flow waits until the test answers it. */
  async function twoSignIns() {
    const answers: Array<{ state: string; answer: (result: object) => void }> = [];
    const startRedirectFlow = vi.fn(
      ({ state }: { state: string }) => new Promise((resolve) => answers.push({ state, answer: resolve })),
    );
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: { startRedirectFlow, openExternal } });
    made.data.set('eb-redirect-url', RELAY);
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    return { ...made, ...hook, answers, startRedirectFlow };
  }

  it('shows the refusal even when the bank of the sign-in cannot be read', async () => {
    const { result, api, answers } = await twoSignIns();
    void result.current.connect(BANK);
    await waitFor(() => expect(answers).toHaveLength(1));
    const get = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key.startsWith('eb-pending:')) throw new Error('Storage is unavailable');
      return get(key);
    });

    await act(async () => answers[0].answer({ state: answers[0].state, error: 'access_denied' }));

    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.canReopen).toBe(true);
  });

  it('keeps a pasted refusal on screen, and the field cleared, when the log cannot be written', async () => {
    const { result, api, answers, data } = await twoSignIns();
    void result.current.connect(BANK);
    await waitFor(() => expect(answers).toHaveLength(1));
    const set = api.storage.set.getMockImplementation()!;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-sync-log') throw new Error('Storage is full');
      return set(key, value);
    });

    let cleared = false;
    await act(async () => {
      cleared = await result.current.submitReturnUrl(`${RELAY}?error=access_denied&state=${answers[0].state}`);
    });

    expect(cleared).toBe(true);
    expect(result.current.authStatus).toBe('refused');
    expect(api.toast.error).toHaveBeenCalledWith('Storage is full');
    // Another tab would end its sign-in on a refusal it cannot find in the log.
    expect(data.has('eb-refused')).toBe(false);
  });

  it.each([
    ['another sign-in', (older: string) => `${RELAY}?error=access_denied&state=${older}`, true],
    ['no sign-in at all', () => `${RELAY}?error=access_denied`, false],
  ])('tells a pasted refusal for %s, and leaves the sign-in on screen', async (_label, address, logged) => {
    const { result, api, answers, data } = await twoSignIns();
    void result.current.connect(BANK);
    await waitFor(() => expect(answers).toHaveLength(1));
    void result.current.connect({ ...BANK, name: 'Bank B' });
    await waitFor(() => expect(answers).toHaveLength(2));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const shownUrl = result.current.authUrl;

    let cleared = false;
    await act(async () => {
      cleared = await result.current.submitReturnUrl(address(answers[0].state));
    });

    expect(cleared).toBe(true);
    expect(result.current.authStatus).toBe('waiting');
    expect(result.current.authUrl).toBe(shownUrl);
    expect(api.toast.warning).toHaveBeenCalledWith(
      'Access was declined at your bank, so no account was connected. Open your bank again when you are ready to authorize.',
    );
    // Only a refusal for a sign-in this addon started is kept.
    expect(log(data).some((e) => e.detail.endsWith('access_denied'))).toBe(logged);
    expect(data.has('eb-refused')).toBe(logged);
    void result.current.reopenAuth();
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(3));
    expect(startAuth.mock.calls[2][0].aspsp.name).toBe('Bank B');
  });

  it('lets a sign-in that was starting open the bank after the refusal of the one on screen', async () => {
    const { result, answers } = await twoSignIns();
    void result.current.connect(BANK);
    await waitFor(() => expect(answers).toHaveLength(1));
    let release = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    void result.current.connect({ ...BANK, name: 'Bank B' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    await act(async () => answers[0].answer({ state: answers[0].state, error: 'access_denied' }));
    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    await act(async () => release({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=b' }));

    await waitFor(() => expect(answers).toHaveLength(2));
    expect(result.current.authStatus).toBe('waiting');
    expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/ais/start?sessionid=b');
  });
});

describe('useBankSync: a removal ends the sign-in to the same bank', () => {
  pinClock();

  const RENEWING = { name: 'Bank A', country: 'FR' };

  /** Banks stored, a desktop host whose redirect flow waits until `answer(state)` is called. */
  async function renewing(banks: Connection[], navigation: object = {}) {
    const answers = new Map<string, (result: object) => void>();
    const startRedirectFlow = vi.fn(
      ({ state }: { state: string }) => new Promise<object>((resolve) => answers.set(state, resolve)),
    );
    const made = makeCtx({ navigation: { startRedirectFlow, ...navigation } });
    made.data.set('eb-redirect-url', RELAY);
    made.data.set('eb-connections', JSON.stringify(banks));
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.connections).toHaveLength(banks.length));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    const stateOf = (call: number) => startRedirectFlow.mock.calls[call][0].state;
    const answer = async (state: string) => {
      answers.get(state)!({ code: 'c', state });
      await new Promise((resolve) => setTimeout(resolve, 20));
    };
    return { ...made, ...hook, startRedirectFlow, stateOf, answer };
  }

  it('keeps the bank removed when its renewal is answered after the removal, and drops the sign-in', async () => {
    const { result, api, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    const state = stateOf(0);
    expect(data.has(`eb-pending:${state}`)).toBe(true);

    await act(() => result.current.removeBank('sess-a'));

    expect(stored(data)).toEqual([]);
    expect(data.has(`eb-pending:${state}`)).toBe(false);
    expect(result.current.authUrl).toBeUndefined();
    expect(result.current.authStatus).toBeUndefined();

    await act(async () => {
      await answer(state);
      await connecting;
    });

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(result.current.connections).toEqual([]);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('lets a sign-in to another bank go on', async () => {
    const { result, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A, BANK_B]);
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-b'));

    expect(result.current.authStatus).toBe('waiting');
    await act(async () => {
      await answer(stateOf(0));
      await connecting;
    });

    expect(createSession).toHaveBeenCalledTimes(1);
    expect(stored(data).map((c) => [c.aspsp.name, c.sessionId])).toEqual([['Bank A', 'sess-1']]);
    expect(data.has(`eb-pending:${stateOf(0)}`)).toBe(false);
  });

  it('drops a sign-in to the bank that was still starting', async () => {
    const { result, data, api, startRedirectFlow } = await renewing([BANK_A]);
    let started = () => {};
    startAuth.mockImplementationOnce(
      () =>
        new Promise((resolve) => (started = () => resolve({ url: 'https://tilisy.enablebanking.com/ais/start?x=1' }))),
    );
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      started();
      await connecting;
    });

    expect(startRedirectFlow).not.toHaveBeenCalled();
    expect(result.current.authUrl).toBeUndefined();
    expect([...data.keys()].filter((k) => k.startsWith('eb-pending'))).toEqual([]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('closes the session a renewal opened while the bank was being removed', async () => {
    const { result, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    let opened = () => {};
    createSession.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) =>
            (opened = () =>
              resolve({
                session_id: 'sess-1',
                access: { valid_until: '2027-03-01T00:00:00Z' },
                accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
              })),
        ),
    );
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    await act(() => answer(stateOf(0)));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      opened();
      await connecting;
    });

    expect(stored(data)).toEqual([]);
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(data.has(`eb-pending:${stateOf(0)}`)).toBe(false);
  });

  it('keeps the key of a refused sign-in, so a new sign-in to the same bank is still offered', async () => {
    const { result, data, startRedirectFlow, stateOf } = await renewing([BANK_B]);
    startRedirectFlow.mockImplementationOnce(async ({ state }: { state: string }) => ({
      state,
      error: 'access_denied',
    }));

    await act(() => result.current.connect(BANK));
    const refused = stateOf(0);
    expect(result.current.authStatus).toBe('refused');
    expect(result.current.canReopen).toBe(true);

    // A removal of another bank and a new sign-in, which tidies the pending ones, leave it in place.
    await act(() => result.current.removeBank('sess-b'));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(2));

    expect(JSON.parse(data.get(`eb-pending:${refused}`)!)).toEqual(BANK);
    expect(startAuth.mock.calls[1][0].aspsp).toEqual(BANK);
  });

  it('keeps the bank removed when the removal lands while the answer is being read', async () => {
    const { result, api, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    const state = stateOf(0);
    // The read of the pending sign-in waits, as on a slow host, until the removal has ended the sign-in.
    const get = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === `eb-pending:${state}`) await gate;
      return get(key);
    });

    await act(() => answer(state));
    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeBank('sess-a');
    });
    await waitFor(() => expect(result.current.authStatus).toBeUndefined());
    await act(async () => {
      release();
      await removing;
      await connecting;
    });

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(data.has(`eb-pending:${state}`)).toBe(false);
  });

  it('never connects a removed bank from its answer pasted later, even when its key could not be deleted', async () => {
    const { result, api, data, startRedirectFlow, stateOf } = await renewing([BANK_A]);
    act(() => void result.current.connect(RENEWING));
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    const state = stateOf(0);
    api.storage.delete.mockRejectedValueOnce(new Error('Storage is busy'));

    await act(() => result.current.removeBank('sess-a'));
    expect(stored(data)).toEqual([]);
    expect(data.has(`eb-pending:${state}`)).toBe(true);

    await act(async () => {
      await expect(result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`)).resolves.toBe(false);
    });

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(api.toast.error).toHaveBeenCalledWith(SIGN_IN_ENDED);
  });

  it('says and logs that the consent a renewal opened during the removal is still open, when closing it fails', async () => {
    const { result, api, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    let opened = () => {};
    createSession.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) =>
            (opened = () =>
              resolve({
                session_id: 'sess-1',
                access: { valid_until: '2027-03-01T00:00:00Z' },
                accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
              })),
        ),
    );
    deleteSession.mockImplementation(async (id: string) => {
      if (id === 'sess-1') throw new Error('Enable Banking is down');
    });
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    await act(() => answer(stateOf(0)));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      opened();
      await connecting;
    });

    expect(stored(data)).toEqual([]);
    expect(api.toast.error).toHaveBeenCalledWith(
      'The consent at Bank A could not be closed. You can try again from the overview.',
    );
    expect(log(data)[0]).toMatchObject({
      ok: false,
      title: 'Bank sign-in failed',
      detail: 'Bank A; consent not closed: Enable Banking is down',
    });
  });

  it('drops a sign-in to the bank that still waited for the return address', async () => {
    let answered = (_uri: string | undefined) => {};
    const getRedirectUri = vi
      .fn()
      .mockRejectedValueOnce(new Error('Something went wrong'))
      .mockImplementationOnce(() => new Promise((resolve) => (answered = resolve)));
    const { result, startRedirectFlow } = await renewing([BANK_A], { getRedirectUri });
    await waitFor(() => expect(getRedirectUri).toHaveBeenCalledTimes(1));
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(getRedirectUri).toHaveBeenCalledTimes(2));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      answered(undefined);
      await connecting;
    });

    expect(startAuth).not.toHaveBeenCalled();
    expect(startRedirectFlow).not.toHaveBeenCalled();
    expect(result.current.authUrl).toBeUndefined();
  });

  it('ends every sign-in to the bank before waiting on storage', async () => {
    const { result, api, data, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    act(() => void result.current.connect(RENEWING));
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    act(() => void result.current.connect(RENEWING));
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(2));
    const [first, second] = [stateOf(0), stateOf(1)];
    let opened = () => {};
    createSession.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) =>
            (opened = () =>
              resolve({
                session_id: 'sess-1',
                access: { valid_until: '2027-03-01T00:00:00Z' },
                accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
              })),
        ),
    );
    await act(() => answer(second));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    // Ending the first sign-in waits on storage while the second one's session opens.
    const del = api.storage.delete.getMockImplementation()!;
    let freed = () => {};
    const busy = new Promise<void>((resolve) => (freed = resolve));
    api.storage.delete.mockImplementation(async (key: string) => {
      if (key === `eb-pending:${first}`) await busy;
      return del(key);
    });

    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeBank('sess-a');
    });
    await waitFor(() => expect(result.current.authStatus).toBeUndefined());
    await act(async () => {
      opened();
      await new Promise((resolve) => setTimeout(resolve, 20));
      freed();
      await removing;
    });

    expect(stored(data)).toEqual([]);
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('ends a renewal whose bank is removed while its connection is being written', async () => {
    const { result, api, data, holdConnectionsRead, startRedirectFlow, stateOf, answer } = await renewing([BANK_A]);
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    // The renewal's write reads the stored list, slowly: the first read once its session opens.
    let release = () => {};
    createSession.mockImplementationOnce(async () => {
      release = holdConnectionsRead();
      return {
        session_id: 'sess-1',
        access: { valid_until: '2027-03-01T00:00:00Z' },
        accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
      };
    });
    await act(() => answer(stateOf(0)));
    expect(createSession).toHaveBeenCalledTimes(1);

    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeBank('sess-a');
    });
    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith('sess-a'));
    await act(async () => {
      release();
      await removing;
      await connecting;
    });

    expect(stored(data)).toEqual([]);
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('refuses the answer of a removed bank pasted after a reload, its key left in storage', async () => {
    const first = await renewing([BANK_A]);
    act(() => void first.result.current.connect(RENEWING));
    await waitFor(() => expect(first.startRedirectFlow).toHaveBeenCalledTimes(1));
    const state = first.stateOf(0);
    first.api.storage.delete.mockRejectedValueOnce(new Error('Storage is busy'));
    await act(() => first.result.current.removeBank('sess-a'));
    expect(first.data.has(`eb-pending:${state}`)).toBe(true);
    first.unmount();

    const reloaded = renderHook(() => useBankSync(first.ctx, ''));
    await waitFor(() => expect(reloaded.result.current.configured).toBe(true));
    await act(async () => {
      await expect(reloaded.result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`)).resolves.toBe(false);
    });

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(first.data)).toEqual([]);
    expect(first.data.has(`eb-pending:${state}`)).toBe(false);
  });

  it('does not put back an answer another tab ended while Enable Banking failed to open its session', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    let refuse = (_error: Error) => {};
    createSession.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));

    renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    // The tab that started the sign-in removes its bank meanwhile.
    await cancelPending(api.storage, 's');
    await act(async () => refuse(new Error('Enable Banking is down')));

    await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('Enable Banking is down'));
    expect(data.has('eb-pending:s')).toBe(false);
  });

  it('closes a session another tab ended while it opened, without connecting the bank', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    let opened = () => {};
    createSession.mockImplementationOnce(
      () =>
        new Promise(
          (resolve) =>
            (opened = () =>
              resolve({
                session_id: 'sess-1',
                access: { valid_until: '2027-03-01T00:00:00Z' },
                accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
              })),
        ),
    );

    renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    await cancelPending(api.storage, 's');
    await act(async () => opened());

    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith('sess-1'));
    expect(stored(data)).toEqual([]);
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
  });

  describe('started in another tab', () => {
    const waiting = (api: ReturnType<typeof makeCtx>['api']) =>
      listPending(api.storage).then((list) => list.map((p) => p.state));
    /** What the tab the bank came back to does with its answer. */
    const answeredElsewhere = async (ctx: AddonContext, state: string) => {
      const tab = renderHook(() => useBankSync(ctx, `?code=c&state=${state}`));
      await waitFor(() => expect(tab.result.current.configured).toBe(true));
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      return tab;
    };

    it('ends with the bank, which its answer never brings back, and is no longer told waiting', async () => {
      const made = await renewing([BANK_A]);
      await savePending(made.api.storage, 'there', RENEWING);
      await act(() => made.result.current.reload());
      expect(made.result.current.waiting.map((p) => p.state)).toEqual(['there']);

      await act(() => made.result.current.removeBank('sess-a'));

      await waitFor(() => expect(made.result.current.waiting).toEqual([]));
      expect(made.data.has('eb-pending:there')).toBe(false);
      expect(made.api.toast.error).not.toHaveBeenCalled();

      await answeredElsewhere(made.ctx, 'there');
      expect(createSession).not.toHaveBeenCalled();
      expect(stored(made.data)).toEqual([]);
      expect(made.api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
    });

    it('goes on to another bank, or to a namesake of another country', async () => {
      const { result, api } = await renewing([BANK_A, BANK_B]);
      await savePending(api.storage, 'other', BANK_B.aspsp);
      await savePending(api.storage, 'abroad', { ...RENEWING, country: 'DE' });

      await act(() => result.current.removeBank('sess-a'));

      expect((await waiting(api)).sort()).toEqual(['abroad', 'other']);
    });

    it('ends too when it starts while the consent is being closed', async () => {
      const { result, api } = await renewing([BANK_A]);
      let closed = () => {};
      deleteSession.mockImplementationOnce(() => new Promise<void>((resolve) => (closed = resolve)));
      let removing: Promise<void> = Promise.resolve();
      try {
        act(() => void (removing = result.current.removeBank('sess-a')));
        await waitFor(() => expect(deleteSession).toHaveBeenCalled());
        await savePending(api.storage, 'meanwhile', RENEWING);
      } finally {
        closed();
      }
      await act(() => removing);

      expect(await waiting(api)).toEqual([]);
    });

    it('ends too, and leaves the screen, when it starts here while the consent is being closed', async () => {
      const { result, api, startRedirectFlow } = await renewing([BANK_A]);
      let closed = () => {};
      deleteSession.mockImplementationOnce(() => new Promise<void>((resolve) => (closed = resolve)));
      let removing: Promise<void> = Promise.resolve();
      try {
        act(() => void (removing = result.current.removeBank('sess-a')));
        await waitFor(() => expect(deleteSession).toHaveBeenCalled());
        act(() => void result.current.renew('sess-a'));
        await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
      } finally {
        closed();
      }
      await act(() => removing);

      expect(await waiting(api)).toEqual([]);
      expect(result.current.authStatus).toBeUndefined();
      expect(result.current.view).toBe('overview');
    });

    it('ends all the same when its record cannot be written, which the user is told', async () => {
      const { result, api, data } = await renewing([BANK_A]);
      await savePending(api.storage, 'there', RENEWING);
      refuseWrites(api, 'eb-canceled');

      await act(() => result.current.removeBank('sess-a'));

      expect(stored(data)).toEqual([]);
      expect(data.has('eb-pending:there')).toBe(false);
      expect(log(data)[0]).toMatchObject({ ok: true, title: 'Bank removed' });
      expect(api.toast.error.mock.calls).toEqual([['Storage unavailable']]);
    });

    it('connects the bank when it starts after the removal', async () => {
      const { ctx, result, api, data } = await renewing([BANK_A]);
      await act(() => result.current.removeBank('sess-a'));
      await savePending(api.storage, 'after', RENEWING);

      await answeredElsewhere(ctx, 'after');

      expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
      expect(api.toast.error).not.toHaveBeenCalled();
    });

    it('goes on when an older list held the bank twice, and the other one stays', async () => {
      const twin = { ...BANK_A, sessionId: 'sess-twin' };
      const { result, api, data } = await renewing([BANK_A, twin]);
      await savePending(api.storage, 'there', RENEWING);

      await act(() => result.current.removeBank('sess-a'));

      expect(stored(data)).toEqual([twin]);
      expect(await waiting(api)).toEqual(['there']);
    });

    it('goes on when the removal could not be saved', async () => {
      const { result, api, data } = await renewing([BANK_A]);
      await savePending(api.storage, 'there', RENEWING);
      refuseWrites(api, 'eb-connections');

      await act(() => result.current.removeBank('sess-a'));

      expect(stored(data)).toEqual([BANK_A]);
      expect(await waiting(api)).toEqual(['there']);
    });

    it('goes on when the bank was renewed in another tab while its consent was being closed', async () => {
      const { result, api, data } = await renewing([BANK_A]);
      await savePending(api.storage, 'there', RENEWING);
      const renewed = { ...BANK_A, sessionId: 'sess-a2' };
      deleteSession.mockImplementationOnce(async () => void data.set('eb-connections', JSON.stringify([renewed])));

      await act(() => result.current.removeBank('sess-a'));

      expect(stored(data)).toEqual([renewed]);
      expect(await waiting(api)).toEqual(['there']);
    });

    it('does not keep a bank from being removed when the sign-ins cannot be read', async () => {
      const { result, api, data } = await renewing([BANK_A]);
      await savePending(api.storage, 'there', RENEWING);
      const get = api.storage.get.getMockImplementation()!;
      api.storage.get.mockImplementation(async (key: string) => {
        if (key === 'eb-pending-index') throw new Error('Storage is busy');
        return get(key);
      });

      await act(() => result.current.removeBank('sess-a'));

      expect(stored(data)).toEqual([]);
      expect(log(data)[0]).toMatchObject({ ok: true, title: 'Bank removed', detail: 'Bank A' });
      // The user is told, as the answer in the other tab may bring the bank back.
      expect(api.toast.error.mock.calls).toEqual([['Storage is busy']]);
      expect(api.logger.warn).toHaveBeenCalledWith(
        'The sign-ins other tabs started to a removed bank could not be read',
      );
    });

    it('goes on when the user only cancels the sign-in to that bank here', async () => {
      const { result, api, startRedirectFlow } = await renewing([BANK_A]);
      await savePending(api.storage, 'there', RENEWING);
      act(() => void result.current.connect(RENEWING));
      await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));

      await act(() => result.current.cancelSignIn());

      expect(await waiting(api)).toEqual(['there']);
    });
  });
});

describe('useBankSync: the consent length of a bank the addon was not told about', () => {
  const RENEWING = { name: 'Bank A', country: 'FR' };
  const DAY_MS = 86_400_000;
  const DAY_S = 86_400;
  const listed = (days: number | undefined) => ({
    name: 'Bank A',
    country: 'FR',
    ...(days !== undefined && { maximum_consent_validity: days * DAY_S }),
  });

  async function renewing() {
    const made = makeCtx({ navigation: { startRedirectFlow: vi.fn(() => new Promise(() => {})) } });
    made.data.set('eb-redirect-url', RELAY);
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.connections).toHaveLength(1));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    return { ...made, ...hook };
  }
  /** The redirect flow waits for the bank, so a sign-in is only waited for until it asks Enable Banking. */
  const signIn = async (start: () => Promise<void>) => {
    const before = startAuth.mock.calls.length;
    act(() => void start());
    await waitFor(() => expect(startAuth.mock.calls.length).toBe(before + 1));
    await waitFor(() => expect(startAuth.mock.results.at(-1)?.type).toBe('return'));
    await act(async () => {});
  };
  const asked = (call = 0) => {
    const { validUntil, state } = startAuth.mock.calls[call][0] as { validUntil: Date; state: string };
    return { days: (validUntil.getTime() - Date.now()) / DAY_MS, state };
  };
  const pending = (data: Map<string, string>, state: string) => JSON.parse(data.get(`eb-pending:${state}`) ?? 'null');

  it('asks for the length the list gives, when a renewal knows none', async () => {
    listAspsps.mockResolvedValue([{ name: 'Other', country: 'FR' }, listed(30)]);
    const { result } = await renewing();

    await signIn(() => result.current.connect(RENEWING));

    expect(listAspsps).toHaveBeenCalledWith('FR');
    expect(asked().days).toBeCloseTo(30, 1);
  });

  it('asks for the sign-in in the language Wealthfolio shows at that moment, when its page has it', async () => {
    const { result, rerender } = await renewing();
    const languages: unknown[] = [];
    for (const shown of ['en', 'fr', 'ja', 'zh-Hant']) {
      language = shown;
      rerender();
      await signIn(() => result.current.connect(RENEWING));
      languages.push(startAuth.mock.calls.at(-1)![0].language);
    }
    expect(languages).toEqual(['en', 'fr', undefined, undefined]);
  });

  it('keeps the length it found with the pending sign-in, so a new try after a refusal reads nothing', async () => {
    listAspsps.mockResolvedValue([listed(30)]);
    const { result, data } = await renewing();

    await signIn(() => result.current.connect(RENEWING));

    expect(pending(data, asked().state)).toEqual({ ...RENEWING, maximum_consent_validity: 30 * DAY_S });
    await signIn(() => result.current.reopenAuth());
    expect(listAspsps).toHaveBeenCalledTimes(1);
    expect(asked(1).days).toBeCloseTo(30, 1);
  });

  it('goes on with 90 days, without a message, when the list cannot be read', async () => {
    listAspsps.mockRejectedValue(new Error('Enable Banking is down'));
    const { result, api, data } = await renewing();

    await signIn(() => result.current.connect(RENEWING));

    expect(asked().days).toBeCloseTo(90, 1);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(api.logger.warn).toHaveBeenCalledTimes(1);
    expect(pending(data, asked().state)).toEqual(RENEWING);
    expect(result.current.authStatus).toBe('waiting');
  });

  it('goes on with 90 days when the list does not hold the bank or states no length', async () => {
    const { result } = await renewing();
    await signIn(() => result.current.connect(RENEWING));
    expect(asked(0).days).toBeCloseTo(90, 1);

    listAspsps.mockResolvedValue([listed(undefined)]);
    await signIn(() => result.current.connect(RENEWING));
    expect(asked(1).days).toBeCloseTo(90, 1);
  });

  it('does not read the list for a bank that comes with its length', async () => {
    const { result } = await renewing();

    await signIn(() => result.current.connect({ ...RENEWING, maximum_consent_validity: 45 * DAY_S }));

    expect(listAspsps).not.toHaveBeenCalled();
    expect(asked().days).toBeCloseTo(45, 1);
  });

  // An hour under the maximum: close enough to tell it from the maximum itself.
  const under = (days: number) => days - 1 / 24;

  it('asks a new bank for all the time it allows, past 90 days', async () => {
    const { result } = await renewing();

    await signIn(() => result.current.connect({ ...RENEWING, maximum_consent_validity: 180 * DAY_S }));

    expect(asked().days).toBeCloseTo(under(180), 2);
  });

  it('asks a renewal for all the time the list gives, past 90 days', async () => {
    listAspsps.mockResolvedValue([listed(180)]);
    const { result } = await renewing();

    await signIn(() => result.current.connect(RENEWING));

    expect(asked().days).toBeCloseTo(under(180), 2);
  });

  it.each([
    ['with the length the sign-in kept', 180 as number | undefined, 0],
    ['with the length the list gives, for a sign-in kept without one', undefined, 1],
  ])('tries again after a refusal %s', async (_label, kept, reads) => {
    listAspsps.mockResolvedValue([listed(180)]);
    const made = makeCtx({ navigation: { startRedirectFlow: vi.fn(() => new Promise(() => {})) } });
    made.data.set('eb-redirect-url', RELAY);
    await savePending(made.api.storage, 's', listed(kept));
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(made.ctx, '?error=access_denied&state=s'));
    await waitFor(() => expect(result.current.authNote).toBeDefined());
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));

    await signIn(() => result.current.reopenAuth());

    expect(listAspsps).toHaveBeenCalledTimes(reads);
    expect(asked().days).toBeCloseTo(under(180), 2);
  });

  it('gives a listed bank the maximum of its personal sign-in, whichever entry is picked', async () => {
    listAspsps.mockResolvedValue([
      { ...listed(365), psu_types: ['business'] },
      { ...listed(180), psu_types: ['personal'] },
    ]);
    const { result } = await renewing();

    let banks: Aspsp[] = [];
    await act(async () => {
      banks = banksIn(await result.current.loadBanks('FR'), 'FR', 'en');
    });
    expect(banks.map((b) => b.maximum_consent_validity)).toEqual([180 * DAY_S]);

    await signIn(() => result.current.connect(banks[0]));
    expect(asked().days).toBeCloseTo(under(180), 2);
  });

  it('starts no sign-in to a bank removed while the list was being read', async () => {
    let answer = (_banks: object[]) => {};
    listAspsps.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { result, api, data } = await renewing();
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(listAspsps).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      answer([listed(30)]);
      await connecting;
    });

    expect(startAuth).not.toHaveBeenCalled();
    expect(result.current.authUrl).toBeUndefined();
    expect([...data.keys()].filter((k) => k.startsWith('eb-pending'))).toEqual([]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('keeps a bank chosen later on screen when an earlier choice is still reading the list', async () => {
    let answer = (_banks: object[]) => {};
    listAspsps.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const { result, data } = await renewing();
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
    }));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(listAspsps).toHaveBeenCalledTimes(1));

    await signIn(() => result.current.connect({ name: 'Bank B', country: 'FR', maximum_consent_validity: 90 * DAY_S }));
    const chosen = result.current.authUrl;
    expect(chosen).toContain('state=');
    await act(async () => {
      answer([listed(30)]);
      await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    });

    expect(result.current.authUrl).toBe(chosen);
    expect(asked(1).days).toBeCloseTo(30, 1);
    // Still valid for an answer pasted later.
    expect(data.has(`eb-pending:${asked(1).state}`)).toBe(true);
    void first;
  });

  it('opens a renewal that was reading the list when an older sign-in finished', async () => {
    const answers = new Map<string, (result: object) => void>();
    const startRedirectFlow = vi.fn(
      ({ state }: { state: string }) => new Promise<object>((resolve) => answers.set(state, resolve)),
    );
    const made = makeCtx({ navigation: { startRedirectFlow } });
    made.data.set('eb-redirect-url', RELAY);
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
    }));
    let answerList = (_banks: object[]) => {};
    listAspsps.mockImplementation(() => new Promise((resolve) => (answerList = resolve)));
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
    // An older sign-in to another bank, which comes back while the renewal still reads the list.
    act(() => void result.current.connect({ name: 'Bank B', country: 'FR', maximum_consent_validity: 90 * DAY_S }));
    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(1));
    act(() => void result.current.connect(RENEWING));
    await waitFor(() => expect(listAspsps).toHaveBeenCalledTimes(1));

    const older = startRedirectFlow.mock.calls[0][0].state;
    await act(async () => answers.get(older)!({ code: 'c', state: older }));
    await waitFor(() => expect(result.current.connections.map((c) => c.aspsp.name)).toContain('Bank B'));
    await act(async () => answerList([listed(30)]));

    await waitFor(() => expect(startRedirectFlow).toHaveBeenCalledTimes(2));
    expect(result.current.authStatus).toBe('waiting');
    expect(result.current.authUrl).toContain(`state=${startRedirectFlow.mock.calls[1][0].state}`);
  });

  it('keeps a finished sign-in from opening the browser once the host cannot run the flow', async () => {
    let unsupported = (_e: Error) => {};
    const startRedirectFlow = vi.fn(() => new Promise((_resolve, reject) => (unsupported = reject)));
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: { startRedirectFlow, openExternal } });
    made.data.set('eb-redirect-url', RELAY);
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
    }));
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
    await signIn(() => result.current.connect({ name: 'Bank B', country: 'FR', maximum_consent_validity: 90 * DAY_S }));
    const { state } = asked();

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    await waitFor(() => expect(result.current.connections.map((c) => c.aspsp.name)).toContain('Bank B'));
    await act(async () => unsupported(new Error("Unknown addon host API method 'navigation.startRedirectFlow'")));

    expect(openExternal).not.toHaveBeenCalled();
    expect(result.current.authUrl).toBeUndefined();
  });

  it('logs no text from Enable Banking when the list read is refused', async () => {
    listAspsps.mockRejectedValue(
      new ApiError({ status: 500, method: 'GET', path: '/aspsps?country=FR', apiMessage: 'secret provider detail' }),
    );
    const { result, api } = await renewing();

    await signIn(() => result.current.connect(RENEWING));

    expect(api.logger.warn).toHaveBeenCalledTimes(1);
    expect(api.logger.warn).toHaveBeenCalledWith(expect.stringContaining('GET /aspsps refused the bank list (500)'));
    expect(api.logger.warn).toHaveBeenCalledWith(expect.not.stringContaining('?country='));
    expect(api.logger.warn).toHaveBeenCalledWith(expect.not.stringContaining('secret provider detail'));
  });

  it('starts no sign-in to a bank removed while the list read failed', async () => {
    let fail = (_e: Error) => {};
    listAspsps.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
    const { result } = await renewing();
    let connecting: Promise<void> = Promise.resolve();
    act(() => {
      connecting = result.current.connect(RENEWING);
    });
    await waitFor(() => expect(listAspsps).toHaveBeenCalledTimes(1));

    await act(() => result.current.removeBank('sess-a'));
    await act(async () => {
      fail(new Error('Enable Banking is down'));
      await connecting;
    });

    expect(startAuth).not.toHaveBeenCalled();
  });
});

describe('useBankSync: an Enable Banking error during a manual sync', () => {
  const aspspError = (uid: string) =>
    new ApiError({
      status: 400,
      method: 'GET',
      path: `/accounts/${uid}/transactions?transaction_status=BOOK&strategy=longest&continuation_key=cursor-secret`,
      apiMessage: 'Error interacting with ASPSP',
      apiCode: 'ASPSP_ERROR',
    });
  const EXPLANATION =
    'The bank did not answer Enable Banking, or refused the request. It may be unavailable for a while, or its consent may have been replaced by another connection to the same bank. Try again later; if it keeps failing, renew the consent for this bank. Details: error 400, Error interacting with ASPSP';
  const failingSync = () => ({
    ...heldSync().deps,
    getTransactions: vi.fn(async (uid: string) => {
      throw aspspError(uid);
    }),
  });
  const BOTH_LINKED: Connection = {
    ...BANK_A,
    accounts: [BANK_A.accounts[0], { ...BANK_A.accounts[1], accountId: 'wf-2' }],
  };

  async function syncWith(connections: Connection[]) {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify(connections));
    syncDeps = failingSync();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(connections.length));
    await act(() => result.current.sync({}, 'manual'));
    return { api, data };
  }

  const NAMES = [
    { id: 'wf-1', name: 'Main account' },
    { id: 'wf-2', name: 'Joint account' },
  ];
  const lastEntry = (data: Map<string, string>) =>
    (JSON.parse(data.get('eb-sync-log')!) as Array<{ ok: boolean; title: string; detail: string }>)[0];

  it('tells a failure the overview shows in the log, account by account, without a toast', async () => {
    const { ctx, api, data } = makeCtx();
    api.accounts.getAll.mockResolvedValue(NAMES);
    data.set('eb-connections', JSON.stringify([BOTH_LINKED]));
    syncDeps = {
      ...failingSync(),
      getTransactions: vi.fn(async (uid: string) => {
        if (uid === 'a-2') throw aspspError(uid);
        return [];
      }),
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.accountNames.get('wf-2')).toBe('Joint account'));

    await act(() => result.current.sync({}, 'manual'));

    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(lastEntry(data)).toMatchObject({
      ok: false,
      title: 'Manual sync failed',
      detail: 'Bank A: Joint account not synced. Main account: 0 new.',
    });
    expect(api.logger.warn).toHaveBeenCalledWith(
      `Sync failed for Bank A, Savings: ${EXPLANATION} [GET /accounts/{id}/transactions (400)]`,
    );
  });

  it.each([
    ['nothing new', 0, 'No new transactions'],
    ['one new transaction', 1, 'Imported 1 new transaction'],
  ])('tells a sync that brought %s', async (_name, imported, told) => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    syncDeps = {
      ...failingSync(),
      getTransactions: vi.fn(async () => []),
      importActivities: vi.fn(async () => ({ summary: { imported, duplicates: 7, skipped: 7, success: true } })),
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({}, 'manual'));

    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith(told);
    expect(lastEntry(data)).toMatchObject({ detail: `New: ${imported}, already in Wealthfolio: 7` });
  });

  it('tells the transactions Wealthfolio refused, in the log and in the toast', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    syncDeps = {
      ...failingSync(),
      getTransactions: vi.fn(async () => []),
      importActivities: vi.fn(async () => ({ summary: { imported: 4, duplicates: 1, skipped: 3, success: true } })),
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({}, 'manual'));

    const told = 'Wealthfolio refused 2 transactions. New: 4, already in Wealthfolio: 1';
    expect(lastEntry(data)).toMatchObject({ ok: true, title: 'Manual sync', detail: told });
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith(told);
    expect(api.logger.warn).toHaveBeenCalledExactlyOnceWith('Sync: Wealthfolio refused 2 transactions.');
  });

  it('tells the transactions the addon could not read in the log and in the toast, and imports the others', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const good = {
      entry_reference: 'good',
      transaction_amount: { amount: '1.00', currency: 'EUR' },
      credit_debit_indicator: 'DBIT',
      booking_date: '2026-12-10',
    };
    syncDeps = {
      ...failingSync(),
      getTransactions: vi.fn(async () => [{ entry_reference: 'secret-reference' }, good]) as never,
      importActivities: vi.fn(async (rows: unknown[]) => ({
        summary: { imported: rows.length, duplicates: 0, skipped: 0, success: true },
      })),
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({}, 'manual'));

    const told = '1 unreadable transaction was not imported. New: 1, already in Wealthfolio: 0';
    expect(lastEntry(data)).toMatchObject({ ok: true, title: 'Manual sync', detail: told });
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith(told);
    expect(api.logger.warn).toHaveBeenCalledExactlyOnceWith('Sync: 1 unreadable transaction was not imported.');
    expect(result.current.connections[0].accounts[0].lastResult).toMatchObject({ imported: 1, unreadable: 1 });
    expect(JSON.stringify([...data.values()])).not.toContain('secret-reference');
  });

  it('shows and logs no account id, no path and no pagination cursor', async () => {
    const { api, data } = await syncWith([BOTH_LINKED]);

    const shown = JSON.stringify(api.toast.error.mock.calls) + data.get('eb-sync-log');
    expect(lastEntry(data).detail).toBe('Bank A: no account synced.');
    expect(shown).not.toMatch(/a-1|a-2|cursor-secret|\/accounts|strategy/);
  });

  it('numbers an account without a name among those of its bank when it is synced alone', async () => {
    const { ctx, data } = makeCtx();
    const unnamed: Connection = {
      ...BANK_A,
      accounts: [
        { uid: 'a-1', name: '', currency: 'EUR', accountId: 'wf-1' },
        { uid: 'a-2', name: 'a-2', currency: 'EUR', accountId: 'wf-2' },
      ],
    };
    data.set('eb-connections', JSON.stringify([unnamed]));
    syncDeps = failingSync();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({ sessionId: 'sess-a', uid: 'a-2' }, 'manual'));

    expect(lastEntry(data).detail).toBe('Bank A: Unnamed account 2 not synced.');
    expect(stored(data)[0].accounts.map((a) => a.lastResult?.accountId)).toEqual([undefined, 'wf-2']);
  });

  it('tells in a toast an unexpected error no answer explains, naming the account as the overview does', async () => {
    language = 'fr';
    const { ctx, api, data } = makeCtx();
    api.accounts.getAll.mockResolvedValue(NAMES);
    data.set('eb-connections', JSON.stringify([BANK_A]));
    syncDeps = { ...failingSync(), getTransactions: vi.fn(async () => Promise.reject(new Error('Too many pages'))) };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.accountNames.size).toBe(2));

    await act(() => result.current.sync({}, 'manual'));

    expect(api.toast.error).toHaveBeenCalledTimes(1);
    const [[toast]] = api.toast.error.mock.calls;
    expect(toast).toContain('Bank A (Main account)');
    expect(toast).toContain('Too many pages');
    expect(toast).not.toContain('Could not sync');
  });

  it('tells no toast for an answer of Enable Banking the overview shows, even an unexpected one', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    syncDeps = {
      ...failingSync(),
      getTransactions: vi.fn(async (uid: string) =>
        Promise.reject(new ApiError({ status: 418, method: 'GET', path: `/accounts/${uid}`, apiMessage: 'Teapot' })),
      ),
    };
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({}, 'manual'));

    expect(stored(data)[0].accounts[0].lastResult).toMatchObject({ failure: { cause: 'other', status: 418 } });
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: a manual sync that cannot start', () => {
  const lastEntry = (data: Map<string, string>) =>
    (JSON.parse(data.get('eb-sync-log')!) as Array<{ ok: boolean; title: string; detail: string }>)[0];

  it('knows the credentials are missing only once it has read them', async () => {
    const { ctx, secrets } = makeCtx();
    secrets.delete('eb-private-key');
    const { result } = renderHook(() => useBankSync(ctx, ''));

    expect(result.current.configured).toBeUndefined();
    await waitFor(() => expect(result.current.configured).toBe(false));
  });

  it('shows the credentials missing, logs the failed sync, and leaves the toast to the overview', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));
    syncDeps = new MissingCredentialsError();

    await act(() => result.current.sync({}, 'manual'));

    expect(result.current.configured).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(lastEntry(data)).toMatchObject({
      ok: false,
      title: 'Manual sync failed',
      detail: 'Enable Banking credentials are not configured',
    });
    expect(result.current.busy).toBeNull();
  });

  it('keeps what synced before the credentials went, and tells them missing as if they were from the start', async () => {
    const { ctx, api, data } = makeCtx();
    const [checking, savings] = BANK_A.accounts;
    const bank = { ...BANK_A, accounts: [checking, { ...savings, accountId: 'wf-2' }] };
    data.set('eb-connections', JSON.stringify([bank]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));
    syncDeps = {
      ...heldSync().deps,
      getTransactions: async (uid: string) => {
        if (uid === 'a-2') throw new MissingCredentialsError();
        return [];
      },
    };

    await act(() => result.current.sync({}, 'manual'));

    expect(result.current.configured).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
    const [first, second] = stored(data)[0].accounts;
    expect(first.lastResult).toMatchObject({ imported: 0 });
    expect(second.lastResult).toBeUndefined();
    const log = JSON.parse(data.get('eb-sync-log')!) as Array<{ ok: boolean; title: string; detail: string }>;
    expect(log).toMatchObject([
      { ok: false, title: 'Manual sync failed', detail: 'Enable Banking credentials are not configured' },
      { ok: true, title: 'Manual sync' },
    ]);
  });

  it('tells and logs that nothing synced when Wealthfolio cannot give its accounts', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    syncDeps = new AccountsUnreadError();

    await act(() => result.current.sync({}, 'manual'));

    const sentence = 'Wealthfolio could not give the list of its accounts, so nothing was synced. Try again.';
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(sentence);
    expect(lastEntry(data)).toMatchObject({ ok: false, title: 'Manual sync failed', detail: sentence });
    expect(stored(data)).toEqual([BANK_A]);
  });

  it('syncs the accounts still there, without a word on the one archived in Wealthfolio', async () => {
    const { ctx, api, data } = makeCtx();
    const [checking, savings] = BANK_A.accounts;
    const list = [{ ...BANK_A, accounts: [checking, { ...savings, accountId: 'wf-2' }] }];
    data.set('eb-connections', JSON.stringify(list));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    const asked = vi.fn(async (_uid: string) => []);
    syncDeps = { ...heldSync().deps, getTransactions: asked, absent: new Map([['wf-1', 'archived']]) };

    await act(() => result.current.sync({}, 'manual'));

    expect(asked.mock.calls.map(([uid]) => uid)).toEqual(['a-2']);
    expect(stored(data)[0].accounts[0]).toEqual(checking);
    expect(lastEntry(data)).toMatchObject({ ok: true, title: 'Manual sync' });
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('logs and tells a sync Wealthfolio could not get ready', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    syncDeps = new Error('Unknown addon host API method');

    await act(() => result.current.sync({}, 'manual'));

    expect(api.toast.error).toHaveBeenCalledWith('Unknown addon host API method');
    expect(lastEntry(data)).toMatchObject({
      ok: false,
      title: 'Manual sync failed',
      detail: 'Unknown addon host API method',
    });
    expect(result.current.configured).toBe(true);
  });
});

describe('useBankSync: how each account goes during a sync', () => {
  const [CHECKING, SAVINGS] = BANK_A.accounts;
  const TWO_LINKED: Connection = { ...BANK_A, accounts: [CHECKING, { ...SAVINGS, accountId: 'wf-2' }] };
  const OTHER: Connection = {
    ...BANK_B,
    accounts: [{ uid: 'b-1', name: 'Card', currency: 'EUR', accountId: 'wf-3' }],
  };

  /** A bank whose answers wait, each for its account. */
  async function syncing(connections: Connection[]) {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify(connections));
    const answers = new Map<string, { resolve: () => void; reject: (e: unknown) => void }>();
    syncDeps = {
      ...heldSync().deps,
      getTransactions: vi.fn(
        (uid: string) =>
          new Promise<never[]>((resolve, reject) => answers.set(uid, { resolve: () => resolve([]), reject })),
      ),
      importActivities: vi.fn(async () => ({ summary: { imported: 2, duplicates: 0, skipped: 0 } })),
    };
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(connections.length));
    const asked = (uid: string) => waitFor(() => expect(answers.has(uid)).toBe(true));
    const answer = async (uid: string, error?: unknown) => {
      await asked(uid);
      const { resolve, reject } = answers.get(uid)!;
      answers.delete(uid);
      await act(async () => (error === undefined ? resolve() : reject(error)));
    };
    const start = (scope: Parameters<BankSync['sync']>[0] = {}) => {
      let done!: Promise<void>;
      act(() => {
        done = result.current.sync(scope, 'manual');
      });
      return done;
    };
    const states = () => result.current.progress.map((l) => [l.uid, l.progress.state]);
    return { ...made, result, asked, answer, start, states };
  }

  it('tells an account as soon as it is done, writes the list once every one is, then forgets it all', async () => {
    const { result, answer, asked, start, states, data } = await syncing([TWO_LINKED, OTHER]);

    const done = start();
    expect(states()).toEqual([
      ['a-1', 'waiting'],
      ['a-2', 'waiting'],
      ['b-1', 'waiting'],
    ]);
    await asked('a-1');
    expect(states()[0]).toEqual(['a-1', 'running']);

    await answer('a-1');
    await asked('a-2');
    expect(result.current.progress[0].progress).toEqual({ state: 'done', imported: 2 });
    expect(states().slice(1)).toEqual([
      ['a-2', 'running'],
      ['b-1', 'waiting'],
    ]);
    expect(stored(data)).toEqual([TWO_LINKED, OTHER]);

    await answer('a-2', new UnreachableError(msg('errors.unreachable')));
    await asked('b-1');
    expect(result.current.progress[1].progress).toEqual({ state: 'failed', failure: { cause: 'unreachable' } });

    await answer('b-1');
    await act(() => done);
    expect(result.current.progress).toEqual([]);
    expect(result.current.busy).toBeNull();
    expect(stored(data)[0].accounts[0].lastResult).toMatchObject({ imported: 2 });
  });

  it('holds only the account a sync is for', async () => {
    const { answer, start, states } = await syncing([TWO_LINKED]);
    const done = start({ sessionId: 'sess-a', uid: 'a-2' });
    expect(states()).toEqual([['a-2', 'waiting']]);
    await answer('a-2');
    await act(() => done);
  });

  it('drops an account Wealthfolio says is archived, as the sync starts or while its bank answers', async () => {
    const { answer, asked, start, states } = await syncing([TWO_LINKED, OTHER]);
    const absenceOf = vi.fn(async (id: string) => (id === 'wf-2' ? 'archived' : undefined));
    syncDeps = { ...syncDeps, absent: new Map([['wf-1', 'archived']]), absenceOf };
    const done = start();
    await asked('a-2');
    expect(states()).toEqual([
      ['a-2', 'running'],
      ['b-1', 'waiting'],
    ]);
    await answer('a-2');
    await asked('b-1');
    expect(states()).toEqual([['b-1', 'running']]);
    await answer('b-1');
    await act(() => done);
  });

  it('forgets it after a sync that could not get ready, and after a list that could not be written', async () => {
    const { result, answer, api, start } = await syncing([BANK_A]);
    const ready = syncDeps;
    syncDeps = new Error('Unknown addon host API method');
    await act(() => start());
    expect(result.current).toMatchObject({ progress: [], busy: null });

    syncDeps = ready;
    refuseWrites(api, 'eb-connections');
    const done = start();
    await answer('a-1');
    await act(() => done);
    expect(api.toast.error).toHaveBeenLastCalledWith('Storage unavailable');
    expect(result.current).toMatchObject({ progress: [], busy: null });
  });

  // The accounts of a bank just linked sync at once, whatever sync is under way.
  it('keeps a sync on screen while another one that started later ends', async () => {
    const { result, answer, asked, start, states } = await syncing([TWO_LINKED, OTHER]);
    const first = start({ sessionId: 'sess-a' });
    await asked('a-1');
    const second = start({ sessionId: 'sess-b' });
    await answer('b-1');
    await act(() => second);

    expect(states()).toEqual([
      ['a-1', 'running'],
      ['a-2', 'waiting'],
    ]);
    expect(result.current.busy).not.toBeNull();

    await answer('a-1');
    await answer('a-2');
    await act(() => first);
    expect(result.current).toMatchObject({ progress: [], busy: null });
  });
});

describe('useBankSync: another language of Wealthfolio', () => {
  it('reads nothing again, and words what comes next in that language', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result, rerender } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.savedUnread).toBe(false));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    const calls = () => [
      api.storage.get.mock.calls.length,
      api.accounts.getAll.mock.calls.length,
      api.activities.getAll.mock.calls.length,
      api.spending.getContext.mock.calls.length,
      getTransactions.mock.calls.length,
    ];
    const before = calls();

    language = 'fr';
    rerender();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(calls()).toEqual(before);
    api.storage.set.mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
    await act(() => result.current.updateSettings({ autoSync: true }));
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(translate(resources, 'fr', 'errors.unreachable'));
  });
});

describe('useBankSync: the transactions of every bank account', () => {
  pinClock();

  it('numbers the accounts a bank gives no name, as every screen does', async () => {
    const { ctx, data } = makeCtx();
    const unnamed: Connection = {
      ...BANK_A,
      accounts: [
        { uid: 'a-1', name: '', currency: 'EUR' },
        { uid: 'a-2', name: 'a-2', currency: 'EUR' },
      ],
    };
    data.set('eb-connections', JSON.stringify([unnamed]));
    getTransactions.mockImplementation(async (uid: string) => [
      {
        entry_reference: `ref-${uid}`,
        transaction_amount: { amount: '1.00', currency: 'EUR' },
        credit_debit_indicator: 'DBIT',
        // The newest first: one day for each, so the order of the list is known.
        booking_date: uid === 'a-1' ? '2026-12-02' : '2026-12-01',
      },
    ]);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    const items = await openEntries(result);
    const unnamedAccount = (number: number) =>
      msg('common.accountWithCurrency', {
        account: msg('common.unnamedAccountNumbered', { number }),
        currency: 'EUR',
      });

    expect(items.map((i) => [i.accountUid, i.bankAccount])).toEqual([
      ['a-1', unnamedAccount(1)],
      ['a-2', unnamedAccount(2)],
    ]);
  });
});

describe('useBankSync: a transaction imported alone', () => {
  pinClock();

  const RAW = {
    entry_reference: 'ref-1',
    transaction_amount: { amount: '1.00', currency: 'EUR' },
    credit_debit_indicator: 'DBIT' as const,
    booking_date: '2026-12-10',
  };
  const LINKED: Connection = {
    ...BANK_A,
    accounts: [{ uid: 'uid-a', name: 'A', currency: 'EUR', accountId: 'wf-1' }],
  };
  const SUMMARY = { imported: 1, duplicates: 0, skipped: 0, success: true };

  /** The page of Transactions of a bank whose one account feeds `wf-1`, in a Wealthfolio that keeps what it imports. */
  async function openPage(transactions: object[], { accountType }: { accountType?: string } = {}) {
    const { ctx, api, data } = makeCtx();
    const wf = wealthfolio();
    data.set('eb-connections', JSON.stringify([LINKED]));
    if (accountType) api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: 'Main', accountType }]);
    api.activities.getAll.mockImplementation((async (id: string) => wf.getActivities(id)) as never);
    const importActivities = vi.fn(wf.importActivities);
    const checkImport = vi.fn(async (rows: object[]) => rows);
    Object.assign(api.activities, { checkImport, import: importActivities });
    getTransactions.mockResolvedValue(transactions);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    const items = await openEntries(result);
    const importEntry = async (item: EntryItem) => {
      let outcome!: AloneOutcome;
      await act(async () => void (outcome = await result.current.importEntry(item)));
      return outcome;
    };
    return { api, data, wf, importActivities, checkImport, result, items, importEntry };
  }
  const noToast = (api: ReturnType<typeof makeCtx>['api']) => {
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
  };

  it('shows it imported at once, from Wealthfolio alone: the banks are not asked again', async () => {
    const { api, result, items, importEntry } = await openPage([RAW]);
    expect(items[0].status).toBe('not-imported');

    expect(await importEntry(items[0])).toEqual({ state: 'imported', id: 'ref-1' });

    expect(result.current.entries.items[0].status).toBe('imported');
    expect(getTransactions).toHaveBeenCalledTimes(1);
    noToast(api);
  });

  it.each([
    [{ ...SUMMARY, imported: 0, duplicates: 1, skipped: 1 }, { state: 'held' }],
    [
      { ...SUMMARY, imported: 0, skipped: 1, success: false },
      { state: 'refused', errors: [] },
    ],
    [
      { ...SUMMARY, imported: 0, skipped: 1 },
      { state: 'refused', errors: [] },
    ],
  ] as const)('gives what Wealthfolio did of it to its detail, without a toast: %o', async (summary, expected) => {
    const { api, importActivities, items, importEntry } = await openPage([RAW]);
    importActivities.mockResolvedValue({ summary });
    expect(await importEntry(items[0])).toEqual(expected);
    noToast(api);
  });

  it.each([
    ['CREDIT_CARD', 'TRANSFER_IN'],
    ['CASH', 'DEPOSIT'],
  ])('gives a credit the type an account of type %s accepts, read at the import', async (accountType, expected) => {
    const { api, importActivities, items, importEntry } = await openPage([{ ...RAW, credit_debit_indicator: 'CRDT' }]);
    // Changed in Wealthfolio since the addon read its accounts.
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: 'Main', accountType }]);

    await importEntry(items[0]);

    expect(importActivities.mock.calls[0][0]).toMatchObject([{ activityType: expected, sourceRecordId: 'ref-1' }]);
  });

  it('imports a credit of a card whose type is unknown as a payment once Wealthfolio refused its type at the check', async () => {
    const { checkImport, importActivities, items, importEntry } = await openPage([
      { ...RAW, credit_debit_indicator: 'CRDT' },
    ]);
    checkImport.mockImplementation((async (rows: Array<{ activityType: string }>) =>
      rows.map((r) => (r.activityType === 'DEPOSIT' ? { ...r, errors: { activityType: ['No'] } } : r))) as never);

    expect(await importEntry(items[0])).toEqual({ state: 'imported', id: 'ref-1' });
    expect(importActivities.mock.calls[0][0]).toMatchObject([{ activityType: 'TRANSFER_IN' }]);
  });

  it('imports nothing into an account archived since the page read it, which leaves the list, named', async () => {
    const { api, result, importActivities, items, importEntry } = await openPage([RAW], { accountType: 'CASH' });
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: 'Main', accountType: 'CASH', isArchived: true }]);

    expect(await importEntry(items[0])).toEqual({ state: 'absent', absent: 'archived' });

    expect(importActivities).not.toHaveBeenCalled();
    expect(api.accounts.getAll.mock.lastCall).toEqual([true]);
    expect(result.current.entries.items).toEqual([]);
    expect(formatEnglish(result.current.entries.absent!)).toBe(
      'Transactions not shown, account archived in Wealthfolio: Bank A (Main).',
    );
  });

  it('offers to link the account again once the one it fed was deleted', async () => {
    const { api, result, importActivities, checkImport, items, importEntry } = await openPage([RAW]);
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-9', name: 'Other', accountType: 'CASH' }]);
    checkImport.mockImplementation((async (rows: Array<{ accountId: string }>) =>
      rows.map((r) =>
        r.accountId === 'wf-9' ? r : { ...r, isValid: false, errors: { general: ['Validation failed: Not found'] } },
      )) as never);

    expect(await importEntry(items[0])).toEqual({ state: 'changed' });

    expect(importActivities).not.toHaveBeenCalled();
    expect(result.current.entries.items.map((i) => i.reason)).toEqual(['notLinked']);
    expect(result.current.entries.absent).toBeUndefined();
  });

  it('imports nothing while Wealthfolio cannot give its accounts', async () => {
    const { api, importActivities, items, importEntry } = await openPage([RAW]);
    api.accounts.getAll.mockRejectedValue(new Error('Database is locked'));
    expect(await importEntry(items[0])).toMatchObject({ state: 'failed' });
    expect(importActivities).not.toHaveBeenCalled();
  });

  it('imports one whose reference the bank gives to another, under the id a sync would give it', async () => {
    const { wf, items, importEntry, result } = await openPage([RAW, { ...RAW, booking_date: '2026-12-09' }]);

    expect(await importEntry(items[1])).toEqual({ state: 'imported', id: 'ref-1#1' });
    expect(await importEntry(result.current.entries.items[0])).toEqual({ state: 'imported', id: 'ref-1' });

    expect(wf.held).toHaveLength(2);
    expect(result.current.entries.items.map((i) => i.status)).toEqual(['imported', 'imported']);
  });

  it('imports the second of two alike under its own id, not under the id of the first', async () => {
    const twin = { ...RAW, entry_reference: undefined, remittance_information: ['CITY TRANSIT'] };
    const { importActivities, items, importEntry } = await openPage([twin, { ...twin }]);
    const id = 'h:2026-12-10|DBIT|1.00|EUR||CITY TRANSIT#1';

    await importEntry(items.find((i) => i.ref === id)!);

    expect(importActivities.mock.calls[0][0]).toMatchObject([{ sourceRecordId: id }]);
  });

  it('uses the rules saved, even in another tab since', async () => {
    const { data, importActivities, items, importEntry } = await openPage([
      { ...RAW, remittance_information: ['CARD PAYMENT BOOKSHOP'] },
    ]);
    data.set('eb-settings', JSON.stringify({ rewrites: [{ pattern: '^CARD PAYMENT ', replacement: '' }] }));

    await importEntry(items[0]);

    expect(importActivities.mock.calls[0][0]).toMatchObject([{ description: 'BOOKSHOP' }]);
  });

  it('imports nothing once another tab linked its account elsewhere', async () => {
    const { data, importActivities, items, importEntry, result } = await openPage([RAW]);
    data.set(
      'eb-connections',
      JSON.stringify([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined, ignored: true }] }]),
    );

    expect(await importEntry(items[0])).toEqual({ state: 'changed' });

    expect(importActivities).not.toHaveBeenCalled();
    expect(result.current.connections[0].accounts[0].ignored).toBe(true);
  });

  it('imports nothing into another Wealthfolio account than the one shown, linked in another tab since', async () => {
    const { data, importActivities, items, importEntry } = await openPage([RAW]);
    const moved = { ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: 'wf-2' }] };
    data.set('eb-connections', JSON.stringify([moved]));
    expect(await importEntry(items[0])).toEqual({ state: 'changed' });
    expect(importActivities).not.toHaveBeenCalled();
  });

  it('gives the error of an import that failed, unless Wealthfolio had written it', async () => {
    const { api, wf, importActivities, items, importEntry, result } = await openPage([RAW]);
    importActivities.mockRejectedValueOnce(new Error('Timed out'));
    expect(await importEntry(items[0])).toEqual({ state: 'failed', problem: 'Timed out' });

    importActivities.mockImplementation(async (rows) => {
      await wf.importActivities(rows);
      throw new Error('Timed out');
    });
    expect(await importEntry(items[0])).toEqual({ state: 'imported', id: 'ref-1' });
    expect(result.current.entries.items[0].status).toBe('imported');
    noToast(api);
  });

  it('gives the error of a bank list that could not be read', async () => {
    const { api, importActivities, items, importEntry } = await openPage([RAW]);
    api.storage.get.mockRejectedValueOnce(new Error('Storage unavailable'));

    expect(await importEntry(items[0])).toEqual({ state: 'failed', problem: 'Storage unavailable' });
    expect(importActivities).not.toHaveBeenCalled();
  });

  describe('whose amount is restored', () => {
    /** The page with `RAW` imported, then its amount changed in Wealthfolio. */
    async function openChanged() {
      const page = await openPage([RAW]);
      await page.importEntry(page.items[0]);
      page.wf.held[0].amount = '3';
      Object.assign(page.wf.held[0], { currency: 'EUR' });
      const update = vi.fn(page.wf.update);
      Object.assign(page.api.activities, { update });
      await act(async () => page.result.current.entries.readActivities(['wf-1']));
      page.api.logger.warn.mockClear();
      const restore = async (item = page.result.current.entries.items[0]) => {
        let outcome!: RestoreOutcome;
        await act(async () => void (outcome = await page.result.current.restoreAmount(item)));
        return outcome;
      };
      const amount = () => page.result.current.entries.items[0].activity?.amount;
      return { ...page, update, restore, amount };
    }

    it('shows it at once, from Wealthfolio alone, and a sync brings nothing after it', async () => {
      const { api, wf, update, restore, amount, result } = await openChanged();
      expect(amount()).toBe('3');
      expect(await restore()).toEqual({ state: 'corrected' });
      expect(amount()).toBe('1');
      expect(update).toHaveBeenCalledTimes(1);
      expect(getTransactions).toHaveBeenCalledTimes(1);
      noToast(api);
      await act(() => result.current.sync({}, 'manual'));
      expect(wf.held).toHaveLength(1);
    });

    it('logs a refusal without the words of Wealthfolio, which it gives to the detail', async () => {
      const { api, update, restore, amount } = await openChanged();
      update.mockRejectedValue(new Error('Activity act-0 of 1.00 is locked'));
      expect(await restore()).toEqual({ state: 'failed', problem: 'Activity act-0 of 1.00 is locked' });
      expect(amount()).toBe('3');
      expect(api.logger.warn.mock.calls).toEqual([['The amount of an activity could not be restored']]);
      noToast(api);
    });

    it('writes nothing over a change made in Wealthfolio since, and shows it', async () => {
      const { wf, update, restore, amount } = await openChanged();
      wf.held[0].amount = '4';
      expect(await restore()).toEqual({ state: 'moved' });
      expect(update).not.toHaveBeenCalled();
      expect(amount()).toBe('4');
    });

    it('writes nothing into an account archived since, which leaves the list', async () => {
      const { api, update, restore, result } = await openChanged();
      api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: 'Main', accountType: 'CASH', isArchived: true }]);
      expect(await restore()).toEqual({ state: 'absent', absent: 'archived' });
      expect(update).not.toHaveBeenCalled();
      expect(result.current.entries.items).toEqual([]);
    });

    it('writes nothing once another tab linked its account elsewhere', async () => {
      const { data, update, restore } = await openChanged();
      const moved = { ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: 'wf-2' }] };
      data.set('eb-connections', JSON.stringify([moved]));
      expect(await restore()).toEqual({ state: 'changed' });
      expect(update).not.toHaveBeenCalled();
    });

    it('counts as done when only the read after it fails, and keeps the line', async () => {
      const { api, wf, update, restore, result } = await openChanged();
      update.mockImplementation(async (patch) => {
        const made = await wf.update(patch);
        api.activities.getAll.mockRejectedValue(new Error('Locked'));
        return made;
      });
      expect(await restore()).toEqual({ state: 'corrected' });
      expect(result.current.entries.items[0]).toMatchObject({ outdated: true, activity: { amount: '3' } });
    });

    it('reads again the other account of a transfer, only when a bank account feeds it', async () => {
      for (const feeds of [true, false]) {
        const { api, data, result } = await openChanged();
        const other = { id: 'act-9', accountId: 'wf-2', accountName: 'Two', currency: 'EUR', amount: '3', after: 1 };
        const second = { uid: 'uid-b', name: 'B', currency: 'EUR', ...(feeds && { accountId: 'wf-2' }) };
        data.set('eb-connections', JSON.stringify([{ ...LINKED, accounts: [...LINKED.accounts, second] }]));
        const item = result.current.entries.items[0];
        await act(async () => void (await result.current.restoreAmount(item, other)));
        const asked = (api.activities.getAll.mock.calls as unknown as Array<[string?]>).map(([id]) => id);
        expect(asked.includes('wf-2')).toBe(feeds);
        cleanup();
      }
    });

    it('looks for the other side of a transfer among all the activities, or says they could not be read', async () => {
      const { api, result, wf } = await openChanged();
      const metadata = { flow: { is_external: false } };
      const mine = { ...wf.held[0], activityType: 'TRANSFER_OUT', sourceGroupId: 'g', metadata };
      const other = { ...mine, id: 'act-9', accountId: 'wf-2', accountName: 'Two', activityType: 'TRANSFER_IN' };
      const line = { ...result.current.entries.items[0], activity: mine } as unknown as EntryItem;
      api.activities.getAll.mockResolvedValue([mine, other] as never);
      expect(await result.current.readLink(line)).toMatchObject({ state: 'linked', other: { id: 'act-9', after: 1 } });
      expect(api.activities.getAll.mock.lastCall).toEqual([]);
      api.activities.getAll.mockRejectedValue(new Error('act-9 is locked'));
      expect(await result.current.readLink(line)).toEqual({ state: 'unread' });
      expect(api.logger.warn.mock.lastCall).toEqual(['The other side of a transfer could not be read']);
    });
  });

  describe('checked before', () => {
    it('writes nothing and asks no bank', async () => {
      const { importActivities, items, result } = await openPage([RAW], { accountType: 'CASH' });
      const check = await act(() => result.current.checkEntry(items[0]));
      expect(check).toEqual({ state: 'ready', activityType: 'WITHDRAWAL' });
      expect(importActivities).not.toHaveBeenCalled();
      expect(getTransactions).toHaveBeenCalledTimes(1);
    });

    it('reads Wealthfolio again when it holds it: a sync may have brought it since', async () => {
      const { checkImport, wf, items, result } = await openPage([RAW]);
      checkImport.mockImplementation(async (rows) => {
        await wf.importActivities(rows as never);
        return rows.map((r) => ({ ...r, duplicateOfId: 'act-0' }));
      });
      expect(await act(() => result.current.checkEntry(items[0]))).toEqual({ state: 'held' });
      expect(result.current.entries.items[0].status).toBe('imported');
    });

    it('knows nothing when Wealthfolio cannot say, and logs nothing of the transaction', async () => {
      const { api, checkImport, items, result } = await openPage([RAW]);
      checkImport.mockRejectedValue(new Error('Row ref-1 of wf-1'));
      expect(await act(() => result.current.checkEntry(items[0]))).toBeUndefined();
      expect(api.logger.warn).toHaveBeenLastCalledWith('Wealthfolio could not check a transaction');
    });
  });
});

describe('useBankSync: the import start proposed for a Wealthfolio account', () => {
  it('reads the activities of the chosen account and proposes the day after the last one from elsewhere', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    api.activities.getAll.mockResolvedValue([
      { date: '2026-11-30T00:00:00+00:00', sourceRecordId: undefined },
      { date: '2026-11-12T00:00:00+00:00', sourceRecordId: 'csv-1' },
      { date: '2026-12-08T00:00:00+00:00', sourceRecordId: 'addon:enable-banking-connect:ref-1' },
    ]);

    const proposal = await act(() => result.current.suggestImportStart('wf-2'));

    expect(api.activities.getAll).toHaveBeenCalledWith('wf-2');
    expect(proposal).toEqual({ count: 2, last: '2026-11-30', suggested: '2026-12-01' });
  });

  it('reads their day in the time zone of Wealthfolio, even one changed since, without reading anything again', async () => {
    const { ctx, api } = makeCtx();
    let timezone = 'Europe/Paris';
    const wrapper = ({ children }: { children: ReactNode }) => (
      <FormattingProvider locale="en-US" timezone={timezone}>
        {children}
      </FormattingProvider>
    );
    const { result, rerender } = renderHook(() => useBankSync(ctx, ''), { wrapper });
    await waitFor(() => expect(result.current.savedUnread).toBe(false));
    const before = api.accounts.getAll.mock.calls.length;
    const { suggestImportStart } = result.current;

    timezone = 'America/New_York';
    rerender();

    expect(result.current.suggestImportStart).toBe(suggestImportStart);
    expect(api.accounts.getAll.mock.calls.length).toBe(before);
    // An evening in New York, already the day after in UTC.
    api.activities.getAll.mockResolvedValue([{ date: '2026-12-01T01:30:00+00:00' }]);
    expect(await act(() => suggestImportStart('wf-2'))).toEqual({
      count: 1,
      last: '2026-11-30',
      suggested: '2026-12-01',
    });
  });

  it('proposes nothing, and only warns without details, when the activities cannot be read', async () => {
    const { ctx, api } = makeCtx();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    api.activities.getAll.mockRejectedValue(new Error('Database locked for wf-2'));

    const proposal = await act(() => result.current.suggestImportStart('wf-2'));

    // Not the same as nothing to propose: a date saved before is then kept.
    expect(proposal).toBe('unread');
    expect(api.logger.warn).toHaveBeenCalledWith('The activities of the chosen account could not be read');
    expect(api.logger.warn).not.toHaveBeenCalledWith(expect.stringContaining('wf-2'));
    expect(api.toast.error).not.toHaveBeenCalled();
  });
});

describe('useBankSync: the result a manual sync keeps for each account', () => {
  const EARLIER = { at: 1, accountId: 'wf-2', imported: 7 };
  const BOTH: Connection = {
    ...BANK_A,
    accounts: [BANK_A.accounts[0], { ...BANK_A.accounts[1], accountId: 'wf-2', lastResult: EARLIER }],
  };
  const savingsDown = () => ({
    ...heldSync().deps,
    getTransactions: vi.fn(async (uid: string) => {
      if (uid === 'a-2') {
        throw new ApiError({
          status: 429,
          method: 'GET',
          path: `/accounts/${uid}/transactions`,
          apiMessage: 'Too Many Requests',
        });
      }
      return [];
    }),
  });

  async function syncing(connections: Connection[], scope: { sessionId?: string; uid?: string }) {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify(connections));
    syncDeps = savingsDown();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(connections.length));
    await act(() => result.current.sync(scope, 'manual'));
    return { api, data, result };
  }

  it('records a success and a failure, and leaves the failure to the overview and the log', async () => {
    const { api, data, result } = await syncing([BOTH], {});

    const [checking, savings] = stored(data)[0].accounts;
    expect(checking).toMatchObject({
      lastSyncedOn: '2026-12-13',
      lastSyncedAt: SYNCED_AT,
      lastResult: { at: SYNCED_AT, accountId: 'wf-1', imported: 0 },
    });
    expect(savings).toEqual({
      ...BOTH.accounts[1],
      lastResult: {
        at: SYNCED_AT,
        accountId: 'wf-2',
        failure: { cause: 'rateLimit', status: 429, apiMessage: 'Too Many Requests' },
      },
    });
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(result.current.connections).toEqual(stored(data));
  });

  it('records only the account it synced alone', async () => {
    const { data } = await syncing([BOTH], { sessionId: 'sess-a', uid: 'a-1' });

    const [checking, savings] = stored(data)[0].accounts;
    expect(checking.lastResult).toEqual({ at: SYNCED_AT, accountId: 'wf-1', imported: 0 });
    expect(savings).toEqual(BOTH.accounts[1]);
  });

  it('records a failure on each account of a bank refused before its accounts, in the scope only', async () => {
    const expired = { ...BOTH, validUntil: '2026-01-01T00:00:00Z' };
    const { data } = await syncing([expired], { sessionId: 'sess-a', uid: 'a-1' });

    const [checking, savings] = stored(data)[0].accounts;
    expect({ ...checking.lastResult, sentAt: undefined }).toEqual({
      at: expect.any(Number),
      accountId: 'wf-1',
      failure: { cause: 'consent' },
    });
    expect(checking.lastResult!.sentAt ?? checking.lastResult!.at).toBeLessThanOrEqual(checking.lastResult!.at);
    expect(checking).not.toHaveProperty('lastSyncedOn');
    expect(savings).toEqual(BOTH.accounts[1]);
  });
});

describe('useBankSync: when each consent started', () => {
  // The hook asks once per session while the module is loaded: every test has its own session ids. Each consent
  // ends far from now, so the hook asks for its start whatever the day the tests run.
  const unstarted = (sessionId: string, more: Partial<Connection> = {}): Connection => ({
    ...BANK_A,
    sessionId,
    validUntil: '2099-01-01T00:00:00Z',
    ...more,
  });
  const ANSWER = { created: '2026-12-01T10:00:00.000000+00:00', authorized: '2026-12-01T10:02:00.000000+00:00' };
  const comeBack = () =>
    act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  const connectionWrites = (api: ReturnType<typeof makeCtx>['api']) =>
    api.storage.set.mock.calls.filter(([key]) => key === 'eb-connections').length;

  it('records the moment the session opens when a bank is connected, without asking for it', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({
      session_id: 'start-connect',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', identification_hash: 'h1' }],
    });
    const before = new Date().toISOString();

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    const { consentStart } = stored(data)[0];
    expect(consentStart).toBeDefined();
    expect(consentStart! >= before && consentStart! <= new Date().toISOString()).toBe(true);
    expect(getSession).not.toHaveBeenCalled();
  });

  it('keeps the start of the new consent after a renewal, not the old one', async () => {
    const { ctx, api, data } = makeCtx();
    data.set(
      'eb-connections',
      JSON.stringify([unstarted('start-renew-old', { aspsp: DEMO, consentStart: '2026-09-01T00:00:00.000Z' })]),
    );
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({
      session_id: 'start-renew-new',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
    });
    const before = new Date().toISOString();

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(stored(data).map((c) => c.sessionId)).toEqual(['start-renew-new']);
    expect(stored(data)[0].consentStart! >= before).toBe(true);
  });

  // The screen's clock ticks every 30 seconds, and not at all while the computer sleeps: only `Date` is faked, and
  // moved without a tick.
  it.each([
    ['a bank is connected', []],
    ['a consent is renewed', [unstarted('start-stale-old', { aspsp: DEMO, validUntil: '2026-12-22T10:00:00Z' })]],
  ])('shows the bar and the whole days as soon as %s, between two ticks of the clock', async (_, before) => {
    const DAY = 86_400_000;
    const HOUR = 3_600_000;
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-17T10:00:00Z') });
    try {
      const { ctx, api, data } = makeCtx();
      data.set('eb-connections', JSON.stringify(before));
      const { result } = renderHook(() => useBankSync(ctx, ''));
      await waitFor(() => expect(result.current.configured).toBe(true));
      await waitFor(() => expect(result.current.connections).toHaveLength(before.length));

      const back = Date.now() + 2 * HOUR;
      vi.setSystemTime(back);
      createSession.mockResolvedValue({
        session_id: 'start-stale-new',
        access: { valid_until: new Date(back + 90 * DAY - HOUR).toISOString() },
        accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
      });
      await savePending(api.storage, 's', DEMO);
      await act(() => result.current.submitReturnUrl('?code=c&state=s'));

      await waitFor(() => expect(result.current.connections.map((c) => c.sessionId)).toEqual(['start-stale-new']));
      expect(consentGauge(result.current.connections[0], result.current.now)).toMatchObject({
        days: 90,
        bar: { fraction: 1, total: 90 },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks Enable Banking once for a bank connected before, and keeps the date it gives', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([unstarted('start-once')]));
    getSession.mockResolvedValue(ANSWER);

    const first = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(stored(data)[0].consentStart).toBe('2026-12-01T10:02:00.000Z'));
    expect(getSession).toHaveBeenCalledWith('start-once');
    await waitFor(() => expect(first.result.current.connections[0].consentStart).toBe('2026-12-01T10:02:00.000Z'));
    // Each read of the list, a return to the tab or a new mount, finds it known or already asked for.
    data.set('eb-connections', JSON.stringify([unstarted('start-once')]));
    await comeBack();
    first.unmount();
    const second = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(second.result.current.configured).toBe(true));
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it('asks nothing for a consent that ended, or whose start is known, once the hashes are', async () => {
    const { ctx, data } = makeCtx();
    const accounts = BANK_A.accounts.map((a) => ({ ...a, identificationHash: `h-${a.uid}` }));
    data.set(
      'eb-connections',
      JSON.stringify([
        unstarted('start-ended', { accounts, validUntil: '2026-01-01T00:00:00Z' }),
        unstarted('start-known', { accounts, aspsp: DEMO, consentStart: '2026-12-01T10:00:00.000Z' }),
      ]),
    );

    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.connections).toHaveLength(2));
    await waitFor(() => expect(result.current.configured).toBe(true));
    expect(getSession).not.toHaveBeenCalled();
  });

  it('writes no start once the session left the list while Enable Banking answered', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([unstarted('start-left')]));
    let answer = (_: unknown) => {};
    getSession.mockImplementation(() => new Promise((resolve) => (answer = resolve)));

    renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledWith('start-left'));
    const writes = connectionWrites(api);
    // Another tab removes the bank meanwhile.
    data.set('eb-connections', JSON.stringify([unstarted('start-left-other', { aspsp: DEMO })]));
    await listReadAfter(api, () => answer(ANSWER));

    expect(connectionWrites(api)).toBe(writes);
    expect(stored(data)).toEqual([unstarted('start-left-other', { aspsp: DEMO })]);
  });

  it('keeps a start another tab wrote while Enable Banking answered', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([unstarted('start-filled')]));
    let answer = (_: unknown) => {};
    getSession.mockImplementation(() => new Promise((resolve) => (answer = resolve)));

    renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledWith('start-filled'));
    const writes = connectionWrites(api);
    data.set(
      'eb-connections',
      JSON.stringify([unstarted('start-filled', { consentStart: '2026-11-30T08:00:00.000Z' })]),
    );
    await listReadAfter(api, () => answer(ANSWER));

    expect(connectionWrites(api)).toBe(writes);
    expect(stored(data)[0].consentStart).toBe('2026-11-30T08:00:00.000Z');
  });

  it.each([
    [
      'Enable Banking refuses',
      () =>
        new ApiError({
          status: 401,
          method: 'GET',
          path: '/sessions/start-secret-refused',
          apiMessage: 'Session start-secret-refused is expired',
        }),
      'start-secret-refused',
      /GET \/sessions\/\{id\}.*401/,
    ],
    [
      'Enable Banking cannot be reached',
      () => new UnreachableError(msg('errors.unreachable')),
      'start-secret-unreachable',
      /consent/,
    ],
  ])('shows and logs nothing when %s, and warns without the session id', async (_label, error, sessionId, warned) => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([unstarted(sessionId)]));
    getSession.mockRejectedValue(error());

    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(api.logger.warn).toHaveBeenCalledWith(expect.stringMatching(warned)));
    const warnings = api.logger.warn.mock.calls.flat().join('\n');
    expect(warnings).not.toContain(sessionId);
    expect(warnings).not.toContain('expired');
    await comeBack();
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(result.current.log).toEqual([]);
    expect(data.has('eb-sync-log')).toBe(false);
    for (const toast of Object.values(api.toast)) expect(toast).not.toHaveBeenCalled();
    expect(stored(data)[0]).not.toHaveProperty('consentStart');
  });

  it('writes nothing, and warns, when the answer has no valid date', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([unstarted('start-no-date')]));
    getSession.mockResolvedValue({ created: 'not a date' });

    renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(api.logger.warn).toHaveBeenCalledTimes(1));
    expect(api.logger.warn.mock.calls[0][0]).not.toContain('start-no-date');
    expect(connectionWrites(api)).toBe(0);
    expect(stored(data)[0]).not.toHaveProperty('consentStart');
  });
});

describe('useBankSync: the hash Enable Banking gives each account', () => {
  // Each session is asked once while the module is loaded, but for a renewal: every test has its own session ids.
  beforeEach(() => {
    hashesWait = undefined;
  });
  afterEach(() => {
    hashesWait = 0;
  });
  const START = '2026-12-01T10:02:00.000Z';
  /** Two accounts without a name or an IBAN, connected before the hashes were kept: nothing else tells them apart. */
  const old = (sessionId: string, more: Partial<Connection> = {}): Connection => ({
    sessionId,
    aspsp: DEMO,
    validUntil: '2099-01-01T00:00:00Z',
    consentStart: START,
    accounts: [
      { uid: 'o-1', name: '', currency: 'EUR', accountId: 'wf-1' },
      { uid: 'o-2', name: '', currency: 'EUR', accountId: 'wf-2' },
    ],
    ...more,
  });
  const ANSWER = {
    created: START,
    authorized: START,
    accounts_data: [
      { uid: 'o-1', identification_hash: 'secret-hash-1' },
      { uid: 'o-2', identification_hash: 'secret-hash-2' },
    ],
  };
  const RENEWED = {
    session_id: 'hash-new',
    access: { valid_until: '2099-03-01T00:00:00Z' },
    accounts: [
      { uid: 'n-2', currency: 'EUR', identification_hash: 'secret-hash-2' },
      { uid: 'n-1', currency: 'EUR', identification_hash: 'secret-hash-1' },
    ],
  };
  const refused = () => new ApiError({ status: 404, method: 'GET', path: '/sessions/x', apiMessage: 'secret text' });
  const hashes = (data: Map<string, string>) => stored(data)[0].accounts.map((a) => a.identificationHash);
  const links = (data: Map<string, string>) => stored(data)[0].accounts.map((a) => [a.uid, a.accountId]);
  const setup = async (connection: Connection) => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([connection]));
    await savePending(made.api.storage, 's', DEMO);
    createSession.mockResolvedValue(RENEWED);
    deleteSession.mockResolvedValue(undefined);
    return made;
  };
  /** Holds what Enable Banking answers about a session until `answer` is called. */
  const holdSession = () => {
    let answer = (_: unknown) => {};
    getSession.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    return (value: unknown) => act(async () => answer(value));
  };

  it('is kept when a bank is connected, and carries the links of its renewal', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({ ...RENEWED, session_id: 'hash-first' });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(hashes(data)).toEqual(['secret-hash-2', 'secret-hash-1']);
    await updateConnections(api.storage, (list) => updateAccount(list, 'hash-first', 'n-1', { accountId: 'wf-1' }));

    await savePending(api.storage, 't', DEMO);
    const [two, one] = RENEWED.accounts;
    createSession.mockResolvedValue({
      ...RENEWED,
      session_id: 'hash-second',
      accounts: [
        { ...one, uid: 'm-1' },
        { ...two, uid: 'm-2' },
      ],
    });
    await act(() => result.current.submitReturnUrl('?code=d&state=t'));
    expect(links(data)).toEqual([
      ['m-1', 'wf-1'],
      ['m-2', undefined],
    ]);
    expect(getSession).not.toHaveBeenCalled();
  });

  it('is asked for together with the start of the consent, in one request and one write', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([old('hash-both', { consentStart: undefined })]));
    getSession.mockResolvedValue(ANSWER);

    renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    expect(stored(data)[0].consentStart).toBe(START);
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(api.storage.set.mock.calls.filter(([key]) => key === 'eb-connections')).toHaveLength(1);
    expect(api.logger.warn).not.toHaveBeenCalled();
  });

  it('is asked for once a consent ended too, as it is the one to renew, without its start', async () => {
    const { ctx, data } = makeCtx();
    data.set(
      'eb-connections',
      JSON.stringify([old('hash-ended', { validUntil: '2026-01-01T00:00:00Z', consentStart: undefined })]),
    );
    getSession.mockResolvedValue(ANSWER);

    renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    expect(stored(data)[0]).not.toHaveProperty('consentStart');
  });

  it('is written on the list as it is once it arrives: a link another tab changed stays', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([old('hash-relinked')]));
    const answer = holdSession();
    renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));

    const [first, second] = old('').accounts;
    data.set(
      'eb-connections',
      JSON.stringify([old('hash-relinked', { accounts: [{ ...first, accountId: 'wf-9' }, second] })]),
    );
    await answer(ANSWER);

    await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    expect(links(data)).toEqual([
      ['o-1', 'wf-9'],
      ['o-2', 'wf-2'],
    ]);
  });

  it.each([
    ['renewed', [old('hash-elsewhere', { accounts: [{ uid: 'o-1', name: '', currency: 'EUR' }] })]],
    ['removed', []],
  ])('is written nowhere once another tab %s the bank meanwhile', async (_, now) => {
    const sessionId = `hash-lost-${now.length}`;
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([old(sessionId)]));
    const answer = holdSession();
    renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));

    data.set('eb-connections', JSON.stringify(now));
    await listReadAfter(api, () => answer(ANSWER));

    expect(api.storage.set).not.toHaveBeenCalledWith('eb-connections', expect.anything());
    expect(stored(data)).toEqual(now);
  });

  it('stays when a sync under way as it arrived ends', async () => {
    const { ctx, data } = makeCtx();
    const sync = heldSync();
    syncDeps = sync.deps;
    data.set('eb-connections', JSON.stringify([old('hash-syncing')]));
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    let running = Promise.resolve() as Promise<unknown>;
    try {
      act(
        () =>
          void (running = Promise.resolve(result.current.sync({ sessionId: 'hash-syncing', uid: 'o-1' }, 'manual'))),
      );
      await waitFor(() => expect(sync.deps.getTransactions).toHaveBeenCalledTimes(1));
      await answer(ANSWER);
      await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    } finally {
      await act(async () => {
        sync.release();
        await running;
      });
    }
    expect(stored(data)[0].accounts[0]).toMatchObject({ identificationHash: 'secret-hash-1', lastSyncedAt: SYNCED_AT });
  });

  it('is waited for by a renewal that finds it asked for, and links each account back', async () => {
    const { ctx, data } = await setup(old('hash-waited'));
    const answer = holdSession();

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    // Nothing is spent yet: closed now, the page finds the same answer again.
    expect(createSession).not.toHaveBeenCalled();
    expect(data.has('eb-pending:s')).toBe(true);
    await answer(ANSWER);
    await landed(result);
    expect(links(data)).toEqual([
      ['n-2', 'wf-2'],
      ['n-1', 'wf-1'],
    ]);
    expect(getSession).toHaveBeenCalledTimes(1);
    expect(result.current.arrival).toMatchObject({ kind: 'renewed', linked: 2, toLink: 0, lost: [] });
  });

  it('lets the same answer renew the bank once the page was closed during the wait', async () => {
    const { ctx, data } = await setup(old('hash-closed'));
    holdSession();
    const first = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    first.unmount();

    // The addon loaded again asks again: the module of this test is the same, so the second request stands for it.
    getSession.mockResolvedValue(ANSWER);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      data.set('eb-connections', JSON.stringify([old('hash-closed-again')]));
      const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
      await landed(result);
    } finally {
      vi.useRealTimers();
    }
    expect(links(data)).toEqual([
      ['n-2', 'wf-2'],
      ['n-1', 'wf-1'],
    ]);
  });

  it('leaves the user on the overview they went to while a renewal read on load waited for it', async () => {
    const { ctx } = await setup(old('hash-left'));
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    // Named after its bank as soon as its sign-in is read, not once the wait is over.
    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'connecting', bank: DEMO }));
    expect(result.current.view).toBe('renew');
    expect(createSession).not.toHaveBeenCalled();
    act(() => leaveSteps(result.current));
    expect(result.current.view).toBe('overview');
    let open = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));

    await answer(ANSWER);

    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    expect(result.current.view).toBe('overview');
    await act(async () => open(RENEWED));
    await landed(result);
  });

  it('never tells a sign-in as waiting for its bank while its answer waits for it', async () => {
    const { ctx, api } = await setup(old('hash-told'));
    await savePending(api.storage, 'other', { name: 'Other Bank', country: 'FR' });
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    act(() => void window.dispatchEvent(new Event('focus')));

    await waitFor(() => expect(result.current.waiting.map((w) => w.state)).toEqual(['other']));
    await answer(ANSWER);
    await landed(result);
    expect(result.current.waiting.map((w) => w.state)).toEqual(['other']);
  });

  it('is asked for again by each try of a renewal, one after an outage included', async () => {
    const { ctx, api, data } = await setup(old('hash-outage'));
    const offline = () => new UnreachableError(msg('errors.unreachable'));
    getSession.mockRejectedValue(offline());
    createSession.mockRejectedValueOnce(offline());
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    await act(() => result.current.submitReturnUrl('?code=c&state=s'));
    expect(api.toast.error).toHaveBeenCalledTimes(1);
    expect(getSession).toHaveBeenCalledTimes(2);

    getSession.mockResolvedValue(ANSWER);
    await act(() => result.current.submitReturnUrl('?code=c&state=s'));

    expect(getSession).toHaveBeenCalledTimes(3);
    expect(links(data)).toEqual([
      ['n-2', 'wf-2'],
      ['n-1', 'wf-1'],
    ]);
  });

  it('is asked for once more by a renewal when the first request failed, before the old consent closes', async () => {
    const { ctx, data } = await setup(old('hash-again'));
    getSession.mockRejectedValueOnce(refused()).mockResolvedValueOnce(ANSWER);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(links(data)).toEqual([
      ['n-2', 'wf-2'],
      ['n-1', 'wf-1'],
    ]);
    expect(getSession.mock.calls).toEqual([['hash-again'], ['hash-again']]);
    expect(deleteSession).toHaveBeenCalledWith('hash-again');
    expect(getSession.mock.invocationCallOrder[1]).toBeLessThan(deleteSession.mock.invocationCallOrder[0]);
  });

  it('goes without it when Enable Banking refuses twice: the IBAN still tells, nothing guesses, nothing shows', async () => {
    const [first, second] = old('').accounts;
    const { ctx, api, data } = await setup(old('hash-never', { accounts: [{ ...first, iban: 'FR76A' }, second] }));
    const [two, one] = RENEWED.accounts;
    createSession.mockResolvedValue({ ...RENEWED, accounts: [two, { ...one, account_id: { iban: 'FR76A' } }] });
    getSession.mockRejectedValue(refused());

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(links(data)).toEqual([
      ['n-2', undefined],
      ['n-1', 'wf-1'],
    ]);
    expect(getSession).toHaveBeenCalledTimes(2);
    for (const toast of Object.values(api.toast)) expect(toast).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.log).toHaveLength(1));
    const told = `${api.logger.warn.mock.calls.flat().join()}${data.get('eb-sync-log')}`;
    expect(told).toContain('404');
    for (const secret of ['secret', 'hash-never', 'hash-new']) expect(told).not.toContain(secret);
  });

  it('holds a renewal back ten seconds at most, and changes nothing once it comes after', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      const { ctx, data } = await setup(old('hash-slow'));
      const answer = holdSession();
      const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
      await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
      await act(() => vi.advanceTimersByTimeAsync(9_000));
      expect(createSession).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1_500));
      await landed(result);
      const renewed = stored(data);
      expect(links(data)).toEqual([
        ['n-2', undefined],
        ['n-1', undefined],
      ]);
      await answer(ANSWER);
      expect(stored(data)).toEqual(renewed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens no session for a sign-in given up in another tab while a renewal waited for it', async () => {
    const { ctx, api, data } = await setup(old('hash-given-up'));
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));

    await cancelPending(api.storage, 's');
    await answer(ANSWER);

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'choose' }));
    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data).map((c) => c.sessionId)).toEqual(['hash-given-up']);
    expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
  });

  it('opens no session for a bank removed here while its renewal waited for it, and tells nothing', async () => {
    const { ctx, api, data } = await setup(old('hash-removed'));
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));
    let submitted: Promise<unknown> = Promise.resolve();
    act(() => void (submitted = result.current.submitReturnUrl('?code=c&state=s')));
    // Once its sign-in is read: the answer then waits for the hashes.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    await act(() => result.current.removeBank('hash-removed'));
    await answer(ANSWER);
    await act(async () => void (await submitted));

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('opens no session for a bank removed here while its answer was checked for a removal', async () => {
    const { ctx, api, data } = await setup(old('hash-checked'));
    getSession.mockResolvedValue(ANSWER);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    // What was canceled is read before the removal, and given after it, as on a slow host.
    const get = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let checking = false;
    api.storage.get.mockImplementation(async (key: string) => {
      const value = await get(key);
      if (key === 'eb-canceled' && !checking) {
        checking = true;
        await gate;
      }
      return value;
    });
    let submitted: Promise<unknown> = Promise.resolve();
    let removing: Promise<void> = Promise.resolve();
    try {
      act(() => void (submitted = result.current.submitReturnUrl('?code=c&state=s')));
      await waitFor(() => expect(checking).toBe(true));
      act(() => void (removing = result.current.removeBank('hash-checked')));
      await waitFor(() => expect(stored(data)).toEqual([]));
    } finally {
      release();
    }
    await act(async () => void (await Promise.all([submitted, removing])));

    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('matches a consent another tab renewed while this renewal waited for the former one', async () => {
    const { ctx, data } = await setup(old('hash-raced'));
    const answer = holdSession();
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(1));

    const theirs = old('hash-theirs', {
      accounts: [
        { uid: 't-1', name: '', currency: 'EUR', accountId: 'wf-8', identificationHash: 'secret-hash-1' },
        { uid: 't-2', name: '', currency: 'EUR', accountId: 'wf-2', identificationHash: 'secret-hash-2' },
      ],
    });
    data.set('eb-connections', JSON.stringify([theirs]));
    await answer(ANSWER);

    await landed(result);
    expect(links(data)).toEqual([
      ['n-2', 'wf-2'],
      ['n-1', 'wf-8'],
    ]);
  });

  it('keeps the dialog of an account without a name on that account once another tab renewed the bank', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([old('hash-dialog')]));
    getSession.mockResolvedValue(ANSWER);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(hashes(data)).toEqual(['secret-hash-1', 'secret-hash-2']));
    act(() => result.current.setDialog({ kind: 'account', sessionId: 'hash-dialog', uid: 'o-2' }));

    const accounts = [
      { uid: 'n-2', name: '', currency: 'EUR', accountId: 'wf-2', identificationHash: 'secret-hash-2' },
      { uid: 'n-1', name: '', currency: 'EUR', accountId: 'wf-1', identificationHash: 'secret-hash-1' },
    ];
    data.set('eb-connections', JSON.stringify([old('hash-dialog-next', { accounts })]));
    act(() => void window.dispatchEvent(new Event('focus')));

    await waitFor(() =>
      expect(result.current.dialog).toEqual({ kind: 'account', sessionId: 'hash-dialog-next', uid: 'n-2' }),
    );
  });
});

describe('useBankSync: the Spending tracker', () => {
  const UNTRACKED = { enabled: true, accountIds: [] as string[], excludedCategoryIds: [] };
  const TRACKED = { ...UNTRACKED, accountIds: ['wf-1'] };

  const comeBack = (...events: Array<'focus' | 'visibilitychange'>) =>
    act(async () => {
      for (const event of events) {
        if (event === 'focus') window.dispatchEvent(new Event('focus'));
        else document.dispatchEvent(new Event('visibilitychange'));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  /** The hook on screen, the Spending context of the host being whatever `context.value` holds when asked. */
  async function showing() {
    const made = makeCtx();
    const context = { value: UNTRACKED as typeof UNTRACKED | null };
    made.api.spending.getContext.mockImplementation((async () => context.value) as never);
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), { initialProps: { visit: {} } });
    await waitFor(() => expect(hook.result.current.warningFor('wf-1')).not.toBeNull());
    return { ...made, ...hook, context };
  }

  it('says nothing of an account Spending cannot track, from its type as read on each return', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    let accountType = 'SECURITIES';
    made.api.accounts.getAll.mockImplementation(async () => [
      { id: 'wf-1', name: 'Main', accountType, isArchived: false },
    ]);
    made.api.spending.getContext.mockImplementation((async () => UNTRACKED) as never);
    const { result, rerender } = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), {
      initialProps: { visit: {} },
    });
    // An account of an unknown type is warned about: the Spending context is read.
    await waitFor(() => expect(result.current.warningFor('wf-other')).not.toBeNull());
    expect(result.current.accountNames.get('wf-1')).toBe('Main');
    expect(result.current.warningFor('wf-1')).toBeNull();

    accountType = 'CASH';
    rerender({ visit: {} });
    await waitFor(() => expect(result.current.warningFor('wf-1')).not.toBeNull());

    accountType = 'CRYPTOCURRENCY';
    await comeBack('focus');
    expect(result.current.warningFor('wf-1')).toBeNull();
  });

  it('opens the Spending tracker settings, and only logs a refusal to open them', async () => {
    const navigate = vi.fn(async () => Promise.reject(new Error('Navigation failed')));
    const { ctx, api } = makeCtx({ navigation: { navigate } });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await act(() => result.current.openSpending());

    expect(navigate).toHaveBeenCalledWith('/settings/spending');
    expect(api.logger.warn).toHaveBeenCalledWith('Could not open the Spending tracker settings: Navigation failed');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('reads the Spending context again when the user comes back to the tab', async () => {
    const { result, api, context } = await showing();
    const before = api.spending.getContext.mock.calls.length;
    context.value = TRACKED;

    await comeBack('focus');

    expect(result.current.warningFor('wf-1')).toBeNull();
    expect(api.spending.getContext).toHaveBeenCalledTimes(before + 1);
  });

  it('reads it once when the focus and the visibility change come together', async () => {
    const { api } = await showing();
    const before = api.spending.getContext.mock.calls.length;

    await comeBack('focus', 'visibilitychange');

    expect(api.spending.getContext).toHaveBeenCalledTimes(before + 1);
  });

  it('reads it again when Wealthfolio shows the page again', async () => {
    const { result, rerender, context } = await showing();
    context.value = TRACKED;

    rerender({ visit: {} });

    await waitFor(() => expect(result.current.warningFor('wf-1')).toBeNull());
  });

  it('does not read it again for a render that is not a return', async () => {
    const visit = {};
    const made = makeCtx();
    made.api.spending.getContext.mockImplementation((async () => UNTRACKED) as never);
    const { rerender } = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), { initialProps: { visit } });
    await waitFor(() => expect(made.api.spending.getContext).toHaveBeenCalled());
    const before = made.api.spending.getContext.mock.calls.length;

    rerender({ visit });
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));

    expect(made.api.spending.getContext).toHaveBeenCalledTimes(before);
  });

  it('keeps what it showed when a read on return fails', async () => {
    const { result, api, context } = await showing();
    api.spending.getContext.mockImplementationOnce(() => Promise.reject(new Error('Wealthfolio is busy')));
    context.value = TRACKED;

    await comeBack('focus');

    expect(result.current.warningFor('wf-1')).not.toBeNull();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.logger.warn).not.toHaveBeenCalled();
  });

  it('lets a read that ends late give way to a later one', async () => {
    const { result, rerender, context, api } = await showing();
    let older = () => {};
    api.spending.getContext.mockImplementationOnce(
      () => new Promise((resolve) => (older = () => resolve(UNTRACKED))) as never,
    );
    rerender({ visit: {} });
    await waitFor(() => expect(api.spending.getContext).toHaveBeenCalledTimes(2));
    context.value = TRACKED;
    await comeBack('focus');
    expect(result.current.warningFor('wf-1')).toBeNull();

    await act(async () => older());

    expect(result.current.warningFor('wf-1')).toBeNull();
  });
});

describe('useBankSync: the Wealthfolio accounts', () => {
  const MAIN = { id: 'wf-1', name: 'Main' };
  const CARD = { id: 'wf-2', name: 'Card' };
  const comeBack = (...events: string[]) =>
    act(async () => {
      for (const event of events) (event === 'focus' ? window : document).dispatchEvent(new Event(event));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  async function showing() {
    const made = makeCtx();
    made.api.accounts.getAll.mockResolvedValue([MAIN]);
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), { initialProps: { visit: {} } });
    const ids = () => hook.result.current.accounts.map((a) => a.id);
    await waitFor(() => expect(ids()).toEqual(['wf-1']));
    // The load ends with the pending sign-ins.
    await act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));
    return { ...made, ...hook, ids };
  }

  it('shows one added meanwhile when Wealthfolio shows the page again', async () => {
    const { api, rerender, ids } = await showing();
    api.accounts.getAll.mockResolvedValue([MAIN, CARD]);
    rerender({ visit: {} });
    await waitFor(() => expect(ids()).toEqual(['wf-1', 'wf-2']));
  });

  it('shows one added meanwhile when the user comes back to the tab, read once for both events', async () => {
    const { api, ids } = await showing();
    const before = api.accounts.getAll.mock.calls.length;
    api.accounts.getAll.mockResolvedValue([MAIN, CARD]);
    await comeBack('focus', 'visibilitychange');
    expect(ids()).toEqual(['wf-1', 'wf-2']);
    expect(api.accounts.getAll).toHaveBeenCalledTimes(before + 1);
  });

  it('keeps the ones it showed when a read on return fails, and says nothing', async () => {
    const { api, ids } = await showing();
    api.accounts.getAll.mockRejectedValueOnce(new Error('Wealthfolio is busy'));
    await comeBack('focus');
    expect(ids()).toEqual(['wf-1']);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('never lets a read that ends late put back an older list', async () => {
    const { api, rerender, ids } = await showing();
    let older = () => {};
    const reads = api.accounts.getAll.mock.calls.length;
    api.accounts.getAll.mockImplementationOnce(() => new Promise((resolve) => (older = () => resolve([MAIN]))));
    rerender({ visit: {} });
    await waitFor(() => expect(api.accounts.getAll).toHaveBeenCalledTimes(reads + 1));
    api.accounts.getAll.mockResolvedValue([MAIN, CARD]);
    await comeBack('focus');
    expect(ids()).toEqual(['wf-1', 'wf-2']);
    await act(async () => older());
    expect(ids()).toEqual(['wf-1', 'wf-2']);
  });
});

describe('useBankSync: a linked Wealthfolio account archived or deleted', () => {
  type Held = { id: string; name: string; accountType: string; isActive: boolean; isArchived: boolean };
  const held = (id: string, isArchived = false): Held => ({
    id,
    name: `Name of ${id}`,
    accountType: 'CASH',
    isActive: true,
    isArchived,
  });
  /** Checking feeds wf-1 and synced once, Savings feeds wf-2. */
  const LINKED: Connection = {
    ...BANK_A,
    accounts: [
      {
        ...BANK_A.accounts[0],
        syncEnabled: false,
        importFrom: '2026-06-01',
        lastSyncedOn: '2026-12-13',
        lastSyncedAt: SYNCED_AT,
        lastResult: { at: SYNCED_AT, accountId: 'wf-1', imported: 2 },
      },
      { ...BANK_A.accounts[1], accountId: 'wf-2' },
    ],
  };
  const row = { date: '2026-12-01T00:00:00+00:00', sourceRecordId: 'addon:enable-banking-connect:r1' };
  const settle = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 20)));

  /** Wealthfolio with `accounts`, which the test archives, restores or deletes in place, then `back` on the page. */
  async function showing(accounts: Held[], connection = LINKED, options: Parameters<typeof makeCtx>[0] = {}) {
    const made = makeCtx(options);
    const { api, data } = made;
    data.set('eb-connections', JSON.stringify([connection]));
    data.set('eb-redirect-url', 'https://example.com/wf-callback');
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));
    api.accounts.getAll.mockImplementation((async (includeArchived?: boolean) =>
      accounts.filter((a) => includeArchived || !a.isArchived)) as never);
    api.activities.checkImport.mockImplementation(async (rows) =>
      rows.map((r) =>
        accounts.some((a) => a.id === r.accountId)
          ? r
          : { ...r, isValid: false, errors: { general: ['Validation failed: Record not found'] } },
      ),
    );
    // As Wealthfolio, which says nothing of what an archived account holds.
    api.activities.getAll.mockImplementation((async (id: string) =>
      accounts.some((a) => a.id === id && !a.isArchived) ? [row] : []) as never);
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), { initialProps: { visit: {} } });
    await settle();
    const back = async () => {
      hook.rerender({ visit: {} });
      await settle();
    };
    const seen = () => hook.result.current.connections[0].accounts.map((a) => a.absent);
    const remove = (id: string) =>
      void accounts.splice(
        accounts.findIndex((a) => a.id === id),
        1,
      );
    return { ...made, ...hook, back, seen, remove, accounts };
  }

  it('shows an archived one as such on load, keeps its link and counts nothing for it', async () => {
    const { result, seen, data, api } = await showing([held('wf-1', true), held('wf-2')]);
    expect(seen()).toEqual(['archived', undefined]);
    expect(result.current.stats).toEqual({ 'a-2': { imported: 1, recent: expect.any(Number) as number } });
    expect(result.current.accountNames.get('wf-1')).toBe('Name of wf-1');
    expect(result.current.connections[0].accounts[0].accountId).toBe('wf-1');
    expect(stored(data)).toEqual([LINKED]);
    expect(data.has('eb-sync-log')).toBe(false);
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('follows one archived, then restored, while the user was elsewhere in Wealthfolio, its total with it', async () => {
    const { result, seen, back, accounts, data } = await showing([held('wf-1'), held('wf-2')]);
    expect(seen()).toEqual([undefined, undefined]);
    expect(Object.keys(result.current.stats)).toEqual(['a-1', 'a-2']);
    accounts[0].isArchived = true;
    await back();
    expect(seen()).toEqual(['archived', undefined]);
    expect(Object.keys(result.current.stats)).toEqual(['a-2']);
    accounts[0].isArchived = false;
    await back();
    expect(seen()).toEqual([undefined, undefined]);
    expect(Object.keys(result.current.stats)).toEqual(['a-1', 'a-2']);
    expect(stored(data)).toEqual([LINKED]);
  });

  it('keeps what it knew when the accounts cannot be read again', async () => {
    const { api, seen, back } = await showing([held('wf-1', true), held('wf-2')]);
    api.accounts.getAll.mockRejectedValueOnce(new Error('Wealthfolio is busy'));
    await back();
    expect(seen()).toEqual(['archived', undefined]);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('shows a deleted one to link, erases nothing, and links another without the pause of the former', async () => {
    const { result, seen, data, back, remove } = await showing([held('wf-1'), held('wf-2'), held('wf-3')]);
    act(() => result.current.setDialog({ kind: 'account', sessionId: 'sess-a', uid: 'a-1' }));
    remove('wf-1');
    await back();
    expect(seen()).toEqual(['deleted', undefined]);
    expect(result.current.connections[0].accounts[0]).toMatchObject({ importFrom: '2026-06-01' });
    expect(result.current.connections[0].accounts[0].accountId).toBeUndefined();
    expect(result.current.dialog).toMatchObject({ kind: 'account', uid: 'a-1' });
    expect(stored(data)).toEqual([LINKED]);

    await act(async () => {
      await save(result.current, 'sess-a', 'a-1', { accountId: 'wf-3', importFrom: '2026-06-01' });
    });
    expect(seen()).toEqual([undefined, undefined]);
    expect(stored(data)[0].accounts[0]).toEqual({
      ...BANK_A.accounts[0],
      accountId: 'wf-3',
      importFrom: '2026-06-01',
    });
  });

  it('keeps the pause of one archived when its other settings are saved', async () => {
    const { result, data } = await showing([held('wf-1', true), held('wf-2')]);
    await act(async () => {
      await save(result.current, 'sess-a', 'a-1', { accountId: 'wf-1', importFrom: '2026-07-01' });
    });
    expect(stored(data)[0].accounts[0]).toEqual({ ...LINKED.accounts[0], importFrom: '2026-07-01' });
  });

  it('says it of one linked in another tab since the last read', async () => {
    const { data, seen, api } = await showing([held('wf-1'), held('wf-2'), held('wf-3', true)]);
    const reads = api.accounts.getAll.mock.calls.length;
    const accounts = [LINKED.accounts[0], { ...LINKED.accounts[1], accountId: 'wf-3' }];
    data.set('eb-connections', JSON.stringify([{ ...LINKED, accounts }]));
    await act(async () => void (await refreshConnections(api.storage)));
    await settle();
    expect(seen()).toEqual([undefined, 'archived']);
    expect(api.accounts.getAll).toHaveBeenCalledTimes(reads + 1);
  });

  it('asks once for one it can say nothing of', async () => {
    const { api, seen } = await showing([held('wf-1')], LINKED);
    api.activities.checkImport.mockResolvedValue([]);
    const reads = api.accounts.getAll.mock.calls.length;
    await settle();
    expect(seen()).toEqual([undefined, 'deleted']);
    expect(api.accounts.getAll).toHaveBeenCalledTimes(reads);
  });

  it('says it once a sync found it, before the user leaves the page, and tells nothing else', async () => {
    const { result, accounts, seen, api, data } = await showing([held('wf-1'), held('wf-2')], {
      ...LINKED,
      accounts: [LINKED.accounts[1]],
    });
    accounts[1].isArchived = true;
    syncDeps = { ...heldSync().deps, absent: new Map([['wf-2', 'archived']]) };
    await act(async () => await result.current.sync({}, 'manual'));
    await settle();
    expect(seen()).toEqual(['archived']);
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('says it once a sync found it archived as its bank answered', async () => {
    const { result, accounts, seen } = await showing([held('wf-1'), held('wf-2')], {
      ...LINKED,
      accounts: [LINKED.accounts[1]],
    });
    syncDeps = {
      ...heldSync().deps,
      getTransactions: async () => {
        accounts[1].isArchived = true;
        return [];
      },
      absenceOf: async () => 'archived',
    };
    await act(async () => await result.current.sync({}, 'manual'));
    await settle();
    expect(seen()).toEqual(['archived']);
  });

  it('syncs one restored since the screen read it', async () => {
    const connection = { ...LINKED, accounts: [LINKED.accounts[1]] };
    const { result, accounts, seen, data } = await showing([held('wf-1'), held('wf-2', true)], connection);
    expect(seen()).toEqual(['archived']);
    accounts[1].isArchived = false;
    syncDeps = { ...heldSync().deps, getTransactions: async () => [], absent: new Map() };
    await act(async () => await result.current.sync({}, 'manual'));
    await settle();
    expect(seen()).toEqual([undefined]);
    expect(stored(data)[0].accounts[0].lastSyncedAt).toBeDefined();
  });

  it('warns of Spending for no account that takes no import', async () => {
    const { result, api } = await showing([held('wf-1', true), held('wf-2')]);
    api.spending.getContext.mockResolvedValue({ enabled: true, accountIds: [] } as never);
    await act(async () => window.dispatchEvent(new Event('focus')));
    await settle();
    expect(result.current.warningFor('wf-2')).not.toBeNull();
    expect(result.current.warningFor('wf-1')).toBeNull();
  });

  it('opens the accounts of Wealthfolio, and only logs a refusal', async () => {
    const navigate = vi.fn(async () => {});
    const { result, api } = await showing([held('wf-1', true), held('wf-2')], LINKED, { navigation: { navigate } });
    await act(async () => await result.current.openAccounts());
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/settings/accounts');
    navigate.mockRejectedValueOnce(new Error('Not now'));
    await act(async () => await result.current.openAccounts());
    expect(api.logger.warn).toHaveBeenCalledWith('Could not open the accounts page: Not now');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  describe('in the setup guide', () => {
    const never = (...uids: string[]): Connection => ({
      ...LINKED,
      accounts: BANK_A.accounts.map((a, i) => ({
        ...a,
        accountId: uids.includes(a.uid) ? `wf-${i + 1}` : undefined,
      })),
    });

    it('opens on the bank when the only account linked was deleted, on the import when it is archived', async () => {
      const gone = await showing([held('wf-2')], never('a-1'), { newUser: true });
      expect(gone.result.current).toMatchObject({ guideOpen: true, view: 'add' });
      cleanup();
      const archived = await showing([held('wf-1', true)], never('a-1'), { newUser: true });
      expect(archived.result.current).toMatchObject({ guideOpen: true, view: 'guide', guide: 4 });
    });

    it('goes back from the import to the bank once the only account linked is deleted', async () => {
      const { result, remove, back } = await showing([held('wf-1')], never('a-1'), { newUser: true });
      expect(result.current).toMatchObject({ view: 'guide', guide: 4 });
      remove('wf-1');
      await back();
      expect(result.current).toMatchObject({ guideOpen: true, view: 'add' });
    });

    it('does not open again on an account deleted once it synced', async () => {
      const { result } = await showing(
        [held('wf-2')],
        { ...LINKED, accounts: [LINKED.accounts[0]] },
        { newUser: true },
      );
      expect(result.current).toMatchObject({ guideOpen: false, view: 'overview' });
    });

    it('resumes and imports the account there, beside one archived that is not paused', async () => {
      const list = never('a-1', 'a-2');
      list.accounts[0].syncEnabled = false;
      const { result, data } = await showing([held('wf-1'), held('wf-2', true)], list, { newUser: true });
      const getTransactions = vi.fn(async () => []);
      syncDeps = { ...heldSync().deps, getTransactions, absent: new Map([['wf-2', 'archived']]) };
      await act(async () => await result.current.resumeImport());
      expect(getTransactions.mock.calls.map(([uid]: unknown[]) => uid)).toEqual(['a-1']);
      expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ uid: 'a-1' }] });
      expect(stored(data)[0].accounts[1]).toEqual(list.accounts[1]);
    });
  });
});

describe('useBankSync: an account left out of imports', () => {
  /** Bank A with a third account, left out of imports by the user. */
  const LEFT: Connection = {
    ...BANK_A,
    accounts: [...BANK_A.accounts, { uid: 'a-3', name: 'Shares', currency: 'EUR', ignored: true }],
  };
  const row = { date: new Date().toISOString(), sourceRecordId: 'addon:enable-banking-connect:r1' };

  it('reads none of its transactions, for the transactions page, and still reads an account to link', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([LEFT]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await openEntries(result);

    expect(getTransactions.mock.calls.map((c) => c[0]).sort()).toEqual(['a-1', 'a-2']);
  });

  it('reads no total of it', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([LEFT]));
    api.activities.getAll.mockResolvedValue([row] as never);
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 }));
    expect(Object.keys(result.current.stats)).toEqual(['a-1']);
    expect(api.activities.getAll.mock.calls.map((c: unknown[]) => c[0])).toEqual(['wf-1']);
  });

  it('leaves a linked account out: forgets its link and its total, and keeps its start date', async () => {
    const { ctx, api, data } = makeCtx();
    const linked = {
      ...BANK_A,
      accounts: [
        { ...BANK_A.accounts[0], importFrom: '2026-10-01', lastSyncedAt: SYNCED_AT, syncEnabled: false },
        BANK_A.accounts[1],
      ],
    };
    data.set('eb-connections', JSON.stringify([linked]));
    api.activities.getAll.mockResolvedValue([row] as never);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.stats['a-1']).toEqual({ imported: 1, recent: 1 }));

    let outcome: unknown;
    await act(async () => {
      outcome = await save(result.current, 'sess-a', 'a-1', { ignored: true });
    });

    expect(outcome).toBe('saved');
    expect(stored(data)[0].accounts[0]).toEqual({
      uid: 'a-1',
      name: 'Checking',
      currency: 'EUR',
      importFrom: '2026-10-01',
      ignored: true,
    });
    expect(result.current.connections).toEqual(stored(data));
    await waitFor(() => expect(result.current.stats).toEqual({}));
    expect(api.accounts.create).not.toHaveBeenCalled();
  });

  it('brings an account left out back in when it is linked', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([LEFT]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => save(result.current, 'sess-a', 'a-3', { accountId: 'wf-3' }));

    expect(stored(data)[0].accounts[2]).toEqual({ uid: 'a-3', name: 'Shares', currency: 'EUR', accountId: 'wf-3' });
  });

  it('syncs nothing of it, in a manual sync of its bank or of that account alone', async () => {
    const { ctx, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([LEFT]));
    const deps = { ...heldSync().deps, getTransactions: vi.fn(async () => []) };
    syncDeps = deps;
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.sync({ sessionId: 'sess-a' }, 'manual'));
    await act(() => result.current.sync({ sessionId: 'sess-a', uid: 'a-3' }, 'manual'));

    expect(deps.getTransactions.mock.calls.map((c: unknown[]) => c[0])).toEqual(['a-1']);
    expect(stored(data)[0].accounts[2]).toEqual(LEFT.accounts[2]);
  });

  it('syncs nothing of it in an auto sync', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-13T10:00:00Z') });
    try {
      const { api, data } = makeCtx();
      data.set('eb-connections', JSON.stringify([LEFT]));
      data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
      const deps = { ...heldSync().deps, getTransactions: vi.fn(async () => []) };

      await autoSyncIfDue({
        storage: api.storage,
        createSyncDeps: async () => deps as never,
        now: Date.now,
        log: vi.fn(),
      });

      expect(deps.getTransactions.mock.calls.map((c: unknown[]) => c[0])).toEqual(['a-1']);
      expect(stored(data)[0].accounts[2]).toEqual(LEFT.accounts[2]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useBankSync: a consent Enable Banking already closed', () => {
  pinClock();

  const alreadyClosed = () =>
    new ApiError({ status: 400, method: 'DELETE', path: '/sessions/old', apiMessage: 'Session is closed' });

  it('counts the previous consent closed at a renewal when Enable Banking says it already is', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO, accounts: [] }]));
    await savePending(api.storage, 's', DEMO);
    deleteSession.mockRejectedValue(alreadyClosed());

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(deleteSession).toHaveBeenCalledWith('old');
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Consent renewed', detail: 'Demo Bank' })]);
  });

  it('still tells a previous consent left open when Enable Banking fails to close it', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO, accounts: [] }]));
    await savePending(api.storage, 's', DEMO);
    deleteSession.mockRejectedValue(
      new ApiError({ status: 503, method: 'DELETE', path: '/sessions/old', apiMessage: 'Service Unavailable' }),
    );

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await landed(result);
    expect(log(data)).toEqual([
      expect.objectContaining({
        ok: false,
        detail:
          'Demo Bank; previous consent not closed: Enable Banking answered with error 503. Details: Service Unavailable',
      }),
    ]);
  });

  it('removes a bank whose consent Enable Banking already closed, without telling it could not be closed', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    deleteSession.mockRejectedValue(alreadyClosed());
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.removeBank('sess-a'));

    expect(deleteSession).toHaveBeenCalledWith('sess-a');
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Bank removed', detail: 'Bank A' })]);
  });

  it.each([
    ['first', [0, 1]],
    ['last', [1, 0]],
  ])('removes a bank once for two quick clicks, when the call that closes it answers %s', async (_when, order) => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A, BANK_B]));
    const calls: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
    deleteSession.mockImplementation(() => new Promise<void>((resolve, reject) => calls.push({ resolve, reject })));
    const answers = [() => calls[0].resolve(), () => calls[1].reject(alreadyClosed())];
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(2));

    let clicks: Promise<unknown> = Promise.resolve();
    try {
      act(
        () => void (clicks = Promise.all([result.current.removeBank('sess-a'), result.current.removeBank('sess-a')])),
      );
      await waitFor(() => expect(calls).toHaveLength(2));
      for (const i of order) await act(async () => answers[i]());
    } finally {
      for (const { resolve } of calls) resolve();
      await act(() => clicks);
    }

    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-b']);
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Bank removed', detail: 'Bank A' })]);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('closes a session it could not record without a log entry when Enable Banking says it is already closed', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    refuseWrites(api, 'eb-connections');
    deleteSession.mockRejectedValue(alreadyClosed());

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'notSaved' }));
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(data.has('eb-sync-log')).toBe(false);
  });

  it('still tells a consent it could not close when Enable Banking does not know the session', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    deleteSession.mockRejectedValue(
      new ApiError({
        status: 404,
        method: 'DELETE',
        path: '/sessions/sess-a',
        apiMessage: 'No session found matching provided id',
      }),
    );
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => result.current.removeBank('sess-a'));

    expect(api.toast.error).toHaveBeenCalledWith(
      'The consent at Bank A could not be closed. You can try again from the overview.',
    );
    expect(stored(data)).toEqual([]);
  });
});

describe('useBankSync: a consent left open, tried again', () => {
  pinClock();
  const KEY = 'eb-unclosed-consents';
  const LEFT = { sessionId: 'left', bank: { name: 'Bank L', country: 'FR' }, validUntil: '2027-02-01T00:00:00Z' };
  const kept = (data: Map<string, string>) => JSON.parse(data.get(KEY) ?? '[]') as Array<{ sessionId: string }>;
  const down = () => new UnreachableError(msg('errors.unreachable'));
  const unknownSession = () =>
    new ApiError({
      status: 404,
      method: 'DELETE',
      path: '/sessions/left',
      apiMessage: 'No session found matching provided id',
    });
  /** The hook once its load is over, the try it makes then included. */
  async function loaded(made: ReturnType<typeof makeCtx>) {
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.savedUnread).toBe(false));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    return { ...made, ...hook };
  }

  it('keeps the consent of a bank removed while Enable Banking could not be reached, then closes it', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A, BANK_B]));
    const { result, api, data } = await loaded(made);
    deleteSession.mockRejectedValue(down());

    await act(() => result.current.removeBank('sess-a'));

    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-b']);
    const open = { sessionId: 'sess-a', bank: BANK_A.aspsp, validUntil: BANK_A.validUntil };
    expect(kept(data)).toEqual([open]);
    expect(result.current.leftOpen).toEqual([open]);
    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(
      'The consent at Bank A could not be closed. You can try again from the overview.',
    );

    await act(() => result.current.retryUnclosed());
    expect(result.current.leftOpen).toEqual([open]);
    expect(formatEnglish(result.current.unclosedProblem!)).toContain('Enable Banking could not be reached');
    expect(api.toast.error).toHaveBeenCalledTimes(1);

    deleteSession.mockResolvedValue(undefined);
    await act(() => result.current.retryUnclosed());

    expect(deleteSession).toHaveBeenLastCalledWith('sess-a');
    expect(data.has(KEY)).toBe(false);
    expect(result.current.leftOpen).toEqual([]);
    expect(result.current.unclosedProblem).toBeUndefined();
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('The consent at Bank A is closed.');
    expect(log(data)[0]).toMatchObject({ ok: true, kind: 'bank', title: 'Consent closed', detail: 'Bank A' });
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-b']);
  });

  it('keeps today’s message when the consent cannot be kept either', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result, api } = await loaded(made);
    refuseWrites(api, KEY);
    deleteSession.mockRejectedValue(down());

    await act(() => result.current.removeBank('sess-a'));

    expect(api.toast.error).toHaveBeenCalledExactlyOnceWith(
      'The consent at Bank A could not be closed. Revoke it from your bank.',
    );
    expect(result.current.leftOpen).toEqual([]);
  });

  it('neither shows nor closes the consent of a bank whose removal could not be saved', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result, api, data } = await loaded(made);
    refuseWrites(api, 'eb-connections');
    deleteSession.mockRejectedValueOnce(down());

    await act(() => result.current.removeBank('sess-a'));
    expect(kept(data)).toHaveLength(1);
    expect(result.current.leftOpen).toEqual([]);

    deleteSession.mockClear();
    await act(() => result.current.retryUnclosed());
    expect(deleteSession).not.toHaveBeenCalled();
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-a']);
  });

  it('says nothing of a consent that ended before its bank was removed', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([{ ...BANK_A, validUntil: '2026-12-01T00:00:00Z' }]));
    const { result, api, data } = await loaded(made);
    deleteSession.mockRejectedValue(down());

    await act(() => result.current.removeBank('sess-a'));

    expect(stored(data)).toEqual([]);
    expect(data.has(KEY)).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Bank removed', detail: 'Bank A' })]);
  });

  it('keeps the previous consent of a renewal before closing it, and tells it only once that failed', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    let refuse = (_e: Error) => {};
    deleteSession.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith('old'));
    // A page closed now would have nothing else to find that session with.
    expect(kept(data).map((c) => c.sessionId)).toEqual(['old']);
    // Neither a return to the page nor the try of the load takes it for one left open.
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.leftOpen).toEqual([]);
    expect(deleteSession).toHaveBeenCalledTimes(1);

    await act(async () => refuse(down()));
    await landed(result);
    await waitFor(() => expect(result.current.leftOpen.map((c) => c.sessionId)).toEqual(['old']));
    expect(kept(data)[0]).not.toHaveProperty('closing');
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
    // The history tells it, and the overview: no toast.
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('says nothing of a consent another tab is closing', async () => {
    const made = makeCtx();
    const { result, data } = await loaded(made);
    data.set(KEY, JSON.stringify([{ ...LEFT, closing: Date.now() }]));
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.leftOpen).toEqual([]);

    // That tab was closed before its call ended.
    vi.setSystemTime(Date.now() + 3 * 60_000);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.leftOpen).toHaveLength(1));
  });

  it('keeps nothing of a renewal whose previous consent closed', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await landed(result);
    await waitFor(() => expect(data.has(KEY)).toBe(false));
    expect(result.current.leftOpen).toEqual([]);
  });

  it('keeps a session whose bank sent no account, with the end date its opening gave', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({
      session_id: 'empty',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [],
    });
    deleteSession.mockRejectedValue(down());

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow.step).toBe('noAccounts'));
    expect(kept(data)).toEqual([{ sessionId: 'empty', bank: DEMO, validUntil: '2027-03-01T00:00:00Z' }]);
  });

  it('tries once on load, and tells a success in the history alone', async () => {
    const made = makeCtx();
    made.data.set(KEY, JSON.stringify([LEFT]));
    const { result, api, data } = await loaded(made);

    await waitFor(() => expect(data.has(KEY)).toBe(false));
    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('left');
    await waitFor(() => expect(result.current.leftOpen).toEqual([]));
    expect(log(data)).toEqual([expect.objectContaining({ ok: true, title: 'Consent closed', detail: 'Bank L' })]);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('fails on load without a word, and does not insist when the user comes back', async () => {
    const made = makeCtx();
    made.data.set(KEY, JSON.stringify([LEFT]));
    deleteSession.mockRejectedValue(
      new ApiError({ status: 500, method: 'DELETE', path: '/sessions/left', apiMessage: 'left is stuck' }),
    );
    const { result, api, data } = await loaded(made);
    expect(deleteSession).toHaveBeenCalledTimes(1);

    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(result.current.leftOpen).toEqual([LEFT]);
    expect(result.current.unclosedProblem).toBeUndefined();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(data.has('eb-sync-log')).toBe(false);
    expect(api.logger.warn).toHaveBeenCalledWith('Enable Banking DELETE /sessions/{id} did not close a consent (500)');
    expect(JSON.stringify(api.logger.warn.mock.calls)).not.toContain('left is stuck');
  });

  it('calls nothing on load while the user has not approved the host', async () => {
    const made = makeCtx({ getApprovedHosts: async () => [] });
    made.data.set(KEY, JSON.stringify([LEFT]));
    const { result } = await loaded(made);
    expect(deleteSession).not.toHaveBeenCalled();
    expect(result.current.leftOpen).toEqual([LEFT]);
  });

  it('tries an unknown session again only when the user asks', async () => {
    const made = makeCtx();
    made.data.set(KEY, JSON.stringify([LEFT]));
    deleteSession.mockRejectedValue(unknownSession());
    const { result } = await loaded(made);
    expect(result.current.leftOpen).toEqual([{ ...LEFT, unknown: true }]);
    cleanup();
    deleteSession.mockClear();

    const again = await loaded(made);
    expect(deleteSession).not.toHaveBeenCalled();
    await act(() => again.result.current.retryUnclosed());
    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('left');
    // Its line says it.
    expect(again.result.current.unclosedProblem).toBeUndefined();
  });

  it('tells the consent it closed even when the next one cannot be tried', async () => {
    const made = makeCtx();
    const { result, api, data } = await loaded(made);
    data.set(KEY, JSON.stringify([LEFT, { ...LEFT, sessionId: 'next', bank: { name: 'Bank N', country: 'FR' } }]));
    deleteSession.mockImplementation(async () => void data.set('eb-connections', 'not json'));

    await act(() => result.current.retryUnclosed());

    expect(deleteSession).toHaveBeenCalledExactlyOnceWith('left');
    expect(log(data)).toEqual([expect.objectContaining({ title: 'Consent closed', detail: 'Bank L' })]);
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('The consent at Bank L is closed.');
    expect(formatEnglish(result.current.unclosedProblem!)).toContain('The list of your banks could not be read');
    expect(result.current.leftOpen.map((c) => c.sessionId)).toEqual(['next']);
  });

  it('counts two consents of one bank as two in the toast', async () => {
    const made = makeCtx();
    const { result, api, data } = await loaded(made);
    data.set(KEY, JSON.stringify([LEFT, { ...LEFT, sessionId: 'left-2' }]));
    await act(() => result.current.retryUnclosed());
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('The consents at Bank L are closed.');
  });

  it('forgets why the last try failed once the user ignores its consents, even with one left hidden', async () => {
    const made = makeCtx();
    const { result, data } = await loaded(made);
    const hidden = { ...LEFT, sessionId: 'hidden', bank: { name: 'Bank Y', country: 'FR' }, closing: Date.now() };
    data.set(KEY, JSON.stringify([LEFT, hidden]));
    deleteSession.mockRejectedValue(down());
    await act(() => result.current.retryUnclosed());
    expect(result.current.unclosedProblem).toBeDefined();

    await act(() => result.current.ignoreUnclosed());

    expect(kept(data).map((c) => c.sessionId)).toEqual(['hidden']);
    expect(result.current.unclosedProblem).toBeUndefined();
  });

  it('keeps why the last try failed when the consents could not be ignored', async () => {
    const made = makeCtx();
    const { result, api, data } = await loaded(made);
    data.set(KEY, JSON.stringify([LEFT]));
    deleteSession.mockRejectedValue(down());
    await act(() => result.current.retryUnclosed());
    api.storage.delete.mockRejectedValueOnce(new Error('Storage unavailable'));

    await act(() => result.current.ignoreUnclosed());

    expect(result.current.leftOpen).toEqual([LEFT]);
    expect(result.current.unclosedProblem).toBeDefined();
  });

  it('no longer shows a consent it closed but could not take out of storage, and only tries that again', async () => {
    const made = makeCtx();
    const { result, api, data } = await loaded(made);
    data.set(KEY, JSON.stringify([LEFT]));
    const remove = api.storage.delete.getMockImplementation()!;
    api.storage.delete.mockImplementation(async (key: string) => {
      if (key === KEY) throw new Error('Storage unavailable');
      return remove(key);
    });

    await act(() => result.current.retryUnclosed());
    expect(result.current.leftOpen).toEqual([]);
    expect(kept(data)).toEqual([LEFT]);
    await act(() => result.current.retryUnclosed());
    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(log(data)).toHaveLength(1);
    expect(api.toast.success).toHaveBeenCalledTimes(1);

    deleteSession.mockClear();
    api.storage.delete.mockImplementation(remove);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(data.has(KEY)).toBe(false));
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('does not show a consent it just closed but could not take out of storage while it closes the next one', async () => {
    const made = makeCtx();
    const { result, api, data } = await loaded(made);
    const next = { ...LEFT, sessionId: 'next', bank: { name: 'Bank N', country: 'FR' } };
    data.set(KEY, JSON.stringify([LEFT, next]));
    refuseWrites(api, KEY);
    let release = () => {};
    deleteSession.mockImplementation((id: string) =>
      id === 'next' ? new Promise<void>((resolve) => (release = resolve)) : Promise.resolve(),
    );

    let retry = Promise.resolve();
    act(() => void (retry = result.current.retryUnclosed()));
    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith('next'));
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    const shown = result.current.leftOpen.map((c) => c.sessionId);
    release();
    await act(() => retry);

    expect(shown).toEqual(['next']);
    expect(result.current.leftOpen).toEqual([]);
  });

  it('does not show a previous consent it closed at a renewal but could not take out of storage', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, sessionId: 'old', aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    const remove = api.storage.delete.getMockImplementation()!;
    api.storage.delete.mockImplementation(async (key: string) => {
      if (key === KEY) throw new Error('Storage unavailable');
      return remove(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await landed(result);
    expect(kept(data)).toHaveLength(1);

    // Past the time a closing may take, when nothing else hides it.
    vi.setSystemTime(Date.now() + 3 * 60_000);
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.leftOpen).toEqual([]);
  });

  it('closes once for a double click', async () => {
    const made = makeCtx();
    made.data.set(KEY, JSON.stringify([{ ...LEFT, unknown: true }]));
    const { result } = await loaded(made);
    await act(async () => {
      const { retryUnclosed } = result.current;
      await Promise.all([retryUnclosed(), retryUnclosed()]);
    });
    expect(deleteSession).toHaveBeenCalledTimes(1);
    expect(result.current.retryingUnclosed).toBe(false);
  });

  it('forgets what the user ignores, without a call', async () => {
    const made = makeCtx();
    made.data.set(KEY, JSON.stringify([{ ...LEFT, unknown: true }]));
    const { result, data } = await loaded(made);
    await act(() => result.current.ignoreUnclosed());
    expect(result.current.leftOpen).toEqual([]);
    expect(data.has(KEY)).toBe(false);
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it('shows on return what another tab closed or left open', async () => {
    const made = makeCtx();
    const { result, data } = await loaded(made);
    data.set(KEY, JSON.stringify([LEFT]));
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.leftOpen).toEqual([LEFT]));
    data.delete(KEY);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.leftOpen).toEqual([]));
  });

  it('never writes the session in the log nor in a warning, even when the answer names it', async () => {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result, api, data } = await loaded(made);
    deleteSession.mockRejectedValue(
      new ApiError({ status: 409, method: 'DELETE', path: '/sessions/sess-a', apiMessage: 'sess-a is busy' }),
    );
    await act(() => result.current.removeBank('sess-a'));
    await act(() => result.current.retryUnclosed());
    expect(log(data)[0].detail).toBe('Bank A; consent not closed: Enable Banking answered with error 409.');
    expect(formatEnglish(result.current.unclosedProblem!)).toBe('Bank A: Enable Banking answered with error 409.');
    const said = [api.logger.warn, api.toast.error, api.toast.success].map((f) => f.mock.calls);
    expect(JSON.stringify([said, data.get('eb-sync-log')])).not.toContain('sess-a');
  });
});

describe('useBankSync: Add a bank, from the bank answer to what comes next', () => {
  const SESSION = {
    session_id: 'sess-1',
    access: { valid_until: '2027-03-01T00:00:00Z' },
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
  };
  /** Sync deps that import nothing and answer at once. */
  const quietSync = () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) });

  it('shows Add a bank at once for an answer read on load, before the session opens, then its accounts', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    let open = (_session: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'connecting' });
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    await act(async () => open(SESSION));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    expect(result.current.view).toBe('add');
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(result.current.arrival).toBeUndefined();
  });

  it('brings a renewal back to the overview, the band telling it, with no screen to link accounts', async () => {
    const { ctx, api, data } = makeCtx();
    const before: Connection = {
      ...BANK_A,
      aspsp: DEMO,
      accounts: [{ uid: 'old-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' }],
    };
    data.set('eb-connections', JSON.stringify([before]));
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() =>
      expect(result.current.arrival).toMatchObject({ kind: 'renewed', bank: 'Demo Bank', toLink: 0 }),
    );
    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(stored(data)[0].accounts[0]).toMatchObject({ uid: 'uid-1', accountId: 'wf-1' });
    await waitFor(() => expect(result.current.log[0]).toMatchObject({ title: 'Consent renewed', detail: 'Demo Bank' }));
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('names in the log the linked accounts a renewal no longer brings', async () => {
    const { ctx, api, data } = makeCtx();
    const before: Connection = {
      ...BANK_A,
      aspsp: DEMO,
      accounts: [
        { uid: 'old-1', name: 'JANE DOE', currency: 'EUR', iban: 'FR1', accountId: 'wf-1' },
        { uid: 'old-2', name: 'JANE DOE CARD', currency: 'EUR', iban: 'FR2', accountId: 'wf-2' },
      ],
    };
    data.set('eb-connections', JSON.stringify([before]));
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', account_id: { iban: 'FR1' } }],
    });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed', lost: [before.accounts[1]] }));
    await waitFor(() =>
      expect(result.current.log[0]).toMatchObject({
        title: 'Consent renewed',
        detail: 'Demo Bank. JANE DOE CARD is no longer provided by the bank.',
      }),
    );
  });

  it('closes a session that brings no account, saves nothing and shows why on Add a bank', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'noAccounts', bank: DEMO, renewal: false }));
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(stored(data)).toEqual([]);
    expect(result.current.view).toBe('add');
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('lists only the accounts that can be read, and none when the bank sends no id at all', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const blocked = { name: 'BLOCKED', currency: 'EUR' };
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [blocked, ...SESSION.accounts, blocked] });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    expect(stored(data)[0].accounts.map((a) => a.uid)).toEqual(['uid-1']);

    await savePending(api.storage, 't', { name: 'Other Bank', country: 'FR' });
    createSession.mockResolvedValueOnce({ ...SESSION, session_id: 'sess-2', accounts: [blocked] });
    deleteSession.mockResolvedValue(undefined);
    await act(() => result.current.submitReturnUrl('?code=d&state=t'));
    expect(deleteSession).toHaveBeenCalledWith('sess-2');
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
  });

  it('says of a bank whose accounts cannot be read that none can, in the log and for a tab still waiting too', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [{ name: 'BLOCKED', currency: 'EUR' }] });
    deleteSession.mockResolvedValue(undefined);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'unreadable', bank: DEMO, renewal: false }));
    await waitFor(() => expect(data.get('eb-refused')).toBeDefined());
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(stored(data)).toEqual([]);
    expect(log(data)[0]).toMatchObject({ ok: false, detail: 'Demo Bank sent no account that can be read' });
    expect(JSON.parse(data.get('eb-refused')!)).toEqual([{ state: 's', error: SIGN_IN_STOPPED.unreadable }]);
  });

  it('keeps the consent of a renewal whose accounts cannot be read, its links with it', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [{ name: 'BLOCKED', currency: 'EUR' }] });
    deleteSession.mockResolvedValue(undefined);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'unreadable', bank: DEMO, renewal: true }));
    expect(deleteSession).not.toHaveBeenCalledWith('sess-a');
    expect(stored(data)).toEqual([{ ...BANK_A, aspsp: DEMO }]);
  });

  it('proposes for a new Wealthfolio account what the bank calls the account, told from its namesake', async () => {
    const { ctx, api, data } = makeCtx();
    const twin = { name: 'JANE DOE', currency: 'EUR', details: 'Livret A' };
    const accounts = [
      { ...twin, uid: 'a-1', otherId: '4821' },
      { ...twin, uid: 'a-2', otherId: '9999' },
    ];
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, accounts }]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));

    await act(() => save(result.current, BANK_A.sessionId, 'a-2', { accountId: 'new' }));

    expect(api.accounts.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bank A JANE DOE 9999' }));
  });

  it('keeps the consent of a renewal that brings no account, its links with it', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([{ ...BANK_A, aspsp: DEMO }]));
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'noAccounts', renewal: true }));
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(deleteSession).not.toHaveBeenCalledWith('sess-a');
    expect(stored(data)).toEqual([{ ...BANK_A, aspsp: DEMO }]);
  });

  it('shows on Add a bank a bank it could not save, without a toast on top', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    deleteSession.mockResolvedValue(undefined);
    refuseWrites(api, 'eb-connections');

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toEqual({ step: 'notSaved', bank: DEMO, renewal: false }));
    expect(deleteSession).toHaveBeenCalledWith('sess-1');
    expect(data.has('eb-connections')).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('links the accounts chosen, then syncs that bank and lands on the overview, which tells it', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));

    await act(() =>
      link(result.current, 'sess-1', [{ uid: 'uid-1', patch: { accountId: 'new', name: 'Demo Bank JANE DOE' } }]),
    );

    expect(api.accounts.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Demo Bank JANE DOE' }));
    expect(stored(data)[0].accounts[0]).toMatchObject({ accountId: 'wf-new' });
    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.arrival).toMatchObject({ kind: 'connected', linked: 1, toLink: 0 });
    await waitFor(() => expect(result.current.log[0]).toMatchObject({ kind: 'manual', title: 'First import' }));
    expect(result.current.busy).toBeNull();

    const comeBack = () =>
      act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    await comeBack();
    expect(result.current.arrival).toMatchObject({ kind: 'connected' });
    // The auto sync of another tab ends it, as any sync does.
    data.set('eb-last-auto-sync', String(Date.parse('2026-12-29T12:00:00Z')));
    await comeBack();
    expect(result.current.arrival).toBeUndefined();
  });

  it('still tells what an answer read on load brought when the user comes back before the load ends', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-last-auto-sync', String(Date.parse('2026-12-29T12:00:00Z')));
    data.set(
      'eb-connections',
      JSON.stringify([{ sessionId: 'sess-old', aspsp: DEMO, validUntil: '2027-01-01T00:00:00Z', accounts: [] }]),
    );
    await savePending(api.storage, 's', DEMO);
    const get = api.storage.get.getMockImplementation()!;
    let answer: () => void = () => {};
    let held = false;
    api.storage.get.mockImplementation((key: string) => {
      if (key !== 'eb-last-auto-sync' || held) return get(key);
      held = true;
      return new Promise((resolve) => (answer = () => void get(key).then(resolve)));
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed' }));
    await waitFor(() => expect(held).toBe(true));
    try {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(result.current.arrival).toMatchObject({ kind: 'renewed' });
    } finally {
      await act(async () => answer());
    }
  });

  it('stays on the found accounts when a link cannot be saved', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    api.accounts.create.mockRejectedValueOnce(new Error('Wealthfolio refused the account'));

    await act(() => link(result.current, 'sess-1', [{ uid: 'uid-1', patch: { accountId: 'new' } }]));

    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(result.current.arrival).toBeUndefined();
    expect(api.toast.error).toHaveBeenCalledWith('Wealthfolio refused the account');
  });

  it('creates once an account an earlier try created and linked before it stopped at another', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    const choices = [
      { uid: 'uid-1', patch: { accountId: 'new' } },
      { uid: 'uid-2', patch: { accountId: 'new' } },
    ];
    api.accounts.create
      .mockResolvedValueOnce({ id: 'wf-a', name: 'Demo Bank JANE DOE' })
      .mockRejectedValueOnce(new Error('Wealthfolio refused the account'))
      .mockResolvedValueOnce({ id: 'wf-b', name: 'Demo Bank JANE DOE CARD' });

    await act(() => link(result.current, 'sess-1', choices));
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    await act(() => link(result.current, 'sess-1', choices));

    expect(api.accounts.create).toHaveBeenCalledTimes(3);
    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-a', 'wf-b']);
    expect(result.current.view).toBe('overview');
  });

  it('keeps the bank on Back, its accounts to link, and tells it on the overview', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));

    act(() => result.current.leaveFoundAccounts('sess-1'));

    expect(result.current.view).toBe('overview');
    expect(result.current.arrival).toMatchObject({ kind: 'connected', linked: 0, toLink: 1 });
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']);
  });

  it('forgets what a sign-in brought at the next sync the user starts', async () => {
    const { ctx, api } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    act(() => result.current.leaveFoundAccounts('sess-1'));
    expect(result.current.arrival).toBeDefined();

    await act(() => result.current.sync({}, 'manual'));

    expect(result.current.arrival).toBeUndefined();
  });

  it('ends the sign-in on screen when the user cancels it: its answer connects nothing afterwards', async () => {
    const startRedirectFlow = vi.fn(() => new Promise(() => {}));
    const { ctx, api, data } = makeCtx({ navigation: { startRedirectFlow } });
    data.set('eb-redirect-url', 'https://example.com/wf-callback');
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).not.toBe(''));
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.flow).toEqual({ step: 'signIn' });
    const { state } = startAuth.mock.calls[0][0] as { state: string };

    await act(() => result.current.cancelSignIn());

    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.authUrl).toBeUndefined();
    expect(JSON.parse(data.get('eb-canceled')!)).toEqual([state]);
    expect(data.has(`eb-pending:${state}`)).toBe(false);
    await act(() => result.current.submitReturnUrl(`https://example.com/wf-callback?code=c&state=${state}`));
    expect(createSession).not.toHaveBeenCalled();
    expect(stored(data)).toEqual([]);
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('follows the found accounts to the consent another tab renewed, and tells it', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));

    data.set('eb-connections', JSON.stringify([{ ...stored(data)[0], sessionId: 'sess-2' }]));
    await act(() => result.current.reload());

    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-2' });
    expect(api.toast.warning).toHaveBeenCalledWith(
      'The consent for Demo Bank was renewed in another tab, so nothing was changed: check the new consent, then make your change again if you still want to.',
    );
  });

  it('goes back to the choice of a bank once another tab removed it, and forgets what it brought', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    act(() => result.current.leaveFoundAccounts('sess-1'));
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-1' }));

    data.set('eb-connections', '[]');
    await act(() => result.current.reload());

    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.arrival).toBeUndefined();
    expect(api.toast.warning).toHaveBeenCalledWith('Demo Bank was removed in another tab, so nothing was changed.');
  });

  it('goes back to the choice of a bank when a sign-in cannot start and none is on screen', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-redirect-url', RELAY);
    startAuth.mockRejectedValueOnce(new Error('Enable Banking is down'));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));

    await act(() => result.current.connect(DEMO));

    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.authBank).toBeUndefined();
    expect(api.toast.error).toHaveBeenCalledWith('Enable Banking is down');
  });

  it('shows a refusal read on load on Add a bank, with a new sign-in to the same bank', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 's', DEMO);

    const { result } = renderHook(() => useBankSync(ctx, '?error=access_denied&state=s'));

    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'connecting' });
    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.authBank).toEqual(DEMO);
    expect(result.current.canReopen).toBe(true);
  });

  it('reads the countries of the application once, and each country banks once, until new credentials are saved', async () => {
    const { ctx } = makeCtx();
    listAspsps.mockResolvedValue([{ name: 'Demo Bank', country: 'FR' }]);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    expect(await result.current.loadCountries()).toEqual(['FR', 'DE']);
    expect(await result.current.loadCountries()).toEqual(['FR', 'DE']);
    expect(await result.current.loadBanks('FR')).toEqual([{ name: 'Demo Bank', country: 'FR' }]);
    expect(await result.current.loadBanks('FR')).toEqual([{ name: 'Demo Bank', country: 'FR' }]);
    expect(getApplication).toHaveBeenCalledTimes(1);
    expect(listAspsps).toHaveBeenCalledTimes(1);

    await act(async () => void (await result.current.saveCredentials({ appId: 'app-id', privateKey: 'pem' })));
    await result.current.loadCountries();
    await result.current.loadBanks('FR');
    expect(getApplication).toHaveBeenCalledTimes(2);
    expect(listAspsps).toHaveBeenCalledTimes(2);
  });

  it('asks again after a failed read, which it does not keep', async () => {
    const { ctx } = makeCtx();
    getApplication.mockRejectedValueOnce(new Error('Enable Banking is down'));
    listAspsps.mockRejectedValueOnce(new Error('Enable Banking is down'));
    listAspsps.mockResolvedValue([]);
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await expect(result.current.loadCountries()).rejects.toThrow('Enable Banking is down');
    await expect(result.current.loadCountries()).resolves.toEqual(['FR', 'DE']);
    await expect(result.current.loadBanks('FR')).rejects.toThrow('Enable Banking is down');
    await expect(result.current.loadBanks('FR')).resolves.toEqual([]);
  });
});

describe('useBankSync: the bank flow at its edges', () => {
  const SESSION = {
    session_id: 'sess-1',
    access: { valid_until: '2027-03-01T00:00:00Z' },
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
  };
  const quietSync = () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) });
  const BEFORE: Connection = {
    ...BANK_A,
    aspsp: DEMO,
    accounts: [{ uid: 'old-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' }],
  };

  /** A renewal answered on load, which the overview tells. */
  async function renewedOnLoad(session: object = SESSION) {
    const made = makeCtx();
    made.data.set('eb-connections', JSON.stringify([BEFORE]));
    made.data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
    await savePending(made.api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce(session);
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '?code=c&state=s', visit), {
      initialProps: { visit: {} as object },
    });
    await waitFor(() => expect(hook.result.current.arrival).toMatchObject({ kind: 'renewed' }));
    return { ...made, ...hook };
  }

  /** A desktop host whose redirect flow never answers, with a saved return address. */
  async function signingIn(connections: Connection[] = []) {
    const made = makeCtx({ navigation: { startRedirectFlow: vi.fn(() => new Promise(() => {})) } });
    made.data.set('eb-redirect-url', RELAY);
    if (connections.length) made.data.set('eb-connections', JSON.stringify(connections));
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?sessionid=${state}`,
    }));
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    if (connections.length)
      await waitFor(() => expect(hook.result.current.connections).toHaveLength(connections.length));
    return { ...made, ...hook };
  }
  const states = () => startAuth.mock.calls.map(([call]) => (call as { state: string }).state);

  it('forgets what a sign-in brought on leaving the overview, not when a dialog opens over it', async () => {
    const { result } = await renewedOnLoad();

    act(() => result.current.setDialog({ kind: 'bank', sessionId: 'sess-1' }));
    expect(result.current.arrival).toBeDefined();
    act(() => result.current.setView('settings'));

    expect(result.current.arrival).toBeUndefined();
  });

  it('forgets what a sign-in brought when Wealthfolio shows the page again', async () => {
    const { result, rerender } = await renewedOnLoad();

    rerender({ visit: {} });

    expect(result.current.arrival).toBeUndefined();
  });

  it('forgets what a sign-in brought once an auto sync pass ran', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-13T10:00:00Z') });
    try {
      const { result, api } = await renewedOnLoad();

      await act(() =>
        autoSyncIfDue({
          storage: api.storage,
          createSyncDeps: async () => quietSync() as never,
          now: Date.now,
          log: vi.fn(),
        }),
      );

      await waitFor(() => expect(result.current.arrival).toBeUndefined());
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts again what is left to link once an account is linked from Manage bank', async () => {
    const { result } = await renewedOnLoad({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    expect(result.current.arrival).toMatchObject({ linked: 1, toLink: 1 });

    await act(() => save(result.current, 'sess-1', 'uid-2', { accountId: 'wf-2' }));

    expect(result.current.arrival).toMatchObject({ kind: 'renewed', linked: 2, toLink: 0 });
  });

  it('keeps each page to its own sign-ins: Cancel on Add a bank leaves a renewal started on Renew', async () => {
    const { result, data } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });

    act(() => result.current.setView('add'));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(result.current.authBank?.name).toBe('Other Bank'));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.flow).toEqual({ step: 'signIn' });
    await act(() => result.current.cancelSignIn());

    const [renewal, other] = states();
    expect(JSON.parse(data.get('eb-canceled')!)).toEqual([other]);
    expect(data.has(`eb-pending:${renewal}`)).toBe(true);
  });

  it('does not let a cancel still writing clear the sign-in started after it', async () => {
    const { result, api } = await signingIn();
    act(() => result.current.setView('add'));
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    void result.current.connect(DEMO);
    await waitFor(() => expect(states()).toHaveLength(2));
    await waitFor(() => expect(api.storage.set).toHaveBeenCalledWith(`eb-pending:${states()[1]}`, expect.any(String)));
    // The first cancellation record waits, as on a slow host.
    const write = api.storage.set.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let holding = true;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-canceled' && holding) {
        holding = false;
        await held;
      }
      return write(key, value);
    });

    let canceling: Promise<void> = Promise.resolve();
    act(() => {
      canceling = result.current.cancelSignIn();
    });
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(states()).toHaveLength(3));
    await act(async () => release());
    await act(() => canceling);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));

    expect(result.current.authBank?.name).toBe('Other Bank');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('closes Manage bank when a renewal stops on Renew', async () => {
    const { result } = await signingIn([BEFORE]);
    act(() => result.current.setDialog({ kind: 'bank', sessionId: BEFORE.sessionId }));
    await savePending(result.current.api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=s`));

    expect(result.current.flow).toEqual({ step: 'noAccounts', bank: DEMO, renewal: true });
    expect(result.current.view).toBe('renew');
    expect(result.current.dialog).toBeNull();
  });

  it('keeps the sign-in of a listed bank on Add a bank while its session opens, so a failure can be retried', async () => {
    const { result } = await signingIn([BEFORE]);
    act(() => result.current.setView('add'));
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [state] = states();
    let refuse = (_e: Error) => {};
    createSession.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));

    let submitting: Promise<boolean> = Promise.resolve(true);
    act(() => {
      submitting = result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`);
    });
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    expect(result.current.view).toBe('add');
    await act(async () => refuse(new Error('Enable Banking is down')));

    await expect(submitting).resolves.toBe(false);
    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('tells a renewal stop as one even when the list was not read yet when the answer came', async () => {
    const made = makeCtx({ holdFirstConnectionsRead: true });
    made.data.set('eb-connections', JSON.stringify([BEFORE]));
    await savePending(made.api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);
    try {
      const { result } = renderHook(() => useBankSync(made.ctx, '?code=c&state=s'));

      await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'noAccounts' }));
      expect(result.current.flow).toEqual({ step: 'noAccounts', bank: DEMO, renewal: true });
    } finally {
      made.release();
    }
  });

  it('logs a bank that sent no account, and records it for a tab still waiting for that sign-in', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'noAccounts' }));
    await waitFor(() => expect(data.get('eb-refused')).toBeDefined());
    expect(log(data)[0]).toMatchObject({
      ok: false,
      title: 'Bank sign-in failed',
      detail: 'Demo Bank sent no account',
    });
    expect(JSON.parse(data.get('eb-refused')!)).toEqual([{ state: 's', error: SIGN_IN_STOPPED.noAccounts }]);
  });

  it('records a bank that sent no account for a tab still waiting, even when the log cannot be written', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);
    const set = api.storage.set.getMockImplementation()!;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-sync-log') throw new Error('Storage is full');
      return set(key, value);
    });

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    await waitFor(() => expect(result.current.flow).toMatchObject({ step: 'noAccounts' }));
    await waitFor(() =>
      expect(JSON.parse(data.get('eb-refused') ?? '[]')).toEqual([{ state: 's', error: SIGN_IN_STOPPED.noAccounts }]),
    );
  });

  it.each(['noAccounts', 'unreadable'] as const)(
    'shows on the tab still waiting the stop %s of another one',
    async (step) => {
      const openExternal = vi.fn().mockResolvedValue(undefined);
      const made = makeCtx({ navigation: { openExternal } });
      made.data.set('eb-redirect-url', RELAY);
      startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
      const { result } = renderHook(() => useBankSync(made.ctx, ''));
      await waitFor(() => expect(result.current.redirectUrl).toBe(RELAY));
      act(() => result.current.setView('add'));
      await act(() => result.current.connect(DEMO));
      expect(result.current.authStatus).toBe('opened');
      const [state] = states();

      made.data.set('eb-refused', JSON.stringify([{ state, error: SIGN_IN_STOPPED[step] }]));
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(result.current.flow).toEqual({ step, bank: DEMO, renewal: false });
      expect(result.current.view).toBe('add');
      expect(result.current.authStatus).toBeUndefined();
    },
  );

  it('tells the linked accounts a renewal lost there even when this tab read the new list first', async () => {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: { openExternal } });
    const before: Connection = {
      ...BEFORE,
      accounts: [
        { uid: 'old-1', name: 'JANE DOE', currency: 'EUR', iban: 'FR1', accountId: 'wf-1' },
        { uid: 'old-2', name: 'JANE DOE CARD', currency: 'EUR', iban: 'FR2', accountId: 'wf-2' },
      ],
    };
    made.data.set('eb-redirect-url', RELAY);
    made.data.set('eb-connections', JSON.stringify([before]));
    startAuth.mockResolvedValue({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=abc' });
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    await act(() => result.current.connect(DEMO));
    const [state] = states();
    const focus = () =>
      act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    // The other tab saved the renewal, which this tab reads before the record of the sign-in.
    const renewed = { ...before, sessionId: 'sess-other', accounts: [{ ...before.accounts[0], uid: 'new-1' }] };
    made.data.set('eb-connections', JSON.stringify([renewed]));
    await focus();
    expect(result.current.connections.map((c) => c.sessionId)).toEqual(['sess-other']);

    made.data.set('eb-connected', JSON.stringify([state]));
    await focus();

    expect(result.current.arrival).toMatchObject({ kind: 'renewed', lost: [before.accounts[1]] });
  });

  it('leaves the user where they went while the found accounts are saved, and says the save is under way', async () => {
    const { ctx, api } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    let create = () => {};
    api.accounts.create.mockImplementationOnce(
      (payload: { name: string }) =>
        new Promise((resolve) => (create = () => resolve({ id: 'wf-new', name: payload.name }))),
    );

    let linking: Promise<unknown> = Promise.resolve();
    act(() => {
      linking = link(result.current, 'sess-1', [{ uid: 'uid-1', patch: { accountId: 'new', name: 'X' } }]);
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalled());
    expect(result.current.linking).toBe('sess-1');
    act(() => result.current.setView('settings'));
    await act(async () => create());
    await act(() => linking);

    expect(result.current.view).toBe('settings');
    expect(result.current.linking).toBeUndefined();
  });

  it('saves the date changed for an account an earlier try created, without creating it again', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    api.accounts.create
      .mockResolvedValueOnce({ id: 'wf-a', name: 'Demo Bank JANE DOE' })
      .mockRejectedValueOnce(new Error('Wealthfolio refused the account'));
    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'new' } },
        { uid: 'uid-2', patch: { accountId: 'new' } },
      ]),
    );

    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'new', importFrom: '2026-11-01' } },
        { uid: 'uid-2', patch: { ignored: true } },
      ]),
    );

    expect(api.accounts.create).toHaveBeenCalledTimes(2);
    expect(stored(data)[0].accounts[0]).toMatchObject({ accountId: 'wf-a', importFrom: '2026-11-01' });
  });

  it('gives the account it created the rest of its choice, never one linked elsewhere while it was saved', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    api.accounts.create
      .mockResolvedValueOnce({ id: 'wf-a', name: 'Demo Bank JANE DOE' })
      .mockRejectedValueOnce(new Error('Wealthfolio refused the account'));
    // Another tab links the account to an existing one while Spending is read after the save.
    api.spending.getContext.mockImplementationOnce(async () => {
      await updateConnections(api.storage, (list) => updateAccount(list, 'sess-1', 'uid-1', { accountId: 'wf-1' }));
      return null;
    });
    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'new' } },
        { uid: 'uid-2', patch: { accountId: 'new' } },
      ]),
    );

    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'new', importFrom: '2026-11-01' } },
        { uid: 'uid-2', patch: { ignored: true } },
      ]),
    );

    expect(api.accounts.create).toHaveBeenCalledTimes(2);
    expect(stored(data)[0].accounts[0]).toMatchObject({ accountId: 'wf-a', importFrom: '2026-11-01' });
  });

  /** A bank of three accounts to link, on its found accounts. */
  const threeToLink = async () => {
    const made = makeCtx();
    syncDeps = quietSync();
    const accounts = ['a-1', 'a-2', 'a-3'].map((uid) => ({ uid, name: uid, currency: 'EUR' }));
    made.data.set('eb-connections', JSON.stringify([{ ...BANK_A, accounts }]));
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    return { ...made, result };
  };

  it('leaves the account an earlier try created to its bank account when another one is linked to it too', async () => {
    const { result, api, data } = await threeToLink();
    const refused = new Error('Wealthfolio refused the account');
    api.accounts.create
      .mockResolvedValueOnce({ id: 'wf-a', name: 'First' })
      .mockRejectedValueOnce(refused)
      .mockRejectedValueOnce(refused);
    const create = { accountId: 'new' };
    await act(() =>
      link(
        result.current,
        'sess-a',
        ['a-1', 'a-2'].map((uid) => ({ uid, patch: create })),
      ),
    );
    const choices = [
      { uid: 'a-1', patch: create },
      { uid: 'a-2', patch: { accountId: 'wf-a' } },
      { uid: 'a-3', patch: create },
    ];
    await act(() => link(result.current, 'sess-a', choices));

    await act(() => link(result.current, 'sess-a', choices));

    expect(api.accounts.create).toHaveBeenCalledTimes(4);
    expect(stored(data)[0].accounts.map((a) => a.accountId)).toEqual(['wf-a', 'wf-a', 'wf-new']);
  });

  it.each(['before', 'while'])(
    'tells the other choices left unsaved by an account changed elsewhere %s the choices are saved',
    async (when) => {
      const { result, api, data } = await threeToLink();
      const change = () =>
        updateConnections(api.storage, (list) => updateAccount(list, 'sess-a', 'a-2', { accountId: 'wf-9' }));
      const choices = [
        { uid: 'a-1', patch: { accountId: 'wf-1' } },
        { uid: 'a-2', patch: { accountId: 'wf-2' } },
        { uid: 'a-3', patch: { accountId: 'wf-3' } },
      ];
      const app = result.current;
      if (when === 'before')
        data.set('eb-connections', JSON.stringify(updateAccount(stored(data), 'sess-a', 'a-2', { accountId: 'wf-9' })));
      else
        api.spending.getContext.mockImplementationOnce(async () => {
          await change();
          return null;
        });

      let outcome: unknown;
      await act(async () => {
        outcome = await link(app, 'sess-a', choices);
      });

      expect(outcome).toMatchObject({
        outcome: 'changed',
        uid: 'a-2',
        others: when === 'before' ? ['a-1', 'a-3'] : ['a-3'],
      });
    },
  );

  it('does not count as unsaved a choice that is what is saved already', async () => {
    const { result, data } = await threeToLink();
    data.set('eb-connections', JSON.stringify(updateAccount(stored(data), 'sess-a', 'a-1', { accountId: 'wf-1' })));
    await act(() => result.current.linkAccounts('sess-a', []));
    const app = result.current;
    data.set('eb-connections', JSON.stringify(updateAccount(stored(data), 'sess-a', 'a-2', { accountId: 'wf-9' })));

    let outcome: unknown;
    await act(async () => {
      outcome = await link(app, 'sess-a', [
        { uid: 'a-1', patch: { accountId: 'wf-1' } },
        { uid: 'a-2', patch: { accountId: 'wf-2' } },
      ]);
    });

    expect(outcome).toMatchObject({ outcome: 'changed', uid: 'a-2', others: [] });
  });

  it('creates again on a retry the account an earlier try created, deleted in Wealthfolio since', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.connections).toHaveLength(1));
    api.accounts.create
      .mockResolvedValueOnce({ id: 'wf-a', name: 'First' })
      .mockRejectedValueOnce(new Error('Wealthfolio refused the account'));
    const choices = ['a-1', 'a-2'].map((uid) => ({ uid, patch: { accountId: 'new' } }));
    await act(() => link(result.current, 'sess-a', choices));
    expect(stored(data)[0].accounts[0].accountId).toBe('wf-a');
    api.accounts.getAll.mockResolvedValue([{ id: 'wf-1', name: '', accountType: 'CASH' }]);

    await act(() => link(result.current, 'sess-a', choices.slice(0, 1)));

    expect(api.accounts.create).toHaveBeenCalledTimes(3);
    expect(stored(data)[0].accounts[0].accountId).toBe('wf-new');
  });

  it('opens no linking screen for a new bank removed elsewhere before its sign-in ended', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const write = api.storage.set.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-sync-log') await held;
      return write(key, value);
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    try {
      await waitFor(() => expect(stored(data)).toHaveLength(1));
      data.set('eb-connections', '[]');
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      await waitFor(() => expect(result.current.connections).toEqual([]));
    } finally {
      release();
    }

    await waitFor(() => expect(data.get('eb-connected')).toBeDefined());
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it("keeps another bank's dialog open when a sign-in stops", async () => {
    const { result } = await signingIn([BANK_B]);
    act(() => result.current.setDialog({ kind: 'bank', sessionId: BANK_B.sessionId }));
    await savePending(result.current.api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=s`));

    expect(result.current.flow).toMatchObject({ step: 'noAccounts', renewal: false });
    expect(result.current.dialog).toEqual({ kind: 'bank', sessionId: BANK_B.sessionId });
  });

  it('warns once when another tab renews the bank while its found accounts are saved', async () => {
    const { ctx, api, data } = makeCtx();
    await savePending(api.storage, 's', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    let create = () => {};
    api.accounts.create.mockImplementationOnce(
      (payload: { name: string }) =>
        new Promise((resolve) => (create = () => resolve({ id: 'wf-new', name: payload.name }))),
    );
    let linking: Promise<unknown> = Promise.resolve();
    act(() => {
      linking = link(result.current, 'sess-1', [{ uid: 'uid-1', patch: { accountId: 'new', name: 'X' } }]);
    });
    await waitFor(() => expect(api.accounts.create).toHaveBeenCalled());

    data.set('eb-connections', JSON.stringify([{ ...stored(data)[0], sessionId: 'sess-2' }]));
    await act(() => result.current.reload());
    await act(async () => create());
    await act(() => linking);

    expect(api.toast.warning).toHaveBeenCalledTimes(1);
  });

  it('keeps Add a bank on a sign-in still starting when another bank is removed', async () => {
    const { result } = await signingIn([BANK_B]);
    act(() => result.current.setView('add'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect(DEMO);
    await waitFor(() => expect(startAuth).toHaveBeenCalled());
    deleteSession.mockResolvedValue(undefined);

    await act(() => result.current.removeBank(BANK_B.sessionId));

    expect(result.current.flow).toEqual({ step: 'signIn' });
    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=x' }));
  });

  it('cancels the bank starting on Add a bank, not the renewal shown before it', async () => {
    const { result, data } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [renewal] = states();
    act(() => result.current.setView('add'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    await act(() => result.current.cancelSignIn());
    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=other' }));

    expect(data.has(`eb-pending:${renewal}`)).toBe(true);
    expect(result.current.authUrl).toContain(renewal);
    expect(result.current.authBank?.name).toBe('Demo Bank');
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('creates the account asked on a retry for one an earlier try linked to an existing account', async () => {
    const { ctx, api, data } = makeCtx();
    syncDeps = quietSync();
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    api.accounts.create.mockRejectedValueOnce(new Error('Wealthfolio refused the account'));
    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'wf-1' } },
        { uid: 'uid-2', patch: { accountId: 'new' } },
      ]),
    );

    await act(() =>
      link(result.current, 'sess-1', [
        { uid: 'uid-1', patch: { accountId: 'new', name: 'Fresh' } },
        { uid: 'uid-2', patch: { ignored: true } },
      ]),
    );

    expect(api.accounts.create).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Fresh' }));
    expect(stored(data)[0].accounts[0]).toMatchObject({ accountId: 'wf-new' });
  });

  it('tells the counts of a renewal as they are once its sign-in ends', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([BEFORE]));
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValueOnce({
      ...SESSION,
      accounts: [
        { uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    const write = api.storage.set.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-sync-log') await held;
      return write(key, value);
    });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    try {
      await waitFor(() => expect(stored(data)[0]?.sessionId).toBe('sess-1'));
      await act(() => save(result.current, 'sess-1', 'uid-2', { accountId: 'wf-2' }));
    } finally {
      release();
    }

    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed', linked: 2, toLink: 0 }));
  });

  it("ends Add a bank's own sign-in too when Cancel finds a renewal starting from the overview", async () => {
    const { result, data } = await signingIn([BEFORE]);
    act(() => result.current.setView('add'));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [own] = states();
    act(() => result.current.setView('overview'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect(DEMO);
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    act(() => result.current.setView('add'));

    await act(() => result.current.cancelSignIn());
    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=renewal' }));

    expect(JSON.parse(data.get('eb-canceled')!)).toContain(own);
    expect(result.current.authUrl).toBeUndefined();
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('goes back to the choice of a bank when its sign-in cannot start while a renewal shows elsewhere', async () => {
    const { result } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    act(() => result.current.setView('add'));
    startAuth.mockRejectedValueOnce(new Error('Enable Banking is down'));

    await act(() => result.current.connect({ name: 'Other Bank', country: 'FR' }));

    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.authBank?.name).toBe('Demo Bank');
  });

  it('shows the sign-in of Add a bank once ready, even after a renewal finished while it started', async () => {
    const { result } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [renewal] = states();
    act(() => result.current.setView('add'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${renewal}`));
    expect(result.current.arrival).toMatchObject({ kind: 'renewed' });
    expect(result.current.view).toBe('add');

    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=other' }));

    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.authBank?.name).toBe('Other Bank');
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.view).toBe('add');
  });

  it('lands a renewal on the overview over a sign-in of Add a bank that the bank refused', async () => {
    const { result } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    act(() => result.current.setView('add'));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(result.current.authBank?.name).toBe('Other Bank'));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [renewal, other] = states();
    await act(() => result.current.submitReturnUrl(`${RELAY}?error=access_denied&state=${other}`));
    expect(result.current.authStatus).toBe('refused');

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${renewal}`));

    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('leaves the user where they went when a renewal finishes while a sign-in of Add a bank starts', async () => {
    const { result } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [renewal] = states();
    act(() => result.current.setView('add'));
    let start = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    void result.current.connect({ name: 'Other Bank', country: 'FR' });
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    act(() => result.current.setView('settings'));
    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${renewal}`));
    expect(result.current.view).toBe('settings');

    await act(async () => start({ url: 'https://tilisy.enablebanking.com/ais/start?sessionid=other' }));

    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.view).toBe('settings');
  });

  it('keeps the user on Settings when a new bank answers, with its accounts to link on the overview', async () => {
    const { result } = await signingIn();
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [state] = states();
    const seen: string[] = [];
    act(() => result.current.setView('settings'));
    createSession.mockImplementationOnce(async () => {
      seen.push(result.current.view);
      return SESSION;
    });

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));

    expect(seen).toEqual(['settings']);
    expect(result.current.view).toBe('settings');
    expect(result.current.connections).toHaveLength(1);
    // Add a bank starts afresh: its sign-in is over.
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('leaves no wheel on Add a bank when its answer lands while the user is on Settings', async () => {
    const { result } = await signingIn();
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [state] = states();
    act(() => result.current.setView('add'));
    let open = () => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = () => resolve(SESSION))));
    const answered = result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`);
    await waitFor(() => expect(result.current.flow.step).toBe('connecting'));
    act(() => result.current.setView('settings'));

    await act(async () => {
      open();
      await answered;
    });

    expect(result.current.view).toBe('settings');
    expect(result.current.connections).toHaveLength(1);
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('tells a renewal in the band once the user leaves Settings', async () => {
    const { result } = await signingIn([BEFORE]);
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [state] = states();
    act(() => result.current.setView('settings'));

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    expect(result.current.view).toBe('settings');
    act(() => result.current.setView('overview'));

    expect(result.current.arrival).toMatchObject({ kind: 'renewed' });
  });

  it('tells a stop by a toast on Settings', async () => {
    const { result, api } = await signingIn();
    void result.current.connect(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const [state] = states();
    act(() => result.current.setView('settings'));
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));

    expect(result.current.view).toBe('settings');
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('logs nothing, and tells nothing imported, when the sync found no account to sync', async () => {
    const { ctx, data, api } = makeCtx();
    syncDeps = quietSync();
    const { result } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(result.current.configured).toBe(true));

    await act(() => result.current.sync({ sessionId: 'gone' }, 'manual', { keepArrival: true, first: true }));

    expect(data.has('eb-sync-log')).toBe(false);
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(result.current.busy).toBeNull();
  });

  it('reads the countries again after an empty answer, and after a check of the saved credentials', async () => {
    const { ctx } = makeCtx();
    getApplication.mockResolvedValueOnce({ ...APPLICATION, countries: [] });
    const { result } = renderHook(() => useBankSync(ctx, ''));

    await expect(result.current.loadCountries()).resolves.toEqual([]);
    await expect(result.current.loadCountries()).resolves.toEqual(['FR', 'DE']);
    await act(() => result.current.checkSavedCredentials());
    await expect(result.current.loadCountries()).resolves.toEqual(['FR', 'DE']);

    expect(getApplication).toHaveBeenCalledTimes(3);
  });
});

describe('useBankSync: the Renew page', () => {
  const RENEWED: Connection = {
    ...BANK_A,
    aspsp: DEMO,
    accounts: [{ uid: 'old-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' }],
  };
  const SESSION = {
    session_id: 'sess-1',
    access: { valid_until: '2027-03-01T00:00:00Z' },
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
  };
  const spent = () => new ApiError({ status: 422, method: 'POST', path: '/sessions', apiMessage: 'Code already used' });
  const states = () => startAuth.mock.calls.map(([call]) => (call as { state: string }).state);

  /**
   * Demo Bank listed. By default a desktop host whose redirect flow answers only when told; `web` opens the bank in
   * the browser, the answer coming back to another tab.
   */
  async function onOverview({ web = false, host = {} }: { web?: boolean; host?: object } = {}) {
    const answers = new Map<string, (result: object) => void>();
    const startRedirectFlow = vi.fn(
      ({ state }: { state: string }) => new Promise<object>((resolve) => answers.set(state, resolve)),
    );
    const openExternal = vi.fn().mockResolvedValue(undefined);
    const made = makeCtx({ navigation: web ? { openExternal } : { startRedirectFlow, ...host } });
    made.data.set('eb-redirect-url', RELAY);
    made.data.set('eb-connections', JSON.stringify([RENEWED]));
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
    }));
    const hook = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    await waitFor(() => expect(hook.result.current.connections).toHaveLength(1));
    return { ...made, ...hook, answers };
  }

  async function renewingHere() {
    const made = await onOverview();
    act(() => void made.result.current.renew('sess-a'));
    await waitFor(() => expect(made.result.current.authStatus).toBe('waiting'));
    return { ...made, state: states()[0] };
  }

  async function renewingInBrowser() {
    const made = await onOverview({ web: true });
    await act(() => made.result.current.renew('sess-a'));
    expect(made.result.current.authStatus).toBe('opened');
    return { ...made, state: states()[0] };
  }

  const comeBack = () =>
    act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

  it('opens at the wait for the bank, over no dialog, from any Renew of the overview', async () => {
    const { result } = await onOverview();
    act(() => result.current.setDialog({ kind: 'bank', sessionId: 'sess-a' }));

    act(() => void result.current.renew('sess-a'));

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.dialog).toBeNull();
    expect(result.current.authBank).toEqual(DEMO);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(startAuth).toHaveBeenCalledWith(expect.objectContaining({ aspsp: expect.objectContaining(DEMO) }));
  });

  it('opens on Renew from Add a bank too, for the bank already connected chosen there', async () => {
    const { result } = await onOverview();
    act(() => result.current.setView('add'));

    act(() => void result.current.renew('sess-a'));

    expect(result.current.view).toBe('renew');
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.view).toBe('renew');
    await act(() => result.current.cancelSignIn());
    expect(result.current.view).toBe('overview');
  });

  it('ends its wait when the user comes back from another tab that gave its sign-in up', async () => {
    const { result, api, state } = await renewingInBrowser();

    await cancelPending(api.storage, state);
    await comeBack();

    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.authUrl).toBeUndefined();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('ends a new sign-in to the bank still starting once its renewal lands, which never opens the bank', async () => {
    const { result, data, answers, state } = await renewingHere();
    let ready = (_value: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (ready = resolve)));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    const again = states()[1];

    await act(async () => answers.get(state)!({ code: 'c', state }));
    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed', bank: 'Demo Bank' }));
    expect(result.current.view).toBe('overview');

    await act(async () => ready({ url: 'https://tilisy.enablebanking.com/ais/start?again' }));
    expect(answers.has(again)).toBe(false);
    expect(result.current.authUrl).toBeUndefined();
    expect(result.current.view).toBe('overview');
    await waitFor(() => expect(data.has(`eb-pending:${again}`)).toBe(false));
  });

  it('lands on the overview once the bank answers here, the band telling the renewal', async () => {
    const { result, answers, state } = await renewingHere();

    await act(async () => answers.get(state)!({ code: 'c', state }));

    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed', bank: 'Demo Bank' }));
    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('lands on the overview once another tab finished the renewal', async () => {
    const { result, data, state } = await renewingInBrowser();
    data.set('eb-connections', JSON.stringify([{ ...RENEWED, sessionId: 'sess-other' }]));
    data.delete(`eb-pending:${state}`);
    data.set('eb-connected', JSON.stringify([state]));

    await comeBack();

    expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-other' });
    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('tells a renewal another tab finished even when a third gave its sign-in up meanwhile', async () => {
    const { result, data, state } = await renewingInBrowser();
    data.set('eb-connections', JSON.stringify([{ ...RENEWED, sessionId: 'sess-other' }]));
    data.delete(`eb-pending:${state}`);
    data.set('eb-connected', JSON.stringify([state]));
    data.set('eb-canceled', JSON.stringify([state]));

    await comeBack();

    expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-other' });
    expect(result.current.view).toBe('overview');
  });

  it('ends a wait the host still holds once another tab gave its sign-in up, and its late answer says nothing', async () => {
    const { result, api, answers, state } = await renewingHere();
    expect(result.current.authStatus).toBe('waiting');

    await cancelPending(api.storage, state);
    await comeBack();

    expect(result.current.view).toBe('overview');
    expect(result.current.authUrl).toBeUndefined();
    await act(async () => answers.get(state)!({ code: 'c', state }));
    expect(createSession).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(result.current.view).toBe('overview');
  });

  it('says nothing when the user cancels the renewal as its answer is being read', async () => {
    const { result, api, answers, state } = await renewingHere();
    const get = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let reading = false;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === `eb-pending:${state}`) {
        reading = true;
        await gate;
      }
      return get(key);
    });
    try {
      await act(async () => answers.get(state)!({ code: 'c', state }));
      await waitFor(() => expect(reading).toBe(true));
      await act(() => result.current.cancelSignIn());
    } finally {
      await act(async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }

    expect(result.current.view).toBe('overview');
    expect(createSession).not.toHaveBeenCalled();
    for (const toast of Object.values(api.toast)) expect(toast).not.toHaveBeenCalled();
  });

  describe('once another tab removed its bank', () => {
    /** What the other tab leaves in storage. */
    const removedThere = async ({ api, data, state }: { state: string } & ReturnType<typeof makeCtx>) => {
      data.set('eb-connections', '[]');
      await cancelPending(api.storage, state);
    };
    /** Nothing left to wait for: the overview, without the bank. */
    const over = (result: { current: BankSync }) => {
      expect(result.current.view).toBe('overview');
      expect(result.current.flow).toEqual({ step: 'choose' });
      expect(result.current.authUrl).toBeUndefined();
      expect(result.current.authStatus).toBeUndefined();
      expect(result.current.waiting).toEqual([]);
    };

    it.each([
      ['its own return page', { getRedirectUri: async () => RELAY }],
      ['the desktop app', {}],
    ])('leaves its wait as the answer comes back from %s, says why once, and connects nothing', async (_mode, host) => {
      const made = await onOverview({ host });
      act(() => void made.result.current.renew('sess-a'));
      await waitFor(() => expect(made.result.current.authStatus).toBe('waiting'));
      const [state] = states();
      const { result, api, data, answers } = made;
      await removedThere({ ...made, state });

      await act(async () => answers.get(state)!({ code: 'c', state }));

      await waitFor(() => expect(api.toast.error).toHaveBeenCalled());
      over(result);
      await comeBack();
      over(result);
      expect(result.current.connections).toEqual([]);
      expect(createSession).not.toHaveBeenCalled();
      expect(stored(data)).toEqual([]);
      expect(log(data)).toEqual([]);
      expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
      expect(api.toast.warning).not.toHaveBeenCalled();
    });

    it('leaves its wait without a word when the user comes back before the answer', async () => {
      const made = await renewingHere();
      const { result, api, answers, state } = made;
      await removedThere(made);

      await comeBack();
      over(result);
      await act(async () => answers.get(state)!({ code: 'c', state }));

      over(result);
      expect(createSession).not.toHaveBeenCalled();
      for (const toast of Object.values(api.toast)) expect(toast).not.toHaveBeenCalled();
    });

    it('leaves its wait as the address is pasted there', async () => {
      const made = await renewingInBrowser();
      await removedThere(made);

      await act(async () => {
        await expect(made.result.current.submitReturnUrl(`${RELAY}?code=c&state=${made.state}`)).resolves.toBe(false);
      });

      over(made.result);
      expect(createSession).not.toHaveBeenCalled();
      expect(made.api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
    });

    it('says why all the same when the removal lands right before the answer is spent', async () => {
      const made = await renewingHere();
      const { result, api, answers, state } = made;
      const get = api.storage.get.getMockImplementation()!;
      let reads = 0;
      api.storage.get.mockImplementation(async (key: string) => {
        // The first read tells the bank of the sign-in, the second one takes it out of storage.
        if (key === `eb-pending:${state}` && ++reads === 2) {
          made.data.set('eb-connections', '[]');
          made.data.set('eb-canceled', JSON.stringify([state]));
          made.data.delete(key);
        }
        return get(key);
      });

      await act(async () => answers.get(state)!({ code: 'c', state }));

      await waitFor(() => expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]));
      await comeBack();
      over(result);
      expect(createSession).not.toHaveBeenCalled();
    });

    it('closes the session it was opening meanwhile, even without a record of its sign-in', async () => {
      const { result, api, data, answers, state } = await renewingHere();
      deleteSession.mockResolvedValue(undefined);
      let opened = () => {};
      createSession.mockImplementationOnce(() => new Promise((resolve) => (opened = () => resolve(SESSION))));
      try {
        await act(async () => answers.get(state)!({ code: 'c', state }));
        await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
        data.set('eb-connections', '[]');
      } finally {
        await act(async () => opened());
      }

      await waitFor(() => expect(api.toast.error).toHaveBeenCalled());
      over(result);
      expect(deleteSession.mock.calls).toEqual([['sess-1']]);
      expect(stored(data)).toEqual([]);
      expect(log(data)).toEqual([]);
      expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]);
      expect(api.toast.success).not.toHaveBeenCalled();
    });

    it('does not put its answer back for a new try when Enable Banking fails to open the session meanwhile', async () => {
      const { result, api, data, answers, state } = await renewingHere();
      let refuse = (_error: Error) => {};
      createSession.mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)));
      try {
        await act(async () => answers.get(state)!({ code: 'c', state }));
        await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
        data.set('eb-connections', '[]');
      } finally {
        await act(async () => refuse(new Error('Enable Banking is down')));
      }

      await waitFor(() => expect(api.toast.error.mock.calls).toEqual([[SIGN_IN_ENDED]]));
      expect(data.has(`eb-pending:${state}`)).toBe(false);
      await comeBack();
      over(result);

      await act(async () => {
        await expect(result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`)).resolves.toBe(false);
      });
      expect(createSession).toHaveBeenCalledTimes(1);
      expect(stored(data)).toEqual([]);
    });

    it('ends the wait of the tab that started the renewal when a third one was opening its session', async () => {
      const { ctx, result, data, state } = await renewingInBrowser();
      deleteSession.mockResolvedValue(undefined);
      let opened = () => {};
      createSession.mockImplementationOnce(() => new Promise((resolve) => (opened = () => resolve(SESSION))));
      renderHook(() => useBankSync(ctx, `?code=c&state=${state}`));
      try {
        await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
        data.set('eb-connections', '[]');
      } finally {
        await act(async () => opened());
      }
      await waitFor(() => expect(deleteSession).toHaveBeenCalledWith('sess-1'));
      expect(result.current.authStatus).toBe('opened');

      await comeBack();

      over(result);
      expect(stored(data)).toEqual([]);
    });

    it('connects the bank again when its renewal started after the removal, over a list not read again yet', async () => {
      const { result, api, data, answers } = await onOverview();
      data.set('eb-connections', '[]');
      act(() => void result.current.renew('sess-a'));
      await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
      const [state] = states();

      await act(async () => answers.get(state)!({ code: 'c', state }));

      await waitFor(() => expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1']));
      expect(api.toast.error).not.toHaveBeenCalled();
    });
  });

  it('shows a bank that sent no account on Renew, with no other bank to choose', async () => {
    const { result, state } = await renewingHere();
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'noAccounts', bank: DEMO, renewal: true });
  });

  it('shows on Renew a stop another tab met after the answer', async () => {
    const { result, data, state } = await renewingInBrowser();
    data.delete(`eb-pending:${state}`);
    data.set('eb-refused', JSON.stringify([{ state, error: SIGN_IN_STOPPED.notSaved }]));

    await comeBack();

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'notSaved', bank: DEMO, renewal: true });
  });

  it('keeps a refusal of the bank on Renew, with a new try', async () => {
    const { result, answers, state } = await renewingHere();

    await act(async () => answers.get(state)!({ error: 'access_denied', state }));

    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.canReopen).toBe(true);
  });

  it('shows on Renew a refusal another tab got', async () => {
    const { result, data, state } = await renewingInBrowser();
    data.set('eb-refused', JSON.stringify([{ state, error: 'access_denied' }]));

    await comeBack();

    expect(result.current.authStatus).toBe('refused');
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('shows a refusal for a bank already listed on Renew, read on load or pasted on the overview', async () => {
    const pasted = await onOverview();
    await savePending(pasted.api.storage, 's', DEMO);
    await act(() => pasted.result.current.submitReturnUrl(`${RELAY}?error=access_denied&state=s`));
    expect(pasted.result.current.view).toBe('renew');
    expect(pasted.result.current.flow).toEqual({ step: 'signIn' });
    expect(pasted.result.current.authStatus).toBe('refused');
    expect(pasted.result.current.authBank).toEqual(DEMO);
    cleanup();

    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([RENEWED]));
    await savePending(api.storage, 't', DEMO);
    const { result } = renderHook(() => useBankSync(ctx, '?error=access_denied&state=t'));
    expect(result.current.flow).toEqual({ step: 'connecting' });
    await waitFor(() => expect(result.current.authStatus).toBe('refused'));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('goes back to the overview on Cancel, the sign-in ended for good', async () => {
    const { result, data, state } = await renewingHere();

    await act(() => result.current.cancelSignIn());

    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(result.current.authUrl).toBeUndefined();
    expect(JSON.parse(data.get('eb-canceled')!)).toEqual([state]);
    expect(data.has(`eb-pending:${state}`)).toBe(false);
  });

  it('stops on Renew for an answer Enable Banking no longer accepts, without a toast, for other tabs too', async () => {
    const { result, api, data, state } = await renewingHere();
    createSession.mockRejectedValueOnce(spent());

    await expect(act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`))).resolves.toBe(true);

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'spent', bank: DEMO, renewal: true });
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(JSON.parse(data.get('eb-refused')!)).toEqual([{ state, error: SIGN_IN_STOPPED.spent }]);
    expect(api.logger.warn).toHaveBeenCalledWith("Enable Banking POST /sessions refused the bank's answer (422)");
  });

  it('stops on Add a bank for a spent answer of a new bank pasted on the overview', async () => {
    const { result, api } = await onOverview();
    await savePending(api.storage, 's', { name: 'Other Bank', country: 'FR' });
    createSession.mockRejectedValueOnce(spent());

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=s`));

    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'spent', bank: { name: 'Other Bank', country: 'FR' }, renewal: false });
  });

  it('shows on Renew a spent answer another tab met', async () => {
    const { result, data, state } = await renewingInBrowser();
    data.delete(`eb-pending:${state}`);
    data.set('eb-refused', JSON.stringify([{ state, error: SIGN_IN_STOPPED.spent }]));

    await comeBack();

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'spent', bank: DEMO, renewal: true });
  });

  it('shows a renewal answered on load on Renew while its session opens, then the overview', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-connections', JSON.stringify([RENEWED]));
    await savePending(api.storage, 's', DEMO);
    let open = (_session: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));

    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));

    expect(result.current.flow).toEqual({ step: 'connecting' });
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(1));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'connecting', bank: DEMO });
    await act(async () => open(SESSION));
    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed' }));
    expect(result.current.view).toBe('overview');
  });

  it('keeps the found accounts on screen when another new bank answers, that bank left to link', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-redirect-url', RELAY);
    await savePending(api.storage, 's', { name: 'First Bank', country: 'FR' });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    await savePending(api.storage, 't', { name: 'Other Bank', country: 'FR' });
    createSession.mockResolvedValueOnce({ ...SESSION, session_id: 'sess-2' });

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=t`));

    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(stored(data).map((c) => c.sessionId)).toEqual(['sess-1', 'sess-2']);
    expect(result.current.connections[1].accounts[0]).not.toHaveProperty('accountId');
  });

  it('tells a stop by a toast over found accounts on screen', async () => {
    const { ctx, api, data } = makeCtx();
    data.set('eb-redirect-url', RELAY);
    await savePending(api.storage, 's', { name: 'First Bank', country: 'FR' });
    const { result } = renderHook(() => useBankSync(ctx, '?code=c&state=s'));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' }));
    await savePending(api.storage, 't', { name: 'Other Bank', country: 'FR' });
    createSession.mockResolvedValueOnce({ ...SESSION, session_id: 'sess-2', accounts: [] });
    deleteSession.mockResolvedValue(undefined);

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=t`));

    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(api.toast.warning).toHaveBeenCalledWith('Other Bank sent no account');
  });
});

describe('useBankSync: sign-ins left waiting', () => {
  const OTHER = { name: 'Other Bank', country: 'FR' };
  const waiting = (result: { current: BankSync }) => result.current.waiting.map((p) => p.state);

  async function loaded(connections: Connection[] = []) {
    const made = makeCtx({ navigation: { startRedirectFlow: vi.fn(() => new Promise(() => {})) } });
    made.data.set('eb-redirect-url', RELAY);
    if (connections.length) made.data.set('eb-connections', JSON.stringify(connections));
    startAuth.mockImplementation(async ({ state }: { state: string }) => ({
      url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
    }));
    await savePending(made.api.storage, 'left', DEMO, Date.now() - 60_000);
    const hook = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), {
      initialProps: { visit: {} as object },
    });
    await waitFor(() => expect(waiting(hook.result)).toEqual(['left']));
    await waitFor(() => expect(hook.result.current.redirectUrl).toBe(RELAY));
    return { ...made, ...hook };
  }

  it('tells a sign-in left before the addon loaded, read again on focus, on visibility and at each visit', async () => {
    const { result, api, rerender } = await loaded();

    await cancelPending(api.storage, 'left');
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(waiting(result)).toEqual([]);

    await savePending(api.storage, 'next', DEMO);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(waiting(result)).toEqual(['next']);

    await savePending(api.storage, 'third', OTHER);
    rerender({ visit: {} });
    await waitFor(() => expect(waiting(result)).toEqual(['third', 'next']));
  });

  it('reads them once when the focus and the visibility change arrive together', async () => {
    const { api } = await loaded();
    const reads = () => api.storage.get.mock.calls.filter(([key]) => key === 'eb-pending-index').length;
    const before = reads();

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(reads() - before).toBe(1);
  });

  it('never tells a sign-in this tab shows or still starts', async () => {
    const { result } = await loaded();
    act(() => result.current.setView('add'));
    void result.current.connect(OTHER);
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(waiting(result)).toEqual(['left']);
  });

  it('gives up every sign-in waiting, for good', async () => {
    const { result, api, data } = await loaded();
    await savePending(api.storage, 'other', OTHER);
    act(() => result.current.setView('overview'));
    await act(() => result.current.reload());
    expect(waiting(result)).toEqual(['other', 'left']);

    await act(() => result.current.abandonPending());

    expect(waiting(result)).toEqual([]);
    expect(JSON.parse(data.get('eb-canceled')!).sort()).toEqual(['left', 'other']);
  });

  it('reopens a bank already listed on Renew, ending the older sign-ins to it, and another on Add a bank', async () => {
    const { result, data } = await loaded([{ ...BANK_A, aspsp: DEMO }]);

    act(() => void result.current.reopenPending(DEMO));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    await waitFor(() => expect(data.get('eb-canceled')).toBe(JSON.stringify(['left'])));
    expect(waiting(result)).toEqual([]);

    await act(() => result.current.cancelSignIn());
    act(() => void result.current.reopenPending(OTHER));
    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('keeps the older sign-ins to the bank when the new one cannot start', async () => {
    const { result, data, api } = await loaded([{ ...BANK_A, aspsp: DEMO }]);
    startAuth.mockRejectedValueOnce(new Error('Enable Banking is down'));

    await act(() => result.current.reopenPending(DEMO));

    expect(api.toast.error).toHaveBeenCalled();
    expect(result.current.view).toBe('overview');
    expect(data.has('eb-canceled')).toBe(false);
    expect(data.has('eb-pending:left')).toBe(true);
    expect(waiting(result)).toEqual(['left']);
  });

  it('never tells again a sign-in the bank refused, even once its refusal is no longer recorded', async () => {
    const { result, data, api } = await loaded();
    // The log cannot be written, so the refusal is not recorded either.
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-sync-log') throw new Error('disk full');
      data.set(key, value);
    });

    await act(() => result.current.submitReturnUrl(`${RELAY}?error=access_denied&state=left`));

    expect(data.has('eb-refused')).toBe(false);
    // Its bank stays readable, for a new sign-in offered again should the same refusal be read again.
    expect(data.has('eb-pending:left')).toBe(true);
    expect(waiting(result)).toEqual([]);
    expect(result.current.authBank).toEqual(expect.objectContaining(DEMO));
    expect(result.current.canReopen).toBe(true);
  });

  it('finishes a renewal pasted on the overview there, the band telling it', async () => {
    const { result } = await loaded([{ ...BANK_A, aspsp: DEMO }]);
    let open = (_session: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));

    let submitting: Promise<boolean> = Promise.resolve(false);
    act(() => {
      submitting = result.current.submitReturnUrl(`${RELAY}?code=c&state=left`);
    });
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    expect(result.current.view).toBe('overview');
    await act(async () =>
      open({
        session_id: 'sess-1',
        access: { valid_until: '2027-03-01T00:00:00Z' },
        accounts: [{ uid: 'uid-1', name: 'Checking', currency: 'EUR' }],
      }),
    );
    await act(() => submitting);

    expect(result.current.view).toBe('overview');
    expect(result.current.arrival).toMatchObject({ kind: 'renewed', bank: 'Demo Bank' });
    expect(waiting(result)).toEqual([]);
  });

  const pause = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  const refusedForGood = () =>
    new ApiError({ status: 422, method: 'POST', path: '/sessions', apiMessage: 'Code already used' });
  const LISTED: Connection = { ...BANK_A, aspsp: DEMO };
  const SESSION = {
    session_id: 'sess-new',
    access: { valid_until: '2099-01-01T00:00:00Z' },
    accounts: [{ uid: 'uid-new', name: 'Checking', currency: 'EUR' }],
  };

  it.each([
    ['chosen on Add a bank', true],
    ['left waiting on the overview', false],
  ])('renews a new bank %s that another tab connected meanwhile, never a second card', async (_, here) => {
    const { result, data } = await loaded();
    let state = 'left';
    if (here) {
      act(() => result.current.setView('add'));
      act(() => void result.current.connect(DEMO));
      await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
      ({ state } = startAuth.mock.calls.at(-1)![0] as { state: string });
    }
    let open = (_session: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    data.set('eb-connections', JSON.stringify([LISTED]));
    await act(async () => open({ ...SESSION, accounts: [{ ...SESSION.accounts[0], name: 'Checking' }] }));
    await waitFor(() => expect(result.current.arrival).toMatchObject({ kind: 'renewed', sessionId: 'sess-new' }));

    expect(stored(data)).toHaveLength(1);
    expect(stored(data)[0]).toMatchObject({ sessionId: 'sess-new', color: LISTED.color });
    // The link another tab made goes over to the consent that replaces it, which is closed.
    expect(stored(data)[0].accounts[0]).toMatchObject({ uid: 'uid-new', accountId: 'wf-1' });
    expect(deleteSession.mock.calls).toEqual([[LISTED.sessionId]]);
    expect(result.current.view).toBe('overview');
  });

  it('keeps the older sign-in when the one that replaces it is canceled while it starts', async () => {
    const { result, data } = await loaded();
    let answer = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    act(() => void result.current.reopenPending(DEMO));
    await waitFor(() => expect(startAuth).toHaveBeenCalled());

    await act(() => result.current.cancelSignIn());
    await act(async () => answer({ url: 'https://tilisy.enablebanking.com/late' }));
    await pause();

    expect(data.has('eb-pending:left')).toBe(true);
    expect(waiting(result)).toEqual(['left']);
  });

  it('ends every sign-in given up before waiting on storage', async () => {
    const { result, api, data } = await loaded([LISTED]);
    await savePending(api.storage, 'other', OTHER);
    await act(() => result.current.reload());
    expect(waiting(result)).toEqual(['other', 'left']);
    let open = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    const write = api.storage.set.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-canceled') await held;
      return write(key, value);
    });

    try {
      act(() => void result.current.abandonPending());
      await act(async () => open(SESSION));
      await pause();
      expect(stored(data).map((c) => c.sessionId)).toEqual([LISTED.sessionId]);
    } finally {
      release();
      await pause();
    }
  });

  it('stays on the overview while a new bank pasted there opens, then shows its found accounts', async () => {
    const { result } = await loaded();
    let open = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    expect(result.current.view).toBe('overview');

    await act(async () => open(SESSION));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: SESSION.session_id }));
    expect(result.current.view).toBe('add');
  });

  it('leaves a new bank pasted on the overview there when its answer can be tried again', async () => {
    const { result, api } = await loaded();
    createSession.mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
    let done = true;
    await act(async () => void (done = await result.current.submitReturnUrl(`${RELAY}?code=c&state=left`)));

    expect(done).toBe(false);
    expect(api.toast.error).toHaveBeenCalledTimes(1);
    expect(result.current.view).toBe('overview');
    await waitFor(() => expect(waiting(result)).toEqual(['left']));
  });

  it('keeps telling a sign-in whose pasted answer is opening, read again meanwhile, until it ends', async () => {
    const { result } = await loaded([LISTED]);
    let fail = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    act(() => void window.dispatchEvent(new Event('focus')));
    await pause();
    expect(waiting(result)).toEqual(['left']);

    await act(async () => fail(refusedForGood()));
    await waitFor(() => expect(waiting(result)).toEqual([]));
  });

  it.each([
    ['Renew', 'renew', [{ ...BANK_A, aspsp: OTHER }]],
    ['Add a bank', 'add', []],
  ] as const)('only tells an answer refused for good while another sign-in waits on %s', async (_, view, listed) => {
    const { result, api } = await loaded([...listed]);
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const url = result.current.authUrl;
    createSession.mockRejectedValueOnce(refusedForGood());

    await act(async () => void (await result.current.submitReturnUrl(`${RELAY}?code=c&state=left`)));

    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(result.current.view).toBe(view);
    expect(result.current.flow).toEqual({ step: 'signIn' });
    expect(result.current.authStatus).toBe('waiting');
    expect(result.current.authUrl).toBe(url);
  });

  it('only tells an answer refused for good while another sign-in starts, which then shows', async () => {
    const { result, api } = await loaded([{ ...BANK_A, aspsp: OTHER }]);
    let start = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    act(() => void result.current.renew(BANK_A.sessionId));
    await waitFor(() => expect(startAuth).toHaveBeenCalled());
    createSession.mockRejectedValueOnce(refusedForGood());

    await act(async () => void (await result.current.submitReturnUrl(`${RELAY}?code=c&state=left`)));
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
    expect(result.current.view).toBe('renew');

    await act(async () => start({ url: 'https://tilisy.enablebanking.com/new' }));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('only tells a stop met in another tab while a new sign-in starts on the page', async () => {
    const { result, api } = await loaded([{ ...BANK_A, aspsp: OTHER }]);
    (api.navigation as unknown as { startRedirectFlow: ReturnType<typeof vi.fn> }).startRedirectFlow.mockRejectedValue(
      new Error('The sign-in did not complete in time'),
    );
    act(() => void result.current.renew(BANK_A.sessionId));
    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    const { state } = startAuth.mock.calls.at(-1)![0] as { state: string };
    let start = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    await saveRefused(api.storage, { state, error: SIGN_IN_STOPPED.spent });
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(api.toast.warning).toHaveBeenCalledTimes(1));
    expect(result.current.flow).toEqual({ step: 'signIn' });

    await act(async () => start({ url: 'https://tilisy.enablebanking.com/new' }));
    await waitFor(() => expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/new'));
    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it.each([
    ['still starts', false],
    ['took the screen meanwhile', true],
  ])('comes back to the wait of Add a bank when the sign-in that replaces a refused one %s', async (_, ready) => {
    const { result, api } = await loaded();
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const { state } = startAuth.mock.calls.at(-1)![0] as { state: string };
    let start = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    let refuse = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    const open = () => act(async () => start({ url: 'https://tilisy.enablebanking.com/new' }));

    if (ready) await open();
    await act(async () => refuse(refusedForGood()));
    await waitFor(() => expect(api.toast.warning).toHaveBeenCalledTimes(1));
    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'signIn' });

    if (!ready) await open();
    await waitFor(() => expect(result.current.authUrl).toBe('https://tilisy.enablebanking.com/new'));
    expect(result.current.flow).toEqual({ step: 'signIn' });
  });

  it('never opens a bank again once the answer pasted for it connected it', async () => {
    const { result, api, data } = await loaded();
    let open = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((resolve) => (open = resolve)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    let start = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    act(() => void result.current.reopenPending(DEMO));
    await waitFor(() => expect(startAuth).toHaveBeenCalled());

    await act(async () => open(SESSION));
    await waitFor(() => expect(result.current.flow.step).toBe('accounts'));
    await act(async () => start({ url: 'https://tilisy.enablebanking.com/late' }));
    await pause();

    const { startRedirectFlow } = api.navigation as unknown as { startRedirectFlow: Mock };
    expect(startRedirectFlow).not.toHaveBeenCalled();
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: SESSION.session_id });
    expect([...data.keys()].filter((key) => /^eb-pending:/.test(key))).toEqual([]);
  });

  it('never opens a bank again once another tab connected it', async () => {
    const { result, api, data } = await loaded();
    const { startRedirectFlow } = api.navigation as unknown as { startRedirectFlow: Mock };
    startRedirectFlow.mockRejectedValue(new Error('The sign-in did not complete in time'));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('manual'));
    const { state } = startAuth.mock.calls.at(-1)![0] as { state: string };
    let start = (_: { url: string }) => {};
    startAuth.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));

    data.set('eb-connections', JSON.stringify([{ ...BANK_A, aspsp: OTHER }]));
    await saveConnected(api.storage, state);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.flow).toEqual({ step: 'accounts', sessionId: BANK_A.sessionId }));
    await act(async () => start({ url: 'https://tilisy.enablebanking.com/late' }));
    await pause();

    expect(startRedirectFlow).toHaveBeenCalledTimes(1);
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: BANK_A.sessionId });
  });

  it.each([
    ['refused for good', refusedForGood],
    ['not reached', () => new UnreachableError(msg('errors.unreachable'))],
  ])('shows nothing of a pasted answer %s once its sign-in was given up', async (_, error) => {
    const { result, api, data } = await loaded();
    let fail = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    await act(() => result.current.abandonPending());
    await act(async () => fail(error()));
    await pause();

    expect(result.current.view).toBe('overview');
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(data.has('eb-pending:left')).toBe(false);
    expect(waiting(result)).toEqual([]);
  });

  it.each([
    ['no account', false],
    ['a list that could not be written', true],
  ])('shows no stop for %s once its sign-in was given up while the session closed', async (_, unwritten) => {
    const { result, api, data } = await loaded();
    createSession.mockResolvedValueOnce(unwritten ? SESSION : { ...SESSION, accounts: [] });
    if (unwritten) {
      api.storage.set.mockImplementation(async (key: string, value: string) => {
        if (key === 'eb-connections') throw new Error('Storage is full');
        data.set(key, value);
      });
    }
    let closed = () => {};
    deleteSession.mockImplementationOnce(() => new Promise<void>((resolve) => (closed = resolve)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(deleteSession).toHaveBeenCalled());

    await act(() => result.current.abandonPending());
    await act(async () => closed());
    await pause();

    expect(result.current.view).toBe('overview');
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('comes back to Renew for a stop that lands after the user left it by the arrow', async () => {
    const { result } = await loaded([{ ...BANK_A, aspsp: OTHER }]);
    act(() => void result.current.renew(BANK_A.sessionId));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const { state } = startAuth.mock.calls.at(-1)![0] as { state: string };
    let refuse = (_: unknown) => {};
    createSession.mockImplementationOnce(() => new Promise((_, reject) => (refuse = reject)));
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    await act(() => result.current.cancelSignIn());
    expect(result.current.view).toBe('overview');
    await act(async () => refuse(refusedForGood()));
    await pause();

    expect(result.current.view).toBe('renew');
    expect(result.current.flow).toEqual({ step: 'spent', bank: OTHER, renewal: true });
  });

  const lastState = () => (startAuth.mock.calls.at(-1)![0] as { state: string }).state;
  /** The next answer opens its session only when told. */
  const heldSession = () => {
    const held = { open: (_session: unknown) => {}, refuse: (_error: unknown) => {} };
    createSession.mockImplementationOnce(
      () => new Promise((resolve, reject) => Object.assign(held, { open: resolve, refuse: reject })),
    );
    return held;
  };

  /** The older sign-in is answered on the overview; while its session opens, a newer one waits for another bank. */
  async function overtaken(list: Connection[], answers: Array<(answer: object) => void> = []) {
    const made = await loaded(list);
    const { result, api } = made;
    const { startRedirectFlow } = api.navigation as unknown as { startRedirectFlow: Mock<() => Promise<object>> };
    startRedirectFlow.mockImplementation(() => new Promise((resolve) => void answers.push(resolve)));
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    act(() => result.current.setView('add'));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    const newer = lastState();
    await act(async () => session.open(SESSION));
    await pause();
    return { ...made, newer };
  }

  it.each([
    ['a new bank', [] as Connection[]],
    ['a renewal', [LISTED]],
  ])(
    'tells the sign-in to another bank that the answer of %s took off the screen, which can still finish',
    async (_, list) => {
      const { result, newer } = await overtaken(list);

      expect(result.current.authStatus).toBeUndefined();
      expect(waiting(result)).toEqual([newer]);

      await act(() => result.current.submitReturnUrl(`${RELAY}?code=c2&state=${newer}`));
      expect(result.current.connections.map((c) => c.aspsp.name)).toEqual(['Demo Bank', 'Other Bank']);
      expect(waiting(result)).toEqual([]);
    },
  );

  it('gives up both sign-ins a double click started, once the answer of an older one took them off the screen', async () => {
    const { result } = await loaded([LISTED]);
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    act(() => result.current.setView('add'));
    act(() => {
      void result.current.connect(OTHER);
      void result.current.connect(OTHER);
    });
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    await act(async () => session.open(SESSION));
    await pause();
    expect(waiting(result)).toHaveLength(2);

    await act(() => result.current.abandonPending());
    const [[first]] = startAuth.mock.calls as Array<[{ state: string }]>;
    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c2&state=${first.state}`));

    expect(result.current.connections.map((c) => c.aspsp.name)).toEqual(['Demo Bank']);
  });

  it('does not tell a sign-in the user replaced once the one that replaced it stopped', async () => {
    const { result } = await loaded([LISTED]);
    act(() => result.current.setView('add'));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(startAuth).toHaveBeenCalledTimes(2));
    await pause();
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${lastState()}`));
    await pause();

    expect(result.current.flow).toMatchObject({ step: 'noAccounts' });
    expect(waiting(result)).toEqual(['left']);
  });

  it('does not tell a newer sign-in to the bank an older answer just renewed', async () => {
    const { result } = await loaded([LISTED]);
    let close = () => {};
    deleteSession.mockImplementationOnce(() => new Promise<void>((resolve) => (close = resolve)));
    try {
      act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
      await waitFor(() => expect(deleteSession).toHaveBeenCalled());
      act(() => void result.current.renew('sess-1'));
      await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    } finally {
      await act(async () => close());
    }
    await pause();

    expect(result.current.arrival).toMatchObject({ kind: 'renewed' });
    expect(waiting(result)).toEqual([]);
  });

  it('says why the bank refused that sign-in, as for a refusal pasted there, and no longer tells it', async () => {
    const answers: Array<(answer: object) => void> = [];
    const { result, api, newer } = await overtaken([LISTED], answers);
    expect(waiting(result)).toEqual([newer]);

    await act(async () => answers[0]({ state: newer, error: 'access_denied' }));
    await pause();

    expect(waiting(result)).toEqual([]);
    expect(result.current.view).toBe('add');
    expect(result.current.authStatus).toBe('refused');
    expect(result.current.authBank).toEqual(expect.objectContaining(OTHER));
    expect(api.toast.warning).toHaveBeenCalledTimes(1);
  });

  it('says why the answer of that sign-in failed, and keeps telling it for a new try', async () => {
    const answers: Array<(answer: object) => void> = [];
    const { result, api, newer } = await overtaken([LISTED], answers);
    createSession.mockRejectedValueOnce(
      new ApiError({ status: 503, method: 'POST', path: '/sessions', apiMessage: 'Down' }),
    );

    await act(async () => answers[0]({ state: newer, code: 'c2' }));
    await pause();

    expect(api.toast.error).toHaveBeenCalledTimes(1);
    expect(result.current.authStatus).toBeUndefined();
    expect(waiting(result)).toEqual([newer]);
  });

  it('no longer tells that sign-in once a new one to its bank took the screen, even after that one stopped', async () => {
    const { result } = await overtaken([LISTED]);
    act(() => result.current.setView('add'));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    createSession.mockResolvedValueOnce({ ...SESSION, accounts: [] });

    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=${lastState()}`));
    await pause();

    expect(result.current.flow).toMatchObject({ step: 'noAccounts' });
    expect(waiting(result)).toEqual([]);
  });

  it('no longer tells that sign-in as soon as a new one to its bank takes the screen', async () => {
    const { result } = await overtaken([LISTED]);
    expect(waiting(result)).toHaveLength(1);
    act(() => result.current.setView('add'));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
    await pause();

    expect(waiting(result)).toEqual([]);
  });

  it('tells nothing of a refusal of that sign-in given up while the refusal is being read', async () => {
    const answers: Array<(answer: object) => void> = [];
    const { result, api, newer } = await overtaken([LISTED], answers);
    const read = api.secrets.get.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    api.secrets.get.mockImplementationOnce(async (key: string) => {
      await held;
      return read(key);
    });

    await act(async () => answers[0]({ state: newer, error: 'access_denied' }));
    await act(() => result.current.abandonPending());
    await act(async () => release());
    await pause();

    expect(result.current.view).toBe('overview');
    expect(result.current.authStatus).toBeUndefined();
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('leaves the choice of a bank when a refusal read on load is given up while it is being read', async () => {
    const { ctx, api } = makeCtx();
    await savePending(api.storage, 'left', DEMO, Date.now() - 60_000);
    const get = api.storage.get.getMockImplementation()!;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    // The refusal is the first to read the application; its reads wait here, not those of the overview.
    let first = true;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-application' && first) {
        first = false;
        await held;
      }
      return get(key);
    });
    const { result } = renderHook(() => useBankSync(ctx, '?error=access_denied&state=left'));
    await waitFor(() => expect(waiting(result)).toEqual(['left']));
    expect(result.current.flow).toEqual({ step: 'connecting' });

    act(() => result.current.setView('overview'));
    await act(() => result.current.abandonPending());
    await act(async () => release());
    await pause();

    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('gives up for good a sign-in started here that the overview tells, its late answer told nowhere', async () => {
    const { result, data, api, newer } = await overtaken([LISTED]);
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c2&state=${newer}`));
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2));
    expect(waiting(result)).toEqual([newer]);

    await act(() => result.current.abandonPending());
    expect(waiting(result)).toEqual([]);
    await act(async () => session.refuse(refusedForGood()));
    await pause();

    expect(result.current.view).toBe('overview');
    expect(api.toast.warning).not.toHaveBeenCalled();
    expect(JSON.parse(data.get('eb-canceled')!)).toContain(newer);
  });

  it.each([
    ['renewed here, then left by the arrow', true],
    ['pasted on the overview', false],
  ])('shows no page for a removed bank whose answer, %s, is refused after the removal', async (_, here) => {
    const { result, api } = await loaded([LISTED]);
    let state = 'left';
    if (here) {
      act(() => void result.current.renew(LISTED.sessionId));
      await waitFor(() => expect(result.current.authStatus).toBe('waiting'));
      state = lastState();
    }
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=${state}`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    if (here) await act(() => result.current.cancelSignIn());

    await act(() => result.current.removeBank(LISTED.sessionId));
    await act(async () => session.refuse(refusedForGood()));
    await pause();

    expect(result.current.connections).toEqual([]);
    expect(result.current.view).toBe('overview');
    expect(result.current.flow).toEqual({ step: 'choose' });
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it('never brings a removed bank back when its answer was pasted twice', async () => {
    const { result, data, api } = await loaded([LISTED]);
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());
    await act(() => result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    expect(api.toast.error).toHaveBeenCalledTimes(1);

    await act(() => result.current.removeBank(LISTED.sessionId));
    await act(async () => session.open(SESSION));
    await pause();

    expect(stored(data)).toEqual([]);
  });

  it('never brings a removed bank back from an answer pasted on the overview, and closes its session', async () => {
    const { result, data } = await loaded([LISTED]);
    const session = heldSession();
    act(() => void result.current.submitReturnUrl(`${RELAY}?code=c&state=left`));
    await waitFor(() => expect(createSession).toHaveBeenCalled());

    await act(() => result.current.removeBank(LISTED.sessionId));
    await act(async () => session.open(SESSION));
    await pause();

    expect(stored(data)).toEqual([]);
    expect(deleteSession.mock.calls).toEqual([[LISTED.sessionId], [SESSION.session_id]]);
    expect(result.current.view).toBe('overview');
    expect(JSON.parse(data.get('eb-canceled')!)).toContain('left');
  });

  it('marks a sign-in its bank refused answered once another replaced it on screen', async () => {
    const { result, api } = await loaded();
    const answers: Array<(answer: object) => void> = [];
    const { startRedirectFlow } = api.navigation as unknown as { startRedirectFlow: Mock<() => Promise<object>> };
    startRedirectFlow.mockImplementation(() => new Promise((resolve) => void answers.push(resolve)));
    act(() => void result.current.connect(OTHER));
    await waitFor(() => expect(answers).toHaveLength(1));
    const { state } = startAuth.mock.calls.at(-1)![0] as { state: string };
    act(() => void result.current.reopenAuth());
    await waitFor(() => expect(answers).toHaveLength(2));

    await act(async () => answers[0]({ state, error: 'access_denied' }));
    await pause();

    expect((await listPending(api.storage)).map((p) => p.state)).not.toContain(state);
    expect(result.current.authStatus).toBe('waiting');
    expect(api.toast.warning).not.toHaveBeenCalled();
  });

  it.each([
    ['waits for its bank', false],
    ['still starts', true],
  ])('goes back to the overview when a removal ends a renewal that %s', async (_, starting) => {
    const { result, api, data } = await loaded([LISTED]);
    if (starting) startAuth.mockImplementationOnce(() => new Promise(() => {}));
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let first = true;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-connections' && first) {
        first = false;
        await held;
      }
      return data.get(key) ?? null;
    });

    try {
      act(() => void result.current.removeBank(LISTED.sessionId));
      act(() => void result.current.renew(LISTED.sessionId));
      await waitFor(() => expect(startAuth).toHaveBeenCalled());
      await pause();
      expect(result.current.view).toBe('renew');
    } finally {
      release();
      await pause();
    }

    expect(result.current.view).toBe('overview');
  });
});

describe('useBankSync: the view the addon opens on', () => {
  const RETURN = 'https://example.com/wf-callback';
  const CHECKED = { ...SANDBOX_CHECK, kid: 'app-id' };
  /** Bank A, its linked account synced once. */
  const SYNCED: Connection = {
    ...BANK_A,
    accounts: [{ ...BANK_A.accounts[0], lastSyncedAt: SYNCED_AT }, BANK_A.accounts[1]],
  };
  /** Every view the hook showed, in order, each once in a row. */
  function openAs(ctx: AddonContext, search = '') {
    const views: string[] = [];
    const hook = renderHook(
      (props: { search: string }) => {
        const app = useBankSync(ctx, props.search);
        const shown = app.view === 'guide' ? `guide:${app.guide}` : app.view;
        if (views.at(-1) !== shown) views.push(shown);
        return app;
      },
      { initialProps: { search } },
    );
    return { ...hook, views };
  }
  const settled = (result: { current: BankSync }) => waitFor(() => expect(result.current.view).not.toBe('opening'));
  /** Answers a storage read only once released; the others as usual. */
  const holdRead = (made: ReturnType<typeof makeCtx>, held: string) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    made.api.storage.get.mockImplementation(async (key: string) => {
      if (key === held) await gate;
      return made.data.get(key) ?? null;
    });
    return release;
  };
  const failReads = (made: ReturnType<typeof makeCtx>, failing: string) => {
    let failed = true;
    made.api.storage.get.mockImplementation(async (key: string) => {
      if (key === failing && failed) throw new Error('Storage unavailable');
      return made.data.get(key) ?? null;
    });
    return () => (failed = false);
  };

  it('welcomes a new user, the overview never shown before', async () => {
    const made = makeCtx({ newUser: true });
    made.secrets.clear();
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:welcome']);
    expect(made.data.has('eb-setup-done')).toBe(false);
  });

  it('opens the guide on the step left to do, once what it shows is read', async () => {
    const made = makeCtx({ newUser: true, navigation: { getRedirectUri: async () => RETURN } });
    made.data.set('eb-redirect-url', RETURN);
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:2']);
    expect(result.current.redirectUrl).toBe(RETURN);
    expect(result.current.configured).toBe(true);
    expect(result.current.hostRedirectUri).toBe(RETURN);
  });

  it('waits for a slow vault rather than show a step the user is past', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-application', JSON.stringify({ ...CHECKED, active: false }));
    const release = holdRead(made, 'eb-application');
    const { result, views } = openAs(made.ctx);
    try {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(views).toEqual(['opening']);
    } finally {
      release();
    }
    await settled(result);
    expect(views).toEqual(['opening', 'guide:2']);
    expect(result.current.application?.active).toBe(false);
  });

  it('opens the overview at once for who already synced, whatever the rest takes to read', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-connections', JSON.stringify([SYNCED]));
    const release = holdRead(made, 'eb-redirect-url');
    const { result, views } = openAs(made.ctx);
    try {
      await settled(result);
      expect(views).toEqual(['opening', 'overview']);
    } finally {
      release();
    }
  });

  it('opens the guide on the bank, then on the import once an account is linked', async () => {
    const ready = (...connections: Connection[]) => {
      const made = makeCtx({ newUser: true });
      made.data.set('eb-redirect-url', RETURN);
      made.data.set('eb-application', JSON.stringify(CHECKED));
      made.data.set('eb-connections', JSON.stringify(connections));
      return openAs(made.ctx);
    };
    for (const connections of [[], [BANK_B]]) {
      const { result, views } = ready(...connections);
      await settled(result);
      expect(views.at(-1)).toBe('add');
      expect(views).not.toContain('overview');
      expect(result.current.guideOpen).toBe(true);
      expect(result.current.flow).toEqual({ step: 'choose' });
    }
    const { result, views } = ready(BANK_A);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:4']);
  });

  it('opens the guide on the host to approve', async () => {
    const made = makeCtx({ newUser: true, getApprovedHosts: async () => [] });
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-application', JSON.stringify(CHECKED));
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:2']);
    expect(result.current.apiHost).toMatchObject({ approved: false });
  });

  it('remembers the setup is done, so removing the last bank does not bring the guide back', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-connections', JSON.stringify([SYNCED]));
    const first = openAs(made.ctx);
    await waitFor(() => expect(made.data.get('eb-setup-done')).toBe('1'));
    first.unmount();
    made.data.set('eb-connections', '[]');
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'overview']);
  });

  it('remembers it for a first sync that ends while the guide is open, and moves nothing on screen', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const { result, views } = openAs(made.ctx);
    await settled(result);
    await act(async () => void (await updateConnections(made.api.storage, () => [SYNCED])));
    await waitFor(() => expect(made.data.get('eb-setup-done')).toBe('1'));
    expect(views).toEqual(['opening', 'guide:2']);
    act(() => result.current.continueGuide());
    expect(result.current.view).toBe('overview');
  });

  it('only warns when that cannot be recorded', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-connections', JSON.stringify([SYNCED]));
    refuseWrites(made.api, 'eb-setup-done');
    const { result } = openAs(made.ctx);
    await waitFor(() =>
      expect(made.api.logger.warn).toHaveBeenCalledWith('The end of the setup could not be recorded'),
    );
    expect(result.current.view).toBe('overview');
    expect(made.api.toast.error).not.toHaveBeenCalled();
  });

  it.each(['eb-connections', 'eb-setup-done'])(
    'opens the overview, with the error, when %s cannot be read',
    async (key) => {
      const made = makeCtx({ newUser: true });
      failReads(made, key);
      const { result, views } = openAs(made.ctx);
      await settled(result);
      expect(views).toEqual(['opening', 'overview']);
      await waitFor(() => expect(made.api.toast.error).toHaveBeenCalledWith('Storage unavailable'));
    },
  );

  it('opens step 1 when the address cannot be read, says so, and reads it again', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-redirect-url', RETURN);
    const recover = failReads(made, 'eb-redirect-url');
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:1']);
    expect(result.current.redirectUnread).toBe(true);
    recover();
    await act(() => result.current.rereadRedirectUrl());
    expect(result.current.redirectUnread).toBe(false);
    expect(result.current.redirectUrl).toBe(RETURN);
  });

  it('opens step 2 when the vault cannot be read', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-redirect-url', RETURN);
    made.api.secrets.get.mockRejectedValue(new Error('Vault locked'));
    const { result, views } = openAs(made.ctx);
    await settled(result);
    expect(views).toEqual(['opening', 'guide:2']);
    expect(result.current.credentialsUnread).toBe(true);
  });

  it('shows the bank answer read on load, never the guide over it', async () => {
    const made = makeCtx({ newUser: true });
    await savePending(made.api.storage, 's', DEMO);
    const { result, views } = openAs(made.ctx, '?code=c&state=s');
    await landed(result);
    await waitFor(() => expect(result.current.configured).toBe(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(views).toEqual(['add']);
  });

  it('goes on from screen to screen, then to the choice of a bank', async () => {
    const made = makeCtx({ newUser: true });
    made.secrets.clear();
    const { result, views } = openAs(made.ctx);
    await settled(result);
    act(() => result.current.continueGuide());
    act(() => result.current.continueGuide());
    act(() => result.current.continueGuide());
    expect(views).toEqual(['opening', 'guide:welcome', 'guide:1', 'guide:2', 'add']);
    expect(result.current.guideOpen).toBe(true);
    expect(result.current.flow).toEqual({ step: 'choose' });
  });

  it('stays skipped when the page is shown again or read again', async () => {
    const made = makeCtx({ newUser: true });
    const { result, views } = openAs(made.ctx);
    await settled(result);
    act(() => result.current.setView('overview'));
    await act(() => result.current.reload());
    expect(views).toEqual(['opening', 'guide:1', 'overview']);
    act(() => result.current.setView('add'));
    expect(result.current.guideOpen).toBe(false);
  });

  it('keeps the guide on a bank answer that comes meanwhile, and tells it', async () => {
    const made = makeCtx({ newUser: true });
    await savePending(made.api.storage, 's', DEMO);
    const { result, rerender, views } = openAs(made.ctx);
    await settled(result);
    rerender({ search: '?code=c&state=s' });
    await waitFor(() => expect(made.api.toast.success).toHaveBeenCalledWith('Demo Bank connected. 1 account to link.'));
    expect(views).toEqual(['opening', 'guide:1']);
    expect(stored(made.data)).toHaveLength(1);
  });

  /** Changes the stored list just before the marker of the finished sign-in is written. */
  const changeBeforeMarker = (made: ReturnType<typeof makeCtx>, change: (list: Connection[]) => Connection[]) => {
    let changed = false;
    made.api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-connected' && !changed) {
        changed = true;
        await updateConnections(made.api.storage, change);
      }
      made.data.set(key, value);
    });
  };

  it('tells on the guide the accounts as they are once the sign-in ends', async () => {
    const made = makeCtx({ newUser: true });
    await savePending(made.api.storage, 's', DEMO);
    const { result, rerender } = openAs(made.ctx);
    await settled(result);
    changeBeforeMarker(made, (list) =>
      list.map((c) => ({ ...c, accounts: c.accounts.map((a) => ({ ...a, accountId: 'wf-1' })) })),
    );
    rerender({ search: '?code=c&state=s' });
    await waitFor(() =>
      expect(made.api.toast.success).toHaveBeenCalledExactlyOnceWith('Demo Bank connected. 1 account linked.'),
    );
  });

  it('tells nothing on the guide of a renewed bank removed before the sign-in ends', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-connections', JSON.stringify([{ ...BANK_A, aspsp: DEMO }]));
    await savePending(made.api.storage, 's', DEMO);
    const { result, rerender, views } = openAs(made.ctx);
    await settled(result);
    changeBeforeMarker(made, () => []);
    rerender({ search: '?code=c&state=s' });
    await waitFor(() => expect(made.data.has('eb-connected')).toBe(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(made.api.toast.success).not.toHaveBeenCalled();
    expect(result.current.arrival).toBeUndefined();
    expect(views).toEqual(['opening', 'guide:1']);
  });

  it('opens the overview when the first sync ends while the rest is read', async () => {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-connections', JSON.stringify([BANK_A]));
    const release = holdRead(made, 'eb-redirect-url');
    const { result, views } = openAs(made.ctx);
    try {
      await waitFor(() => expect(made.api.storage.get).toHaveBeenCalledWith('eb-redirect-url'));
      await act(async () => void (await updateConnections(made.api.storage, () => [SYNCED])));
    } finally {
      release();
    }
    await settled(result);
    expect(views).toEqual(['opening', 'overview']);
  });

  it("never writes Wealthfolio's own address over one another tab saved meanwhile", async () => {
    const made = makeCtx({ newUser: true });
    const { result } = openAs(made.ctx);
    await settled(result);
    const own = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
    const save = async () => {
      let saved: boolean | undefined;
      await act(async () => void (saved = await result.current.saveRedirectUrl(own, { quiet: true, ifNone: true })));
      return saved;
    };
    made.data.set('eb-redirect-url', RETURN);
    expect(await save()).toBe(false);
    expect(made.data.get('eb-redirect-url')).toBe(RETURN);
    expect(result.current.redirectUrl).toBe(RETURN);
    made.data.set('eb-redirect-url', own);
    expect(await save()).toBe(true);
    made.data.delete('eb-redirect-url');
    expect(await save()).toBe(true);
    expect(made.data.get('eb-redirect-url')).toBe(own);
  });

  it('saves the return address without a word when the guide says it itself', async () => {
    const made = makeCtx({ newUser: true });
    const { result } = openAs(made.ctx);
    await settled(result);
    await act(async () => void (await result.current.saveRedirectUrl(RETURN, { quiet: true })));
    expect(made.data.get('eb-redirect-url')).toBe(RETURN);
    expect(made.api.toast.success).not.toHaveBeenCalled();
  });
});

describe('useBankSync: the bank and the import in the setup guide', () => {
  const RETURN = 'https://example.com/wf-callback';
  const LINKED: Connection = {
    ...BANK_A,
    aspsp: DEMO,
    accounts: [{ uid: 'old-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' }],
  };
  const quietSync = () => ({ ...heldSync().deps, getTransactions: vi.fn(async () => []) });
  const tick = (ms = 20) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  /** A new user whose first two steps are done, unless `more` says otherwise. */
  function setup(connections: Connection[] = [], more: Parameters<typeof makeCtx>[0] = {}) {
    const made = makeCtx({ newUser: true, ...more });
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));
    if (connections.length) made.data.set('eb-connections', JSON.stringify(connections));
    return made;
  }
  const open = (ctx: AddonContext, search = '') =>
    renderHook((props: { search: string }) => useBankSync(ctx, props.search), { initialProps: { search } });
  const guideOn = (result: { current: BankSync }) => waitFor(() => expect(result.current.guideOpen).toBe(true));
  const refusedWith = (status: number) =>
    new ApiError({ status, method: 'POST', path: '/sessions', apiMessage: 'Refused' });

  describe('set aside', () => {
    const SYNCED_BANK: Connection = { ...LINKED, accounts: [{ ...LINKED.accounts[0], lastSyncedAt: SYNCED_AT }] };
    async function setAside(connections: Connection[] = [], more: Parameters<typeof makeCtx>[0] = {}) {
      const made = setup(connections, more);
      const { result } = open(made.ctx);
      await guideOn(result);
      await waitFor(() => expect(result.current.savedUnread).toBe(false));
      expect(setupAside(result.current)).toBeUndefined();
      act(() => result.current.setView('overview'));
      return { ...made, result };
    }

    it('offers to resume on the overview, from whatever page closed the guide, at the first step to do', async () => {
      const { result, data } = await setAside();
      expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
      act(() => result.current.openGuide(3));
      expect(result.current).toMatchObject({ view: 'add', guideOpen: true });
      expect(setupAside(result.current)).toBeUndefined();
      act(() => result.current.setView('settings'));
      act(() => result.current.setView('overview'));
      expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
      expect(data.has('eb-setup-done')).toBe(false);
    });

    it('stops as soon as a linked account syncs, even with its bank removed right after', async () => {
      const { result, api } = await setAside([LINKED]);
      expect(setupAside(result.current)).toEqual({ done: 3, next: 4 });
      await act(async () => void (await updateConnections(api.storage, () => [SYNCED_BANK])));
      expect(setupAside(result.current)).toBeUndefined();
      await act(async () => void (await updateConnections(api.storage, () => [])));
      await act(() => result.current.reload());
      expect(setupAside(result.current)).toBeUndefined();
    });

    it('stops with an auto sync that ends while it shows', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-13T10:00:00Z') });
      try {
        const { result, api, data } = await setAside([LINKED]);
        data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
        await act(() =>
          autoSyncIfDue({
            storage: api.storage,
            createSyncDeps: async () => quietSync() as never,
            now: Date.now,
            log: vi.fn(),
          }),
        );
        expect(result.current.connections[0].accounts[0].lastSyncedAt).toBeDefined();
        expect(setupAside(result.current)).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it.each([
      ['', false],
      [', its bank removed by then', true],
    ])('never comes back when the first sync ends while the end of the setup is read%s', async (_, removed) => {
      const made = setup([LINKED]);
      const get = made.api.storage.get.getMockImplementation()!;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      made.api.storage.get.mockImplementation(async (k: string) => {
        if (k !== 'eb-setup-done') return get(k);
        await gate;
        return null;
      });
      const { result } = open(made.ctx);
      try {
        await waitFor(() => expect(made.api.storage.get).toHaveBeenCalledWith('eb-setup-done'));
        await act(async () => void (await updateConnections(made.api.storage, () => [SYNCED_BANK])));
        if (removed) await act(async () => void (await updateConnections(made.api.storage, () => [])));
      } finally {
        release();
      }
      await waitFor(() => expect(result.current.savedUnread).toBe(false));
      await act(async () => void (await updateConnections(made.api.storage, () => [])));
      act(() => result.current.setView('overview'));
      expect(setupAside(result.current)).toBeUndefined();
    });

    it.each(['focus', 'visit'])(
      'stops on %s once another tab ended the setup, its bank removed since',
      async (back) => {
        const made = setup();
        const { result, rerender } = renderHook(({ visit }) => useBankSync(made.ctx, '', visit), {
          initialProps: { visit: {} as object },
        });
        await guideOn(result);
        await waitFor(() => expect(result.current.savedUnread).toBe(false));
        act(() => result.current.setView('overview'));
        expect(setupAside(result.current)).toBeDefined();
        made.data.set('eb-setup-done', '1');
        if (back === 'visit') rerender({ visit: {} });
        else act(() => void window.dispatchEvent(new Event('focus')));
        await waitFor(() => expect(setupAside(result.current)).toBeUndefined());
      },
    );

    it('keeps the offer when that cannot be read on return', async () => {
      const { result, api } = await setAside();
      const get = api.storage.get.getMockImplementation()!;
      api.storage.get.mockImplementation(async (k: string) => {
        if (k === 'eb-setup-done') throw new Error('Storage unavailable');
        return get(k);
      });
      act(() => void window.dispatchEvent(new Event('focus')));
      await tick();
      expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
      expect(api.toast.error).not.toHaveBeenCalled();
    });

    it('goes back to the bank once the account linked is gone from the list, as after a removal elsewhere', async () => {
      const { result, api } = await setAside([LINKED]);
      await act(async () => void (await updateConnections(api.storage, () => [])));
      expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
    });

    it.each(['eb-connections', 'eb-setup-done'])('never offers it when %s could not be read', async (key) => {
      const made = setup();
      const get = made.api.storage.get.getMockImplementation()!;
      made.api.storage.get.mockImplementation(async (k: string) => {
        if (k === key) throw new Error('Storage unavailable');
        return get(k);
      });
      const { result } = open(made.ctx);
      await waitFor(() => expect(result.current.view).toBe('overview'));
      await waitFor(() => expect(result.current.savedUnread).toBe(false));
      expect(setupAside(result.current)).toBeUndefined();
    });

    it('offers it once the address that could not be read is', async () => {
      const made = setup();
      const get = made.api.storage.get.getMockImplementation()!;
      made.api.storage.get.mockImplementation(async (k: string) => {
        if (k === 'eb-redirect-url') throw new Error('Storage unavailable');
        return get(k);
      });
      const { result } = open(made.ctx);
      await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 1, redirectUnread: true }));
      act(() => result.current.setView('overview'));
      expect(setupAside(result.current)).toBeUndefined();
      made.api.storage.get.mockImplementation(get);
      await act(() => result.current.rereadRedirectUrl());
      expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
    });
  });

  describe('with a sign-in left waiting before a reload', () => {
    async function left(connections: Connection[] = []) {
      const made = setup(connections, { navigation: { startRedirectFlow: vi.fn(() => new Promise(() => {})) } });
      startAuth.mockImplementation(async ({ state }: { state: string }) => ({
        url: `https://tilisy.enablebanking.com/ais/start?state=${state}`,
      }));
      await savePending(made.api.storage, 'left', DEMO, Date.now() - 60_000);
      const { result } = open(made.ctx);
      await guideOn(result);
      await waitFor(() => expect(result.current.waiting.map((p) => p.state)).toEqual(['left']));
      act(() => result.current.openGuide(3));
      return { ...made, result };
    }

    it('opens the found accounts in the guide from the address pasted on step 3', async () => {
      const { result } = await left();
      await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=left`)));
      expect(result.current).toMatchObject({
        view: 'add',
        guideOpen: true,
        flow: { step: 'accounts', sessionId: 'sess-1' },
        waiting: [],
      });
    });

    it('goes on to the import when that address renews a bank whose account is linked', async () => {
      const { result, api } = await left([LINKED]);
      await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=left`)));
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true, waiting: [] });
      expect(api.toast.success).toHaveBeenCalledTimes(1);
    });

    it('stays on step 3, the sign-in still told, when that address opens nothing', async () => {
      const { result } = await left();
      createSession.mockRejectedValueOnce(new Error('No answer'));
      await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=left`)));
      expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });
      await waitFor(() => expect(result.current.waiting.map((p) => p.state)).toEqual(['left']));
    });

    it('opens the bank again in the guide, and gives it up there', async () => {
      const { result, data } = await left();
      await act(async () => void result.current.reopenPending(DEMO));
      expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'signIn' } });
      await waitFor(() => expect(JSON.parse(data.get('eb-canceled') ?? '[]')).toEqual(['left']));

      const again = await left();
      await act(() => again.result.current.abandonPending());
      expect(again.result.current).toMatchObject({ view: 'add', guideOpen: true, waiting: [] });
    });
  });

  it('shows the found accounts of an answer read on load under its header', async () => {
    const { ctx, api } = setup();
    await savePending(api.storage, 's', DEMO);
    const { result } = open(ctx, '?code=c&state=s');
    expect(result.current.guideOpen).toBeUndefined();
    await landed(result);
    await guideOn(result);
    expect(result.current.view).toBe('add');
    expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('never opens over an answer read on load for who is set up', async () => {
    const { ctx, api, data } = setup([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], lastSyncedAt: SYNCED_AT }] }]);
    data.set('eb-setup-done', '1');
    await savePending(api.storage, 's', DEMO);
    const { result } = open(ctx, '?code=c&state=s');
    await landed(result);
    await waitFor(() => expect(result.current.guideOpen).toBe(false));
    expect(result.current.view).toBe('overview');
  });

  it('shows the step to fix after an answer read on load that opened nothing, the answer kept', async () => {
    const { ctx, api, data } = setup();
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id', active: false }));
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValueOnce(new Error('No answer'));
    const { result } = open(ctx, '?code=c&state=s');
    await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 2, guideOpen: true }));
    expect(api.toast.error).toHaveBeenCalledWith('No answer');
    expect(data.has('eb-pending:s')).toBe(true);
  });

  it('shows it too when the saved application is read after the answer failed', async () => {
    const { ctx, api, data } = setup();
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id', active: false }));
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValueOnce(new Error('No answer'));
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-application') await gate;
      return data.get(key) ?? null;
    });
    const { result } = open(ctx, '?code=c&state=s');
    try {
      await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('No answer'));
      expect(result.current.view).toBe('add');
    } finally {
      release();
    }
    await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 2 }));
  });

  it('goes on to the import after a renewal read on load, even one that lands before the list is read', async () => {
    for (const late of [false, true]) {
      createSession.mockResolvedValue({
        session_id: 'sess-1',
        access: { valid_until: '2027-03-01T00:00:00Z' },
        accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
      });
      const { ctx, api, data, release } = setup([LINKED], { holdFirstConnectionsRead: late });
      await savePending(api.storage, 's', DEMO);
      const { result, unmount } = open(ctx, '?code=c&state=s');
      try {
        await waitFor(() => expect(data.has('eb-connected')).toBe(true));
      } finally {
        release();
      }
      await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true }));
      expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('Demo Bank reconnected. Its accounts stay linked.');
      unmount();
    }
  });

  it('shows the step to fix after a renewal read on load that failed before the list was read', async () => {
    const { ctx, api, data, release } = setup([LINKED], { holdFirstConnectionsRead: true });
    data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id', active: false }));
    await savePending(api.storage, 's', DEMO);
    createSession.mockRejectedValueOnce(new Error('No answer'));
    const { result } = open(ctx, '?code=c&state=s');
    try {
      await waitFor(() => expect(api.toast.error).toHaveBeenCalledWith('No answer'));
      expect(result.current.guideOpen).toBeUndefined();
    } finally {
      release();
    }
    await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 2, guideOpen: true }));
    expect(data.has('eb-pending:s')).toBe(true);
  });

  it('goes back to the choice of a bank after a renewal that leaves its accounts to link, or a renewal given up', async () => {
    const { ctx, api } = setup([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined }] }]);
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    const { result } = open(ctx);
    await guideOn(result);

    await act(() => result.current.renew('sess-a'));
    expect(result.current).toMatchObject({ view: 'renew', guideOpen: true, flow: { step: 'signIn' } });
    await act(() => result.current.cancelSignIn());
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });

    await act(() => result.current.renew('sess-a'));
    const state = startAuth.mock.lastCall![0].state as string;
    await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=${state}`)));
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });
    expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('Demo Bank reconnected. 1 account to link.');
  });

  it('shows a refusal and a stop on the bank step, and a toast tells them on another step', async () => {
    const { ctx, api, data } = setup();
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    const { result } = open(ctx);
    await guideOn(result);
    const signIn = async () => {
      await act(() => result.current.connect(DEMO));
      return startAuth.mock.lastCall![0].state as string;
    };
    const paste = (answer: string) =>
      act(async () => void (await result.current.submitReturnUrl(`${RETURN}?${answer}`)));

    await paste(`error=access_denied&state=${await signIn()}`);
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, authStatus: 'refused' });

    createSession.mockRejectedValueOnce(refusedWith(422));
    await paste(`code=c&state=${await signIn()}`);
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'spent' } });

    const state = await signIn();
    act(() => result.current.openGuide(2));
    createSession.mockRejectedValueOnce(refusedWith(422));
    await paste(`code=c&state=${state}`);
    expect(result.current).toMatchObject({ view: 'guide', guide: 2, flow: { step: 'choose' } });
    expect(api.toast.warning).toHaveBeenLastCalledWith('The answer from Demo Bank is no longer valid');
    expect(stored(data)).toEqual([]);
  });

  it('keeps a sign-in under way over a detour by another step, on the page it belongs to', async () => {
    const { ctx } = setup([LINKED]);
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    const { result } = open(ctx);
    await guideOn(result);
    act(() => result.current.openGuide(3));
    expect(result.current.view).toBe('add');
    await act(() => result.current.renew('sess-a'));
    act(() => result.current.openGuide(2));
    act(() => result.current.openGuide(3));
    expect(result.current).toMatchObject({
      view: 'renew',
      flow: { step: 'signIn' },
      authUrl: 'https://bank.example/auth',
    });
  });

  it('links without syncing, then goes on to the import, whose button syncs on its step, and ends on the overview', async () => {
    const { ctx, api, data } = setup([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined }] }]);
    const deps = quietSync();
    syncDeps = deps;
    const { result } = open(ctx);
    await guideOn(result);
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-a' }));

    await act(async () => {
      await link(result.current, 'sess-a', [{ uid: 'old-1', patch: { accountId: 'wf-1' } }]);
    });
    await tick();
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true, flow: { step: 'choose' } });
    expect(deps.getTransactions).not.toHaveBeenCalled();
    expect(data.has('eb-setup-done')).toBe(false);

    await act(() => result.current.startImport());
    expect(deps.getTransactions).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: { stage: 'over' } });
    act(() => result.current.finishImport());
    expect(result.current).toMatchObject({ view: 'overview', guideOpen: false });
    expect(result.current.arrival).toMatchObject({ bank: 'Demo Bank', linked: 1 });
    expect(result.current.log[0]).toMatchObject({ title: 'First import' });
    await waitFor(() => expect(data.get('eb-setup-done')).toBe('1'));
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('leaves the guide without syncing when an auto sync ends the setup while the links are saved', async () => {
    const other: Connection = { ...LINKED, sessionId: 'sess-b', aspsp: { name: 'Other Bank', country: 'FR' } };
    const { ctx, api, data } = setup([
      { ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined }] },
      { ...other, accounts: [{ ...LINKED.accounts[0], uid: 'b-1', accountId: 'wf-2' }] },
    ]);
    const deps = quietSync();
    syncDeps = deps;
    const { result } = open(ctx);
    await guideOn(result);
    act(() => result.current.openGuide(3));
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-a' }));

    await act(async () => {
      const linking = link(result.current, 'sess-a', [{ uid: 'old-1', patch: { accountId: 'wf-1' } }]);
      await updateConnections(api.storage, (list) =>
        list.map((c) =>
          c.sessionId === 'sess-b' ? { ...c, accounts: c.accounts.map((x) => ({ ...x, lastSyncedAt: SYNCED_AT })) } : c,
        ),
      );
      await linking;
    });
    await tick();
    expect(stored(data).find((c) => c.sessionId === 'sess-a')!.accounts[0].accountId).toBe('wf-1');
    expect(result.current).toMatchObject({ view: 'overview', guideOpen: false, flow: { step: 'choose' } });
    expect(result.current.arrival).toMatchObject({ bank: 'Demo Bank', linked: 1 });
    expect(deps.getTransactions).not.toHaveBeenCalled();
  });

  it('stays on the found accounts when a link cannot be saved', async () => {
    const { ctx, api } = setup([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined }] }]);
    const { result } = open(ctx);
    await guideOn(result);
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-a' }));
    refuseWrites(api, 'eb-connections');
    await act(async () => {
      await link(result.current, 'sess-a', [{ uid: 'old-1', patch: { accountId: 'wf-1' } }]);
    });
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'accounts' } });
  });

  it('goes back from the import to the bank once nothing is linked any more', async () => {
    const { ctx, api } = setup([LINKED]);
    const { result } = open(ctx);
    await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 4 }));
    await act(async () => void (await updateConnections(api.storage, () => [])));
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });
  });

  it('stays on the bank after a renewal read on load that left nothing linked, once the rest was read', async () => {
    const { ctx, api, data } = setup([LINKED]);
    await savePending(api.storage, 's', DEMO);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    createSession.mockImplementation(async () => {
      await gate;
      return {
        session_id: 'sess-1',
        access: { valid_until: '2027-03-01T00:00:00Z' },
        accounts: [{ uid: 'new-1', name: 'JOHN DOE', currency: 'EUR' }],
      };
    });
    const { result } = open(ctx, '?code=c&state=s');
    try {
      await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    } finally {
      release();
    }
    await waitFor(() => expect(data.has('eb-connected')).toBe(true));
    await tick();
    expect(api.toast.success).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });
  });

  it('closes behind a renewal read on load when an account synced before the load ended', async () => {
    const { ctx, api, data, release } = setup([LINKED], { holdFirstConnectionsRead: true });
    await savePending(api.storage, 's', DEMO);
    createSession.mockResolvedValue({
      session_id: 'sess-1',
      access: { valid_until: '2027-03-01T00:00:00Z' },
      accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR' }],
    });
    let read = () => {};
    const gate = new Promise<void>((resolve) => (read = resolve));
    const get = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      const value = await get(key);
      if (key === 'eb-setup-done') await gate;
      return value;
    });
    const { result } = open(ctx, '?code=c&state=s');
    try {
      await waitFor(() => expect(data.has('eb-connected')).toBe(true));
      await tick();
      release();
      await waitFor(() => expect(api.storage.get).toHaveBeenCalledWith('eb-setup-done'));
      await act(async () => {
        await updateConnections(api.storage, (list) =>
          list.map((c) => ({ ...c, accounts: c.accounts.map((a) => ({ ...a, lastSyncedAt: SYNCED_AT })) })),
        );
      });
    } finally {
      release();
      read();
    }
    await tick();
    expect(result.current).toMatchObject({ view: 'overview', guideOpen: false });
    expect(api.toast.success).not.toHaveBeenCalled();
  });

  it('creates the account asked for when the user links again an account already created and linked', async () => {
    const { ctx, api, data } = setup([{ ...LINKED, accounts: [{ ...LINKED.accounts[0], accountId: undefined }] }]);
    const { result } = open(ctx);
    await guideOn(result);
    const create = async (id: string, name: string) => {
      api.accounts.create.mockResolvedValueOnce({ id, name });
      await act(async () => {
        await link(result.current, 'sess-a', [{ uid: 'old-1', patch: { accountId: 'new', name } }]);
      });
      return stored(data)[0].accounts[0].accountId;
    };
    expect(await create('wf-first', 'Demo Bank Checking')).toBe('wf-first');
    expect(await create('wf-second', 'Household')).toBe('wf-second');
    expect(api.accounts.create).toHaveBeenCalledTimes(2);
  });

  it('says what is saved is unread until the address and the credentials are, over an answer read on load', async () => {
    const { ctx, api, secrets } = setup();
    await savePending(api.storage, 's', DEMO);
    createSession.mockImplementation(() => new Promise(() => {}));
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    api.secrets.get.mockImplementation(async (key: string) => {
      await gate;
      return secrets.get(key) ?? null;
    });
    const { result } = open(ctx, '?code=c&state=s');
    try {
      await guideOn(result);
      expect(result.current.savedUnread).toBe(true);
    } finally {
      release();
    }
    await waitFor(() => expect(result.current.savedUnread).toBe(false));
    expect(result.current.application).toBeDefined();
  });

  it('tells by a toast a bank another tab connected while the guide shows another step', async () => {
    const { ctx, api, data } = setup();
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    const { result } = open(ctx);
    await guideOn(result);
    await act(() => result.current.connect(DEMO));
    const state = startAuth.mock.lastCall![0].state as string;
    act(() => result.current.openGuide(2));
    data.set('eb-connections', JSON.stringify([{ ...LINKED, accounts: [{ uid: 'u', name: 'A', currency: 'EUR' }] }]));
    await saveConnected(api.storage, state);
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(api.toast.success).toHaveBeenCalledWith('Demo Bank connected. 1 account to link.'));
    expect(result.current).toMatchObject({ view: 'guide', guide: 2, flow: { step: 'choose' } });
  });
});

describe("useBankSync: the setup guide's import", () => {
  const RETURN = 'https://example.com/wf-callback';
  const TWO: Connection = {
    ...BANK_A,
    aspsp: DEMO,
    accounts: [
      { uid: 'old-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' },
      { uid: 'old-2', name: 'JANE DOE CARD', currency: 'EUR', accountId: 'wf-2' },
    ],
  };
  const down = () =>
    new ApiError({
      status: 400,
      method: 'GET',
      path: '/accounts/x/transactions',
      apiCode: 'ASPSP_ERROR',
      apiMessage: 'Error interacting with ASPSP',
    });
  /** A guide on its import, whose bank answers each account when `answer` lets it. */
  async function importing(connections: Connection[] = [TWO]) {
    const made = makeCtx({ newUser: true });
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));
    made.data.set('eb-connections', JSON.stringify(connections));
    const waiting = new Map<string, { resolve: (rows: never[]) => void; reject: (e: unknown) => void }>();
    const getTransactions = vi.fn(
      (uid: string) => new Promise<never[]>((resolve, reject) => waiting.set(uid, { resolve, reject })),
    );
    const imported = vi.fn(async () => ({ summary: { imported: 0, duplicates: 0, skipped: 0 } }));
    syncDeps = {
      ...heldSync().deps,
      getTransactions,
      importActivities: imported,
      now: () => Date.now(),
      today: () => '2026-12-23',
    };
    const { result } = renderHook(() => useBankSync(made.ctx, ''));
    await waitFor(() => expect(result.current).toMatchObject({ view: 'guide', guide: 4 }));
    await waitFor(() => expect(result.current.settingsLoaded).toBe(true));
    const asked = (uid: string) => waitFor(() => expect(waiting.has(uid)).toBe(true));
    /** The bank answers for `uid`: so many new transactions, or an error. */
    const answer = async (uid: string, outcome: number | Error, duplicates = 0) => {
      await asked(uid);
      const { resolve, reject } = waiting.get(uid)!;
      waiting.delete(uid);
      await act(async () => {
        if (typeof outcome === 'number') {
          imported.mockResolvedValueOnce({ summary: { imported: outcome, duplicates, skipped: 0 } });
          resolve([]);
        } else reject(outcome);
        await new Promise((r) => setTimeout(r, 5));
      });
    };
    let running: Promise<void> = Promise.resolve();
    const start = () => act(async () => void (running = result.current.startImport()));
    const ended = () => act(() => running);
    return { ...made, result, getTransactions, asked, answer, start, ended };
  }
  const states = (result: { current: BankSync }) => result.current.firstImport?.lines.map((l) => l.progress);

  it('tells the credentials missing on each account left once they go during the import', async () => {
    const { result, answer, start, ended, getTransactions, api } = await importing([
      { ...TWO, accounts: [...TWO.accounts, { uid: 'old-3', name: 'JOINT', currency: 'EUR', accountId: 'wf-3' }] },
    ]);
    await start();
    await answer('old-1', 4);
    await answer('old-2', new MissingCredentialsError());
    await ended();
    expect(getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['old-1', 'old-2']);
    const missing = { state: 'failed', failure: { cause: 'noCredentials' } };
    expect(states(result)).toEqual([{ state: 'done', imported: 4, duplicates: 0 }, missing, missing]);
    expect(result.current.configured).toBe(false);
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it('stays on its step, says where each account is, then what each brought, without a toast', async () => {
    const { result, answer, start, ended, asked, api, data } = await importing();
    expect(result.current.firstImport).toBeUndefined();
    await start();
    await asked('old-1');
    expect(result.current.progress).toEqual([]);
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true, busy: 'all' });
    expect(result.current.firstImport!.stage).toBe('running');
    expect(states(result)).toEqual([{ state: 'running' }, { state: 'waiting' }]);
    await answer('old-1', 79, 3);
    expect(states(result)).toEqual([{ state: 'done', imported: 79, duplicates: 3 }, { state: 'running' }]);
    await answer('old-2', 0);
    await ended();
    expect(result.current.firstImport!.stage).toBe('over');
    expect(states(result)).toEqual([
      { state: 'done', imported: 79, duplicates: 3 },
      { state: 'done', imported: 0, duplicates: 0 },
    ]);
    // Synced for good, yet the step stays until the user ends it.
    expect(stored(data)[0].accounts.every((a) => a.lastSyncedAt !== undefined)).toBe(true);
    expect(data.get('eb-setup-done')).toBe('1');
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true, busy: null });
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(result.current.log[0]).toMatchObject({ title: 'First import' });
  });

  it('runs once, whatever the clicks', async () => {
    const { result, answer, start, ended, getTransactions } = await importing([
      { ...TWO, accounts: [TWO.accounts[0]] },
    ]);
    await start();
    await act(async () => void result.current.startImport());
    await answer('old-1', 1);
    await ended();
    expect(getTransactions).toHaveBeenCalledTimes(1);
  });

  it('ends on the overview, which tells the bank connected, and forgets the import', async () => {
    const { result, answer, start, ended } = await importing();
    await start();
    await answer('old-1', 1);
    await answer('old-2', 1);
    await ended();
    act(() => result.current.finishImport());
    expect(result.current).toMatchObject({ view: 'overview', guideOpen: false, firstImport: undefined });
    expect(result.current.arrival).toMatchObject({ bank: 'Demo Bank', linked: 2 });
  });

  it('leaves the band to the last sync once the end screen said what came', async () => {
    const { result, answer, start, ended } = await importing();
    await start();
    await answer('old-1', 1);
    await answer('old-2', 1);
    await ended();
    act(() => result.current.finishImport('shown'));
    expect(result.current).toMatchObject({ view: 'overview', firstImport: undefined, arrival: undefined });
  });

  it('tells what came in the band where nothing may move, until the next sync', async () => {
    const { result, answer, start, ended } = await importing();
    await start();
    await answer('old-1', 2);
    await answer('old-2', 1);
    await ended();
    act(() => result.current.finishImport('told'));
    expect(result.current).toMatchObject({ view: 'overview', arrival: { kind: 'ready', ending: { total: 3 } } });
    act(() => result.current.setView('settings'));
    expect(result.current.arrival).toBeUndefined();
  });

  it('leaves the guide for good on the transactions', async () => {
    const { result, answer, start, ended } = await importing();
    await start();
    await answer('old-1', 1);
    await answer('old-2', 1);
    await ended();
    act(() => result.current.setView('entries'));
    expect(result.current).toMatchObject({ view: 'entries', guideOpen: false, firstImport: undefined });
  });

  it('tries only the account that failed again, and adds it to the total', async () => {
    const { result, answer, start, ended, getTransactions, api } = await importing();
    await start();
    await answer('old-1', down());
    await answer('old-2', 49);
    await ended();
    expect(states(result)).toEqual([
      {
        state: 'failed',
        failure: { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' },
      },
      { state: 'done', imported: 49, duplicates: 0 },
    ]);
    expect(result.current).toMatchObject({ view: 'guide', guide: 4 });
    // The step tells it, as the overview would.
    expect(api.toast.error).not.toHaveBeenCalled();
    getTransactions.mockClear();
    await start();
    expect(states(result)).toEqual([{ state: 'running' }, { state: 'done', imported: 49, duplicates: 0 }]);
    await answer('old-1', 79);
    await ended();
    expect(getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['old-1']);
    expect(result.current.firstImport!.lines.map((l) => 'imported' in l.progress && l.progress.imported)).toEqual([
      79, 49,
    ]);
  });

  it('keeps what was imported while the user goes back to fix the rest, and never closes on it', async () => {
    const { result, answer, start, ended, getTransactions } = await importing();
    await start();
    await answer('old-1', down());
    await answer('old-2', 49);
    await ended();
    act(() => result.current.leaveImport());
    expect(result.current).toMatchObject({ view: 'guide', guide: 4 });
    expect(result.current.firstImport!.stage).toBe('ready');
    act(() => result.current.openGuide(2));
    act(() => result.current.continueGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true });

    // The account that failed is left out instead: nothing is left to import.
    act(() => result.current.openGuide(3));
    await act(async () => {
      await link(result.current, 'sess-a', [{ uid: 'old-1', patch: { accountId: undefined, ignored: true } }]);
    });
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, guideOpen: true });
    getTransactions.mockClear();
    await start();
    await ended();
    expect(getTransactions).not.toHaveBeenCalled();
    expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ uid: 'old-2' }] });
  });

  it('shows the way in again after a renewal asked for by a consent that ended', async () => {
    const { result, answer, start, ended } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer(
      'old-1',
      new ApiError({
        status: 401,
        method: 'GET',
        path: '/x',
        apiCode: 'EXPIRED_SESSION',
        apiMessage: 'Session expired',
      }),
    );
    await ended();
    expect(states(result)![0]).toMatchObject({ failure: { cause: 'consent' } });
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    await act(() => result.current.renew('sess-a'));
    expect(result.current).toMatchObject({ view: 'renew', guideOpen: true, firstImport: { stage: 'ready' } });
    const state = startAuth.mock.lastCall![0].state as string;
    await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=${state}`)));
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: { stage: 'ready' } });
    await start();
    await answer('uid-1', 5);
    await ended();
    expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ uid: 'uid-1' }] });
  });

  it('asks a renewed bank only for the account that failed, and still counts the other', async () => {
    const { result, answer, start, ended, getTransactions } = await importing();
    await start();
    await answer('old-1', 79);
    await answer(
      'old-2',
      new ApiError({ status: 401, method: 'GET', path: '/x', apiCode: 'EXPIRED_SESSION', apiMessage: 'Expired' }),
    );
    await ended();
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    createSession.mockResolvedValueOnce({
      session_id: 'sess-9',
      aspsp: DEMO,
      access: { valid_until: '2027-06-01T00:00:00Z' },
      accounts: [
        { uid: 'new-1', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'new-2', name: 'JANE DOE CARD', currency: 'EUR' },
      ],
    });
    await act(() => result.current.renew('sess-a'));
    const state = startAuth.mock.lastCall![0].state as string;
    await act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=${state}`)));
    getTransactions.mockClear();
    await start();
    await answer('new-2', 49);
    await ended();
    expect(getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['new-2']);
    expect(states(result)).toEqual([
      { state: 'done', imported: 79, duplicates: 0 },
      { state: 'done', imported: 49, duplicates: 0 },
    ]);
  });

  it('keeps how many transactions of an account it could not read', async () => {
    const { result, start, ended, getTransactions } = await importing();
    getTransactions.mockImplementation(async (uid: string) => (uid === 'old-1' ? ([null, null] as never[]) : []));
    await start();
    await ended();
    expect(states(result)).toEqual([
      { state: 'done', imported: 0, duplicates: 0, unreadable: 2 },
      { state: 'done', imported: 0, duplicates: 0 },
    ]);
  });

  it('keeps that the bank limited the history of an account, unless its start leaves the rest out', async () => {
    const row = (day: string) =>
      [
        {
          entry_reference: day,
          transaction_amount: { amount: '1.00', currency: 'EUR' },
          credit_debit_indicator: 'DBIT',
          booking_date: day,
        },
      ] as unknown as never[];
    const [first, second] = TWO.accounts;
    const { result, start, ended, getTransactions } = await importing([
      { ...TWO, accounts: [first, { ...second, importFrom: '2026-12-01' }] },
    ]);
    const refused = new TransactionsPeriodError({
      status: 422,
      method: 'GET',
      path: '/x',
      apiCode: 'WRONG_TRANSACTIONS_PERIOD',
      apiMessage: 'Wrong transactions period requested',
    });
    getTransactions.mockImplementation(async (...[, options]: unknown[]) => {
      if ((options as { strategy?: string }).strategy) throw refused;
      return row('2026-11-20');
    });
    await start();
    await ended();
    expect(states(result)).toEqual([
      { state: 'done', imported: 0, duplicates: 0, limited: true },
      { state: 'done', imported: 0, duplicates: 0 },
    ]);
  });

  it('leaves out of the import an account archived in Wealthfolio, before it starts or while the bank answers', async () => {
    const { result, answer, start, ended, getTransactions, data } = await importing();
    syncDeps = { ...syncDeps, absent: new Map([['wf-1', 'archived']]) };
    await start();
    await answer('old-2', 4);
    await ended();
    expect(getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['old-2']);
    expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ uid: 'old-2' }] });
    expect(stored(data)[0].accounts[0]).toEqual(TWO.accounts[0]);
  });

  it('goes back to the way in when no account is left to import', async () => {
    const { result, answer, start, ended, api, data } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    syncDeps = { ...syncDeps, absenceOf: async () => 'archived' };
    await start();
    await answer('old-1', 4);
    await ended();
    expect(result.current.firstImport).toMatchObject({ stage: 'ready', lines: [] });
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, busy: null });
    expect(api.toast.success).not.toHaveBeenCalled();
    expect(data.has('eb-sync-log')).toBe(false);
    expect(data.has('eb-setup-done')).toBe(false);
  });

  it('leads back to the bank once the last account was deleted while its bank answers, and read as such', async () => {
    const { result, answer, start, ended, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    syncDeps = { ...syncDeps, absenceOf: async () => 'deleted' };
    await start();
    api.accounts.getAll.mockResolvedValue([]);
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.connections[0].accounts[0].absent).toBe('deleted'));
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: { stage: 'running' } });
    await answer('old-1', 4);
    await ended();
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, busy: null });
  });

  it('shows the way in again once another step was opened after a failure', async () => {
    const { result, answer, start, ended } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer('old-1', down());
    await ended();
    act(() => result.current.openGuide(1));
    expect(result.current.firstImport!.stage).toBe('ready');
  });

  it('fails every account at once, by its cause, when the sync cannot get ready', async () => {
    const { result, start, ended, api } = await importing();
    syncDeps = new MissingCredentialsError();
    await start();
    await ended();
    expect(states(result)).toEqual([
      { state: 'failed', failure: { cause: 'noCredentials' } },
      { state: 'failed', failure: { cause: 'noCredentials' } },
    ]);
    expect(api.toast.error).not.toHaveBeenCalled();
    syncDeps = new Error('Vault closed');
    await start();
    await ended();
    expect(states(result)![0]).toEqual({ state: 'failed', failure: { cause: 'other' } });
    expect(api.toast.error).toHaveBeenCalledWith('Vault closed');
  });

  it('tells what it imported even when the list could not be written', async () => {
    const { result, answer, start, ended, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    refuseWrites(api, 'eb-connections');
    await start();
    await answer('old-1', 79);
    await ended();
    expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ progress: { imported: 79 } }] });
    expect(api.toast.error).toHaveBeenCalledWith('Storage unavailable');
  });

  it('holds while the bank goes, removed in another tab, and leads to the bank only once left', async () => {
    const { result, answer, start, ended, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer('old-1', down());
    await ended();
    await act(async () => void (await updateConnections(api.storage, () => [])));
    expect(result.current).toMatchObject({ view: 'guide', guide: 4 });
    act(() => result.current.leaveImport());
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true });
  });

  describe('with every linked account paused', () => {
    const PAUSED = { ...TWO, accounts: TWO.accounts.map((a) => ({ ...a, syncEnabled: false })) };
    const pauses = (list: Connection[]) => list[0].accounts.map((a) => a.syncEnabled);

    it('stays on its step, which says so, without asking the bank', async () => {
      const { result, start, ended, getTransactions } = await importing([PAUSED]);
      await start();
      await ended();
      expect(getTransactions).not.toHaveBeenCalled();
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: undefined });
      expect(pauses(result.current.connections)).toEqual([false, false]);
    });

    it('resumes them and imports, once for two clicks', async () => {
      const { result, api, data, answer, ended, getTransactions } = await importing([PAUSED]);
      const release = holdWrite(api, 'eb-connections');
      let clicks!: Promise<unknown>;
      act(() => {
        clicks = Promise.all([result.current.resumeImport(), result.current.resumeImport()]);
      });
      try {
        await waitFor(() => expect(result.current.resuming).toBe(true));
        expect(result.current.firstImport).toBeUndefined();
      } finally {
        release();
      }
      await waitFor(() => expect(result.current.firstImport?.stage).toBe('running'));
      expect(result.current.resuming).toBe(false);
      expect(pauses(JSON.parse(data.get('eb-connections')!))).toEqual([true, true]);
      await answer('old-1', 1);
      await answer('old-2', 1);
      await ended();
      await act(async () => void (await clicks));
      expect(result.current.firstImport?.stage).toBe('over');
      expect(getTransactions).toHaveBeenCalledTimes(2);
    });

    it('stays there, still paused, with the error, when the list cannot be written', async () => {
      const { result, api, getTransactions } = await importing([PAUSED]);
      refuseWrites(api, 'eb-connections');
      await act(() => result.current.resumeImport());
      expect(api.toast.error).toHaveBeenCalledTimes(1);
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: undefined, resuming: false });
      expect(pauses(result.current.connections)).toEqual([false, false]);
      expect(getTransactions).not.toHaveBeenCalled();
    });

    it('says so again when they were paused in another tab after a failure', async () => {
      const { result, api, answer, start, ended, getTransactions } = await importing([
        { ...TWO, accounts: [TWO.accounts[0]] },
      ]);
      await start();
      await answer('old-1', down());
      await ended();
      expect(result.current.firstImport?.stage).toBe('over');
      await act(async () => void (await updateConnections(api.storage, () => [PAUSED])));
      await start();
      await ended();
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: { stage: 'ready' } });
      expect(getTransactions).toHaveBeenCalledTimes(1);
    });

    it('imports nothing once the user left meanwhile', async () => {
      const { result, api, getTransactions } = await importing([PAUSED]);
      const release = holdWrite(api, 'eb-connections');
      let resumed!: Promise<unknown>;
      act(() => {
        resumed = result.current.resumeImport();
      });
      act(() => result.current.setView('overview'));
      release();
      await act(async () => void (await resumed));
      expect(result.current).toMatchObject({ view: 'overview', firstImport: undefined });
      expect(getTransactions).not.toHaveBeenCalled();
    });
  });

  it('never starts over a sync under way, which asks for the same accounts', async () => {
    const { result, answer, asked, getTransactions } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    act(() => result.current.setView('overview'));
    let syncing!: Promise<unknown>;
    act(() => {
      syncing = result.current.sync({}, 'manual');
    });
    await asked('old-1');
    act(() => result.current.openGuide(4));
    await act(() => result.current.startImport());
    expect(result.current.firstImport).toBeUndefined();
    await answer('old-1', 1);
    await act(async () => void (await syncing));
    expect(getTransactions).toHaveBeenCalledTimes(1);
  });

  it('counts as the last pass of the auto sync turned on after it', async () => {
    const { result, answer, start, ended, data } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    const before = Date.now();
    await answer('old-1', 1);
    await ended();
    expect(data.has('eb-last-auto-sync')).toBe(false);
    await act(() => result.current.turnAutoSync(true));
    expect(result.current.settings.autoSync).toBe(true);
    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: true });
    expect(Number(data.get('eb-last-auto-sync'))).toBeGreaterThanOrEqual(before);
    expect(result.current.lastAutoRun).toBe(Number(data.get('eb-last-auto-sync')));
    await act(() => result.current.turnAutoSync(false));
    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: false });
  });

  it('is counted before the auto sync is stored on, as a pass due meanwhile would ask every bank again', async () => {
    const { result, answer, start, ended, data, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer('old-1', 1);
    await ended();
    const write = api.storage.set.getMockImplementation()!;
    const read = api.storage.get.getMockImplementation()!;
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-last-auto-sync') await new Promise((r) => setTimeout(r, 20));
      return read(key);
    });
    let counted: string | undefined;
    api.storage.set.mockImplementation(async (key: string, value: string) => {
      if (key === 'eb-settings') counted = data.get('eb-last-auto-sync');
      return write(key, value);
    });
    await act(() => result.current.turnAutoSync(true));
    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: true });
    expect(counted).toBeDefined();
  });

  it('keeps a setting changed while the import is being counted', async () => {
    const { result, answer, start, ended, data, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer('old-1', 1);
    await ended();
    const read = api.storage.get.getMockImplementation()!;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    api.storage.get.mockImplementation(async (key: string) => {
      if (key === 'eb-last-auto-sync') await held;
      return read(key);
    });
    const changes: Promise<unknown>[] = [];
    try {
      await act(async () => void changes.push(result.current.turnAutoSync(true)));
      await act(async () => void changes.push(result.current.updateSettings({ intervalHours: 24 })));
    } finally {
      release();
    }
    await act(() => Promise.all(changes));
    expect(result.current.settings).toMatchObject({ autoSync: true, intervalHours: 24 });
    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: true, intervalHours: 24 });
  });

  it('turns the auto sync on even when the last pass cannot be recorded', async () => {
    const { result, answer, start, ended, data, api } = await importing([{ ...TWO, accounts: [TWO.accounts[0]] }]);
    await start();
    await answer('old-1', 1);
    await ended();
    refuseWrites(api, 'eb-last-auto-sync');
    await act(() => result.current.turnAutoSync(true));
    expect(JSON.parse(data.get('eb-settings')!)).toMatchObject({ autoSync: true });
    expect(api.toast.error).not.toHaveBeenCalled();
    expect(api.logger.warn).toHaveBeenCalledWith('The import could not be counted as an auto sync');
  });
});

describe('useBankSync: the setup guide reopened from Settings', () => {
  const RETURN = 'https://example.com/wf-callback';
  const SYNCED: Connection = {
    ...BANK_A,
    accounts: [{ uid: 'a-1', name: 'Checking', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: SYNCED_AT }],
  };
  /** Bank A with a second account, linked and never synced, unless `more` says otherwise. */
  const withNever = (more: Partial<Connection['accounts'][number]> = {}): Connection => ({
    ...SYNCED,
    accounts: [...SYNCED.accounts, { uid: 'a-2', name: 'Savings', currency: 'EUR', accountId: 'wf-2', ...more }],
  });
  const NEVER = withNever();
  const PAUSED = withNever({ syncEnabled: false });

  /** A user set up long ago, on Settings, whose bank answers at once with `imported` new transactions. */
  async function onSettings(
    connections: Connection[] = [SYNCED],
    { imported = 3, ...more }: { imported?: number } & NonNullable<Parameters<typeof makeCtx>[0]> = {},
  ) {
    const made = makeCtx(more);
    made.data.set('eb-redirect-url', RETURN);
    made.data.set('eb-application', JSON.stringify({ ...SANDBOX_CHECK, kid: 'app-id' }));
    if (connections.length) made.data.set('eb-connections', JSON.stringify(connections));
    const deps = {
      ...heldSync().deps,
      getTransactions: vi.fn(async (_uid: string): Promise<never[]> => []),
      importActivities: vi.fn(async () => ({ summary: { imported, duplicates: 0, skipped: 0 } })),
      now: () => Date.now(),
    };
    syncDeps = deps;
    startAuth.mockResolvedValue({ url: 'https://bank.example/auth' });
    const { result, rerender } = renderHook((visit: number) => useBankSync(made.ctx, '', visit), { initialProps: 0 });
    await waitFor(() => expect(result.current.view).not.toBe('opening'));
    await waitFor(() => expect(result.current).toMatchObject({ savedUnread: false, settingsLoaded: true }));
    act(() => result.current.setView('settings'));
    return { ...made, result, rerender, deps };
  }
  async function reopened(...args: Parameters<typeof onSettings>) {
    const made = await onSettings(...args);
    act(() => made.result.current.reopenGuide());
    return made;
  }
  /** Reopened, then on to the import by the button of its welcome and of each step. */
  async function onImport(...args: Parameters<typeof onSettings>) {
    const made = await reopened(...args);
    act(() => made.result.current.continueGuide());
    act(() => made.result.current.continueGuide());
    act(() => made.result.current.continueGuide());
    act(() => made.result.current.continueFromBank());
    expect(made.result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true });
    return made;
  }

  it('shows its welcome, then the four steps in turn, writes nothing and asks no bank for its transactions', async () => {
    const { result, api, deps } = await onSettings([NEVER]);
    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    const writes = [api.storage.set, api.storage.delete, api.secrets.set, api.secrets.delete, api.accounts.create];
    writes.forEach((write) => write.mockClear());

    act(() => result.current.reopenGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 'welcome', guideOpen: true, reopened: true });
    act(() => result.current.continueGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 1, reopened: true });
    act(() => result.current.openGuide('welcome'));
    expect(result.current).toMatchObject({ view: 'guide', guide: 'welcome', reopened: true, fromSettings: true });
    act(() => result.current.continueGuide());
    act(() => result.current.continueGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 2, reopened: true });
    act(() => result.current.continueGuide());
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, flow: { step: 'choose' } });
    act(() => result.current.continueFromBank());
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true, firstImport: undefined });
    act(() => result.current.finishImport());
    expect(result.current).toMatchObject({ view: 'overview', guideOpen: false, reopened: false, arrival: undefined });

    await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    writes.forEach((write) => expect(write).not.toHaveBeenCalled());
    expect(deps.getTransactions).not.toHaveBeenCalled();
    expect(startAuth).not.toHaveBeenCalled();
  });

  it('is no reopened guide once closed, whatever page closed it, nor once the addon is loaded again', async () => {
    const { result, ctx } = await reopened();
    for (const page of ['settings', 'overview', 'entries'] as const) {
      act(() => result.current.reopenGuide());
      expect(result.current).toMatchObject({ reopened: true, fromSettings: true });
      act(() => result.current.setView(page));
      expect(result.current).toMatchObject({ view: page, guideOpen: false, reopened: false, fromSettings: false });
    }
    act(() => result.current.reopenGuide());
    const { result: again } = renderHook(() => useBankSync(ctx, ''));
    await waitFor(() => expect(again.current.view).toBe('overview'));
    expect(again.current).toMatchObject({ guideOpen: false, reopened: false, fromSettings: false });
  });

  it('opens the usual guide on its welcome while the setup is not over', async () => {
    const { result } = await onSettings([], { newUser: true });
    act(() => result.current.reopenGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 'welcome', guideOpen: true, reopened: false });
    act(() => result.current.continueGuide());
    expect(result.current).toMatchObject({ view: 'guide', guide: 1, reopened: false, fromSettings: true });
    act(() => result.current.setView('overview'));
    expect(result.current.fromSettings).toBe(false);
    expect(setupAside(result.current)).toEqual({ done: 2, next: 3 });
    act(() => result.current.openGuide(1));
    expect(result.current).toMatchObject({ view: 'guide', guide: 1, fromSettings: false });
  });

  it('opens once for two clicks', async () => {
    const { result } = await onSettings();
    act(() => {
      result.current.reopenGuide();
      result.current.reopenGuide();
    });
    expect(result.current).toMatchObject({ view: 'guide', guide: 'welcome', reopened: true });
  });

  it('stays open when Wealthfolio shows the page again', async () => {
    const { result, rerender } = await reopened();
    act(() => result.current.continueGuide());
    act(() => result.current.continueGuide());
    await act(async () => rerender(1));
    expect(result.current).toMatchObject({ view: 'guide', guide: 2, reopened: true });
  });

  it('imports only the account that never synced, and the band tells the last sync once the end said what came', async () => {
    const { result, deps, data } = await onImport([NEVER]);
    await act(() => Promise.all([result.current.startImport(), result.current.startImport()]));
    expect(deps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['a-2']);
    expect(result.current.firstImport).toMatchObject({ stage: 'over', lines: [{ uid: 'a-2' }] });
    expect(stored(data)[0].accounts[0].lastSyncedAt).toBe(SYNCED_AT);
    act(() => result.current.finishImport('shown'));
    expect(result.current).toMatchObject({ view: 'overview', reopened: false, arrival: undefined });
  });

  it('tells in the band what came where nothing may move, as after a first setup', async () => {
    const { result } = await onImport([NEVER]);
    await act(() => result.current.startImport());
    act(() => result.current.finishImport('told'));
    expect(result.current).toMatchObject({
      view: 'overview',
      reopened: false,
      arrival: { kind: 'ready', ending: { total: 3 } },
    });
  });

  it('finishes with nothing imported without a write, a call to a bank nor a word in the band', async () => {
    for (const end of ['shown', 'told'] as const) {
      const { result, api, deps } = await onImport();
      await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
      const writes = [api.storage.set, api.storage.delete, api.secrets.set, api.secrets.delete];
      writes.forEach((write) => write.mockClear());
      act(() => result.current.finishImport(end));
      await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
      expect(result.current).toMatchObject({ view: 'overview', reopened: false, arrival: undefined });
      writes.forEach((write) => expect(write).not.toHaveBeenCalled());
      expect(deps.getTransactions).not.toHaveBeenCalled();
    }
  });

  it('asks nothing of a bank with nothing left to import', async () => {
    const { result, deps } = await onImport();
    await act(() => result.current.startImport());
    expect(deps.getTransactions).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, firstImport: undefined });
  });

  it('imports an account linked to another Wealthfolio account since it synced', async () => {
    const { result, deps } = await reopened([SYNCED]);
    await act(async () => {
      await link(result.current, 'sess-a', [{ uid: 'a-1', patch: { accountId: 'wf-9' } }]);
    });
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true });
    await act(() => result.current.startImport());
    expect(deps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['a-1']);
  });

  describe('with a start moved back', () => {
    const FROM = { ...SYNCED, accounts: [{ ...SYNCED.accounts[0], importFrom: '2026-06-01' }] };
    const moveBack = (result: { current: BankSync }) =>
      act(async () => {
        await link(result.current, 'sess-a', [{ uid: 'a-1', patch: { accountId: 'wf-1', importFrom: '2025-01-01' } }]);
      });
    const left = ({ connections, starts }: BankSync) => leftToImport(connections, starts).ready;

    it('imports the synced account again, once', async () => {
      const { result, deps } = await reopened([FROM]);
      expect(left(result.current)).toBe(0);
      await moveBack(result);
      expect(left(result.current)).toBe(1);
      await act(() => result.current.startImport());
      expect(deps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['a-1']);
      expect(left(result.current)).toBe(0);
    });

    it('still has it to import after a failure', async () => {
      const { result, deps } = await reopened([FROM]);
      await moveBack(result);
      deps.getTransactions.mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
      await act(() => result.current.startImport());
      expect(result.current.firstImport?.lines[0].progress.state).toBe('failed');
      expect(left(result.current)).toBe(1);
    });

    it('forgets it once the guide closes', async () => {
      const { result } = await reopened([FROM]);
      await moveBack(result);
      act(() => result.current.setView('settings'));
      act(() => result.current.reopenGuide());
      expect(left(result.current)).toBe(0);
    });
  });

  it('links a new account without syncing, then goes on to the import', async () => {
    const { result, deps } = await reopened([withNever({ accountId: undefined })]);
    act(() => result.current.openGuide(3));
    act(() => result.current.setFlow({ step: 'accounts', sessionId: 'sess-a' }));
    await act(async () => {
      await link(result.current, 'sess-a', [{ uid: 'a-2', patch: { accountId: 'wf-2' } }]);
    });
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, flow: { step: 'choose' } });
    expect(deps.getTransactions).not.toHaveBeenCalled();
  });

  it('tries again only the account that failed, and keeps the total', async () => {
    const two = { ...NEVER, accounts: [...NEVER.accounts, { ...NEVER.accounts[1], uid: 'a-3', accountId: 'wf-3' }] };
    const { result, deps } = await onImport([two]);
    deps.getTransactions
      .mockImplementationOnce(async () => [])
      .mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
    await act(() => result.current.startImport());
    expect(result.current.firstImport!.lines.map((l) => l.progress.state)).toEqual(['done', 'failed']);
    await act(() => result.current.startImport());
    expect(deps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['a-2', 'a-3', 'a-3']);
    act(() => result.current.finishImport('told'));
    expect(result.current.arrival).toMatchObject({ kind: 'ready', ending: { total: 6 } });
  });

  it('says nothing in the band of an import that brought nothing before a failure, once another sync did', async () => {
    const two = { ...NEVER, accounts: [...NEVER.accounts, { ...NEVER.accounts[1], uid: 'a-3', accountId: 'wf-3' }] };
    const { result, deps, api } = await onImport([two], { imported: 0 });
    deps.getTransactions
      .mockImplementationOnce(async () => [])
      .mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
    await act(() => result.current.startImport());
    act(() => result.current.leaveImport());
    await act(async () => {
      await updateConnections(api.storage, (list) =>
        list.map((c) => ({ ...c, accounts: c.accounts.map((a) => ({ ...a, lastSyncedAt: SYNCED_AT })) })),
      );
    });
    expect(result.current.firstImport).toMatchObject({ stage: 'ready' });
    act(() => result.current.finishImport('told'));
    expect(result.current).toMatchObject({ view: 'overview', arrival: undefined });
  });

  it('says in the band what came before a failure, finished without the end screen', async () => {
    const two = { ...NEVER, accounts: [...NEVER.accounts, { ...NEVER.accounts[1], uid: 'a-3', accountId: 'wf-3' }] };
    const { result, deps } = await onImport([two]);
    deps.getTransactions
      .mockImplementationOnce(async () => [])
      .mockRejectedValueOnce(new UnreachableError(msg('errors.unreachable')));
    await act(() => result.current.startImport());
    act(() => result.current.finishImport());
    expect(result.current.arrival).toMatchObject({ kind: 'imported', ending: { total: 3 } });
  });

  it('resumes only the paused account that never synced', async () => {
    const paused = { ...PAUSED, accounts: [{ ...PAUSED.accounts[0], syncEnabled: false }, PAUSED.accounts[1]] };
    const { result, deps, data } = await onImport([paused]);
    await act(() => result.current.resumeImport());
    expect(stored(data)[0].accounts.map((a) => a.syncEnabled)).toEqual([false, true]);
    expect(deps.getTransactions.mock.calls.map(([uid]) => uid)).toEqual(['a-2']);
  });

  it('counts its import as an auto sync only when it asked for every account', async () => {
    const some = await onImport([NEVER]);
    await act(() => some.result.current.startImport());
    await act(() => some.result.current.turnAutoSync(true));
    expect(some.result.current.settings.autoSync).toBe(true);
    expect(some.data.has('eb-last-auto-sync')).toBe(false);

    const { lastSyncedAt: _never, ...fresh } = SYNCED.accounts[0];
    const every = await onImport([{ ...SYNCED, accounts: [fresh] }]);
    await act(() => every.result.current.startImport());
    await act(() => every.result.current.turnAutoSync(true));
    expect(every.data.has('eb-last-auto-sync')).toBe(true);
  });

  it('has nothing left to import once an auto sync brought the account meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-13T10:00:00Z') });
    try {
      const { result, api, data, deps } = await onImport([NEVER]);
      data.set('eb-settings', JSON.stringify({ ...DEFAULT_SETTINGS, autoSync: true }));
      await act(async () => {
        await autoSyncIfDue({
          storage: api.storage,
          createSyncDeps: async () => deps as never,
          now: () => Date.now(),
          log: () => {},
        });
      });
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true });
      deps.getTransactions.mockClear();
      await act(() => result.current.startImport());
      expect(deps.getTransactions).not.toHaveBeenCalled();
      expect(result.current.firstImport).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes back to the bank once the last one is removed in another tab, and stays reopened', async () => {
    const { result, api } = await onImport();
    await act(async () => void (await updateConnections(api.storage, () => [])));
    expect(result.current).toMatchObject({ view: 'add', guideOpen: true, reopened: true, flow: { step: 'choose' } });
    act(() => result.current.continueFromBank());
    expect(result.current).toMatchObject({ view: 'add', reopened: true });
  });

  it('keeps the step on screen when another tab renews the bank', async () => {
    const { result, data } = await onImport([NEVER]);
    data.set('eb-connections', JSON.stringify([{ ...NEVER, sessionId: 'sess-new' }]));
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.connections[0].sessionId).toBe('sess-new'));
    expect(result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true });
  });

  describe('with an answer of a bank', () => {
    const OTHER = { name: 'Other Bank', country: 'FR' };
    const signIn = async (result: { current: BankSync }, bank = OTHER) => {
      await act(() => result.current.connect(bank));
      return startAuth.mock.lastCall![0].state as string;
    };
    const paste = (result: { current: BankSync }, state: string) =>
      act(async () => void (await result.current.submitReturnUrl(`${RETURN}?code=c&state=${state}`)));

    it('shows the accounts of a new bank on step 3', async () => {
      const { result } = await reopened();
      act(() => result.current.openGuide(3));
      await paste(result, await signIn(result));
      expect(result.current).toMatchObject({
        view: 'add',
        reopened: true,
        flow: { step: 'accounts', sessionId: 'sess-1' },
      });
    });

    it('shows the accounts of a new bank once its session opens, the guide left meanwhile', async () => {
      const { result } = await onSettings();
      act(() => result.current.reopenGuide());
      act(() => result.current.openGuide(3));
      const state = await signIn(result);
      let open = () => {};
      const session: unknown = await createSession();
      createSession.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            open = () => resolve(session);
          }),
      );
      let pasted: Promise<unknown> = Promise.resolve();
      try {
        act(() => {
          pasted = result.current.submitReturnUrl(`${RETURN}?code=c&state=${state}`);
        });
        await waitFor(() => expect(result.current.flow.step).toBe('connecting'));
        act(() => result.current.setView('overview'));
        expect(result.current).toMatchObject({ guideOpen: false, reopened: false });
      } finally {
        open();
        await act(async () => void (await pasted));
      }
      expect(result.current).toMatchObject({ view: 'add', guideOpen: false, flow: { step: 'accounts' } });
    });

    it('never leaves another step, where a toast tells it', async () => {
      for (const step of ['welcome', 1, 2, 4] as const) {
        const { result, api } = await reopened();
        act(() => result.current.openGuide(3));
        const state = await signIn(result);
        act(() => result.current.openGuide(step));
        await paste(result, state);
        expect(result.current).toMatchObject({ view: 'guide', guide: step, reopened: true });
        expect(api.toast.success).toHaveBeenCalledExactlyOnceWith('Other Bank connected. 1 account to link.');
        cleanup();
      }
    });

    it('goes on to the import after a renewal, which asks nothing of the bank', async () => {
      createSession.mockResolvedValue({
        session_id: 'sess-new',
        access: { valid_until: '2027-06-01T00:00:00Z' },
        accounts: [{ uid: 'n-1', name: 'Checking', currency: 'EUR' }],
      });
      const { result, deps } = await reopened();
      act(() => result.current.openGuide(3));
      await act(() => result.current.renew('sess-a'));
      expect(result.current).toMatchObject({ view: 'renew', reopened: true });
      await paste(result, startAuth.mock.lastCall![0].state);
      expect(result.current).toMatchObject({ view: 'guide', guide: 4, reopened: true });
      expect(result.current.connections[0]).toMatchObject({
        sessionId: 'sess-new',
        accounts: [{ accountId: 'wf-1', lastSyncedAt: SYNCED_AT }],
      });
      expect(deps.getTransactions).not.toHaveBeenCalled();
    });

    it('shows on step 3 a sign-in left waiting when the user went to Settings', async () => {
      const { result } = await onSettings();
      act(() => result.current.setView('add'));
      const state = await signIn(result);
      act(() => result.current.setView('settings'));
      act(() => result.current.reopenGuide());
      expect(result.current).toMatchObject({ view: 'guide', guide: 'welcome', reopened: true });
      act(() => result.current.openGuide(3));
      expect(result.current).toMatchObject({ view: 'add', flow: { step: 'signIn' } });
      await paste(result, state);
      expect(result.current.flow).toEqual({ step: 'accounts', sessionId: 'sess-1' });
    });
  });
});
