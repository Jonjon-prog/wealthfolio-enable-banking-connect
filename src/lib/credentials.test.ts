import { describe, expect, it, vi } from 'vitest';
import type { NetworkLike } from './client';
import {
  ReplacedMeanwhileError,
  CHECK_TOKEN_SECRET,
  checkCredentials,
  clearRefusal,
  credentialsRefusedAt,
  loadApplication,
  loadRefusal,
  replacedApplication,
  saveApplication,
  saveRefusal,
  storeCredentials,
  type CheckedApplication,
  type CredentialDeps,
} from './credentials';
import { fakeJwt } from '../test-utils/jwt';
import type { SignJwtOptions } from './jwt';
import { AddonError, msg } from './message';
import type { Connection, LinkedAccount } from './state';
import { ensureToken } from './token';

const SAVED_ID = '11111111-1111-4111-8111-111111111111';
const NEW_ID = '22222222-2222-4222-8222-222222222222';
// Local noon, so the local day of the check is December 11 in every time zone.
const NOW = new Date(2026, 11, 11, 12, 0, 0).getTime() / 1000;

/** The token of the saved credentials, valid for a while. */
const LIVE = fakeJwt(SAVED_ID, NOW + 1000);
/** What the addon signs with the new ones. */
const SIGNED = fakeJwt(NEW_ID, NOW + 3600, 'NEW-PEM');

const APPLICATION = {
  name: 'My app',
  description: 'Personal use',
  kid: NEW_ID,
  environment: 'PRODUCTION',
  redirect_urls: ['https://example.com/wf-callback'],
  active: true,
  countries: ['FR'],
  services: ['AIS'],
};

const reply = (status: number, body: unknown) => ({ status, headers: {}, body: JSON.stringify(body) });

const sign = async ({ applicationId, privateKeyPem, now, ttlSeconds }: SignJwtOptions) =>
  fakeJwt(applicationId, now + ttlSeconds, privateKeyPem);

function deps(response: () => Promise<Awaited<ReturnType<NetworkLike['request']>>>) {
  const secrets = new Map<string, string>([
    ['eb-app-id', SAVED_ID],
    ['eb-private-key', 'SAVED-PEM'],
    ['eb-jwt', LIVE],
  ]);
  const storage = new Map<string, string>();
  // What the token secret held when the request went out, as the host reads it then.
  const sent: Array<string | undefined> = [];
  const request = vi.fn<NetworkLike['request']>(async (req) => {
    sent.push(secrets.get(req.auth!.secretKey));
    return response();
  });
  const d: CredentialDeps = {
    secrets: {
      get: async (k) => secrets.get(k) ?? null,
      set: vi.fn(async (k: string, v: string) => void secrets.set(k, v)),
      delete: vi.fn(async (k: string) => void secrets.delete(k)),
    },
    storage: {
      get: async (k) => storage.get(k) ?? null,
      set: async (k, v) => void storage.set(k, v),
      delete: async (k) => void storage.delete(k),
    },
    network: { request },
    sign: vi.fn(sign),
    now: () => NOW,
    clock: () => NOW * 1000,
  };
  return { d, secrets, storage, request, sent };
}

const untouched = (secrets: Map<string, string>, storage: Map<string, string>) => {
  expect(secrets.get('eb-app-id')).toBe(SAVED_ID);
  expect(secrets.get('eb-private-key')).toBe('SAVED-PEM');
  expect(secrets.get('eb-jwt')).toBe(LIVE);
  expect(storage.has('eb-application')).toBe(false);
};

