import { credentialsProblem } from './api-problem';
import { credentialsAccepted, credentialsVerdictOf, lastResultOf, sentAtOf } from './bank';
import { ApiError, EnableBankingClient, type Application, type NetworkLike } from './client';
import type { SignJwtOptions } from './jwt';
import { AddonError, msg, wordingOf, type Wording } from './message';
import type { Connection } from './state';
import { APP_ID_SECRET, PRIVATE_KEY_SECRET, TOKEN_SECRET, makeToken, withCredentialsLock } from './token';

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

const sameId = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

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
  // Every tab shares the check token: another check that replaced or dropped it before the host sent this request
  // got its answer, whatever it says.
  const crossed = async (): Promise<CheckResult | undefined> => {
    let held: string | null;
    try {
      held = await deps.secrets.get(CHECK_TOKEN_SECRET);
    } catch (e) {
      // Nothing tells whose answer this is: no verdict, with the vault's own words.
      return { problem: wordingOf(e) };
    }
    return held === token ? undefined : { problem: msg('settings.checkError.crossed') };
  };
  try {
    let found: Application;
    try {
      found = await new EnableBankingClient(deps.network, CHECK_TOKEN_SECRET, deps.log).getApplication();
    } catch (e) {
      if (e instanceof ApiError) return (await crossed()) ?? problemOf(e);
      throw e;
    }
    const other = await crossed();
    if (other) return other;
    if (typeof found.kid === 'string' && !sameId(found.kid, appId))
      return { problem: msg('settings.checkError.crossed') };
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

/** The saved application changed since the user was asked whether to replace it: nothing was written. */
export class ReplacedMeanwhileError extends Error {
  constructor() {
    super('The saved application changed before the new credentials could be written');
    this.name = 'ReplacedMeanwhileError';
  }
}

/**
 * Saves checked credentials: the key, the id, a token signed with them, and the summary, which it returns. A token
 * refresh waits until the writes end (`withCredentialsLock`), so it never signs with half of them. The token is signed
 * before the first write and written last: the key id of the former one is the same when the key alone changes, so
 * nothing else would tell that it is of the previous key, and another tab that found none meanwhile would sign one with
 * half of the new pair. The acceptance is dated once it is written, not at the check: a request sent before still used
 * the previous credentials, so its refusal is theirs. A write that fails puts all three back, or deletes a first one.
 * When the id or the key cannot be put back either, the vault may hold two that do not go together: the token and the
 * summary go, as both would hide it, and the error says so. Throws only when the credentials were not saved.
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
    const [previousId, previousKey, previousToken] = await Promise.all(
      [APP_ID_SECRET, PRIVATE_KEY_SECRET, TOKEN_SECRET].map((key) => secrets.get(key)),
    );
    // Another tab may have saved other credentials since the user was asked.
    const replaces = previousId && previousKey && !sameId(previousId, candidate.appId) ? previousId : undefined;
    if (agreed && replaces !== undefined && replaces !== agreed.replacing) throw new ReplacedMeanwhileError();
    const applicationId = candidate.appId.trim();
    const privateKeyPem = candidate.privateKey.trim();
    // The host refuses an empty token as a bearer, and the next request signs one itself.
    const token = await makeToken(deps, { applicationId, privateKeyPem }).catch(() => '');
    try {
      await secrets.set(PRIVATE_KEY_SECRET, privateKeyPem);
      await secrets.set(APP_ID_SECRET, applicationId);
      await secrets.set(TOKEN_SECRET, token);
    } catch (e) {
      const putBack = (key: string, value: string | null) =>
        value ? secrets.set(key, value) : dropSecret(secrets, key);
      const restored = await Promise.allSettled([
        putBack(PRIVATE_KEY_SECRET, previousKey),
        putBack(APP_ID_SECRET, previousId),
      ]);
      const whole = restored.every((r) => r.status === 'fulfilled');
      // Without it, the next request signs one with the pair the vault holds.
      const dropToken = () => dropSecret(secrets, TOKEN_SECRET).catch(() => {});
      await (whole ? putBack(TOKEN_SECRET, previousToken).catch(dropToken) : dropToken());
      if (whole) throw e;
      await storage.delete(APPLICATION_KEY).catch(() => {});
      throw new AddonError(msg('settings.notRestored', { error: wordingOf(e) }), { cause: e });
    }
    const saved = { ...application, checkedAt: deps.clock() };
    // Only what Settings shows without a call: the saved credentials stand without it.
    await saveApplication(storage, saved).catch(() => {});
    return saved;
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

// One write of the kept refusal at a time in this module, so a clearing never deletes a refusal saved after its read.
let refusalTail: Promise<unknown> = Promise.resolve();
const oneRefusalWrite = <T>(operation: () => Promise<T>): Promise<T> => {
  const next = refusalTail.then(operation, operation);
  refusalTail = next.catch(() => {});
  return next;
};

export function saveRefusal(storage: Pick<CredentialDeps['storage'], 'set'>, refusal: CredentialsRefusal) {
  return oneRefusalWrite(() => storage.set(REFUSAL_KEY, JSON.stringify(refusal)));
}

/** Clears the kept refusal if it is not later than `acceptedAt`: a refusal that came after an acceptance holds. */
export function clearRefusal(storage: Pick<CredentialDeps['storage'], 'get' | 'delete'>, acceptedAt: number) {
  return oneRefusalWrite(async () => {
    const raw = await storage.get(REFUSAL_KEY);
    if (raw === null) return;
    const at = (() => {
      try {
        return (JSON.parse(raw) as Record<string, unknown> | null)?.at;
      } catch {
        return undefined;
      }
    })();
    if (typeof at === 'number' && at > acceptedAt) return;
    await storage.delete(REFUSAL_KEY);
  });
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
  // A sync speaks of the credentials when its request went out, not when its import ended.
  const refusals = accounts.map((a) => {
    const last = lastResultOf(a);
    const fromResult = last && 'failure' in last && last.failure.cause === 'credentials' ? sentAtOf(last) : -Infinity;
    return Math.max(credentialsVerdictOf(a).refusedAt ?? -Infinity, fromResult);
  });
  const accepted = accounts.map((a) => {
    const { accepted } = credentialsVerdictOf(a);
    const last = lastResultOf(a);
    const success = last && credentialsAccepted(last) ? last : undefined;
    const known = Math.max(accepted?.sentAt ?? -Infinity, success ? sentAtOf(success) : -Infinity);
    // A last sync no verdict accounts for was moved by a version that keeps none: its end is all there is.
    const explained = Math.max(accepted?.at ?? -Infinity, last && 'imported' in last ? last.at : -Infinity);
    return a.lastSyncedAt !== undefined && a.lastSyncedAt > explained ? a.lastSyncedAt : known;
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
