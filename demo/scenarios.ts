import { ApiError } from '../src/lib/client';
import type { LogEntry } from '../src/lib/log';
import { formatEnglish, msg, type Message } from '../src/lib/message';
import type { BankTransaction } from '../src/lib/mapping';
import type { PendingAspsp } from '../src/lib/pending';
import { summarizeRun } from '../src/lib/run-summary';
import type { Connection, StoredFailure } from '../src/lib/state';
import { storedFailure } from '../src/lib/sync';

/*
 * Every bank, account, amount, code and error body here is made up. The error
 * bodies only carry the words and codes the addon reacts to; the real API words them its own way.
 */

/** The bank of every stored connection; any other bank only appears after a sign-in. */
export const EXAMPLE_BANK = 'Example Bank';

/** The sign-in the bank refused before `return-on-load-refused` opens. */
const REFUSED_STATE = 'demo-state-refused';

export const DAY = 86_400_000;
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** A log entry as appendLog stores it: English text for older versions, the message to translate. */
function logEntry(at: number, kind: LogEntry['kind'], ok: boolean, title: Message, detail: Message | string): LogEntry {
  return {
    at,
    kind,
    ok,
    title: formatEnglish(title),
    detail: formatEnglish(detail),
    wording: typeof detail === 'string' ? { title } : { title, detail },
  };
}

const counts = (imported: number, duplicates: number) => msg('log.counts', { imported, duplicates });

export const isoDaysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

/** What the mocked Wealthfolio offers in `navigation` to open the bank page and bring its answer back. */
export type Host =
  /** A newer desktop host whose redirect flow returns the bank's `code`. */
  | 'redirect-code'
  /** The same host, but the return page forwards the bank's `error=access_denied`. */
  | 'redirect-error'
  /** The same host, but the bank answers `error=server_error`. */
  | 'redirect-server-error'
  /** The same host, but the user declines its dialog before the bank page opens. */
  | 'redirect-declined'
  /** The same host, but it gives up waiting, as the real one does after 10 minutes. */
  | 'redirect-timeout'
  /** The same host, but the user left the bank's host unticked: every page it asked to open is refused. */
  | 'redirect-unapproved'
  /** A newer web host: its redirect flow waits on its own return page, `/addon-callback/<id>`. */
  | 'web'
  /** The same web host, but the user declines its dialog before the bank page opens. */
  | 'web-declined'
  /** The same web host, but it gives up waiting, as the real one does after 10 minutes. */
  | 'web-timeout'
  /** A host with `openExternal` but no redirect flow: the browser opens, the user pastes the return address. */
  | 'open-external'
  /** A host with neither: the user copies the link, then pastes the return address. */
  | 'copy-link';

export interface WfAccount {
  id: string;
  name: string;
  accountType: string;
  currency: string;
  isActive: boolean;
  isArchived: boolean;
}

/** An account as `POST /sessions` returns it. `cash_account_type` is not read by the addon today. */
export interface SessionAccountFixture {
  uid: string;
  name?: string;
  details?: string;
  currency?: string;
  cash_account_type?: string;
}

export interface ApiRequest {
  method: string;
  path: string;
  params: URLSearchParams;
}

export interface Failure {
  status: number;
  body: unknown;
}

/** An activity that came into Wealthfolio another way, such as a CSV, dated as the host returns it. */
export interface OtherActivity {
  accountId: string;
  date: string;
  activityType: 'DEPOSIT' | 'WITHDRAWAL';
  amount: string;
}