describe('checkCredentials', () => {
  it('dates the check when Enable Banking accepts it, to the millisecond, and signs with the time before', async () => {
    let answered = false;
    const { d } = deps(async () => {
      answered = true;
      return reply(200, APPLICATION);
    });
    d.clock = () => NOW * 1000 + (answered ? 700 : 300);

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toMatchObject({ application: { checkedAt: NOW * 1000 + 700 } });
    expect(d.sign).toHaveBeenCalledWith(expect.objectContaining({ now: NOW }));
  });

  it('asks GET /application with a token signed by the candidate id and key, under its own secret', async () => {
    const { d, request, sent } = deps(async () => reply(200, APPLICATION));

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toEqual({
      application: {
        kid: NEW_ID,
        name: 'My app',
        environment: 'PRODUCTION',
        active: true,
        redirectUrls: ['https://example.com/wf-callback'],
        checkedOn: '2026-12-11',
        checkedAt: NOW * 1000,
      },
    });
    expect(d.sign).toHaveBeenCalledWith({
      applicationId: NEW_ID,
      privateKeyPem: 'NEW-PEM',
      now: NOW,
      ttlSeconds: 120,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.enablebanking.com/application',
        method: 'GET',
        auth: { type: 'bearer', secretKey: CHECK_TOKEN_SECRET },
      }),
    );
    expect(sent).toEqual([fakeJwt(NEW_ID, NOW + 120, 'NEW-PEM')]);
  });

  it('gives no verdict when Enable Banking answers for another application, as a check in another tab crossed it', async () => {
    const { d } = deps(async () => reply(200, { ...APPLICATION, kid: SAVED_ID }));

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toEqual({ problem: msg('settings.checkError.crossed') });
  });

  it('gives no verdict when another check replaced its token before the answer came', async () => {
    let other = '';
    const { d, secrets } = deps(async () => {
      // Another tab's check writes its own token, then the answer comes.
      secrets.set(CHECK_TOKEN_SECRET, other);
      return reply(401, { message: 'Unauthorized' });
    });
    other = 'jwt(other)';

    const result = await checkCredentials(d, { appId: SAVED_ID });

    expect(result).toEqual({ problem: msg('settings.checkError.crossed') });
  });

  it('gives no verdict when another check dropped its token before the answer came', async () => {
    const { d, secrets } = deps(async () => {
      secrets.delete(CHECK_TOKEN_SECRET);
      return reply(200, APPLICATION);
    });
    await expect(checkCredentials(d, { appId: NEW_ID, privateKey: 'P' })).resolves.toEqual({
      problem: msg('settings.checkError.crossed'),
    });
  });

  it('gives no verdict, in the host words, when the check token cannot be read back', async () => {
    const { d } = deps(async () => reply(401, { message: 'Unauthorized' }));
    const get = d.secrets.get;
    d.secrets.get = async (k) => {
      if (k === CHECK_TOKEN_SECRET) throw new Error('The secret store is unavailable');
      return get(k);
    };
    await expect(checkCredentials(d, { appId: SAVED_ID })).resolves.toEqual({
      problem: 'The secret store is unavailable',
    });
  });

  it('takes the id it checked when the answer names none, whatever its case', async () => {
    const { kid: _, ...unnamed } = APPLICATION;
    const { d } = deps(async () => reply(200, unnamed));
    await expect(checkCredentials(d, { appId: NEW_ID, privateKey: 'P' })).resolves.toMatchObject({
      application: { kid: NEW_ID },
    });
    const { d: upper } = deps(async () => reply(200, { ...APPLICATION, kid: NEW_ID.toUpperCase() }));
    await expect(checkCredentials(upper, { appId: NEW_ID, privateKey: 'P' })).resolves.toMatchObject({
      application: { kid: NEW_ID },
    });
  });

  it('uses the saved key when no key is given, so the id alone can change', async () => {
    const { d, sent } = deps(async () => reply(200, APPLICATION));

    const result = await checkCredentials(d, { appId: NEW_ID });

    expect('application' in result).toBe(true);
    expect(sent).toEqual([fakeJwt(NEW_ID, NOW + 120, 'SAVED-PEM')]);
  });

  it('trims the id it sends and keeps', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    const result = await checkCredentials(d, { appId: `  ${NEW_ID} ` });
    expect(d.sign).toHaveBeenCalledWith(expect.objectContaining({ applicationId: NEW_ID }));
    expect(result).toEqual({ application: expect.objectContaining({ kid: NEW_ID }) });
  });

  it.each([
    ['a 401', async () => reply(401, { code: 401, message: 'Unauthorized' }), msg('settings.checkError.refused')],
    [
      'a 403 for an unknown application',
      async () => reply(403, { code: 403, message: 'Application does not exist' }),
      msg('settings.checkError.unknownApplication'),
    ],
    [
      'another 403',
      async () => reply(403, { code: 403, message: 'Unauthorized IP address' }),
      msg('settings.checkError.other', { status: 403, detail: 'Unauthorized IP address' }),
    ],
    [
      'a 500',
      async () => reply(500, { code: 500, message: 'Internal error' }),
      msg('settings.checkError.other', { status: 500, detail: 'Internal error' }),
    ],
    [
      'a network failure',
      async () => {
        throw new Error('Failed to fetch');
      },
      msg('errors.unreachable'),
    ],
    [
      'a host that is not approved',
      async () => {
        throw new Error("Addon network host 'api.enablebanking.com' is not approved");
      },
      msg('hostApproval.request', { host: 'api.enablebanking.com' }),
    ],
    [
      'a local-host refusal',
      async () => {
        throw new Error('Addon network host is not allowed');
      },
      msg('errors.unreachable'),
    ],
  ])('words %s, deletes the check token and changes nothing saved', async (_, response, problem) => {
    const { d, secrets, storage } = deps(response);

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toMatchObject({ problem });
    expect(secrets.has(CHECK_TOKEN_SECRET)).toBe(false);
    untouched(secrets, storage);
  });

  it('never puts the path or the request in the wording of another error', async () => {
    const { d } = deps(async () => reply(404, { code: 404, message: 'Not found' }));
    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });
    expect(JSON.stringify(result)).not.toMatch(/application|GET/);
  });

  it('deletes the check token after a success too, without blanking it', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect('application' in result).toBe(true);
    expect(d.secrets.delete).toHaveBeenCalledWith(CHECK_TOKEN_SECRET);
    expect(d.secrets.set).not.toHaveBeenCalledWith(CHECK_TOKEN_SECRET, '');
    expect(secrets.has(CHECK_TOKEN_SECRET)).toBe(false);
  });

  it.each([
    [
      'refuses to delete',
      (d: CredentialDeps) => {
        d.secrets.delete = vi.fn(async () => {
          throw new Error("Unknown addon host API method 'secrets.delete'");
        });
      },
    ],
    [
      'has no delete',
      (d: CredentialDeps) => {
        delete d.secrets.delete;
      },
    ],
  ])('blanks the check token when the host %s, and answers the same', async (_, withoutDelete) => {
    const { d, secrets, storage } = deps(async () => reply(200, APPLICATION));
    const expected = await checkCredentials(deps(async () => reply(200, APPLICATION)).d, {
      appId: NEW_ID,
      privateKey: 'NEW-PEM',
    });
    withoutDelete(d);

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toEqual(expected);
    expect(secrets.get(CHECK_TOKEN_SECRET)).toBe('');
    untouched(secrets, storage);
  });

  it('still answers when the check token can be neither deleted nor blanked, as it dies on its own', async () => {
    const { d, secrets, storage } = deps(async () => reply(401, { message: 'Unauthorized' }));
    const set = d.secrets.set;
    d.secrets.delete = vi.fn(async () => {
      throw new Error('SECRET_STORE_UNAVAILABLE');
    });
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === CHECK_TOKEN_SECRET && v === '') throw new Error('SECRET_STORE_UNAVAILABLE');
      return set(k, v);
    });

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toEqual({ problem: msg('settings.checkError.refused'), refused: true });
    untouched(secrets, storage);
  });

  it('says the key cannot be used when signing fails, without calling the API', async () => {
    const { d, secrets, storage, request } = deps(async () => reply(200, APPLICATION));
    d.sign = vi.fn(async () => {
      throw new Error('DataError');
    });

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'BAD-PEM' });

    expect(result).toEqual({ problem: msg('settings.checkError.keyUnusable') });
    expect(request).not.toHaveBeenCalled();
    untouched(secrets, storage);
  });

  it('shows the host message when the vault refuses the check token', async () => {
    const { d, secrets, storage, request } = deps(async () => reply(200, APPLICATION));
    d.secrets.set = vi.fn(async () => {
      throw new Error('The secret store is unavailable');
    });

    const result = await checkCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' });

    expect(result).toEqual({ problem: 'The secret store is unavailable' });
    expect(request).not.toHaveBeenCalled();
    untouched(secrets, storage);
  });

  it('shows the host message when the vault cannot be read', async () => {
    const { d, request } = deps(async () => reply(200, APPLICATION));
    d.secrets.get = async () => {
      throw new Error('The secret store is unavailable');
    };

    const result = await checkCredentials(d, { appId: NEW_ID });

    expect(result).toEqual({ problem: 'The secret store is unavailable' });
    expect(request).not.toHaveBeenCalled();
  });

  it('asks for the key when none is given or saved', async () => {
    const { d, secrets, request } = deps(async () => reply(200, APPLICATION));
    secrets.delete('eb-private-key');

    const result = await checkCredentials(d, { appId: NEW_ID });

    expect(result).toEqual({ problem: msg('errors.notConfigured') });
    expect(request).not.toHaveBeenCalled();
  });
});

