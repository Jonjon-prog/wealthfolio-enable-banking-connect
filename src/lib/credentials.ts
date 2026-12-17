import { credentialsProblem } from './api-problem';
import { ApiError, EnableBankingClient, type NetworkLike } from './client';
import type { SignJwtOptions } from './jwt';
import { AddonError, msg, wordingOf, type Wording } from './message';
import { isApplicationId } from './pem';
import { APP_ID_SECRET, PRIVATE_KEY_SECRET, TOKEN_EXP_KEY, withCredentialsLock } from './token';

/**
 * Holds the token signed with the credentials being checked, apart from `eb-jwt`, so a sync running meanwhile
 * keeps the saved application. It is deleted after use, or blanked where the vault cannot delete it: the host
 * refuses an empty secret as a bearer, and the token's short life covers a blanking that fails too.
 */
export const CHECK_TOKEN_SECRET = 'eb-jwt-check';
const CHECK_TTL_SECONDS = 120;
const APPLICATION_KEY = 'eb-application';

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

/** The id and, when the user gave a new one, the key to check. Without a key, the saved one is used. */
export interface Candidate {
  appId: string;
  privateKey?: string;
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

export type CheckResult = { application: CheckedApplication } | { problem: Wording };

/** Removes the check token. Never throws: whatever fails, the token dies on its own within minutes. */
async function dropCheckToken(secrets: CredentialDeps['secrets']) {
  try {
    await secrets.delete!(CHECK_TOKEN_SECRET);
  } catch {
    await secrets.set(CHECK_TOKEN_SECRET, '').catch(() => {});
  }
}

const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

function problemOf(error: unknown): Wording {
  if (!(error instanceof ApiError)) {
    // `getApplication` words a call that got no answer itself.
    return error instanceof AddonError ? error.wording : msg('errors.unreachable');
  }
  return (
    credentialsProblem(error) ?? msg('settings.checkError.other', { status: error.status, detail: error.apiMessage })
  );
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
    return { problem: problemOf(e) };
  } finally {
    await dropCheckToken(deps.secrets);
  }
}

/**
 * Saves checked credentials: the key when a new one was given, the id, and the summary. A token refresh waits until
 * the writes end (`withCredentialsLock`), so it never signs with half of them. Whatever fails before the token expiry
 * is dropped puts the previous id and key back, whose cached token stays valid; a first id or key is blanked
 * instead, which works on a host that has not granted `secrets.delete` yet. Throws only when the credentials were not saved.
 */
export function storeCredentials(deps: CredentialDeps, candidate: Candidate, application: CheckedApplication) {
  const { secrets } = deps;
  return withCredentialsLock(async () => {
    const [previousId, previousKey] = await Promise.all([secrets.get(APP_ID_SECRET), secrets.get(PRIVATE_KEY_SECRET)]);
    try {
      if (candidate.privateKey) await secrets.set(PRIVATE_KEY_SECRET, candidate.privateKey.trim());
      await secrets.set(APP_ID_SECRET, candidate.appId.trim());
      await deps.storage.delete(TOKEN_EXP_KEY);
    } catch (e) {
      await Promise.allSettled([
        candidate.privateKey ? secrets.set(PRIVATE_KEY_SECRET, previousKey ?? '') : undefined,
        secrets.set(APP_ID_SECRET, previousId ?? ''),
      ]);
      throw e;
    }
    // Only what Settings shows without a call: the saved credentials stand without it.
    await saveApplication(deps.storage, application).catch(() => {});
  });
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

/**
 * What Save credentials would check, or null when it has nothing to do. The id must be shaped like one. A typed key
 * must be valid, and is checked
 * with the id in the field. Without one, a changed id is checked with the saved key.
 */
export function candidateFrom(form: {
  appId: string;
  savedAppId: string | undefined;
  /** Whether anything is in the key field. */
  keyTyped: boolean;
  /** The key in the field once valid, else null. */
  pem: string | null;
  keySaved: boolean;
}): Candidate | null {
  const appId = form.appId.trim();
  if (!isApplicationId(appId)) return null;
  if (form.keyTyped) return form.pem ? { appId, privateKey: form.pem } : null;
  return form.keySaved && appId !== form.savedAppId ? { appId } : null;
}