export interface DemoWorld {
  credentials: boolean;
  /** Whether the saved credentials were checked, so Settings shows the application without a call. */
  checked: boolean;
  redirectUrl: string | null;
  connections: Connection[];
  settings: { autoSync: boolean; intervalHours: number } | null;
  lastAutoSync: number | null;
  log: LogEntry[];
  wfAccounts: WfAccount[];
  /** Activities Wealthfolio holds from elsewhere, which an import start is proposed after. */
  otherActivities: OtherActivity[];
  /** By bank account uid. A uid from a later session (`uid-checking-s2`) reads the same list. */
  transactions: Record<string, BankTransaction[]>;
  /** How many of the newest transactions of each bank account are not in Wealthfolio yet. */
  notImported: Record<string, number>;
  spending: { enabled: boolean; accountIds: string[] };
  /** The accounts each new session returns. */
  sessionAccounts: SessionAccountFixture[];
  host: Host;
  /** The host of the bank page `POST /auth` returns, which a refused page is named after. */
  authHost: string;
  /**
   * Wealthfolio refuses every API call, as when `api.enablebanking.com` is left unticked: with its generic text,
   * as the web server and the desktop app hand it to the addon, or with the exact text naming the host.
   */
  apiUnapproved: false | 'generic' | 'exact';
  /** Answers a request with an error before the regular mock does. */
  fail?: (request: ApiRequest) => Failure | undefined;
  /** Answers a request only after this many milliseconds, as a slow bank does. */
  delayMs?: (request: ApiRequest) => number;
  /** Sign-ins started before the addon opened, by state, as the pending store keeps them. */
  pending: Record<string, PendingAspsp>;
}

export interface Scenario {
  id: string;
  title: string;
  /** What the page shows, and what to click to get the rest. */
  description: string;
  /** The query the addon opens on, as when the bank returns to the addon route. */
  search?: string;
  apply?(world: DemoWorld): void;
}

const MERCHANTS = [
  ['CARD PAYMENT 1234 BAKERY CORNER', '3.80'],
  ['CARD PAYMENT 1234 CITY TRANSIT', '2.10'],
  ['CARD PAYMENT 1234 GROCERY MARKET', '28.47'],
  ['CARD PAYMENT 1234 PHARMACY CENTRAL', '11.99'],
  ['DIRECT DEBIT STREAMING SERVICE', '10.99'],
  ['CARD PAYMENT 1234 TRAIN TICKETS', '36.00'],
  ['CARD PAYMENT 1234 COFFEE SHOP', '4.50'],
];

/** An activity of the demo CSV, dated as the host returns a bare date. */
const csvActivity = (daysAgo: number, activityType: OtherActivity['activityType'], amount: string): OtherActivity => ({
  accountId: 'wf-savings',
  date: `${isoDaysAgo(daysAgo)}T00:00:00+00:00`,
  activityType,
  amount,
});

function fakeTransactions(prefix: string, count: number): BankTransaction[] {
  return Array.from({ length: count }, (_, i) => {
    const credit = i % 9 === 0;
    const [text, amount] = credit ? ['TRANSFER FROM EMPLOYER SALARY', '2450.00'] : MERCHANTS[i % MERCHANTS.length];
    const date = isoDaysAgo(Math.floor(i * 0.7));
    return {
      entry_reference: `${prefix}${String(1000 + i)}`,
      transaction_amount: { amount, currency: 'EUR' },
      credit_debit_indicator: credit ? 'CRDT' : 'DBIT',
      booking_date: date,
      value_date: date,
      remittance_information: [text],
    } as BankTransaction;
  });
}

/** The card account lists each card payment the current account already shows, under its own references. */
function repeatedCardPayments(checking: BankTransaction[]): BankTransaction[] {
  return checking
    .filter((tx) => tx.remittance_information?.[0]?.startsWith('CARD PAYMENT'))
    .map((tx, i) => ({ ...tx, entry_reference: `9300${String(1000 + i)}` }));
}

const CHECKING = { uid: 'uid-checking', name: 'JANE DOE', currency: 'EUR', cash_account_type: 'CACC' };
const JOINT = { uid: 'uid-joint', name: 'JANE AND JOHN DOE', currency: 'EUR', cash_account_type: 'CACC' };
// Placeholder: the shape of a real card account (BoursoBank among others) is not verified yet.
const CARD = { uid: 'uid-card', name: 'JANE DOE CARD', currency: 'EUR', cash_account_type: 'CARD' };

/** The return page of the web host the demo stands for, as `navigation.getRedirectUri` gives it. */
export const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
export const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
/** A return page the user hosts for the desktop app, as Settings holds it. */
export const RETURN_PAGE = 'https://example.com/wf-callback';
/** The addon route a web install declared before the host had its own return page. */
export const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';