const CHECKED: CheckedApplication = {
  kid: NEW_ID,
  name: 'My app',
  environment: 'SANDBOX',
  active: true,
  redirectUrls: [],
  checkedOn: '2026-12-11',
  checkedAt: NOW * 1000,
};

describe('storeCredentials', () => {
  it('writes the id and the new key, signs the token with them and keeps the summary', async () => {
    const { d, secrets, storage } = deps(async () => reply(200, APPLICATION));

    const stored = await storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED);

    expect(secrets.get('eb-app-id')).toBe(NEW_ID);
    expect(secrets.get('eb-private-key')).toBe('NEW-PEM');
    expect(secrets.get('eb-jwt')).toBe(SIGNED);
    expect(JSON.parse(storage.get('eb-application')!)).toEqual(stored);
  });

  it('dates the acceptance once every request uses the new credentials, not at the check', async () => {
    // A sync sent between the check and the save still used the previous credentials: its refusal is theirs.
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    let clock = 500;
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      await set(k, v);
      clock += 10;
    });
    d.clock = () => clock;

    const stored = await storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, { ...CHECKED, checkedAt: 100 });

    expect(secrets.get('eb-jwt')).toBe(SIGNED);
    expect(stored).toEqual({ ...CHECKED, checkedAt: 530 });
  });

  it('still saves when the new token cannot be signed, and blanks the previous one so no request carries it', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    d.sign = vi.fn(async () => {
      throw new Error('Signing failed');
    });
    d.clock = () => 999;

    await expect(
      storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, { ...CHECKED, checkedAt: 100 }),
    ).resolves.toEqual({ ...CHECKED, checkedAt: 999 });
    expect(secrets.get('eb-app-id')).toBe(NEW_ID);
    expect(secrets.get('eb-jwt')).toBe('');
  });

  it('writes nothing when the saved application is no longer the one the user agreed to replace', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    // Another tab saved a third application since the user was asked.
    secrets.set('eb-app-id', 'third-id');

    await expect(
      storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED, { replacing: SAVED_ID }),
    ).rejects.toBeInstanceOf(ReplacedMeanwhileError);
    expect(secrets.get('eb-app-id')).toBe('third-id');
    expect(secrets.get('eb-private-key')).toBe('SAVED-PEM');

    await storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED, { replacing: 'third-id' });
    expect(secrets.get('eb-app-id')).toBe(NEW_ID);
  });

  it('replaces the key of the same application without asking', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    await storeCredentials(d, { appId: SAVED_ID, privateKey: 'NEW-PEM' }, CHECKED, { replacing: undefined });
    expect(secrets.get('eb-private-key')).toBe('NEW-PEM');
  });

  it('puts the previous id and key back when a write fails', async () => {
    const { d, secrets, storage } = deps(async () => reply(200, APPLICATION));
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === 'eb-app-id' && v === NEW_ID) throw new Error('The secret store is unavailable');
      return set(k, v);
    });

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow(
      'The secret store is unavailable',
    );
    expect(secrets.get('eb-app-id')).toBe(SAVED_ID);
    expect(secrets.get('eb-private-key')).toBe('SAVED-PEM');
    expect(storage.has('eb-application')).toBe(false);
  });

  it('keeps the cached token of the restored pair when a write fails, so sync goes on with it', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === 'eb-app-id' && v === NEW_ID) throw new Error('The secret store is unavailable');
      return set(k, v);
    });

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow();
    expect(secrets.get('eb-jwt')).toBe(LIVE);
    await ensureToken(d);
    expect(secrets.get('eb-jwt')).toBe(LIVE);
  });

  it.each([
    ['another application', NEW_ID],
    ['the same application, whose key id says nothing of the change', SAVED_ID],
  ])(
    'undoes the save of %s when the token cannot be written, so no request carries the former one',
    async (_, appId) => {
      for (const written of [false, true]) {
        const { d, secrets, storage } = deps(async () => reply(200, APPLICATION));
        const set = d.secrets.set;
        d.secrets.set = vi.fn(async (k: string, v: string) => {
          if (k !== 'eb-jwt' || v === LIVE) return set(k, v);
          // The vault may fail once the value is in.
          if (written) await set(k, v);
          throw new Error('The secret store is unavailable');
        });

        await expect(storeCredentials(d, { appId, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow(
          'The secret store is unavailable',
        );
        untouched(secrets, storage);
      }
    },
  );

  it('drops a token it can neither replace nor put back, so the next request signs one with the restored pair', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === 'eb-jwt') throw new Error('The secret store is unavailable');
      return set(k, v);
    });

    await expect(storeCredentials(d, { appId: SAVED_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow(
      'The secret store is unavailable',
    );
    expect([secrets.get('eb-app-id'), secrets.get('eb-private-key')]).toEqual([SAVED_ID, 'SAVED-PEM']);
    expect(secrets.has('eb-jwt')).toBe(false);
  });

  it('never leaves a token of the key it replaces once the new one is saved, for the same application', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    await storeCredentials(d, { appId: SAVED_ID, privateKey: 'NEW-PEM' }, CHECKED);
    expect(secrets.get('eb-jwt')).toBe(fakeJwt(SAVED_ID, NOW + 3600, 'NEW-PEM'));
  });

  it('leaves the former token in place until the new one, so a sync under way always has one to send', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    const held: Array<string | undefined> = [];
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      held.push(secrets.get('eb-jwt'));
      return set(k, v);
    });
    await storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED);
    expect(held).toEqual([LIVE, LIVE, LIVE]);
    expect(secrets.get('eb-jwt')).toBe(SIGNED);
  });

  it('makes a token refresh wait for the writes, then sign with the new pair', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.delete('eb-jwt');
    const set = d.secrets.set;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    // The key is written, then the id waits: a refresh now would read the new key with the previous id.
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      await set(k, v);
      if (k === 'eb-private-key') await gate;
    });
    const refresh = vi.fn(sign);

    const saving = storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED);
    await vi.waitFor(() => expect(secrets.get('eb-private-key')).toBe('NEW-PEM'));
    const refreshing = ensureToken({ ...d, sign: refresh });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(refresh).not.toHaveBeenCalled();

    release();
    await saving;
    await expect(refreshing).resolves.toBe('eb-jwt');
    // The save signed the token with the new pair under the same lock: the refresh found it valid.
    expect(refresh).not.toHaveBeenCalled();
    expect(secrets.get('eb-jwt')).toBe(SIGNED);
  });

  it('deletes a first key when the id cannot be written, leaving no key without its id', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.delete('eb-app-id');
    secrets.delete('eb-private-key');
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === 'eb-app-id') throw new Error('The secret store is unavailable');
      return set(k, v);
    });

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow();
    expect(secrets.has('eb-private-key')).toBe(false);
  });

  it('deletes a first id too when the token cannot be written, so the failed save leaves nothing behind', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.clear();
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      await set(k, v);
      if (k === 'eb-jwt') throw new Error('The secret store is unavailable');
    });

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow();
    expect([...secrets]).toEqual([]);
  });

  it.each([
    ['refuses it', async () => Promise.reject(new Error("Permission denied: 'secrets.delete'"))],
    ['has no such method', undefined],
  ])('blanks a first key where the vault %s', async (_, remove) => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.delete('eb-app-id');
    secrets.delete('eb-private-key');
    d.secrets.delete = remove;
    const set = d.secrets.set;
    d.secrets.set = vi.fn(async (k: string, v: string) => {
      if (k === 'eb-app-id' && v) throw new Error('The secret store is unavailable');
      return set(k, v);
    });

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow(
      'The secret store is unavailable',
    );
    expect(secrets.get('eb-private-key')).toBe('');
  });

  describe('when the previous credentials cannot be put back either', () => {
    /** The new key is written, then the vault stops: neither the new id nor the previous key goes in. */
    function broken() {
      const made = deps(async () => reply(200, APPLICATION));
      const set = made.d.secrets.set;
      let failing = false;
      made.d.secrets.set = vi.fn(async (k: string, v: string) => {
        if (k === 'eb-app-id' && v === NEW_ID) failing = true;
        if (failing) throw new Error('The secret store is unavailable');
        return set(k, v);
      });
      return made;
    }

    it('says so, with the first failure', async () => {
      const { d, secrets } = broken();
      const failed = await storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED).catch((e) => e);

      expect(failed).toBeInstanceOf(AddonError);
      expect(failed.wording).toEqual(msg('settings.notRestored', { error: 'The secret store is unavailable' }));
      expect([secrets.get('eb-app-id'), secrets.get('eb-private-key')]).toEqual([SAVED_ID, 'NEW-PEM']);
    });

    it('drops the cached token and the summary, so neither hides a pair that may not match', async () => {
      const { d, secrets, storage } = broken();
      storage.set('eb-application', JSON.stringify({ ...CHECKED, kid: SAVED_ID }));

      await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow();
      expect(secrets.has('eb-jwt')).toBe(false);
      expect(storage.has('eb-application')).toBe(false);
    });

    it('blanks the cached token where the vault cannot delete it', async () => {
      const { d, secrets } = broken();
      d.secrets.delete = undefined;
      const set = d.secrets.set;
      d.secrets.set = async (k: string, v: string) => (k === 'eb-jwt' ? void secrets.set(k, v) : set(k, v));

      await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toThrow();
      expect(secrets.get('eb-jwt')).toBe('');
    });

    it('tells it even when the storage and the vault fail altogether', async () => {
      const { d } = broken();
      d.secrets.delete = async () => Promise.reject(new Error('The secret store is unavailable'));
      d.storage.delete = async () => Promise.reject(new Error('Storage is unavailable'));
      d.storage.set = async () => Promise.reject(new Error('Storage is unavailable'));

      await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).rejects.toBeInstanceOf(
        AddonError,
      );
    });
  });

  it('keeps the saved credentials when only the summary cannot be written, as it is a display cache', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    d.storage.set = async () => {
      throw new Error('Storage is full');
    };

    await expect(storeCredentials(d, { appId: NEW_ID, privateKey: 'NEW-PEM' }, CHECKED)).resolves.toMatchObject({
      kid: NEW_ID,
    });
    expect(secrets.get('eb-app-id')).toBe(NEW_ID);
    expect(secrets.get('eb-private-key')).toBe('NEW-PEM');
    expect(secrets.get('eb-jwt')).toBe(SIGNED);
  });
});

