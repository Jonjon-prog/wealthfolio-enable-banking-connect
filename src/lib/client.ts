import { API_HOST, unapprovedHost } from './host-approval';
import { AddonError, msg, type Message } from './message';
import { MissingCredentialsError } from './token';

const BASE_URL = `https://${API_HOST}`;
// Only against a bank that never ends: nothing says how few transactions a page may hold, and empty ones count.
const MAX_PAGES = 1000;
// How many empty pages in a row may come under continuation keys given before: Enable Banking does not say whether one
// may repeat.
const MAX_REPEATS = 50;
const MAX_LOGGED_TEXT = 200;

export interface NetworkLike {
  request(req: {
    url: string;
    method?: 'GET' | 'POST' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
    auth?: { type: 'bearer'; secretKey: string };
    timeoutSecs?: number;
  }): Promise<{ status: number; headers: Record<string, string>; body: string }>;
}

export interface Aspsp {
  name: string;
  country: string;
  logo?: string;
  /** The sign-in types the bank supports, `personal` and `business`. */
  psu_types?: string[];
  maximum_consent_validity?: number;
}

/** `GET /application`: the application the token's key id belongs to. */
export interface Application {
  name: string;
  kid: string;
  environment: string;
  redirect_urls: string[];
  active: boolean;
  /** The countries where the application lists banks, as sent: read it before trusting it. */
  countries?: unknown;
}

export interface SessionAccount {
  /** Missing when Enable Banking knows it cannot read the account, such as one blocked or closed at the bank. */
  uid?: string | null;
  /** `other`: a number of another scheme for an account without an IBAN, as sent: read it before trusting it. */
  account_id?: { iban?: string; other?: unknown };
  /** Identifies the account across sessions, as sent: read it before trusting it. */
  identification_hash?: unknown;
  /** The account holder, as sent, like the three below: read them before trusting them. */
  name?: unknown;
  /** The account's description, set by the user or the bank. */
  details?: unknown;
  /** What the bank calls this kind of account. */
  product?: unknown;
  /** `CACC`, `CARD`, `CASH`, `LOAN`, `OTHR` or `SVGS`. */
  cash_account_type?: unknown;
  currency?: string;
}

export interface Session {
  session_id: string;
  accounts: SessionAccount[];
  aspsp?: Aspsp;
  access: { valid_until: string };
}

/**
 * `GET /sessions/{session_id}`: what the addon reads of it, when the session was created and authorized, and the hash
 * of each account (`accounts_data`), as sent.
 */
export interface SessionDetails {
  created: string;
  authorized?: string | null;
  accounts_data?: unknown;
}

export interface TransactionsOptions {
  dateFrom?: string;
  strategy?: 'default' | 'longest';
}

export interface StartAuthOptions {
  aspsp: Pick<Aspsp, 'name' | 'country'>;
  redirectUrl: string;
  state: string;
  validUntil: Date;
  /** Two lowercase letters; without it, Enable Banking chooses the language of its sign-in page. */
  language?: string;
}

export interface ApiFailure {
  status: number;
  method: 'GET' | 'POST' | 'DELETE';
  /**
   * The path and query called, never a credential, but an account or session id, encoded, and on a later page
   * of transactions the pagination cursor (`continuation_key`): never shown, and logged only as its `route`.
   */
  path: string;
  /** The API's own message, or the raw body when it sent none. */
  apiMessage: string;
  /** The API's text error code (`error` in its ErrorResponse, such as `ASPSP_ERROR`), when it sent one. */
  apiCode?: string;
}

/** The path without its query and with the id in place of the second segment: `/accounts/{id}/transactions`. */
export function routeOf(path: string): string {
  return path
    .split('?')[0]
    .split('/')
    .map((segment, i) => (i === 2 ? '{id}' : segment))
    .join('/');
}

/** The generic sentence for an answer; without the API's text it leaves its details out, not empty. */
function apiAnswer(status: number, apiMessage: string): Message {
  return apiMessage.trim() ? msg('errors.api', { status, detail: apiMessage }) : msg('errors.apiNoDetail', { status });
}

/** A non-2xx answer from Enable Banking. The fields stay apart from the wording, so it can change on its own. */
export class ApiError extends AddonError implements ApiFailure {
  readonly status: number;
  readonly method: ApiFailure['method'];
  readonly path: string;
  readonly apiMessage: string;
  readonly apiCode?: string;

  constructor({ status, method, path, apiMessage, apiCode }: ApiFailure) {
    super(apiAnswer(status, apiMessage));
    this.name = 'ApiError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.apiMessage = apiMessage;
    if (apiCode !== undefined) this.apiCode = apiCode;
  }

  /** The route called, without id, query or cursor: what a log may keep. */
  get route(): string {
    return routeOf(this.path);
  }
}

/** The bank refuses the period asked for; the sync retries with the bank's default one. */
export class TransactionsPeriodError extends ApiError {
  constructor(failure: ApiFailure) {
    super(failure);
    this.name = 'TransactionsPeriodError';
  }
}

/** Enable Banking was not reached, an unapproved host included: Wealthfolio gave no answer of the API. */
export class UnreachableError extends AddonError {
  constructor(wording: Message, options?: ErrorOptions) {
    super(wording, options);
    this.name = 'UnreachableError';
  }
}

/** Wealthfolio refused the call because the user has not approved `host` for the addon: nothing was sent. */
export class HostNotApprovedError extends UnreachableError {
  constructor(
    readonly host: string,
    options?: ErrorOptions,
  ) {
    super(msg('hostApproval.request', { host }), options);
    this.name = 'HostNotApprovedError';
  }
}

