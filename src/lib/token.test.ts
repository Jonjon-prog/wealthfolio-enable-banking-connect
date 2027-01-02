import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeJwt } from '../test-utils/jwt';
import { ensureToken, MissingCredentialsError, type TokenDeps } from './token';

const NOW = 1_000_000;

function deps(overrides: Partial<TokenDeps> = {}) {
  const secrets = new Map<string, string>([
    ['eb-app-id', 'app-1'],
    ['eb-private-key', 'PEM'],
  ]);
  const d: TokenDeps = {
    secrets: {
      get: async (k) => secrets.get(k) ?? null,
      set: async (k, v) => void secrets.set(k, v),
    },
    sign: vi.fn(async () => 'signed-jwt'),
    now: () => NOW,
    ...overrides,
  };
  return { d, secrets };
}

describe('ensureToken', () => {
  it('signs a new token, stores it as a secret and returns its key', async () => {
    const { d, secrets } = deps();
    const key = await ensureToken(d);

    expect(key).toBe('eb-jwt');
    expect(secrets.get('eb-jwt')).toBe('signed-jwt');
    expect(d.sign).toHaveBeenCalledWith({ applicationId: 'app-1', privateKeyPem: 'PEM', now: NOW, ttlSeconds: 3600 });
  });

  it.each([301, 3600])('reuses a token still valid for %i seconds', async (left) => {
    const { d, secrets } = deps();
    const token = fakeJwt('app-1', NOW + left);
    secrets.set('eb-jwt', token);
    await expect(ensureToken(d)).resolves.toBe('eb-jwt');
    expect(d.sign).not.toHaveBeenCalled();
    expect(secrets.get('eb-jwt')).toBe(token);
  });

  it.each([
    ['is about to expire', fakeJwt('app-1', NOW + 299)],
    ['has expired', fakeJwt('app-1', NOW - 1)],
    // The clock went back since: Enable Banking may refuse a token signed later than its own time.
    ['expires later than one signed now', fakeJwt('app-1', NOW + 3601)],
    ['was blanked', ''],
    ['is of another application', fakeJwt('app-2', NOW + 3000)],
    ['has no expiry', fakeJwt('app-1', undefined)],
    ['has an expiry that is no number', fakeJwt('app-1', String(NOW + 3000))],
    ['has no key id', fakeJwt(undefined, NOW + 3000)],
    ['is no token', 'live-jwt'],
    ['has parts that are no JSON', 'a.b.c'],
    ['has parts that are JSON but no object', `${btoa('null')}.${btoa('null')}.c`],
  ])('signs another one when the one it holds %s', async (_what, token) => {
    const { d, secrets } = deps();
    secrets.set('eb-jwt', token);
    await ensureToken(d);
    expect(d.sign).toHaveBeenCalledOnce();
    expect(secrets.get('eb-jwt')).toBe('signed-jwt');
  });

  it('fails clearly when credentials are not configured', async () => {
    const { d, secrets } = deps();
    secrets.delete('eb-private-key');
    await expect(ensureToken(d)).rejects.toThrow('Enable Banking credentials are not configured');
  });

  it.each(['eb-app-id', 'eb-private-key'])(
    'tells missing credentials by the type of its error, for the auto sync to wait, without %s',
    async (missing) => {
      const { d, secrets } = deps();
      secrets.delete(missing);
      await expect(ensureToken(d)).rejects.toBeInstanceOf(MissingCredentialsError);
      expect(secrets.has('eb-jwt')).toBe(false);
    },
  );

  it('tells them missing even beside a token that would still be valid, once the id is gone', async () => {
    const { d, secrets } = deps();
    secrets.set('eb-jwt', fakeJwt('app-1', NOW + 3000));
    secrets.delete('eb-app-id');
    await expect(ensureToken(d)).rejects.toBeInstanceOf(MissingCredentialsError);
  });

  it('says nothing of the token it could not read, in an error nor in the console', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const { d, secrets } = deps();
    secrets.set('eb-jwt', 'eyJsecret.eyJsecret.secret');
    secrets.delete('eb-private-key');
    const error: Error = await ensureToken(d).then(
      () => expect.unreachable(),
      (e) => e,
    );
    expect(`${error.message} ${String(error.cause)}`).not.toContain('secret');
    for (const spy of consoles) expect(spy).not.toHaveBeenCalled();
  });
});

describe('two paired devices, which share the storage of the addon and not its secrets', () => {
  afterEach(() => vi.useRealTimers());

  /** The same storage for both, where 2.0.0 keeps the expiry of the token it signed. */
  const shared = new Map<string, string>();
  const device = (now: () => number, { withKey = true } = {}) => {
    const made = deps({ now, sign: vi.fn(async (o) => fakeJwt(o.applicationId, o.now + o.ttlSeconds)) });
    if (!withKey) made.secrets.clear();
    const storage = {
      get: async (k: string) => shared.get(k) ?? null,
      set: async (k: string, v: string) => void shared.set(k, v),
    };
    return { ...made, d: { ...made.d, storage } as TokenDeps };
  };

  it('each sign their own, whatever the other one did meanwhile', async () => {
    let now = NOW;
    const [a, b] = [device(() => now), device(() => now)];
    await ensureToken(b.d);
    now += 24 * 3600;
    await ensureToken(a.d);
    now += 600;
    await ensureToken(b.d);
    expect(b.d.sign).toHaveBeenCalledTimes(2);
    expect(b.secrets.get('eb-jwt')).toBe(fakeJwt('app-1', now + 3600));
  });

  it('tell missing credentials on the one without a key, right after the other one signed', async () => {
    const [a, b] = [device(() => NOW), device(() => NOW, { withKey: false })];
    // As a version up to 2.0.0 still writes it.
    shared.set('eb-jwt-exp', String(NOW + 3600));
    await ensureToken(a.d);
    await expect(ensureToken(b.d)).rejects.toBeInstanceOf(MissingCredentialsError);
  });
});