describe('the application summary', () => {
  it('reads back what was saved for the saved id', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    await saveApplication(d.storage, CHECKED);
    await expect(loadApplication(d.storage, NEW_ID)).resolves.toEqual(CHECKED);
  });

  it('ignores a summary of another application, such as one saved before an older version changed the id', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    await saveApplication(d.storage, CHECKED);
    await expect(loadApplication(d.storage, SAVED_ID)).resolves.toBeUndefined();
    await expect(loadApplication(d.storage, null)).resolves.toBeUndefined();
  });

  it('reads a summary an older version saved, without the time of its check', async () => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    const { checkedAt: _, ...older } = CHECKED;
    storage.set('eb-application', JSON.stringify(older));
    await expect(loadApplication(d.storage, NEW_ID)).resolves.toEqual(older);
  });

  it.each(['not json', '{"kid":1}', '[]', 'null', JSON.stringify({ ...CHECKED, checkedAt: 'today' })])(
    'ignores a damaged summary: %s',
    async (raw) => {
      const { d, storage } = deps(async () => reply(200, APPLICATION));
      storage.set('eb-application', raw);
      await expect(loadApplication(d.storage, NEW_ID)).resolves.toBeUndefined();
    },
  );
});

describe('checkCredentials: a refusal', () => {
  it('tells a refusal of the credentials apart from any other problem', async () => {
    const refused = await checkCredentials(deps(async () => reply(401, { message: 'Unauthorized' })).d, {
      appId: SAVED_ID,
    });
    expect(refused).toEqual({ problem: msg('settings.checkError.refused'), refused: true });

    const unknown = await checkCredentials(deps(async () => reply(403, { message: 'Application does not exist' })).d, {
      appId: SAVED_ID,
    });
    expect(unknown).toEqual({ problem: msg('settings.checkError.unknownApplication'), refused: true });

    const down = await checkCredentials(deps(async () => reply(502, { message: 'Bad Gateway' })).d, {
      appId: SAVED_ID,
    });
    expect(down).not.toHaveProperty('refused');
    const unreached = await checkCredentials(deps(async () => Promise.reject(new Error('offline'))).d, {
      appId: SAVED_ID,
    });
    expect(unreached).not.toHaveProperty('refused');
  });
});