/** Credentials saved, no bank yet, and a newer desktop host. Each scenario starts from here. */
export function baseWorld(): DemoWorld {
  const checking = fakeTransactions('9100', 42);
  return {
    credentials: true,
    checked: true,
    redirectUrl: RETURN_PAGE,
    connections: [],
    settings: null,
    lastAutoSync: null,
    log: [],
    wfAccounts: [
      {
        id: 'wf-checking',
        name: 'Example Bank · Checking',
        accountType: 'CASH',
        currency: 'EUR',
        isActive: true,
        isArchived: false,
      },
      {
        id: 'wf-joint',
        name: 'Example Bank · Joint',
        accountType: 'CASH',
        currency: 'EUR',
        isActive: true,
        isArchived: false,
      },
      {
        id: 'wf-savings',
        name: 'Household budget',
        accountType: 'CASH',
        currency: 'EUR',
        isActive: true,
        isArchived: false,
      },
    ],
    // A CSV imported into an account no bank feeds yet, its last day within the bank's history: linking a bank
    // account proposes the day after it, with bank entries on both sides.
    otherActivities: [
      csvActivity(45, 'DEPOSIT', '1200.00'),
      csvActivity(30, 'WITHDRAWAL', '86.40'),
      csvActivity(20, 'WITHDRAWAL', '42.15'),
      csvActivity(12, 'WITHDRAWAL', '19.90'),
      csvActivity(12, 'DEPOSIT', '250.00'),
    ],
    transactions: {
      'uid-checking': checking,
      'uid-joint': fakeTransactions('9200', 28),
      'uid-card': repeatedCardPayments(checking),
    },
    notImported: {},
    spending: { enabled: true, accountIds: ['wf-checking', 'wf-joint'] },
    sessionAccounts: [CHECKING, JOINT],
    host: 'redirect-code',
    authHost: 'example.com',
    apiUnapproved: false,
    pending: {},
  };
}

function exampleBank(validUntil: number, syncedAt: number): Connection {
  return {
    sessionId: 'demo-session',
    aspsp: { name: EXAMPLE_BANK, country: 'FR' },
    validUntil: new Date(validUntil).toISOString(),
    color: '#234e78',
    accounts: [
      { ...pick(CHECKING), accountId: 'wf-checking', ...synced(syncedAt) },
      { ...pick(JOINT), accountId: 'wf-joint', ...synced(syncedAt) },
    ],
  };
}

const pick = ({ uid, name, currency }: SessionAccountFixture) => ({ uid, name: name!, currency: currency! });
const synced = (at: number) => ({ lastSyncedOn: new Date(at).toISOString().slice(0, 10), lastSyncedAt: at });

/** Example Bank connected with both accounts linked, auto sync on and a few runs in the log. */
function connected(world: DemoWorld) {
  const now = Date.now();
  const lastRun = now - 26 * MINUTE;
  world.connections = [exampleBank(now + 76 * DAY, lastRun)];
  // The bank booked three entries since the last run: Sync imports them, two on one account, one on the other.
  world.notImported = { 'uid-checking': 2, 'uid-joint': 1 };
  world.settings = { autoSync: true, intervalHours: 6 };
  world.lastAutoSync = lastRun;
  world.log = [
    logEntry(lastRun, 'auto', true, msg('log.autoSync'), counts(0, 68)),
    logEntry(lastRun - 6 * HOUR, 'auto', true, msg('log.autoSync'), counts(3, 65)),
    logEntry(lastRun - 12 * HOUR, 'auto', true, msg('log.autoSync'), counts(1, 64)),
    logEntry(lastRun - 18 * HOUR, 'auto', true, msg('log.autoSync'), counts(0, 64)),
    logEntry(now - 2 * DAY, 'manual', true, msg('log.manualSync'), counts(2, 62)),
    logEntry(now - 3 * DAY, 'manual', true, msg('log.manualSync'), counts(60, 0)),
    logEntry(now - 3 * DAY - 5 * MINUTE, 'bank', true, msg('log.bankConnected'), EXAMPLE_BANK),
  ];
}

/** Bank accounts whose bank gives no name, as Crédit Agricole does, one stored by version 2.0 under its uid. */
const UNNAMED = [
  { uid: 'uid-unnamed-a', name: '', currency: 'EUR' },
  { uid: 'uid-unnamed-b', name: 'uid-unnamed-b', currency: 'EUR' },
];

const apiError = (status: number, message: string, error?: string): Failure => ({
  status,
  body: { code: status, message, ...(error && { error }) },
});

