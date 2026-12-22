import { credentialsProblem } from './api-problem';
import { lastResultOf, sentAtOf } from './bank';
import { ApiError, EnableBankingClient, type NetworkLike } from './client';
import type { SignJwtOptions } from './jwt';
import { AddonError, msg, wordingOf, type Wording } from './message';
import type { Connection } from './state';
import { APP_ID_SECRET, PRIVATE_KEY_SECRET, TOKEN_EXP_KEY, withCredentialsLock } from './token';

/**
 * Holds the token signed with the credentials being checked, apart from `eb-jwt`, so a sync running meanwhile
 * keeps the saved application. It is deleted after use, or blanked where the vault cannot delete it: the host
 * refuses an empty secret as a bearer, and the token's short life covers a blanking that fails too.
 */
export const CHECK_TOKEN_SECRET = 'eb-jwt-check';
const CHECK_TTL_SECONDS = 120;
const APPLICATION_KEY = 'eb-application';
const REFUSAL_KEY = 'eb-credentials-refused';

/** What the last successful check learned about the saved application. Nothing secret. */
export interface CheckedApplication {
  /** The application id the check was made with. */
  kid: string;
  name: string;
  /** `PRODUCTION` or `SANDBOX`, as the API sends it. */
  environment: string;
  active: boolean;
  /** The redirect URLs declared on the application. */
  redirectUrls: string[];
  /** The local day of the check, `YYYY-MM-DD`. */
  checkedOn: string;
  /** When Enable Banking accepted them, in milliseconds: a refusal before it is over. Older versions saved none. */
  checkedAt?: number;
}

/** The id and the key to check. Without a key, the saved one is used, as to check the saved credentials again. */
export interface Candidate {
  appId: string;
  privateKey?: string;
}

/** An id and its key given in the form, to check then save. */
export type NewCredentials = Required<Candidate>;

/** The last time Enable Banking refused the saved credentials when Settings checked them. Nothing secret. */
export interface CredentialsRefusal {
  /** The application id refused. */
  kid: string;
  at: number;
}

/** The saved application, as a question before replacing it names it: by its name once checked, else by its id. */
export interface SavedApplication {
  kid: string;
  name?: string;
}

export interface CredentialDeps {
  secrets: {
    get(k: string): Promise<string | null>;
    set(k: string, v: string): Promise<void>;
    /** Missing, or refused, on a host that has not granted `secrets.delete`. */
    delete?(k: string): Promise<void>;
  };
  storage: {
    get(k: string): Promise<string | null>;
    set(k: string, v: string): Promise<void>;
    delete(k: string): Promise<void>;
  };
  network: NetworkLike;
  /** Receives the host's own text when the check gets no answer. */
  log?(message: string): void;
  sign(options: SignJwtOptions): Promise<string>;
  /** Seconds since the epoch, for the token. */
  now(): number;
  /** Milliseconds since the epoch, as a sync dates its results, for the moment Enable Banking accepts a check. */
  clock(): number;
}

/** `refused`: Enable Banking answered that it does not accept the credentials, not another failure. */
export type CheckResult = { application: CheckedApplication } | { problem: Wording; refused?: true };

/** Deletes a secret, or blanks it where the vault cannot delete it. */
async function dropSecret(secrets: CredentialDeps['secrets'], key: string) {
  try {
    await secrets.delete!(key);
  } catch {
    await secrets.set(key, '');
  }
}

/** Removes the check token. Never throws: whatever fails, the token dies on its own within minutes. */
const dropCheckToken = (secrets: CredentialDeps['secrets']) => dropSecret(secrets, CHECK_TOKEN_SECRET).catch(() => {});

const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

function problemOf(error: unknown): CheckResult {
  if (!(error instanceof ApiError)) {
    // `getApplication` words a call that got no answer itself.
    return { problem: error instanceof AddonError ? error.wording : msg('errors.unreachable') };
  }
  const refused = credentialsProblem(error);
  if (refused) return { problem: refused, refused: true };
  return { problem: msg('settings.checkError.other', { status: error.status, detail: error.apiMessage }) };
}