describe('replacedApplication', () => {
  it('names the saved application another one would replace', async () => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    storage.set('eb-application', JSON.stringify({ ...CHECKED, kid: SAVED_ID, name: 'Saved app' }));
    await expect(replacedApplication(d, NEW_ID)).resolves.toEqual({ kid: SAVED_ID, name: 'Saved app' });
  });

  it('gives its id alone when it was never checked, or has no name', async () => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    await expect(replacedApplication(d, NEW_ID)).resolves.toEqual({ kid: SAVED_ID });
    storage.set('eb-application', JSON.stringify({ ...CHECKED, kid: SAVED_ID, name: '' }));
    await expect(replacedApplication(d, NEW_ID)).resolves.toEqual({ kid: SAVED_ID });
  });

  it('gives its id alone when its summary cannot be read', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    d.storage.get = async () => Promise.reject(new Error('Storage is unavailable'));
    await expect(replacedApplication(d, NEW_ID)).resolves.toEqual({ kid: SAVED_ID });
  });

  it('finds none for the same application, whatever the case of its id', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.set('eb-app-id', 'aaaaaaaa-1111-4111-8111-111111111111');
    await expect(replacedApplication(d, 'AAAAAAAA-1111-4111-8111-111111111111')).resolves.toBeUndefined();
  });

  it('finds none without a whole pair saved: nothing could use it', async () => {
    const { d, secrets } = deps(async () => reply(200, APPLICATION));
    secrets.set('eb-private-key', '');
    await expect(replacedApplication(d, NEW_ID)).resolves.toBeUndefined();
    secrets.delete('eb-app-id');
    await expect(replacedApplication(d, NEW_ID)).resolves.toBeUndefined();
  });
});