/** The log entry autoSyncIfDue writes when every account it tried failed with `failure`. */
function failedAutoSync(world: DemoWorld, at: number, failure: StoredFailure): LogEntry {
  const { connections } = world;
  const outcomes = connections.flatMap((c) =>
    c.accounts.flatMap((a) =>
      a.accountId && a.syncEnabled !== false
        ? [{ sessionId: c.sessionId, uid: a.uid, result: { at, accountId: a.accountId, failure } }]
        : [],
    ),
  );
  const { ok, title, detail } = summarizeRun({
    kind: 'auto',
    totals: { imported: 0, duplicates: 0, limited: false },
    connections,
    outcomes,
    names: new Map(world.wfAccounts.map((a) => [a.id, a.name])),
  });
  return logEntry(at, 'auto', ok, title, detail);
}

/** Connected, every transactions call answers `failure`, and the last auto sync logged it as autoSyncIfDue does. */
function syncFailing(world: DemoWorld, failure: Failure) {
  connected(world);
  world.fail = (request) => (isTransactions(request) ? failure : undefined);
  const { status, body } = failure as { status: number; body: { message: string; error?: string } };
  const refused = new ApiError({
    status,
    method: 'GET',
    path: '/accounts/demo/transactions',
    apiMessage: body.message,
    ...(body.error && { apiCode: body.error }),
  });
  const [last, ...older] = world.log;
  world.log = [failedAutoSync(world, last.at, storedFailure(refused)), ...older];
}

const isTransactions = ({ method, path }: ApiRequest) =>
  method === 'GET' && /^\/accounts\/[^/]+\/transactions$/.test(path);

export const DEFAULT_SCENARIO = 'connected';

