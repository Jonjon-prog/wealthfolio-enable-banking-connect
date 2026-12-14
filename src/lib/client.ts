import type { BankTransaction as Transaction } from './mapping';
import { unapprovedMessage } from './host-approval';
import { AddonError, msg } from './message';

const BASE_URL = 'https://api.enablebanking.com';
const MAX_PAGES = 50;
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
}

export interface SessionAccount {
  uid: string;
  account_id?: { iban?: string };
  name?: string;
  details?: string;
  currency?: string;
}

export interface Session {
  session_id: string;
  accounts: SessionAccount[];
  aspsp?: Aspsp;
  access: { valid_until: string };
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
}

export interface ApiFailure {
  status: number;
  method: 'GET' | 'POST' | 'DELETE';
  /** The path and query called, which can hold an account id but never a credential. */
  path: string;
  /** The API's own message, or the raw body when it sent none. */
  apiMessage: string;
}

/** A non-2xx answer from Enable Banking. The fields stay apart from the wording, so it can change on its own. */
export class ApiError extends AddonError implements ApiFailure {
  readonly status: number;
  readonly method: ApiFailure['method'];
  readonly path: string;
  readonly apiMessage: string;

  constructor({ status, method, path, apiMessage }: ApiFailure) {
    super(msg('errors.api', { method, path, status, detail: apiMessage }));
    this.name = 'ApiError';
    this.status = status;
    this.method = method;
    this.path = path;
    this.apiMessage = apiMessage;
  }
}

/** The bank refuses the period asked for; the sync retries with the bank's default one. */
export class TransactionsPeriodError extends ApiError {
  constructor(failure: ApiFailure) {
    super(failure);
    this.name = 'TransactionsPeriodError';
  }
}

export class EnableBankingClient {
  constructor(
    private readonly network: NetworkLike,
    private readonly tokenSecretKey: string,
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

  startAuth({ aspsp, redirectUrl, state, validUntil }: StartAuthOptions) {
    return this.call<{ url: string; authorization_id: string }>('POST', '/auth', {
      access: { valid_until: validUntil.toISOString() },
      aspsp: { name: aspsp.name, country: aspsp.country },
      state,
      redirect_url: redirectUrl,
      psu_type: 'personal',
    });
  }

  createSession(code: string) {
    return this.call<Session>('POST', '/sessions', { code });
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.call<unknown>('DELETE', `/sessions/${encodeURIComponent(sessionId)}`);
  }

  async getTransactions(accountUid: string, { dateFrom, strategy }: TransactionsOptions): Promise<Transaction[]> {
    const all: Transaction[] = [];
    let continuationKey: string | null | undefined;

    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({ transaction_status: 'BOOK' });
      if (dateFrom) params.set('date_from', dateFrom);
      if (strategy) params.set('strategy', strategy);
      if (continuationKey) params.set('continuation_key', continuationKey);

      const data = await this.call<{ transactions: Transaction[]; continuation_key?: string | null }>(
        'GET',
        `/accounts/${encodeURIComponent(accountUid)}/transactions?${params}`,
      );
      all.push(...data.transactions);

      if (!data.continuation_key) return all;
      continuationKey = data.continuation_key;
    }
    throw new AddonError(msg('errors.tooManyPages', { pages: MAX_PAGES, account: accountUid }));
  }

  private async call<R>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<R> {
    const response = await this.network
      .request({
        url: `${BASE_URL}${path}`,
        method,
        headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        auth: { type: 'bearer', secretKey: this.tokenSecretKey },
        timeoutSecs: 60,
      })
      .catch((e: unknown) => {
        // The route alone: the path can hold an account uid or a session id, and the host text is not ours to size.
        const route = path.split('?')[0].split('/').slice(0, 2).join('/');
        const hostText = (e instanceof Error ? e.message : String(e)).slice(0, MAX_LOGGED_TEXT);
        this.log?.(`Enable Banking ${method} ${route} got no answer: ${hostText}`);
        // Wealthfolio's web server answers a generic `invalid_input` and its desktop app a bare code, so the
        // host's text only reaches the addon when it names an unapproved host.
        throw new AddonError(unapprovedMessage(e) ?? msg('errors.unreachable'), { cause: e });
      });

    if (response.status < 200 || response.status >= 300) {
      const failure: ApiFailure = { status: response.status, method, path, apiMessage: errorMessage(response.body) };
      throw response.status === 422 && /transactions period/i.test(response.body)
        ? new TransactionsPeriodError(failure)
        : new ApiError(failure);
    }
    return (response.body ? JSON.parse(response.body) : undefined) as R;
  }
}

function errorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    // Kept as text: a message parameter that is an object would be read as one of ours.
    return String(parsed.message ?? parsed.error ?? body);
  } catch {
    return body;
  }
}
