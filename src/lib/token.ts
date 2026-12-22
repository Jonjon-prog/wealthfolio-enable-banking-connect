import type { SignJwtOptions } from './jwt';
import { AddonError, msg } from './message';

export const APP_ID_SECRET = 'eb-app-id';
export const PRIVATE_KEY_SECRET = 'eb-private-key';
const TOKEN_SECRET = 'eb-jwt';
export const TOKEN_EXP_KEY = 'eb-jwt-exp';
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
  storage: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
  sign(options: SignJwtOptions): Promise<string>;
  now(): number;
}

/** Returns the secret key holding a valid JWT, for use as `auth.secretKey` in brokered requests. */
export function ensureToken(deps: TokenDeps) {
  return withCredentialsLock(async () => {
    const exp = Number(await deps.storage.get(TOKEN_EXP_KEY));
    if (exp - deps.now() > REFRESH_MARGIN_SECONDS) return TOKEN_SECRET;
    return signToken(deps);
  });
}

/** Blanks the cached token, which the host then refuses as a bearer: no request carries credentials replaced since. */
export const blankToken = (secrets: TokenDeps['secrets']) => secrets.set(TOKEN_SECRET, '');

/**
 * Signs a new token with the saved credentials, whatever the cached one. Only under `withCredentialsLock`: a save of
 * new credentials calls it once they are written, so every request sent after it uses them.
 */
export async function signToken({ secrets, storage, sign, now }: TokenDeps) {
  const current = now();
  const [applicationId, privateKeyPem] = await Promise.all([
    secrets.get(APP_ID_SECRET),
    secrets.get(PRIVATE_KEY_SECRET),
  ]);
  if (!applicationId || !privateKeyPem) throw new MissingCredentialsError();

  await secrets.set(TOKEN_SECRET, await sign({ applicationId, privateKeyPem, now: current, ttlSeconds: TTL_SECONDS }));
  await storage.set(TOKEN_EXP_KEY, String(current + TTL_SECONDS));
  return TOKEN_SECRET;
}