describe('the refusal of the saved credentials', () => {
  it('is read back for the saved id only', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    await saveRefusal(d.storage, { kid: SAVED_ID, at: 5 });
    await expect(loadRefusal(d.storage, SAVED_ID)).resolves.toEqual({ kid: SAVED_ID, at: 5 });
    await expect(loadRefusal(d.storage, NEW_ID)).resolves.toBeUndefined();
    await expect(loadRefusal(d.storage, null)).resolves.toBeUndefined();
  });

  it('is gone once cleared by a later acceptance, and stays when it came after', async () => {
    const { d } = deps(async () => reply(200, APPLICATION));
    await saveRefusal(d.storage, { kid: SAVED_ID, at: 5 });
    await clearRefusal(d.storage, 4);
    await expect(loadRefusal(d.storage, SAVED_ID)).resolves.toEqual({ kid: SAVED_ID, at: 5 });
    await clearRefusal(d.storage, 5);
    await expect(loadRefusal(d.storage, SAVED_ID)).resolves.toBeUndefined();
  });

  it('clears one it cannot read', async () => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    storage.set('eb-credentials-refused', '{');
    await clearRefusal(d.storage, 1);
    expect(storage.has('eb-credentials-refused')).toBe(false);
  });

  it('never clears a newer refusal written while it read the stored one', async () => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    await saveRefusal(d.storage, { kid: SAVED_ID, at: 5 });
    const get = d.storage.get;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    d.storage.get = async (k) => {
      const value = await get(k);
      await gate;
      return value;
    };

    const clearing = clearRefusal(d.storage, 10);
    const saving = saveRefusal(d.storage, { kid: SAVED_ID, at: 20 });
    release();
    await Promise.all([clearing, saving]);

    expect(JSON.parse(storage.get('eb-credentials-refused')!)).toEqual({ kid: SAVED_ID, at: 20 });
  });

  it.each(['{', 'null', '3', '{"kid":4,"at":5}', `{"kid":"${SAVED_ID}","at":"x"}`])('ignores %s', async (raw) => {
    const { d, storage } = deps(async () => reply(200, APPLICATION));
    storage.set('eb-credentials-refused', raw);
    await expect(loadRefusal(d.storage, SAVED_ID)).resolves.toBeUndefined();
  });
});