export const SCENARIOS: Scenario[] = [
  {
    id: 'connected',
    title: 'Connected',
    description:
      'One bank, two linked accounts, auto sync on, all fine, seven runs in the history. Three transactions are not imported yet: Sync shows +2 and +1 on the lines for 4 seconds.',
    apply: connected,
  },
  {
    id: 'first-run',
    title: 'First run',
    description:
      'No credentials, no bank, no settings: what a new user sees after installing the addon. In Settings, choose the file from Download a demo key below, then Save credentials: the check finds the demo application.',
    apply(world) {
      world.credentials = false;
      world.redirectUrl = null;
    },
  },
  {
    id: 'no-return-address',
    title: 'No return address',
    description:
      'Credentials saved on a newer web host, but no return address yet: Add a bank says so and the banks cannot be picked. Settings shows the address to declare at Enable Banking, with Use this address.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = null;
    },
  },
  {
    id: 'credentials-refused',
    title: 'Credentials refused',
    description:
      'Credentials are saved but never checked, and every API call answers 401, as for a key that does not match the id, such as a production id with a Sandbox key. Settings, Check now: the refusal stays in the card. Add a bank, List banks: a toast.',
    apply(world) {
      world.checked = false;
      world.fail = () => apiError(401, 'Unauthorized');
    },
  },
  {
    id: 'credentials-unknown-id',
    title: 'Unknown application id',
    description:
      'Credentials are saved but never checked, and every API call answers 403 Application does not exist, as for an id copied with a character missing. Settings, Check now.',
    apply(world) {
      world.checked = false;
      world.fail = () => apiError(403, 'Application does not exist');
    },
  },
  {
    id: 'bank-no-accounts',
    title: 'Bank with no account',
    description:
      'The bank connects but the session comes back with no account, as with a restricted production app whose accounts are not activated yet. Add a bank, List banks, pick Example Bank.',
    apply(world) {
      world.sessionAccounts = [];
    },
  },
  {
    id: 'card-account',
    title: 'Card account',
    description:
      'A current account and a card account (cash_account_type CARD, a placeholder value) whose payments repeat the current account. The card is not linked yet: see Add a bank and All transactions.',
    apply(world) {
      const now = Date.now();
      world.connections = [
        {
          ...exampleBank(now + 76 * DAY, now - 5 * MINUTE),
          accounts: [
            { ...pick(CHECKING), accountId: 'wf-checking', ...synced(now - 5 * MINUTE) },
            { ...pick(CARD), ...synced(now - 5 * MINUTE) },
          ],
        },
      ];
      world.sessionAccounts = [CHECKING, CARD];
      world.log = [logEntry(now - 10 * MINUTE, 'bank', true, msg('log.bankConnected'), EXAMPLE_BANK)];
    },
  },
  {
    id: 'spending-off',
    title: 'Spending disabled',
    description: 'Connected, but Spending is turned off in Wealthfolio.',
    apply(world) {
      connected(world);
      world.spending = { enabled: false, accountIds: [] };
    },
  },
  {
    id: 'spending-untracked',
    title: 'Account not tracked by Spending',
    description: 'Connected, Spending on, but the joint account is not tracked.',
    apply(world) {
      connected(world);
      world.spending = { enabled: true, accountIds: ['wf-checking'] };
    },
  },
  {
    id: 'consent-ending',
    title: 'Consent ending soon',
    description:
      'Connected, but the bank consent ends in 9 days and the card account is not linked: two items need attention. Renew opens the bank dialog and its sign-in; Link opens the account editor.',
    apply(world) {
      connected(world);
      const lastRun = world.lastAutoSync!;
      const bank = exampleBank(Date.now() + 9 * DAY + HOUR, lastRun);
      world.connections = [{ ...bank, accounts: [...bank.accounts, pick(CARD)] }];
      world.sessionAccounts = [CHECKING, JOINT, CARD];
    },
  },
  {
    id: 'untracked-paused',
    title: 'Paused and untracked accounts',
    description:
      'Connected, but the current account is paused, so its line cannot sync, and the joint account is not tracked by Spending.',
    apply(world) {
      connected(world);
      const [checking, joint] = world.connections[0].accounts;
      world.connections[0].accounts = [{ ...checking, syncEnabled: false }, joint];
      world.spending = { enabled: true, accountIds: ['wf-checking'] };
    },
  },
  {
    id: 'no-bank',
    title: 'No bank any more',
    description:
      'Credentials and return address saved, the only bank removed after a few syncs: the overview says the imported transactions stay and asks for a bank again. Auto sync stays on, paused.',
    apply(world) {
      connected(world);
      const now = Date.now();
      world.connections = [];
      world.log = [logEntry(now - HOUR, 'bank', true, msg('log.bankRemoved'), EXAMPLE_BANK), ...world.log];
    },
  },
  {
    id: 'slow-sync',
    title: 'Slow sync',
    description:
      'Connected, but the bank takes 4 seconds per account to answer: Sync shows the band and the lines syncing, their icon turning, then +2 and +1.',
    apply(world) {
      connected(world);
      world.delayMs = (request) => (isTransactions(request) ? 4_000 : 0);
    },
  },
  {
    id: 'no-currency',
    title: 'No currency from the bank',
    description: 'Connected, but the bank sends no currency: each account says EUR is assumed.',
    apply(world) {
      connected(world);
      world.connections[0].accounts = world.connections[0].accounts.map((a) => ({ ...a, currency: '' }));
    },
  },
  {
    id: 'unnamed-accounts',
    title: 'Accounts without a name',
    description:
      'The bank names none of its two accounts in euros, one stored under its uid by version 2.0: they are numbered in the order of the bank. Add a bank shows the note about it.',
    apply(world) {
      connected(world);
      const now = Date.now();
      const [first, second] = UNNAMED;
      world.connections[0].accounts = [
        { ...first, accountId: 'wf-checking', ...synced(now - 26 * MINUTE) },
        { ...second },
      ];
      world.transactions['uid-unnamed-a'] = world.transactions['uid-checking'];
      world.transactions['uid-unnamed-b'] = world.transactions['uid-joint'];
      world.notImported = { 'uid-unnamed-a': 2 };
      // A new sign-in brings both without a name, as the bank sends them: only the stored list kept a uid.
      world.sessionAccounts = UNNAMED.map((a) => ({ ...a, name: '' }));
    },
  },
  {
    id: 'start-unknown',
    title: 'Consent start unknown',
    description:
      'Connected, but Enable Banking does not say when the consent started (GET /sessions answers 500): the consent line shows the days left without a bar.',
    apply(world) {
      connected(world);
      world.fail = (request) =>
        request.method === 'GET' && request.path.startsWith('/sessions/')
          ? apiError(500, 'Internal server error')
          : undefined;
    },
  },
  {
    id: 'first-sync',
    title: 'First sync done',
    description: 'Accounts just linked and one successful first sync in the log. Auto sync is still off.',
    apply(world) {
      const now = Date.now();
      world.connections = [exampleBank(now + 90 * DAY, now - 5 * MINUTE)];
      world.log = [
        logEntry(now - 5 * MINUTE, 'manual', true, msg('log.manualSync'), counts(70, 0)),
        logEntry(now - 8 * MINUTE, 'bank', true, msg('log.bankConnected'), EXAMPLE_BANK),
      ];
    },
  },
  {
    id: 'sync-bank-error',
    title: 'Sync error from the bank',
    description:
      'Connected, but the transactions call answers 400 "Error interacting with ASPSP" for every account: the last auto sync logged it. Click Sync: one toast names the bank and both accounts, says what to do and ends with the API text. Or open All transactions.',
    apply(world) {
      syncFailing(world, apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR'));
    },
  },
  {
    id: 'sync-credentials-refused',
    title: 'Sync error: credentials refused',
    description:
      'Connected, but the transactions call answers 401, as for a key that does not match the id: the last auto sync logged it. Click Sync: the toast explains it as Settings does and points there.',
    apply(world) {
      syncFailing(world, apiError(401, 'Unauthorized access', 'UNAUTHORIZED_ACCESS'));
    },
  },
  {
    id: 'sync-period-limit',
    title: 'Sync limited by the bank',
    description:
      'Connected, but the bank refuses the longest history with 422 "transactions period", so the sync falls back to the default period. Click Sync.',
    apply(world) {
      connected(world);
      world.fail = (request) =>
        isTransactions(request) && request.params.get('strategy') === 'longest'
          ? apiError(422, 'Wrong transactions period requested')
          : undefined;
    },
  },
  {
    id: 'consent-expired',
    title: 'Consent expired',
    description:
      'The consent ended 3 days ago: Renew on its card is the filled button, the band shows auto sync paused. Renew opens the bank dialog and connects again, keeping the links.',
    apply(world) {
      connected(world);
      const now = Date.now();
      const connection = exampleBank(now - 3 * DAY, now - 4 * DAY);
      world.connections = [connection];
      world.lastAutoSync = now - 2 * HOUR;
      // As autoSyncIfDue logs a connection whose consent has ended (src/lib/sync.ts).
      world.log = [
        failedAutoSync(world, now - 2 * HOUR, { cause: 'consent' }),
        ...world.log.map((entry) => ({ ...entry, at: entry.at - 4 * DAY })),
      ];
    },
  },
  {
    id: 'return-code',
    title: 'Return: code comes back',
    description:
      'A newer desktop host: the redirect flow brings the code back on its own after a short wait. Add a bank, List banks, pick a bank.',
  },
  {
    id: 'return-error',
    title: 'Return: access_denied',
    description:
      'A newer desktop host whose return page forwards error=access_denied from the bank: the sign-in area explains it in the user language, keeps the bank text under Details and offers Open my bank again, with nothing to paste. A toast announces it and the overview log keeps the bank text. Add a bank, List banks, pick a bank.',
    apply(world) {
      world.host = 'redirect-error';
    },
  },
  {
    id: 'return-server-error',
    title: 'Return: server_error',
    description:
      'The same, but the bank answers error=server_error: the sentence says the bank or Enable Banking did not answer and to try again later. Add a bank, List banks, pick a bank.',
    apply(world) {
      world.host = 'redirect-server-error';
    },
  },
  {
    id: 'return-on-load-refused',
    title: 'Return: refused, read on load',
    description:
      'The addon opens on a refusal in its address, as when the bank returns to the addon route an older web install saved: the add bank view explains it, and Open my bank again starts a new sign-in with Demo Credit Union, for the 30 days that bank allows.',
    search: `?error=access_denied&error_description=Consent%20denied%20by%20the%20user&state=${REFUSED_STATE}`,
    apply(world) {
      world.host = 'web';
      world.redirectUrl = OLD_ROUTE;
      world.pending[REFUSED_STATE] = { name: 'Demo Credit Union', country: 'FR', maximum_consent_validity: 2_592_000 };
    },
  },
  {
    id: 'return-declined',
    title: 'Return: user declines',
    description:
      'A newer desktop host, but the user declines its dialog: the sign-in falls back to pasting, with the reason on screen. Finish with the fictional bank below.',
    apply(world) {
      world.host = 'redirect-declined';
    },
  },
  {
    id: 'return-timeout',
    title: 'Return: timed out',
    description:
      'A newer desktop host that gives up waiting after a short wait, as the real one does after 10 minutes: the sentence says so in the user language, offers to paste, and keeps the host text under Details. Add a bank, List banks, pick a bank, then finish with the fictional bank below.',
    apply(world) {
      world.host = 'redirect-timeout';
    },
  },
  {
    id: 'web-redirect',
    title: 'Web: return page saved',
    description:
      'A newer web host, with its return page saved in Settings, which shows it as the address to declare: the redirect flow brings the code back on its own after a short wait, and nothing is offered to paste. Add a bank, List banks, pick a bank.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-redirect-declined',
    title: 'Web: user declines',
    description:
      'The same web host with its return page saved, but the user declines its dialog: nothing can be pasted, so the reason and Open my bank again stay on screen. Add a bank, List banks, pick a bank.',
    apply(world) {
      world.host = 'web-declined';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-timeout',
    title: 'Web: timed out',
    description:
      'The same web host with its return page saved, but it gives up waiting after a short wait: nothing can be pasted, so the sentence asks to open the bank again, with the host text under Details. Add a bank, List banks, pick a bank.',
    apply(world) {
      world.host = 'web-timeout';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-old-address',
    title: 'Web: old address saved',
    description:
      'A newer web host, with the addon route still saved in Settings, which warns that it differs from the address to declare: the bank page opens in the browser, then the user pastes the return address. Finish with the fictional bank below.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = OLD_ROUTE;
    },
  },
  {
    id: 'host-unapproved',
    title: 'Bank host not approved',
    description:
      'The user left tilisy.enablebanking.com unticked: Wealthfolio refuses to open the bank, and the sign-in names the host to tick, with the address to copy and paste. In Settings, Open the Enable Banking Control Panel is refused the same way for enablebanking.com. Connect any bank.',
    apply(world) {
      world.host = 'redirect-unapproved';
      world.authHost = 'tilisy.enablebanking.com';
    },
  },
  {
    id: 'host-unapproved-sandbox',
    title: 'Sandbox host not approved',
    description:
      'The same refusal for tilisy-sandbox.enablebanking.com: the sentence says this host is only for a Sandbox application. Connect any bank.',
    apply(world) {
      world.host = 'redirect-unapproved';
      world.authHost = 'tilisy-sandbox.enablebanking.com';
    },
  },
  {
    id: 'api-host-unapproved',
    title: 'API host not approved',
    description:
      'The user left api.enablebanking.com unticked: every API call is refused with the generic text Wealthfolio hands to addons. Check now, Sync and Add a bank, List banks all say Enable Banking could not be reached and name the host to tick.',
    apply(world) {
      connected(world);
      world.checked = false;
      world.apiUnapproved = 'generic';
    },
  },
  {
    id: 'api-host-exact',
    title: 'API host not approved, exact text',
    description:
      'The same refusal, should a host one day pass on its exact text: the sentence says Wealthfolio blocked the request because api.enablebanking.com is not approved.',
    apply(world) {
      connected(world);
      world.checked = false;
      world.apiUnapproved = 'exact';
    },
  },
  {
    id: 'host-open-external',
    title: 'Older host: browser opens',
    description:
      'No redirect flow: the bank page opens in the browser, then the user pastes the return address. Finish with the fictional bank below.',
    apply(world) {
      world.host = 'open-external';
    },
  },
  {
    id: 'host-copy-link',
    title: 'Older host: copy the link',
    description:
      'Neither redirect flow nor openExternal: the user copies the link, then pastes the return address. Finish with the fictional bank below.',
    apply(world) {
      world.host = 'copy-link';
    },
  },
];

/** `?empty` predates the scenarios; it showed credentials saved and no bank. */
export function scenarioIdFrom(params: URLSearchParams) {
  return params.get('scenario') ?? (params.has('empty') ? 'return-code' : DEFAULT_SCENARIO);
}