export class EnableBankingClient {
  constructor(
    private readonly network: NetworkLike,
    /** The secret that holds the token, or what gives it, asked before each call: a long pass outlives a token. */
    private readonly token: string | (() => Promise<string>),
    /** Receives the host's own text when a call gets no answer, for `logger.warn`. */
    private readonly log?: (message: string) => void,
  ) {}

  getApplication() {
    return this.call<Application>('GET', '/application');
  }

  async listAspsps(country: string): Promise<Aspsp[]> {
    const data = await this.call<{ aspsps: Aspsp[] }>('GET', `/aspsps?country=${encodeURIComponent(country)}`);
    return data.aspsps;
  }

  startAuth({ aspsp, redirectUrl, state, validUntil, language }: StartAuthOptions) {
    return this.call<{ url: string; authorization_id: string }>('POST', '/auth', {
      access: { valid_until: validUntil.toISOString() },
      aspsp: { name: aspsp.name, country: aspsp.country },
      state,
      redirect_url: redirectUrl,
      psu_type: 'personal',
      ...(language && { language }),
    });
  }

  createSession(code: string) {
    return this.call<Session>('POST', '/sessions', { code });
  }

  getSession(sessionId: string) {
    return this.call<SessionDetails>('GET', `/sessions/${encodeURIComponent(sessionId)}`);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.call<unknown>('DELETE', `/sessions/${encodeURIComponent(sessionId)}`);
  }

  /**
   * The transactions as the bank sent them, which nothing checked: `readAnswer` does. All the pages or an error, never
   * a part of them, which would pass for the whole history. An empty page does not end them, as Enable Banking says.
   */
  async getTransactions(accountUid: string, { dateFrom, strategy }: TransactionsOptions): Promise<unknown[]> {
    const all: unknown[] = [];
    // The pages each key gave, as text; an empty one is not kept.
    const pages = new Map<string, Set<string>>();
    let idle = 0;
    let continuationKey: string | null | undefined;

    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ transaction_status: 'BOOK' });
      if (dateFrom) params.set('date_from', dateFrom);
      if (strategy) params.set('strategy', strategy);
      if (continuationKey) params.set('continuation_key', continuationKey);

      const data = await this.call<{ transactions: unknown[]; continuation_key?: string | null }>(
        'GET',
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${params}`,
      );
      if (continuationKey) {
        // The same transactions again would be imported twice. An empty page may only mean they are not there yet. A
        // new key or new transactions are a step forward, whatever came before.
        const given = pages.get(continuationKey);
        const content = data.transactions.length ? JSON.stringify(data.transactions) : undefined;
        idle = given && !content ? idle + 1 : 0;
        if ((content && given?.has(content)) || idle > MAX_REPEATS) throw new AddonError(msg('errors.pagesRepeat'));
        pages.set(continuationKey, content ? new Set(given).add(content) : (given ?? new Set()));
      }
      all.push(...data.transactions);

      if (!data.continuation_key) return all;
      continuationKey = data.continuation_key;
    }
    // The sync names the account: here only its id is known.
    throw new AddonError(msg('errors.tooManyPages', { pages: MAX_PAGES }));
  }

  private async secretKey(method: string, path: string): Promise<string> {
    if (typeof this.token === 'string') return this.token;
    try {
      return await this.token();
    } catch (e) {
      if (e instanceof MissingCredentialsError) throw e;
      // As when Wealthfolio cannot read the secret itself: nothing was sent. Its text stays out, as the vault was just
      // given a token.
      this.log?.(`Enable Banking ${method} ${routeOf(path)} was not sent: the vault gave no token`);
      throw new UnreachableError(msg('errors.unreachable'), { cause: e });
    }
  }

  private async call<R>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<R> {
    const url = `${BASE_URL}${path}`;
    const secretKey = await this.secretKey(method, path);
    const response = await this.network
      .request({
        url,
        method,
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        auth: { type: 'bearer', secretKey },
        timeoutSecs: 60,
      })
      .catch((e: unknown) => {
        // The route alone: the path can hold an account uid or a session id, and the host text is not ours to size.
        // Since Wealthfolio #3021 its text is translated: its code, when it has one, says what it is.
        const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
        const text = e instanceof Error ? e.message : String(e);
        const hostText = (typeof code === 'string' ? `${code}, ${text}` : text).slice(0, MAX_LOGGED_TEXT);
        this.log?.(`Enable Banking ${method} ${routeOf(path)} got no answer: ${hostText}`);
        // Only an unapproved host is told apart: Wealthfolio keeps its other reasons from the addon.
        const host = unapprovedHost(e, { request: url });
        throw host
          ? new HostNotApprovedError(host, { cause: e })
          : new UnreachableError(msg('errors.unreachable'), { cause: e });
      });

    if (response.status < 200 || response.status >= 300) {
      const failure: ApiFailure = { status: response.status, method, path, ...errorFields(response.body) };
      throw response.status === 422 && /transactions period/i.test(response.body)
        ? new TransactionsPeriodError(failure)
        : new ApiError(failure);
    }
    return (response.body ? JSON.parse(response.body) : undefined) as R;
  }
}

/** The message and the text code of an ErrorResponse (`message`, `code`, `error`, `detail`). */
function errorFields(body: string): Pick<ApiFailure, 'apiMessage' | 'apiCode'> {
  try {
    const parsed = JSON.parse(body);
    // Kept as text: a message parameter that is an object would be read as one of ours.
    const apiMessage = String(parsed.message ?? parsed.error ?? body);
    return typeof parsed.error === 'string' ? { apiMessage, apiCode: parsed.error } : { apiMessage };
  } catch {
    return { apiMessage: body };
  }
}