/**
 * Asks Enable Banking which application the candidate id and key open, without writing any saved credential.
 * Never throws: a failure comes back as the problem to show.
 */
export async function checkCredentials(deps: CredentialDeps, candidate: Candidate): Promise<CheckResult> {
  const appId = candidate.appId.trim();
  let privateKeyPem: string | null;
  try {
    privateKeyPem = candidate.privateKey ?? (await deps.secrets.get(PRIVATE_KEY_SECRET));
  } catch (e) {
    return { problem: wordingOf(e) };
  }
  if (!privateKeyPem) return { problem: msg('errors.notConfigured') };

  const now = deps.now();
  let token: string;
  try {
    token = await deps.sign({ applicationId: appId, privateKeyPem, now, ttlSeconds: CHECK_TTL_SECONDS });
  } catch {
    return { problem: msg('settings.checkError.keyUnusable') };
  }

  try {
    await deps.secrets.set(CHECK_TOKEN_SECRET, token);
  } catch (e) {
    return { problem: wordingOf(e) };
  }
  try {
    const found = await new EnableBankingClient(deps.network, CHECK_TOKEN_SECRET, deps.log).getApplication();
    return {
      application: {
        kid: appId,
        name: String(found.name ?? ''),
        environment: String(found.environment ?? ''),
        active: found.active !== false,
        redirectUrls: Array.isArray(found.redirect_urls) ? found.redirect_urls.map(String) : [],
        checkedOn: localDay(new Date(now * 1000)),
        checkedAt: deps.clock(),
      },
    };
  } catch (e) {
    return problemOf(e);
  } finally {
    await dropCheckToken(deps.secrets);
  }
}

const sameId = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The saved application changed since the user was asked whether to replace it: nothing was written. */
export class ReplacedMeanwhileError extends Error {
  constructor() {
    super('The saved application changed before the new credentials could be written');
    this.name = 'ReplacedMeanwhileError';
  }
}

/**
 * Saves checked credentials: the key, the id, and the summary. A token refresh waits until the writes end
 * (`withCredentialsLock`), so it never signs with half of them. Whatever fails before the token expiry is dropped puts
 * the previous id and key back, whose cached token stays valid; a first id or key is deleted instead. When they cannot
 * be put back either, the vault may hold an id and a key that do not go together: the cached token and the summary go,
 * as both would hide it, and the error says so. Throws only when the credentials were not saved.
 */
export function storeCredentials(
  deps: CredentialDeps,
  candidate: NewCredentials,
  application: CheckedApplication,
  /** The saved application the user agreed to replace, none for the same one: checked under the lock, at the write. */
  agreed?: { replacing: string | undefined },
) {
  const { secrets, storage } = deps;
  return withCredentialsLock(async () => {
    const [previousId, previousKey] = await Promise.all([secrets.get(APP_ID_SECRET), secrets.get(PRIVATE_KEY_SECRET)]);
    // Another tab may have saved other credentials since the user was asked.
    const replaces = previousId && previousKey && !sameId(previousId, candidate.appId) ? previousId : undefined;
    if (agreed && replaces !== undefined && replaces !== agreed.replacing) throw new ReplacedMeanwhileError();
    try {
      await secrets.set(PRIVATE_KEY_SECRET, candidate.privateKey.trim());
      await secrets.set(APP_ID_SECRET, candidate.appId.trim());
      await storage.delete(TOKEN_EXP_KEY);
    } catch (e) {
      const putBack = (key: string, value: string | null) =>
        value ? secrets.set(key, value) : dropSecret(secrets, key);
      const restored = await Promise.allSettled([
        putBack(PRIVATE_KEY_SECRET, previousKey),
        putBack(APP_ID_SECRET, previousId),
      ]);
      if (restored.every((r) => r.status === 'fulfilled')) throw e;
      await Promise.allSettled([
        storage.delete(TOKEN_EXP_KEY).catch(() => storage.set(TOKEN_EXP_KEY, '0')),
        storage.delete(APPLICATION_KEY),
      ]);
      throw new AddonError(msg('settings.notRestored', { error: wordingOf(e) }), { cause: e });
    }
    // Only what Settings shows without a call: the saved credentials stand without it.
    await saveApplication(storage, application).catch(() => {});
  });
}