describe('credentialsRefusedAt', () => {
  const account = (more: Partial<LinkedAccount>): LinkedAccount => ({
    uid: 'u',
    name: 'Checking',
    currency: 'EUR',
    accountId: 'wf-1',
    ...more,
  });
  const listed = (...accounts: LinkedAccount[]): Connection[] => [
    { sessionId: 's', aspsp: { name: 'Example Bank', country: 'FR' }, validUntil: '2099-01-01T00:00:00Z', accounts },
  ];
  const refusedAt = (at: number, cause: 'credentials' | 'bank' = 'credentials') =>
    account({ lastResult: { at, accountId: 'wf-1', failure: { cause } } });
  const checked = { ...CHECKED, checkedAt: 100 };

  it('is nothing while nothing refused them', () => {
    expect(credentialsRefusedAt({ application: checked, connections: listed(account({})) })).toBeUndefined();
    expect(credentialsRefusedAt({ application: checked, connections: listed(refusedAt(200, 'bank')) })).toBeUndefined();
  });

  it('is the check of Settings that was refused, or a later sync', () => {
    const refusal = { kid: SAVED_ID, at: 200 };
    expect(credentialsRefusedAt({ application: checked, refusal, connections: [] })).toBe(200);
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(refusedAt(300)) })).toBe(300);
    expect(credentialsRefusedAt({ application: undefined, connections: listed(refusedAt(300)) })).toBe(300);
  });

  it('is over once a later check or a later sync is accepted', () => {
    const refusal = { kid: SAVED_ID, at: 200 };
    const later = { ...CHECKED, checkedAt: 250 };
    expect(credentialsRefusedAt({ application: later, refusal, connections: listed(refusedAt(240)) })).toBeUndefined();
    const synced = listed(account({ lastSyncedAt: 250 }));
    expect(credentialsRefusedAt({ application: checked, refusal, connections: synced })).toBeUndefined();
  });

  it('dates a sync by when its request went out, not by when its import ended', () => {
    // Sent under the credentials replaced at 100, answered after.
    const sentBefore = account({
      lastResult: { at: 150, sentAt: 90, accountId: 'wf-1', failure: { cause: 'credentials' } },
    });
    expect(credentialsRefusedAt({ application: checked, connections: listed(sentBefore) })).toBeUndefined();
    // Accepted at 190, imported after the refusal of Settings at 200: the refusal holds.
    const refusal = { kid: SAVED_ID, at: 200 };
    const slowImport = account({
      lastSyncedAt: 260,
      lastResult: { at: 260, sentAt: 190, accountId: 'wf-1', imported: 3 },
    });
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(slowImport) })).toBe(200);
  });

  it('reads what the syncs learned, by when their requests went out', () => {
    const refusal = { kid: SAVED_ID, at: 200 };
    // Accepted at 190 and imported until 260, then failed at 270 for another cause: the refusal at 200 holds.
    const laterFailure = account({
      lastSyncedAt: 260,
      lastResult: { at: 270, sentAt: 265, accountId: 'wf-1', failure: { cause: 'bank' } },
      credentialsVerdict: { accepted: { sentAt: 190, at: 260 } },
    });
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(laterFailure) })).toBe(200);
    // Refused at 300 while an import accepted at 150 ran until 400.
    const overlapped = account({
      lastSyncedAt: 400,
      lastResult: { at: 400, sentAt: 150, accountId: 'wf-1', imported: 1 },
      credentialsVerdict: { accepted: { sentAt: 150, at: 400 }, refusedAt: 300 },
    });
    expect(credentialsRefusedAt({ application: checked, connections: listed(overlapped) })).toBe(300);
    const acceptedLater = account({ credentialsVerdict: { accepted: { sentAt: 350, at: 360 }, refusedAt: 300 } });
    expect(credentialsRefusedAt({ application: checked, connections: listed(acceptedLater) })).toBeUndefined();
  });

  it('takes a last result Enable Banking answered for another cause as an acceptance, by its request time', () => {
    const refusal = { kid: SAVED_ID, at: 200 };
    const answered = account({
      lastResult: { at: 260, sentAt: 250, accountId: 'wf-1', failure: { cause: 'bank', status: 400 } },
    });
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(answered) })).toBeUndefined();
    const unanswered = account({
      lastResult: { at: 260, sentAt: 250, accountId: 'wf-1', failure: { cause: 'unreachable' } },
    });
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(unanswered) })).toBe(200);
  });

  it('takes a later last sync as an acceptance, as an older version moves it without a verdict', () => {
    const refusal = { kid: SAVED_ID, at: 200 };
    const olderVersion = account({
      lastSyncedAt: 500,
      lastResult: { at: 270, sentAt: 265, accountId: 'wf-1', failure: { cause: 'bank' } },
      credentialsVerdict: { accepted: { sentAt: 190, at: 260 } },
    });
    expect(credentialsRefusedAt({ application: checked, refusal, connections: listed(olderVersion) })).toBeUndefined();
  });

  it('holds against a check an older version saved without its time', () => {
    const { checkedAt: _, ...CHECKED_BEFORE } = CHECKED;
    const refusal = { kid: SAVED_ID, at: 200 };
    expect(credentialsRefusedAt({ application: CHECKED_BEFORE, refusal, connections: [] })).toBe(200);
  });
});
