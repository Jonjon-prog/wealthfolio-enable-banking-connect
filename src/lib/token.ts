import { readJwt, type SignJwtOptions } from './jwt';
import { AddonError, msg } from './message';

export const APP_ID_SECRET = 'eb-app-id';
export const PRIVATE_KEY_SECRET = 'eb-private-key';
export const TOKEN_SECRET = 'eb-jwt';
const TTL_SECONDS = 3600;
const REFRESH_MARGIN_SECONDS = 300;

// Settings and the background sync run in the same addon module, so one chain is enough to keep a token refresh
// from reading the credentials while they are being replaced.
let credentialsTail: Promise<unknown> = Promise.resolve();

/** Runs a token refresh or a credentials write once the previous one has ended. */
export function withCredentialsLock<T>(operation: () => Promise<T>): Promise<T> {
  const next = credentialsTail.then(operation, operation);
  credentialsTail = next.catch(() => {});
  return next;
}

/** No application id or no private key saved: nothing can be asked of Enable Banking until Settings has them. */
export class MissingCredentialsError extends AddonError {
  constructor() {
    super(msg('errors.notConfigured'));
    this.name = 'MissingCredentialsError';
  }
}

export interface TokenDeps {
  secrets: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
  sign(options: SignJwtOptions): Promise<string>;
  now(): number;
}

/** A token of the credentials given, for an hour. Written nowhere. */
export const makeToken = (
  { sign, now }: Pick<TokenDeps, 'sign' | 'now'>,
  credentials: Pick<SignJwtOptions, 'applicationId' | 'privateKeyPem'>,
) => sign({ ...credentials, now: now(), ttlSeconds: TTL_SECONDS });

/**
 * Returns the secret key holding a valid JWT, for use as `auth.secretKey` in brokered requests. What the token says of
 * itself decides whether it still serves, as nothing kept beside it is sure to be about it: Wealthfolio copies the
 * storage of the addon to the paired devices, and not its secrets. One that expires later than a token signed now was
 * signed before the clock went back.
 */
export function ensureToken(deps: TokenDeps) {
  const { secrets, now } = deps;
  return withCredentialsLock(async () => {
    const [held, applicationId] = await Promise.all([secrets.get(TOKEN_SECRET), secrets.get(APP_ID_SECRET)]);
    const token = held ? readJwt(held) : undefined;
    const left = token && token.kid === applicationId ? token.exp - now() : 0;
    if (left > REFRESH_MARGIN_SECONDS && left <= TTL_SECONDS) return TOKEN_SECRET;

    const privateKeyPem = applicationId && (await secrets.get(PRIVATE_KEY_SECRET));
    if (!applicationId || !privateKeyPem) throw new MissingCredentialsError();
    await secrets.set(TOKEN_SECRET, await makeToken(deps, { applicationId, privateKeyPem }));
    return TOKEN_SECRET;
  });
}
