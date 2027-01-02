import type { AddonContext } from '@wealthfolio/addon-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeJwt } from '../test-utils/jwt';
import { createClient, createSyncDeps } from './api-deps';
import { storeCredentials, type CheckedApplication } from './credentials';
import type { Connection } from './state';
import { syncConnection } from './sync';
import { MissingCredentialsError } from './token';

const sign = vi.hoisted(() => vi.fn());
vi.mock('./jwt', async (original) => ({ ...(await original<typeof import('./jwt')>()), signJwt: sign }));

const START = Date.parse('2027-01-10T08:00:00Z');
const MINUTE = 60_000;

/** A device and what Enable Banking answers it: 401 for an expired token, as Wealthfolio reads it at each request. */
function device(secrets: Map<string, string>, storage = new Map<string, string>()) {
  const sent: string[] = [];
  const asked = vi.fn(async (_url: string): Promise<unknown> => ({ transactions: [], continuation_key: null }));
  const api = {
    secrets: {
      get: async (k: string) => secrets.get(k) ?? null,
      set: async (k: string, v: string) => void secrets.set(k, v),
      delete: async (k: string) => void secrets.delete(k),
    },
    storage: {
      get: async (k: string) => storage.get(k) ?? null,
      set: vi.fn(async (k: string, v: string) => void storage.set(k, v)),
      delete: vi.fn(async (k: string) => void storage.delete(k)),
    },
    accounts: { getAll: async () => [] },
    logger: { warn: vi.fn() },
    network: {
      request: async ({ url, auth }: { url: string; auth: { secretKey: string } }) => {
        const token = secrets.get(auth.secretKey);
        if (!token) throw new Error('Addon network auth secret was not found');
        sent.push(token);
        const { exp } = JSON.parse(atob(token.split('.')[1])) as { exp: number };
        if (exp * 1000 <= Date.now()) return { status: 401, headers: {}, body: '{"message":"Unauthorized"}' };
        return { status: 200, headers: {}, body: JSON.stringify(await asked(url)) };
      },
    },
  };
  return { api: api as unknown as AddonContext['api'], raw: api, secrets, storage, sent, asked };
}
const withKey = () =>
  new Map([
    ['eb-app-id', 'app-1'],
    ['eb-private-key', 'PEM'],
  ]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START });
  sign.mockImplementation(
    async (o: { applicationId: string; privateKeyPem: string; now: number; ttlSeconds: number }) =>
      fakeJwt(o.applicationId, o.now + o.ttlSeconds, o.privateKeyPem),
  );
});
afterEach(() => vi.useRealTimers());

describe('the token of a client', () => {
  it('is signed again during a pass longer than it lasts, so no page is refused', async () => {
    const { api, asked, sent } = device(withKey());
    asked.mockImplementation(async (url) => {
      const page = Number(new URL(url).searchParams.get('continuation_key') ?? 0);
      vi.setSystemTime(Date.now() + 10 * MINUTE);
      return { transactions: [{ page }], continuation_key: page < 12 ? String(page + 1) : null };
    });
    expect(await (await createClient(api)).getTransactions('acc', {})).toHaveLength(13);
    expect(new Set(sent).size).toBeGreaterThan(1);
  });

  it('is the one of the new credentials from the next page on, once they are replaced during a pass', async () => {
    const { api, raw, asked, sent } = device(withKey());
    asked.mockImplementationOnce(async () => {
      await storeCredentials(
        { ...raw, sign, now: () => Date.now() / 1000, clock: Date.now } as never,
        // The same application: its key id does not tell the key changed.
        { appId: 'app-1', privateKey: 'NEW-PEM' },
        { kid: 'app-1' } as CheckedApplication,
      );
      return { transactions: [], continuation_key: 'k1' };
    });
    await (await createClient(api)).getTransactions('acc', {});
    expect(sent.map((token) => token.split('.')[2])).toEqual(['PEM', 'NEW-PEM']);
  });
});

describe('a pass whose vault fails before a page', () => {
  it('fails as one without an answer, so the next syncs still ask for the recent transactions alone', async () => {
    const { api, raw } = device(withKey());
    const read = raw.secrets.get;
    const deps = await createSyncDeps(api);
    raw.secrets.get = async () => {
      throw new Error('keychain locked');
    };
    const syncedAt = START - 24 * 60 * MINUTE;
    const connection: Connection = {
      sessionId: 's1',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [
        {
          uid: 'acc',
          name: 'A',
          currency: 'EUR',
          accountId: 'wf-1',
          lastSyncedOn: '2027-01-09',
          lastSyncedAt: syncedAt,
          wholeRead: { on: '2027-01-09', at: syncedAt, since: '2026-01-05' },
        },
      ],
    };
    const { outcomes } = await syncConnection(connection, deps, undefined, true);
    raw.secrets.get = read;
    expect(outcomes).toMatchObject([{ result: { failure: { cause: 'unreachable' } } }]);
    expect(outcomes[0]).not.toHaveProperty('gaveWay');
  });
});

describe('a paired device, which gets the storage of the other one and not its secrets', () => {
  it('sends a token of its own while the other one holds a newer one', async () => {
    const [a, b] = [device(withKey()), device(withKey())];
    await (await createClient(b.api)).getTransactions('acc', {});
    vi.setSystemTime(START + 26 * 60 * MINUTE);
    await (await createClient(a.api)).getTransactions('acc', {});
    for (const [k, v] of a.storage) b.storage.set(k, v);
    vi.setSystemTime(START + 26 * 60 * MINUTE + 10 * MINUTE);
    await expect((await createClient(b.api)).getTransactions('acc', {})).resolves.toEqual([]);
  });

  it('tells missing credentials without a key, and neither asks nor writes anything', async () => {
    // The expiry a version up to 2.0.0 writes on the other device.
    const storage = new Map([['eb-jwt-exp', String(START / 1000 + 3600)]]);
    const { api, raw, secrets, sent } = device(new Map(), storage);
    await expect(createClient(api)).rejects.toBeInstanceOf(MissingCredentialsError);
    await expect(createSyncDeps(api)).rejects.toBeInstanceOf(MissingCredentialsError);
    expect(sent).toEqual([]);
    expect(secrets.size).toBe(0);
    expect(raw.storage.set).not.toHaveBeenCalled();
    expect(raw.storage.delete).not.toHaveBeenCalled();
  });
});