/**
 * The saved application that saving `appId` would replace, for the user to confirm first. None while the vault holds
 * no whole pair, as nothing could use it, nor for the same application.
 */
export async function replacedApplication(
  { secrets, storage }: Pick<CredentialDeps, 'secrets' | 'storage'>,
  appId: string,
): Promise<SavedApplication | undefined> {
  const [kid, key] = await Promise.all([secrets.get(APP_ID_SECRET), secrets.get(PRIVATE_KEY_SECRET)]);
  if (!kid || !key || sameId(kid, appId)) return undefined;
  const name = (await loadApplication(storage, kid).catch(() => undefined))?.name;
  return { kid, ...(name && { name }) };
}

export function saveRefusal(storage: Pick<CredentialDeps['storage'], 'set'>, refusal: CredentialsRefusal) {
  return storage.set(REFUSAL_KEY, JSON.stringify(refusal));
}

export function clearRefusal(storage: Pick<CredentialDeps['storage'], 'delete'>) {
  return storage.delete(REFUSAL_KEY);
}

/** The last refusal Settings got for the saved id, if any. */
export async function loadRefusal(
  storage: Pick<CredentialDeps['storage'], 'get'>,
  savedAppId: string | null | undefined,
): Promise<CredentialsRefusal | undefined> {
  const raw = await storage.get(REFUSAL_KEY);
  if (!raw || !savedAppId) return undefined;
  try {
    const { kid, at } = JSON.parse(raw) as Record<string, unknown>;
    return kid === savedAppId && typeof at === 'number' ? { kid, at } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * When Enable Banking last refused the saved credentials, in a check of Settings or in a sync, unless it accepted
 * them since, in either.
 */
export function credentialsRefusedAt({
  application,
  refusal,
  connections,
}: {
  application: CheckedApplication | undefined;
  refusal?: CredentialsRefusal;
  connections: readonly Connection[];
}): number | undefined {
  const accounts = connections.flatMap((c) => c.accounts);
  const results = accounts.flatMap((a) => lastResultOf(a) ?? []);
  const refusals = results.flatMap((r) => ('failure' in r && r.failure.cause === 'credentials' ? [sentAtOf(r)] : []));
  // A sync speaks of the credentials when its request went out, not when its import ended.
  const accepted = accounts.map((a) => {
    const last = lastResultOf(a);
    return last && 'imported' in last ? sentAtOf(last) : (a.lastSyncedAt ?? -Infinity);
  });
  const refusedAt = Math.max(refusal?.at ?? -Infinity, ...refusals);
  const acceptedAt = Math.max(application?.checkedAt ?? -Infinity, ...accepted);
  return refusedAt > -Infinity && refusedAt >= acceptedAt ? refusedAt : undefined;
}

export function saveApplication(storage: CredentialDeps['storage'], application: CheckedApplication) {
  return storage.set(APPLICATION_KEY, JSON.stringify(application));
}

const isApplication = (value: unknown): value is CheckedApplication => {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.kid === 'string' &&
    typeof a.name === 'string' &&
    typeof a.environment === 'string' &&
    typeof a.active === 'boolean' &&
    Array.isArray(a.redirectUrls) &&
    a.redirectUrls.every((u) => typeof u === 'string') &&
    typeof a.checkedOn === 'string' &&
    (a.checkedAt === undefined || typeof a.checkedAt === 'number')
  );
};

/** The summary of the saved application, if one was checked with the saved id. */
export async function loadApplication(
  storage: Pick<CredentialDeps['storage'], 'get'>,
  savedAppId: string | null | undefined,
): Promise<CheckedApplication | undefined> {
  const raw = await storage.get(APPLICATION_KEY);
  if (!raw || !savedAppId) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isApplication(parsed) && parsed.kid === savedAppId ? parsed : undefined;
  } catch {
    return undefined;
  }
}
