import { ApiError, HostNotApprovedError, TransactionsPeriodError, UnreachableError } from '../src/lib/client';
import { LEGACY_ADDON_ID, LEGACY_SOURCE_PREFIX } from '../src/lib/addon-id';
import { CREDIT_CARD } from '../src/lib/activity-type';
import type { LogEntry } from '../src/lib/log';
import { formatEnglish, msg, type Message } from '../src/lib/message';
import type { BankTransaction } from '../src/lib/bank-transaction';
import type { PendingAspsp } from '../src/lib/pending';
import type { Rewrite } from '../src/lib/rewrite';
import { summarizeRun } from '../src/lib/run-summary';
import { sessionAccounts } from '../src/lib/session-accounts';
import type { Connection } from '../src/lib/state';
import type { UnclosedConsent } from '../src/lib/unclosed-consents';
import { recordSyncs, RejectedImportError, storedFailure, type AccountOutcome } from '../src/lib/sync';

/*
 * Every bank, account, amount, code and error body here is made up. The error
 * bodies only carry the words and codes the addon reacts to; the real API words them its own way.
 */

/** The bank of every stored connection; any other bank only appears after a sign-in. */
export const EXAMPLE_BANK = 'Example Bank';

/** The sign-in the bank refused before `return-on-load-refused` opens. */
const REFUSED_STATE = 'demo-state-refused';

export const DAY = 86_400_000;
/** A day in seconds, as Enable Banking counts a consent. */
const DAY_S = 86_400;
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
  /** The same web host opened on http, whose return page Enable Banking cannot send the bank to. */
  | 'web-http'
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

/** An account as `POST /sessions` returns it: without `uid` when Enable Banking cannot read it. */
export interface SessionAccountFixture {
  uid?: string;
  name?: string;
  details?: string;
  currency?: string;
  product?: string;
  cash_account_type?: string;
  account_id?: { iban?: string; other?: { identification: string; scheme_name: string } };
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
  description?: string;
  /** The id 1.x gave it, and what it kept: none for one that did not come from the bank. */
  sourceRecordId?: string;
  metadata?: object;
}

export interface DemoWorld {
  credentials: boolean;
  /** Whether the saved credentials were checked, so Settings shows the application without a call. */
  checked: boolean;
  /** What the last check learned, when it is not what `GET /application` answers now. */
  lastCheck?: { active?: boolean; redirectUrls?: string[] };
  /** How long ago Settings got a refusal of the saved credentials, in milliseconds. */
  refusedSince?: number;
  /** No call reaches Enable Banking. */
  offline?: boolean;
  redirectUrl: string | null;
  /** A linked account synced once, even if no bank is left: the setup guide no longer opens on its own. */
  setupDone: boolean;
  /** Storage keys whose first read fails. */
  unreadOnce?: string[];
  connections: Connection[];
  settings: { autoSync: boolean; intervalHours: number; rewrites?: Rewrite[] } | null;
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
  /** By bank name, the accounts a new session with that bank returns instead, so a renewal finds its accounts. */
  bankAccounts?: Record<string, SessionAccountFixture[]>;
  host: Host;
  /** The host of the bank page `POST /auth` returns, which a refused page is named after. */
  authHost: string;
  /**
   * Wealthfolio refuses every API call, as when `api.enablebanking.com` is left unticked: with its generic text,
   * as the web server of 3.13 hands it to the addon, with the exact text naming the host, as the desktop app of
   * 3.13 does, or with the code `ADDON_HOST_NOT_APPROVED` and a translated text naming none, as since #3021.
   */
  apiUnapproved: false | 'generic' | 'exact' | 'coded';
  /**
   * What `network.getApprovedHosts` answers: the hosts the user ticked, or null for a Wealthfolio without the
   * method, which rejects it as unknown.
   */
  approvedHosts: string[] | null;
  /** Answers a request with an error before the regular mock does. */
  fail?: (request: ApiRequest) => Failure | undefined;
  /** Answers a request only after this many milliseconds, as a slow bank does. */
  delayMs?: (request: ApiRequest) => number;
  /** Sign-ins started before the addon opened, by state, as the pending store keeps them. */
  pending: Record<string, PendingAspsp>;
  /**
   * By state, when each sign-in of `pending` left waiting in a tab closed since started: the overview tells it,
   * and the fictional bank below can answer it. A state of `pending` not here started a minute ago, unanswerable.
   */
  pendingAt?: Record<string, number>;
  /** The consents an earlier closing left open, as the addon keeps them. */
  unclosed?: UnclosedConsent[];
  /** The countries `GET /application` lists, which Add a bank offers. */
  countries: string[];
  /** By country, the banks `GET /aspsps` lists. */
  banks: Record<string, DemoBank[]>;
  /** Wealthfolio refuses to write the bank list, as when its storage fails. */
  failListWrite?: boolean;
  /** The Wealthfolio account whose imports Wealthfolio refuses, a transaction of them being invalid. */
  refusesImport?: string;
  /** The bank references Wealthfolio refuses one by one, for a reason of its own, while it imports the others. */
  refusesAlone?: string[];
  /** Transactions Wealthfolio's check says something of before their import, by bank reference. */
  rowChecks?: Record<string, 'refused' | 'duplicate'>;
  /** The bank references whose import rejects, as when Wealthfolio does not answer. */
  failsImport?: string[];
  /** Imports take this many milliseconds. */
  importDelayMs?: number;
  /** What became of an imported activity since, by bank reference. */
  changed?: Record<
    string,
    { amount?: string; currency?: string; activityType?: string; description?: undefined; comment?: string }
  >;
  /**
   * The transfers linked in Wealthfolio, by bank reference: their other side, or nothing for one Wealthfolio does not
   * give, as in an archived account.
   */
  linked?: Record<string, (Pick<OtherActivity, 'accountId' | 'amount'> & { currency: string }) | undefined>;
  /** The bank references whose activity Wealthfolio refuses to change. */
  failsUpdate?: string[];
}

/** A bank as `GET /aspsps` lists it; `maximum_consent_validity` is in seconds. */
export interface DemoBank {
  name: string;
  country: string;
  maximum_consent_validity?: number;
}

export interface Scenario {
  id: string;
  title: string;
  /** What the page shows, and what to click to get the rest. */
  description: string;
  /** The query the addon opens on, as when the bank returns to the addon route. */
  search?: string;
  /** The harness clicks Skip for now as soon as the setup guide shows, so the scenario starts on the overview. */
  aside?: true;
  /** The harness opens the guide again, by its link in Settings. */
  reopened?: true;
  /** The harness opens All transactions, by its button on the overview. */
  entries?: true;
  apply?(world: DemoWorld): void;
}

/** The bank's text, the amount, and who was paid when the bank says it on its own, as only some banks do. */
const MERCHANTS: [text: string, amount: string, name?: string][] = [
  ['CARD PAYMENT 1234 BAKERY CORNER', '3.80', 'Bakery Corner'],
  ['CARD PAYMENT 1234 CITY TRANSIT', '2.10'],
  ['CARD PAYMENT 1234 GROCERY MARKET', '28.47', 'Grocery Market'],
  ['CARD PAYMENT 1234 PHARMACY CENTRAL', '11.99'],
  ['DIRECT DEBIT STREAMING SERVICE', '10.99', 'Streaming Service'],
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
    const [text, amount, name] = credit
      ? ['TRANSFER FROM EMPLOYER SALARY', '2450.00', 'Example Employer']
      : MERCHANTS[i % MERCHANTS.length];
    const date = isoDaysAgo(Math.floor(i * 0.7));
    return {
      entry_reference: `${prefix}${String(1000 + i)}`,
      transaction_amount: { amount, currency: 'EUR' },
      credit_debit_indicator: credit ? 'CRDT' : 'DBIT',
      booking_date: date,
      value_date: date,
      ...(name && { [credit ? 'debtor' : 'creditor']: { name } }),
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

// Example IBANs, which Manage bank shows masked.
const CHECKING = {
  uid: 'uid-checking',
  name: 'JANE DOE',
  currency: 'EUR',
  cash_account_type: 'CACC',
  account_id: { iban: 'FR7630006000011234567890189' },
};
const JOINT = {
  uid: 'uid-joint',
  name: 'JANE AND JOHN DOE',
  currency: 'EUR',
  cash_account_type: 'CACC',
  account_id: { iban: 'FR7630006000011234567890274' },
};
// Placeholder: the shape of a real card account (BoursoBank among others) is not verified yet.
const CARD = {
  uid: 'uid-card',
  name: 'JANE DOE CARD',
  currency: 'EUR',
  cash_account_type: 'CARD',
  account_id: { iban: 'FR7630006000011234567890355' },
};

/** The account a session names `uid`: a new session gives each account a new id, `-s` and its number after the same one. */
export const baseUid = (uid: string) => uid.replace(/-s\d+$/, '');

const fixture = (uid: string, name: string, iban: string) => ({
  uid,
  name,
  currency: 'EUR',
  cash_account_type: 'CACC',
  account_id: { iban },
});
const CREDIT_UNION = [
  fixture('uid-dcu-1', 'GIROKONTO', 'DE89370400440532013000'),
  fixture('uid-dcu-2', 'TAGESGELD', 'DE89370400440532013001'),
];

/** The hash Enable Banking gives an account, the same one in every session. */
export const demoHash = (uid: string) => `demo-hash-${baseUid(uid)}`;

/** The accounts a new session with that bank returns. */
export const sessionAccountsFor = (world: DemoWorld, bank: string) =>
  world.bankAccounts?.[bank] ?? world.sessionAccounts;

/** The return page of the web host the demo stands for, as `navigation.getRedirectUri` gives it. */
export const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
export const HTTP_RETURN = 'http://localhost:8088/addon-callback/enable-banking-connect';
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
    setupDone: true,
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
    // account proposes the day after it, with bank transactions on both sides.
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
    approvedHosts: null,
    pending: {},
    countries: ['FR', 'DE', 'ES', 'NL'],
    banks: {
      FR: [
        { name: 'Example Bank', country: 'FR', maximum_consent_validity: 90 * DAY_S },
        { name: 'Example Savings', country: 'FR', maximum_consent_validity: 180 * DAY_S },
        { name: 'Demo Credit Union', country: 'FR', maximum_consent_validity: 30 * DAY_S },
        { name: 'Sample Online Bank', country: 'FR' },
      ],
      DE: [
        { name: 'Demo Credit Union', country: 'DE', maximum_consent_validity: 180 * DAY_S },
        { name: 'Beispielbank', country: 'DE', maximum_consent_validity: 90 * DAY_S },
      ],
      ES: [{ name: 'Banco Ejemplo', country: 'ES', maximum_consent_validity: 180 * DAY_S }],
      NL: [{ name: 'Sample Online Bank', country: 'NL', maximum_consent_validity: 180 * DAY_S }],
    },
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

// As versions up to 2.0 stored an account: without its description, its product nor its type.
const pick = ({ uid, name, currency, account_id }: SessionAccountFixture) => ({
  uid: uid!,
  name: name!,
  currency: currency!,
  ...(account_id?.iban && { iban: account_id.iban }),
});
const synced = (at: number) => ({ lastSyncedOn: new Date(at).toISOString().slice(0, 10), lastSyncedAt: at });

/** Example Bank connected with both accounts linked, auto sync on and a few runs in the log. */
/** Connected, but the consent ended 3 days ago: the auto sync waits, as its last run came before the end. */
function expiredBank(world: DemoWorld) {
  connected(world);
  const now = Date.now();
  world.connections = [exampleBank(now - 3 * DAY, now - 4 * DAY)];
  world.log = world.log.map((entry) => ({ ...entry, at: entry.at - 4 * DAY }));
  world.lastAutoSync = world.log[0].at;
}

function connected(world: DemoWorld) {
  const now = Date.now();
  const lastRun = now - 26 * MINUTE;
  world.connections = [exampleBank(now + 76 * DAY, lastRun)];
  // The bank booked three transactions since the last run: Sync imports them, two on one account, one on the other.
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

/**
 * Up to four banks in every state their cards show, for the widths of the overview: Example Bank with an account up
 * to date, one whose last sync failed and one paused; a bank whose consent ends in 6 days, with an account Spending
 * does not track; a bank whose consent ended 3 days ago; a bank with a long account name and an account to link.
 */
function manyBanks(world: DemoWorld, count: number) {
  connected(world);
  const now = Date.now();
  const lastRun = world.lastAutoSync!;
  const wf = (id: string, name: string) => ({ ...world.wfAccounts[0], id, name });
  const linked = (uid: string, name: string, accountId: string, at = lastRun) => ({
    uid,
    name,
    currency: 'EUR',
    accountId,
    ...synced(at),
  });
  const failedAt = now - HOUR;
  const banks: Connection[] = [
    {
      ...exampleBank(now + 76 * DAY, lastRun),
      consentStart: new Date(now - 104 * DAY).toISOString(),
      accounts: [
        { ...pick(CHECKING), accountId: 'wf-checking', ...synced(lastRun) },
        {
          ...pick(JOINT),
          accountId: 'wf-joint',
          ...synced(now - 7 * HOUR - 50 * MINUTE),
          lastResult: { at: failedAt, accountId: 'wf-joint', failure: { cause: 'bank', status: 400 } },
        },
        { ...pick(CARD), accountId: 'wf-card', syncEnabled: false, ...synced(now - 12 * DAY - 2 * HOUR) },
      ],
    },
    {
      sessionId: 'demo-session-dcu',
      aspsp: { name: 'Demo Credit Union', country: 'DE' },
      validUntil: new Date(now + 6 * DAY + HOUR).toISOString(),
      consentStart: new Date(now - 174 * DAY).toISOString(),
      color: '#6b8e23',
      accounts: [linked('uid-dcu-1', 'GIROKONTO', 'wf-dcu-1'), linked('uid-dcu-2', 'TAGESGELD', 'wf-dcu-2')],
    },
    {
      sessionId: 'demo-session-be',
      aspsp: { name: 'Banco Ejemplo', country: 'ES' },
      validUntil: new Date(now - 3 * DAY).toISOString(),
      consentStart: new Date(now - 93 * DAY).toISOString(),
      color: '#b2005e',
      accounts: [linked('uid-be-1', 'CUENTA CORRIENTE', 'wf-be-1', now - 4 * DAY)],
    },
    {
      sessionId: 'demo-session-sob',
      aspsp: { name: 'Sample Online Bank', country: 'NL' },
      validUntil: new Date(now + 150 * DAY).toISOString(),
      consentStart: new Date(now - 30 * DAY).toISOString(),
      color: '#10938f',
      accounts: [
        linked('uid-sob-1', 'JANE DOE AND JOHN DOE JOINT HOUSEHOLD SAVINGS ACCOUNT', 'wf-sob-1'),
        { uid: 'uid-sob-2', name: 'JANE DOE BUSINESS', currency: 'EUR' },
      ],
    },
  ];
  world.connections = banks.slice(0, count);
  world.bankAccounts = {
    [EXAMPLE_BANK]: [CHECKING, JOINT, CARD],
    'Demo Credit Union': CREDIT_UNION,
    'Banco Ejemplo': [fixture('uid-be-1', 'CUENTA CORRIENTE', 'ES9121000418450200051332')],
    'Sample Online Bank': [
      fixture('uid-sob-1', 'JANE DOE AND JOHN DOE JOINT HOUSEHOLD SAVINGS ACCOUNT', 'NL91ABNA0417164300'),
      fixture('uid-sob-2', 'JANE DOE BUSINESS', 'NL91ABNA0417164301'),
    ],
  };
  world.wfAccounts = [
    ...world.wfAccounts,
    wf('wf-card', 'Card account'),
    wf('wf-dcu-1', 'Girokonto'),
    wf('wf-dcu-2', 'Tagesgeld'),
    wf('wf-be-1', 'Cuenta corriente'),
    wf('wf-sob-1', 'Household savings at Sample Online Bank, shared'),
  ];
  world.spending = {
    enabled: true,
    accountIds: ['wf-checking', 'wf-joint', 'wf-card', 'wf-dcu-1', 'wf-be-1', 'wf-sob-1'],
  };
}

const LONG_NAME_BANK = 'Mutual Credit and Investment Bank of the Northern Provinces';

/**
 * Four banks of France already connected, among banks that are not: a consent that runs, one of a bank with a long
 * name, one that ended 3 days ago, and one a sync found revoked before its end date.
 */
function banksToChooseAgain(world: DemoWorld) {
  connected(world);
  const now = Date.now();
  const bank = (id: string, name: string, end: number, color: string, more: object = {}): Connection => ({
    sessionId: `demo-session-${id}`,
    aspsp: { name, country: 'FR' },
    validUntil: new Date(end).toISOString(),
    color,
    accounts: [
      { uid: `uid-${id}`, name: 'JANE DOE', currency: 'EUR', accountId: 'wf-savings', ...synced(now - DAY), ...more },
    ],
  });
  world.connections = [
    ...world.connections,
    bank('long', LONG_NAME_BANK, now + 40 * DAY, '#10938f'),
    bank('savings', 'Example Savings', now - 3 * DAY, '#b2005e'),
    bank('dcu', 'Demo Credit Union', now + 20 * DAY, '#b57728', {
      lastResult: { at: now - HOUR, accountId: 'wf-savings', failure: { cause: 'consent', status: 401 } },
    }),
  ];
  world.banks.FR = [...world.banks.FR, { name: LONG_NAME_BANK, country: 'FR' }];
}

/** A second account under the same name as CHECKING, which only its IBAN tells apart. */
const HOMONYM_IBAN = 'FR7630006000011234567890422';
/** A savings account the bank sends without an IBAN. */
const LIVRET = { uid: 'uid-livret', name: 'LIVRET A', currency: 'EUR', cash_account_type: 'SVGS' };

/** Sixty made-up banks of France, a few with long names, a few allowing 30 days, a few saying nothing. */
function sixtyBanks(): DemoBank[] {
  const kinds = ['Banque Fictive', 'Crédit Démo', 'Caisse Exemple', 'Société Témoin', 'Établissement Modèle'];
  const places = [
    'd’Alsace',
    'de Bretagne',
    'de Bourgogne',
    'de Corse',
    'des Alpes',
    'du Languedoc',
    'de Lorraine',
    'de Normandie',
    'd’Occitanie',
    'de Picardie',
    'de Provence',
    'de Savoie, des Pays de l’Ain et du Haut-Rhône réunis',
  ];
  return kinds.flatMap((kind, k) =>
    places.map((place, p) => {
      const n = k * places.length + p;
      return {
        name: `${kind} ${place}`,
        country: 'FR',
        ...(n % 5 !== 4 && { maximum_consent_validity: (n % 7 === 3 ? 30 : 180) * DAY_S }),
      };
    }),
  );
}

/** Bank accounts whose bank gives no name, as Crédit Agricole does, one stored by version 2.0 under its uid. */
const UNNAMED = [
  { uid: 'uid-unnamed-a', name: '', currency: 'EUR' },
  { uid: 'uid-unnamed-b', name: 'uid-unnamed-b', currency: 'EUR' },
];

/** What banks may send of their accounts: every type, namesakes, numbers of several kinds, a long text. */
const DESCRIBED: SessionAccountFixture[] = [
  { ...CHECKING, details: 'Everyday account' },
  { uid: 'uid-d-savings', name: 'JANE DOE', currency: 'EUR', details: 'Livret A', cash_account_type: 'SVGS' },
  { uid: 'uid-d-savings-2', name: 'JOHN DOE', currency: 'EUR', details: 'Livret A', cash_account_type: 'SVGS' },
  { uid: 'uid-d-product', name: 'JANE DOE', currency: 'EUR', product: 'LDDS', cash_account_type: 'SVGS' },
  {
    uid: 'uid-d-card',
    name: 'JANE DOE',
    currency: 'EUR',
    details: 'Visa Premier',
    cash_account_type: 'CARD',
    account_id: { other: { identification: '497010XXXXXX4821', scheme_name: 'CPAN' } },
  },
  {
    uid: 'uid-d-loan',
    name: 'JANE AND JOHN DOE',
    currency: 'EUR',
    details: 'Joint loan for the house, the garden, the workshop and the holidays of the whole family',
    cash_account_type: 'LOAN',
    account_id: { iban: 'FR7630006000011234567890274' },
  },
  // As a bank that describes every card alike, and tells them apart by their name or their number alone.
  ...['1111', '2222', '3333'].map((end, i) => ({
    uid: `uid-d-alike-${end}`,
    name: i < 2 ? 'Visa Gold - MR JOHN DOE' : 'Visa Classic - MRS JANE DOE',
    currency: 'EUR',
    details: 'Card',
    product: 'CB 5C 4T',
    cash_account_type: 'CARD',
    account_id: { other: { identification: `497010000000${end}`, scheme_name: 'BANK' } },
  })),
  // Nothing tells these two apart: one type says nothing, the other is unknown.
  { uid: 'uid-d-twin-a', name: 'JANE DOE', currency: 'EUR', cash_account_type: 'OTHR' },
  { uid: 'uid-d-twin-b', name: 'JANE DOE', currency: 'EUR', cash_account_type: 'NEW_TYPE' },
  { uid: 'uid-d-cash', name: 'JANE DOE', currency: 'USD', details: 'Travel money', cash_account_type: 'CASH' },
  { uid: 'uid-d-iban', currency: 'EUR', account_id: { iban: HOMONYM_IBAN } },
];

const apiError = (status: number, message: string, error?: string): Failure => ({
  status,
  body: { code: status, message, ...(error && { error }) },
});

/** The names the user gave the Wealthfolio accounts Example Bank feeds, which the overview shows. */
const OWN_NAMES: Record<string, string> = {
  'wf-checking': 'Current account',
  'wf-joint': 'Joint account',
  'wf-card': 'Card account',
};

/** Example Bank connected with its three accounts, each linked to a Wealthfolio account the user named. */
function threeAccounts(world: DemoWorld) {
  connected(world);
  const [bank] = world.connections;
  const { lastSyncedOn, lastSyncedAt } = bank.accounts[0];
  bank.accounts.push({ ...pick(CARD), accountId: 'wf-card', lastSyncedOn, lastSyncedAt });
  world.wfAccounts = [
    ...world.wfAccounts.map((a) => ({ ...a, name: OWN_NAMES[a.id] ?? a.name })),
    { ...world.wfAccounts[0], id: 'wf-card', name: OWN_NAMES['wf-card'] },
  ];
  world.sessionAccounts = [CHECKING, JOINT, CARD];
  world.spending.accountIds.push('wf-card');
}

/**
 * Three banks that take their time, five accounts in all: Example Bank with something new on two of its three accounts,
 * a bank that does not answer, and one with a new transaction.
 */
function slowBanks(world: DemoWorld) {
  threeAccounts(world);
  const now = Date.now();
  const other = (id: string, name: string, country: string, days: number, color: string): Connection => {
    const [uid, accountId] = [`uid-${id}`, `wf-${id}`];
    world.wfAccounts = [...world.wfAccounts, { ...world.wfAccounts[0], id: accountId, name: `${name} · Checking` }];
    world.transactions[uid] = fakeTransactions(id === 'credit' ? '9700' : '9800', 14);
    world.spending.accountIds.push(accountId);
    return {
      sessionId: `demo-session-${id}`,
      aspsp: { name, country },
      validUntil: new Date(now + days * DAY).toISOString(),
      color,
      accounts: [{ uid, name: 'JANE DOE', currency: 'EUR', accountId, ...synced(world.lastAutoSync!) }],
    };
  };
  world.connections = [
    ...world.connections,
    other('credit', 'Demo Credit Union', 'DE', 120, '#8a5a2b'),
    other('sample', 'Sample Online Bank', 'NL', 50, '#0f766e'),
  ];
  world.notImported = { ...world.notImported, 'uid-sample': 1 };
  world.delayMs = (request) => (isTransactions(request) ? 3_000 : 0);
  world.fail = (request) =>
    isTransactions(request) && request.path.includes('uid-credit')
      ? apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR')
      : undefined;
}

/**
 * The same three accounts, the card one linked to a credit card account of Wealthfolio, with a payment and a refund
 * the bank just gave.
 */
function creditCard(world: DemoWorld) {
  threeAccounts(world);
  world.wfAccounts = world.wfAccounts.map((a) => (a.id === 'wf-card' ? { ...a, accountType: CREDIT_CARD } : a));
  const credit = (entry_reference: string, daysAgo: number, amount: string, text: string): BankTransaction => ({
    entry_reference,
    transaction_amount: { amount, currency: 'EUR' },
    credit_debit_indicator: 'CRDT',
    booking_date: isoDaysAgo(daysAgo),
    value_date: isoDaysAgo(daysAgo),
    remittance_information: [text],
  });
  world.transactions['uid-card'] = [
    credit('94001001', 1, '312.40', 'PAYMENT RECEIVED THANK YOU'),
    credit('94001000', 2, '28.47', 'REFUND 1234 GROCERY MARKET'),
    ...world.transactions['uid-card'],
  ];
  world.notImported = { ...world.notImported, 'uid-card': 2 };
}

/** The error a sync meets when Enable Banking answers `failure` for the account `uid`. */
function syncError({ status, body }: Failure, uid: string): ApiError {
  const { message, error } = body as { message: string; error?: string };
  const fields = {
    status,
    method: 'GET' as const,
    path: `/accounts/${uid}/transactions`,
    apiMessage: message,
    ...(error && { apiCode: error }),
  };
  // As the client tells it (src/lib/client.ts): a refused period has its own type.
  return status === 422 && /transactions period/i.test(message)
    ? new TransactionsPeriodError(fields)
    : new ApiError(fields);
}

/**
 * The last auto sync failed for each account `failures` names, with that answer or error, and synced the others;
 * a failed account last synced the run before. Each new sync meets the same answers, and the log tells the run
 * as autoSyncIfDue does.
 */
function lastRunFailed(world: DemoWorld, failures: Record<string, Failure | Error>) {
  const [last, ...older] = world.log;
  const { at } = last;
  const before = synced(at - 6 * HOUR);
  world.connections = world.connections.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => (failures[a.uid] && a.lastSyncedAt ? { ...a, ...before } : a)),
  }));
  const outcomes = world.connections.flatMap((c) =>
    c.accounts.flatMap((a): AccountOutcome[] => {
      if (!a.accountId || a.syncEnabled === false) return [];
      const failure = failures[a.uid];
      if (!failure) {
        const result = { at, accountId: a.accountId, imported: 0 };
        return [{ sessionId: c.sessionId, uid: a.uid, result, lastSyncedOn: synced(at).lastSyncedOn }];
      }
      const error = failure instanceof Error ? failure : syncError(failure, a.uid);
      return [
        { sessionId: c.sessionId, uid: a.uid, result: { at, accountId: a.accountId, failure: storedFailure(error) } },
      ];
    }),
  );
  world.connections = recordSyncs(world.connections, outcomes);
  world.fail = (request) => {
    const failure = isTransactions(request) ? failures[request.path.split('/')[2]] : undefined;
    return failure instanceof Error ? undefined : failure;
  };
  const { ok, title, detail } = summarizeRun({
    kind: 'auto',
    totals: { imported: 0, duplicates: 0, limited: false },
    connections: world.connections,
    outcomes,
    names: new Map(world.wfAccounts.map((a) => [a.id, a.name])),
  });
  world.log = [logEntry(at, 'auto', ok, title, detail), ...older];
}

/** The bank gives its default history only, never the longest one. */
const longestRefused: NonNullable<DemoWorld['fail']> = (request) =>
  isTransactions(request) && request.params.get('strategy') === 'longest'
    ? apiError(422, 'Wrong transactions period requested')
    : undefined;

/** Example Bank with its three accounts, the last auto sync failed with `failure` for each account in `uids`. */
function failing(world: DemoWorld, failure: Failure | Error, uids = ['uid-checking', 'uid-joint', 'uid-card']) {
  threeAccounts(world);
  lastRunFailed(world, Object.fromEntries(uids.map((uid) => [uid, failure])));
}

/**
 * Example Bank with no account tracked by Spending, so each linked line carries the tag and its button: one paused,
 * one whose last sync failed, one with transactions to import, and one to link. For the width an account's name keeps.
 */
function untrackedRows(world: DemoWorld) {
  threeAccounts(world);
  const [bank] = world.connections;
  const [checking, joint, card] = bank.accounts;
  bank.accounts = [{ ...checking, syncEnabled: false }, joint, card, pick(LIVRET)];
  world.sessionAccounts = [CHECKING, JOINT, CARD, LIVRET];
  world.wfAccounts = world.wfAccounts.map((a) => (a.id === 'wf-card' ? { ...a, name: 'Household expenses' } : a));
  world.spending = { enabled: true, accountIds: [] };
  lastRunFailed(world, { 'uid-joint': apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR') });
  world.notImported = { 'uid-card': 2 };
}

/**
 * What Transactions has to tell apart: 140 transactions on one account, two of them to import; a start date that
 * leaves out half of another; on the card, two transactions alike in everything and without a reference, and one
 * reference given twice; an account to link. Each bank answer takes a moment.
 */
function manyTransactions(world: DemoWorld) {
  threeAccounts(world);
  const [bank] = world.connections;
  const [checking, joint, card] = bank.accounts;
  bank.accounts = [checking, { ...joint, importFrom: isoDaysAgo(10) }, card, pick(LIVRET)];
  world.sessionAccounts = [CHECKING, JOINT, CARD, LIVRET];
  const cardPayment = (daysAgo: number, amount: string, text: string, entry_reference?: string): BankTransaction => ({
    ...(entry_reference && { entry_reference }),
    transaction_amount: { amount, currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: isoDaysAgo(daysAgo),
    value_date: isoDaysAgo(daysAgo),
    remittance_information: [text],
  });
  world.transactions = {
    ...world.transactions,
    'uid-checking': fakeTransactions('9100', 140),
    'uid-card': [
      cardPayment(1, '2.10', 'CARD PAYMENT 1234 CITY TRANSIT'),
      cardPayment(1, '2.10', 'CARD PAYMENT 1234 CITY TRANSIT'),
      cardPayment(2, '18.50', 'CARD PAYMENT 1234 BOOKSHOP AVENUE', '96001000'),
      cardPayment(4, '7.20', 'CARD PAYMENT 1234 BOOKSHOP AVENUE', '96001000'),
      ...world.transactions['uid-card'],
    ],
    [LIVRET.uid]: fakeTransactions('9600', 6),
  };
  world.notImported = { 'uid-checking': 2, 'uid-card': 3 };
  world.delayMs = (request) => (isTransactions(request) ? 900 : 0);
}

/**
 * Each reason a transaction is not in Wealthfolio, and each state of its detail. The transactions still missing come
 * first in the list of each account.
 */
function everyReason(world: DemoWorld) {
  creditCard(world);
  const now = Date.now();
  const [bank] = world.connections;
  const [checking, joint, card] = bank.accounts;
  bank.accounts = [
    checking,
    { ...joint, syncEnabled: false, ...synced(now - 28 * DAY) },
    {
      ...card,
      importFrom: isoDaysAgo(9),
      ...synced(now - 2 * DAY),
      lastResult: { at: now - HOUR, accountId: 'wf-card', failure: { cause: 'bank', status: 400 } },
    },
    pick(LIVRET),
  ];
  world.sessionAccounts = [CHECKING, JOINT, CARD, LIVRET];
  world.bankAccounts = { 'Demo Credit Union': CREDIT_UNION };
  world.connections.push({
    sessionId: 'demo-session-dcu',
    aspsp: { name: 'Demo Credit Union', country: 'DE' },
    validUntil: new Date(now + 60 * DAY).toISOString(),
    color: '#ab5fef',
    accounts: [
      {
        uid: 'uid-dcu-1',
        name: 'GIROKONTO',
        currency: 'EUR',
        accountId: 'wf-dcu-1',
        ...synced(now - 3 * DAY),
        lastResult: { at: now - HOUR, accountId: 'wf-dcu-1', failure: { cause: 'consent', status: 401 } },
      },
      { uid: 'uid-dcu-2', name: 'TAGESGELD', currency: 'EUR', accountId: 'wf-dcu-2' },
    ],
  });
  world.wfAccounts.push(
    { ...world.wfAccounts[0], id: 'wf-dcu-1', name: 'Travel account' },
    { ...world.wfAccounts[0], id: 'wf-dcu-2', name: 'Rainy day savings' },
  );
  world.spending.accountIds.push('wf-dcu-1', 'wf-dcu-2');

  const one = (
    entry_reference: string,
    daysAgo: number,
    amount: string,
    text: string,
    more: Partial<BankTransaction> = {},
  ): BankTransaction => ({
    entry_reference,
    transaction_amount: { amount, currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: isoDaysAgo(daysAgo),
    value_date: isoDaysAgo(daysAgo),
    remittance_information: [text],
    ...more,
  });
  world.transactions = {
    ...world.transactions,
    'uid-checking': [
      one('97001000', 1, '18.50', 'CARD PAYMENT 1234 BOOKSHOP AVENUE', { transaction_date: isoDaysAgo(3) }),
      one('97001001', 1, '150.00', 'TRANSFER SAVINGS CLUB REIMBURSEMENT', {
        credit_debit_indicator: 'CRDT',
        debtor: { name: 'Example Savings Club' },
      }),
      one('97001002', 2, '42.00', 'CARD PAYMENT 1234 GARDEN CENTER'),
      one('97001003', 2, '28.47', 'CARD PAYMENT 1234 HARDWARE STORE'),
      one('97001004', 3, '9.90', 'CARD PAYMENT 1234 CINEMA'),
      one('97001005', 100, '64.00', 'CARD PAYMENT 1234 CAR RENTAL'),
      ...world.transactions['uid-checking'],
    ],
    'uid-joint': [
      one('97002000', 26, '36.00', 'CARD PAYMENT 1234 TRAIN TICKETS'),
      one('97002001', 4, '11.99', 'CARD PAYMENT 1234 PHARMACY CENTRAL'),
      one('97002000', 33, '36.00', 'CARD PAYMENT 1234 TRAIN TICKETS'),
      one('97002000', 41, '12.00', 'CARD PAYMENT 1234 TRAIN SNACKS'),
    ],
    [LIVRET.uid]: fakeTransactions('9600', 3),
    'uid-dcu-1': [one('97003000', 2, '23.40', 'KARTENZAHLUNG BUCHHANDLUNG'), ...fakeTransactions('9710', 4)],
    'uid-dcu-2': fakeTransactions('9720', 2),
  };
  world.notImported = { 'uid-checking': 6, 'uid-joint': 2, 'uid-card': 2, 'uid-dcu-1': 1, 'uid-dcu-2': 2 };
  world.rowChecks = { '97001002': 'refused', '97001003': 'duplicate' };
  world.failsImport = ['97001004'];
  world.importDelayMs = 900;
  const [salary, transit, grocery] = world.transactions['uid-checking'].slice(6);
  world.changed = {
    [salary.entry_reference!]: { activityType: 'TRANSFER_IN' },
    [transit.entry_reference!]: { amount: '1.05' },
    [grocery.entry_reference!]: { description: undefined, comment: grocery.remittance_information![0] },
  };
}

/** Activities whose amount is no longer the bank's: each case the detail tells apart. */
function changedAmounts(world: DemoWorld) {
  connected(world);
  world.notImported = {};
  world.importDelayMs = 900;
  world.wfAccounts.push({ ...world.wfAccounts[0], id: 'wf-usd', name: 'Travel in dollars', currency: 'USD' });
  const one = (n: number, text: string): BankTransaction => ({
    entry_reference: `9800100${n}`,
    transaction_amount: { amount: '60.00', currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: isoDaysAgo(1),
    value_date: isoDaysAgo(1),
    remittance_information: [text],
  });
  world.transactions['uid-checking'] = [
    one(0, 'CARD PAYMENT 1234 GARDEN CENTER'),
    one(1, 'CARD PAYMENT 1234 CINEMA'),
    one(2, 'TRANSFER TO HOUSEHOLD BUDGET'),
    one(3, 'TRANSFER TO TRAVEL IN DOLLARS'),
    one(4, 'TRANSFER TO A CLOSED ACCOUNT'),
    one(5, 'CARD PAYMENT 1234 HOTEL ABROAD'),
    ...world.transactions['uid-checking'],
  ];
  const amount = '75.00';
  world.changed = {
    '98001000': { amount },
    '98001001': { amount },
    '98001002': { amount },
    '98001003': { amount },
    '98001004': { amount },
    '98001005': { amount: '66.00', currency: 'USD' },
  };
  world.failsUpdate = ['98001001'];
  world.linked = {
    '98001002': { accountId: 'wf-savings', amount, currency: 'EUR' },
    '98001003': { accountId: 'wf-usd', amount: '82.50', currency: 'USD' },
    '98001004': undefined,
  };
}

/**
 * Transactions that are there twice, or may be: one typed by hand, a file, the pair of 1.x and 2.0.0, one whose amount
 * was changed besides; and two purchases alike that the bank gives both, of which nothing is told.
 */
function doubles(world: DemoWorld) {
  connected(world);
  const one = (daysAgo: number, amount: string, text: string, entry_reference?: string): BankTransaction => ({
    ...(entry_reference ? { entry_reference } : { transaction_id: `T-${daysAgo}` }),
    transaction_amount: { amount, currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: isoDaysAgo(daysAgo),
    value_date: isoDaysAgo(daysAgo),
    remittance_information: [text],
  });
  const bakery = one(4, '4.20', 'CARD PAYMENT 1234 BAKERY LANE');
  world.transactions['uid-checking'] = [
    one(1, '18.50', 'CARD PAYMENT 1234 BOOKSHOP AVENUE', '99001000'),
    one(1, '23.40', 'CARD PAYMENT 1234 GARDEN CENTER', '99001001'),
    one(2, '31.00', 'CARD PAYMENT 1234 CINEMA', '99001002'),
    one(2, '2.10', 'CARD PAYMENT 1234 PARKING METER', '99001003'),
    one(2, '2.10', 'CARD PAYMENT 1234 PARKING METER', '99001004'),
    one(3, '46.80', 'CARD PAYMENT 1234 RESTAURANT RIVERSIDE', '99001005'),
    bakery,
    ...world.transactions['uid-checking'],
  ];
  world.notImported = { 'uid-checking': 1 };
  world.changed = { '99001002': { amount: '35.00' } };
  const typed = (daysAgo: number, amount: string, time = '18:20', description?: string): OtherActivity => ({
    accountId: 'wf-checking',
    date: `${isoDaysAgo(daysAgo)}T${time}:00+00:00`,
    activityType: 'WITHDRAWAL',
    amount,
    ...(description && { description }),
  });
  world.otherActivities = [
    typed(1, '18.50'),
    typed(2, '23.40', '12:05', 'Plants for the balcony'),
    typed(2, '31.00'),
    typed(3, '46.80', '00:00', 'CARD PAYMENT 1234 RESTAURANT RIVERSIDE'),
    typed(4, '46.80', '20:45', 'Dinner'),
    {
      ...typed(4, '4.20', '06:00', bakery.remittance_information![0]),
      sourceRecordId: `${LEGACY_SOURCE_PREFIX}${bakery.transaction_id}`,
      metadata: { addons: { [LEGACY_ADDON_ID]: { raw: bakery } } },
    },
  ];
}

/** Answers a request for transactions with what `failures` holds for that account, from its second one on. */
function failsAfterFirst(failures: Record<string, Failure>): NonNullable<DemoWorld['fail']> {
  const asked = new Set<string>();
  return (request) => {
    if (!isTransactions(request)) return undefined;
    const uid = baseUid(request.path.split('/')[2]);
    if (asked.has(uid)) return failures[uid];
    asked.add(uid);
    return undefined;
  };
}

/** A consent the addon no longer uses, left open `days` before its end. */
const leftOpen = (sessionId: string, bank: string, days: number): UnclosedConsent => ({
  sessionId,
  bank: { name: bank, country: 'FR' },
  validUntil: new Date(Date.now() + days * DAY).toISOString(),
});

/** Refuses the first `times` closings of each session with `answer`, then lets it close. */
function refusesClosing(answer: Failure, times = 1): NonNullable<DemoWorld['fail']> {
  const asked = new Map<string, number>();
  return ({ method, path }) => {
    if (method !== 'DELETE' || !path.startsWith('/sessions/')) return undefined;
    asked.set(path, (asked.get(path) ?? 0) + 1);
    return asked.get(path)! <= times ? answer : undefined;
  };
}

const isTransactions = ({ method, path }: ApiRequest) =>
  method === 'GET' && /^\/accounts\/[^/]+\/transactions$/.test(path);

/** An application slow enough to answer for the check to show. */
const slowCheck = ({ path }: ApiRequest) => (path === '/application' ? 900 : 0);

/** A bank that syncs, and a check that shows. */
function checkedSettings(world: DemoWorld) {
  connected(world);
  world.delayMs = slowCheck;
}

/** No linked account ever synced: the setup guide opens on the first step not done. */
function settingUp(world: DemoWorld) {
  world.setupDone = false;
  world.delayMs = slowCheck;
}

/** Nothing saved yet: the setup guide opens on its welcome. */
function newUser(world: DemoWorld) {
  settingUp(world);
  world.credentials = false;
  world.redirectUrl = null;
}

/** A sign-in to a new bank left waiting in a tab closed since, on a host that waits for nothing. */
function leftWaiting(world: DemoWorld) {
  world.host = 'open-external';
  world.pending['demo-left-2'] = { name: 'Demo Credit Union', country: 'FR', maximum_consent_validity: 30 * DAY_S };
  world.pendingAt = { 'demo-left-2': Date.now() - 6 * MINUTE };
}

/** The only bank removed an hour ago, after a few syncs. */
function bankRemoved(world: DemoWorld) {
  connected(world);
  world.connections = [];
  world.log = [logEntry(Date.now() - HOUR, 'bank', true, msg('log.bankRemoved'), EXAMPLE_BANK), ...world.log];
}

/** The setup stopped after the bank: connected a while ago, its accounts as given, none ever synced. */
function bankInSetup(world: DemoWorld, accounts: Connection['accounts']) {
  settingUp(world);
  world.connections = [{ ...exampleBank(Date.now() + 89 * DAY, 0), accounts }];
}

/**
 * Ready to import: Example Bank's three accounts linked, the first two under a name of the user's own, none of their
 * transactions in Wealthfolio yet, and a bank that takes a moment for each.
 */
function readyToImport(world: DemoWorld) {
  threeAccounts(world);
  world.log = [];
  world.lastAutoSync = null;
  world.settings = { autoSync: false, intervalHours: 6 };
  bankInSetup(world, [
    { ...pick(CHECKING), accountId: 'wf-checking', importFrom: isoDaysAgo(20) },
    { ...pick(JOINT), accountId: 'wf-joint' },
    { ...pick(CARD), accountId: 'wf-card' },
  ]);
  world.spending.accountIds = ['wf-checking'];
  world.notImported = Object.fromEntries(Object.entries(world.transactions).map(([uid, list]) => [uid, list.length]));
  world.delayMs = (request) => (isTransactions(request) ? 1_500 : slowCheck(request));
}

/** A securities account in Wealthfolio, which Spending cannot track. */
function addBroker(world: DemoWorld) {
  const broker = { ...world.wfAccounts[0], id: 'wf-broker', name: 'Broker account', accountType: 'SECURITIES' };
  world.wfAccounts = [...world.wfAccounts, broker];
}

/**
 * The setup over for long, its first two accounts up to date, and the card one linked since, never synced: the bank
 * takes a moment to give its transactions.
 */
function cardNeverSynced(world: DemoWorld) {
  threeAccounts(world);
  const card = world.connections[0].accounts[2];
  delete card.lastSyncedOn;
  delete card.lastSyncedAt;
  world.notImported = { ...world.notImported, 'uid-card': world.transactions['uid-card'].length };
  world.delayMs = (request) => (isTransactions(request) ? 1_500 : slowCheck(request));
}

export const DEFAULT_SCENARIO = 'connected';

/** Every host of the manifest, as a user who ticked them all. */
const ALL_HOSTS = [
  'api.enablebanking.com',
  'enablebanking.com',
  'tilisy-sandbox.enablebanking.com',
  'tilisy.enablebanking.com',
];

export const SCENARIOS: Scenario[] = [
  {
    id: 'banks-1',
    title: '1 bank, every state',
    description:
      'Example Bank alone: a consent that runs, one ending in 6 days, one expired; an account up to date, one failed, one paused, one Spending does not track, one to link. For the widths of the overview.',
    apply: (world) => manyBanks(world, 1),
  },
  {
    id: 'banks-2',
    title: '2 banks, every state',
    description:
      'The first 2 of four banks: a consent that runs, one ending in 6 days, one expired; an account up to date, one failed, one paused, one Spending does not track, one to link. For the widths of the overview.',
    apply: (world) => manyBanks(world, 2),
  },
  {
    id: 'banks-3',
    title: '3 banks, every state',
    description:
      'The first 3 of four banks: a consent that runs, one ending in 6 days, one expired; an account up to date, one failed, one paused, one Spending does not track, one to link. For the widths of the overview.',
    apply: (world) => manyBanks(world, 3),
  },
  {
    id: 'banks-4',
    title: '4 banks, every state',
    description:
      'The first 4 of four banks: a consent that runs, one ending in 6 days, one expired; an account up to date, one failed, one paused, one Spending does not track, one to link. For the widths of the overview.',
    apply: (world) => manyBanks(world, 4),
  },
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
      'No credentials, no bank, no settings: what a new user sees after installing the addon, on the desktop app. Get started, type an address such as https://example.com/wf-callback, Continue, then drop the file from Download a demo key below and Check and save. Skip for now opens the overview.',
    apply: newUser,
  },
  {
    id: 'guide-web',
    title: 'Setup guide: first run on the web',
    description:
      'The same first run on Wealthfolio web: step 1 gives the address of Wealthfolio, saved with Continue, and there is no page to host.',
    apply(world) {
      newUser(world);
      world.host = 'web';
    },
  },
  {
    id: 'guide-web-http',
    title: 'Setup guide: first run on a web address without https',
    description:
      'Wealthfolio web opened on http: step 1 gives its address, and Enter another address takes the https one of a page the user hosts.',
    apply(world) {
      newUser(world);
      world.host = 'web-http';
    },
  },
  {
    id: 'guide-web-other-address',
    title: 'Setup guide: another address saved',
    description:
      'Wealthfolio web with the address of an older version saved, and no key yet: the guide opens on the key. Back to step 1: another address is saved, and only Use this address replaces it.',
    apply(world) {
      settingUp(world);
      world.host = 'web';
      world.credentials = false;
      world.redirectUrl = OLD_ROUTE;
    },
  },
  {
    id: 'guide-host-unknown',
    title: 'Setup guide: a host that does not say',
    description:
      'Wealthfolio does not tell the address it expects: step 1 takes any https address, without the steps of the return page.',
    apply(world) {
      newUser(world);
      world.host = 'open-external';
    },
  },
  {
    id: 'guide-unread',
    title: 'Setup guide: return address unread',
    description:
      'The saved return address could not be read: step 1 says so and saves nothing over it. Retry reads it, and Continue leads on.',
    apply(world) {
      settingUp(world);
      world.credentials = false;
      world.unreadOnce = ['eb-redirect-url'];
    },
  },
  {
    id: 'guide-key',
    title: 'Setup guide: the key',
    description:
      'The return address is saved, the key is not. Drop the file from Download a demo key below, then Check and save, which takes a moment: the four lines are checked, and Continue leads to the bank. Type an ID before dropping the file: the step fails.',
    apply(world) {
      settingUp(world);
      world.credentials = false;
    },
  },
  {
    id: 'guide-unchecked',
    title: 'Setup guide: never checked',
    description: 'Credentials saved by an older version, never checked: Check now is the filled button of step 2.',
    apply(world) {
      settingUp(world);
      world.checked = false;
    },
  },
  {
    id: 'guide-to-fix',
    title: 'Setup guide: two things to fix',
    description:
      'The last check found the return address undeclared and the application not active: step 2 fails, with each fix in place. Check again finds both fixed. Back to step 1, the key shows as to fix.',
    apply(world) {
      settingUp(world);
      world.lastCheck = { active: false, redirectUrls: ['https://example.com/old-callback'] };
    },
  },
  {
    id: 'guide-refused',
    title: 'Setup guide: credentials refused',
    description:
      'Enable Banking refused the saved key five minutes ago, before any sync: step 2 fails and offers to replace it. Every check is refused.',
    apply(world) {
      settingUp(world);
      world.refusedSince = 5 * MINUTE;
      world.fail = () => apiError(401, 'Unauthorized');
    },
  },
  {
    id: 'guide-host-unapproved',
    title: 'Setup guide: API host not approved',
    description:
      'The return address is saved and api.enablebanking.com is not approved: step 2 asks for it in place of the key, with Open Add-ons.',
    apply(world) {
      settingUp(world);
      world.credentials = false;
      world.apiUnapproved = 'coded';
      world.approvedHosts = ['enablebanking.com'];
    },
  },
  {
    id: 'guide-bank',
    title: 'Setup guide: the bank',
    description:
      'Return address and key checked, no bank yet: step 3 lists the banks, with Back to step 2. Pick Example Bank and open it: the wait, then its three accounts on the same page. Link them and continue: nothing syncs before step 4, where Start the first sync imports them.',
    apply(world) {
      settingUp(world);
      world.sessionAccounts = [CHECKING, JOINT, CARD];
      world.spending.accountIds = ['wf-checking'];
    },
  },
  {
    id: 'guide-bank-paste',
    title: 'Setup guide: the return address to paste',
    description:
      'The same step on a host that opens the browser and waits for nothing: the link to copy and the field for the address the bank returned to are under The return doesn’t happen on its own? Pick a bank, open it, then paste there the address the bank gives below.',
    apply(world) {
      settingUp(world);
      world.host = 'open-external';
    },
  },
  {
    id: 'guide-bank-refused',
    title: 'Setup guide: the bank refused',
    description:
      'The bank answers access_denied: step 3 fails, says why and offers to try again or to choose another bank. Pick a bank, open it.',
    apply(world) {
      settingUp(world);
      world.host = 'redirect-error';
    },
  },
  {
    id: 'guide-bank-empty',
    title: 'Setup guide: a bank with no account',
    description:
      'The bank sends no account, as for a restricted application: step 3 lists what to do in the Control Panel. Pick a bank, open it.',
    apply(world) {
      settingUp(world);
      world.sessionAccounts = [];
    },
  },
  {
    id: 'guide-to-link',
    title: 'Setup guide: accounts left to link',
    description:
      'Example Bank is connected but none of its accounts was linked: step 3 opens with the bank chosen, says its accounts are still to link, and View its accounts lists them as found accounts.',
    apply: (world) => bankInSetup(world, [pick(CHECKING), pick(JOINT)]),
  },
  {
    id: 'guide-none-imported',
    title: 'Setup guide: every account left out',
    description:
      "Example Bank is connected and Don't import was chosen for both accounts: step 3 says none of them is imported.",
    apply: (world) =>
      bankInSetup(world, [
        { ...pick(CHECKING), ignored: true },
        { ...pick(JOINT), ignored: true },
      ]),
  },
  {
    id: 'guide-import',
    title: 'Setup guide: the import',
    description:
      'Three accounts linked, never synced, one tracked by Spending and one feeding a securities account, which Spending cannot track and its card leaves out: the guide opens on step 4. Start the first sync imports them one after the other on the page, then tells what each brought and offers the auto sync. Finish says what came, then opens the overview, where a pill carries to each account what it received.',
    apply(world) {
      readyToImport(world);
      addBroker(world);
      world.connections[0].accounts[2].accountId = 'wf-broker';
    },
  },
  {
    id: 'guide-import-empty',
    title: 'Setup guide: nothing to import',
    description:
      'The same three accounts, for which the bank has no transaction: a successful import that says so, not a failure.',
    apply(world) {
      readyToImport(world);
      world.transactions = {};
    },
  },
  {
    id: 'guide-import-known',
    title: 'Setup guide: everything already imported',
    description:
      'The transactions of the three accounts are already in Wealthfolio, as after the addon was removed and installed again: the import adds none, and says why.',
    apply(world) {
      readyToImport(world);
      world.notImported = {};
    },
  },
  {
    id: 'guide-import-failed',
    title: 'Setup guide: an account not imported',
    description:
      'The bank fails for the first account, once: step 4 says why, with what the bank answered under Details. Retry asks for that account alone, and the total counts them all. Finish leaves it to the overview.',
    apply(world) {
      readyToImport(world);
      let failed = false;
      world.fail = (request) => {
        if (failed || !isTransactions(request) || !request.path.includes('uid-checking')) return undefined;
        failed = true;
        return apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR');
      };
    },
  },
  {
    id: 'guide-import-limited',
    title: 'Setup guide: a history the bank limits',
    description:
      'The bank refuses the longest history, so the import falls back to its default one: a success that says the oldest transactions are missing.',
    apply(world) {
      readyToImport(world);
      world.fail = longestRefused;
    },
  },
  {
    id: 'guide-import-refused',
    title: 'Setup guide: the import refused',
    description:
      'Enable Banking no longer accepts the key: no account is imported, and step 4 leads back to step 2 rather than try again.',
    apply(world) {
      readyToImport(world);
      world.fail = (request) => (isTransactions(request) ? apiError(401, 'Unauthorized') : undefined);
    },
  },
  {
    id: 'guide-import-part-refused',
    title: 'Setup guide: transactions refused one by one',
    description:
      'Wealthfolio refuses two transactions of Card account alone: every account is imported, and step 4 counts the refusals. Finish plays the end, whose pills count only what was imported, then the overview says one item needs attention.',
    apply(world) {
      readyToImport(world);
      world.refusesAlone = world.transactions['uid-card'].slice(0, 2).map((x) => x.entry_reference!);
    },
  },
  {
    id: 'guide-import-many',
    title: 'Setup guide: the import of seven accounts',
    description:
      'Two banks and seven accounts, one with a long name, one without a transaction: for the lines of step 4 in every width.',
    apply(world) {
      readyToImport(world);
      const [bank] = world.connections;
      const more = [
        ['uid-m1', 'MR AND MRS JONATHAN MONTGOMERY-FITZGERALD HOUSEHOLD ACCOUNT', 64],
        ['uid-m2', 'JANE DOE SAVINGS', 5],
        ['uid-m3', 'JANE DOE TRAVEL', 0],
        ['uid-m4', 'JANE DOE BUSINESS', 1_240],
      ] as const;
      world.wfAccounts = [
        ...world.wfAccounts,
        ...more.map(([uid, name]) => ({ ...world.wfAccounts[0], id: `wf-${uid}`, name })),
      ];
      world.connections = [
        bank,
        {
          ...bank,
          sessionId: 'demo-session-savings',
          aspsp: { name: 'Example Savings', country: 'FR' },
          color: undefined,
          accounts: more.map(([uid, name]) => ({ uid, name, currency: 'EUR', accountId: `wf-${uid}` })),
        },
      ];
      more.forEach(([uid, , count], i) => {
        world.transactions[uid] = fakeTransactions(`95${i}0`, count);
        world.notImported[uid] = count;
      });
      world.delayMs = (request) => (isTransactions(request) ? 500 : slowCheck(request));
    },
  },
  {
    id: 'guide-pending',
    title: 'Setup guide: a sign-in left waiting',
    description:
      'A sign-in to Demo Credit Union started six minutes ago in a tab closed since: step 3 tells it above the choice of the bank, with the field to paste, Reopen and Give up. Answer it with the fictional bank below and paste the address: its accounts show in the guide.',
    apply(world) {
      settingUp(world);
      leftWaiting(world);
    },
  },
  {
    id: 'guide-import-pending',
    title: 'Setup guide: the import, with a sign-in left waiting',
    description:
      'The three accounts of Example Bank are linked, and a sign-in to Demo Credit Union waits: step 4 says so, with a button to step 3, where its card is.',
    apply(world) {
      readyToImport(world);
      leftWaiting(world);
    },
  },
  {
    id: 'aside-nothing',
    title: 'Setup set aside: nothing done',
    description:
      'A new user who left the guide on step 1: the overview says 0 of 4, names the missing credentials once, in the band, and Continue leads to step 1, not to the welcome.',
    aside: true,
    apply: newUser,
  },
  {
    id: 'aside-no-bank',
    title: 'Setup set aside: no bank',
    description:
      'Return address and key checked, no bank: 2 of 4 above the band, Continue is the one filled button and leads to step 3. Add a bank, outlined, works too: once its accounts synced, the card is gone.',
    aside: true,
    apply: settingUp,
  },
  {
    id: 'aside-never-synced',
    title: 'Setup set aside: a bank that never synced',
    description:
      'Example Bank connected ten minutes ago, its three accounts linked, nothing imported: 3 of 4, with a word on the history many banks give for an hour only. The band says no sync took place, its Sync outlined. Continue leads to the import; Sync makes the card go.',
    aside: true,
    apply(world) {
      readyToImport(world);
      world.connections = world.connections.map((c) => ({
        ...c,
        consentStart: new Date(Date.now() - 10 * MINUTE).toISOString(),
      }));
    },
  },
  {
    id: 'aside-paused',
    title: 'Setup set aside: every account paused',
    description:
      'The same accounts, all paused by the user: Continue leads to the import, which says nothing can be imported, and Resume and import lifts the pauses, then imports.',
    aside: true,
    apply(world) {
      readyToImport(world);
      world.connections = world.connections.map((c) => ({
        ...c,
        accounts: c.accounts.map((a) => ({ ...a, syncEnabled: false })),
      }));
    },
  },
  {
    id: 'aside-expired',
    title: 'Setup set aside: a consent expired',
    description:
      'The same accounts, their consent ended yesterday without a sync: every Renew is outlined, as Continue is the one filled button.',
    aside: true,
    apply(world) {
      readyToImport(world);
      world.connections = world.connections.map((c) => ({
        ...c,
        consentStart: new Date(Date.now() - 91 * DAY).toISOString(),
        validUntil: new Date(Date.now() - DAY).toISOString(),
      }));
    },
  },
  {
    id: 'aside-host-unapproved',
    title: 'Setup set aside: API host not approved',
    description:
      'No bank and api.enablebanking.com not approved: the band says so with Open Add-ons, outlined, and neither card repeats it. Continue leads to step 2, which asks for it too.',
    aside: true,
    apply(world) {
      settingUp(world);
      world.apiUnapproved = 'coded';
      world.approvedHosts = ['enablebanking.com'];
    },
  },
  {
    id: 'guide-reopened',
    title: 'Setup guide reopened: all imported',
    description:
      'The harness opens the guide again by its link in Settings, on its welcome, which gives no duration. Get started, then Continue, lead through each step: step 3 chooses no bank, and step 4 says everything is already imported: Finish plays the end, which says the accounts have already synced. Leave the guide goes back to Settings. There, type an address or a rule before the link: it asks first.',
    reopened: true,
    apply: connected,
  },
  {
    id: 'guide-reopened-left',
    title: 'Setup guide reopened: an account never synced',
    description:
      'The same, with a third account linked but never synced: step 4 imports that one alone, then Finish plays the end of a first setup, with one pill.',
    reopened: true,
    apply: cardNeverSynced,
  },
  {
    id: 'guide-reopened-paused',
    title: 'Setup guide reopened: that account paused',
    description:
      'The same account, paused: step 4 says there is nothing to import for now. Finish leaves it so and plays the end, which only says that the guide is finished. Resume and import lifts its pause alone.',
    reopened: true,
    apply(world) {
      cardNeverSynced(world);
      world.connections[0].accounts[2].syncEnabled = false;
    },
  },
  {
    id: 'guide-reopened-archived',
    title: 'Setup guide reopened: an account archived',
    description:
      'Every account synced, and the Wealthfolio account of the joint one is archived: step 4 says everything is already imported but that one. Finish plays the end, which only says that the guide is finished.',
    reopened: true,
    apply(world) {
      connected(world);
      world.wfAccounts = world.wfAccounts.map((a) => (a.id === 'wf-joint' ? { ...a, isArchived: true } : a));
    },
  },
  {
    id: 'guide-return-on-load',
    title: 'Setup guide: answer read on load',
    description:
      'The addon opens on the answer of the bank in its address, before any bank was listed: the wheel, then the found accounts in step 3.',
    search: '?code=demo-code-1&state=demo-left-1',
    apply(world) {
      settingUp(world);
      world.host = 'web';
      world.redirectUrl = OLD_ROUTE;
      world.pending['demo-left-1'] = { name: EXAMPLE_BANK, country: 'FR', maximum_consent_validity: 90 * DAY_S };
      world.pendingAt = { 'demo-left-1': Date.now() - 3 * MINUTE };
      world.delayMs = ({ method, path }) => (method === 'POST' && path === '/sessions' ? 2_000 : 0);
    },
  },
  {
    id: 'no-return-address',
    title: 'No return address',
    description:
      'Credentials saved on a newer web host, but no return address any more: the overview says so, and Open settings leads there. Settings shows the address of Wealthfolio, read-only: Use this address saves it, Enter another address opens a field.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = null;
    },
  },
  {
    id: 'credentials-refused',
    title: 'Credentials refused',
    description:
      'Credentials are saved but never checked, and every API call answers 401, as for a key that does not match the id, such as a production id with a Sandbox key. Settings, Check now: the card says the credentials are refused, and since when. Add a bank: the box says the credentials were refused, with Retry.',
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
    id: 'settings-other-application',
    title: 'Settings: everything checked, another application',
    description:
      'Settings with every line checked, on the desktop app. Check again: the marks fade, then come back one by one with a new time. Replace, then drop the file from Download a demo key below and Check and save: the key opens another application, which changes only after Change application. Type an ID before dropping the file: the form says they do not go together.',
    apply: checkedSettings,
  },
  {
    id: 'settings-unchecked',
    title: 'Settings: never checked',
    description:
      'Credentials saved by an older version, never checked: Settings names neither the application nor its state, and Check now is the filled button.',
    apply(world) {
      checkedSettings(world);
      world.checked = false;
    },
  },
  {
    id: 'settings-refused',
    title: 'Settings: credentials refused',
    description:
      'A check was refused five minutes ago, after the last sync, and Settings still says so after a reload, with when. The return address cannot be checked meanwhile. Check again is refused too.',
    apply(world) {
      checkedSettings(world);
      world.refusedSince = 5 * MINUTE;
      world.fail = () => apiError(401, 'Unauthorized');
    },
  },
  {
    id: 'settings-inactive',
    title: 'Settings: application not active',
    description:
      'The last check found an application not active yet: Settings says how to activate it. Check again finds it active.',
    apply(world) {
      checkedSettings(world);
      world.lastCheck = { active: false };
    },
  },
  {
    id: 'settings-undeclared',
    title: 'Settings: return address not declared',
    description:
      'The last check did not find the saved return address on the application: Settings says so and lists the ones that are declared. Check again finds it.',
    apply(world) {
      checkedSettings(world);
      world.lastCheck = { redirectUrls: ['https://example.com/old-callback', 'https://example.org/wealthfolio'] };
    },
  },
  {
    id: 'settings-offline',
    title: 'Settings: Enable Banking unreached',
    description:
      'No call reaches Enable Banking. Settings, Check again: the check did not go through, and what the last one learned still shows.',
    apply(world) {
      checkedSettings(world);
      world.offline = true;
    },
  },
  {
    id: 'settings-rules',
    title: 'Settings: three rewrite rules',
    description:
      'Three description rewrite rules, folded at the bottom of Settings. Open them: the preview tries them on the latest transactions as they are written. Folding keeps the unsaved ones.',
    apply(world) {
      checkedSettings(world);
      world.settings = {
        autoSync: true,
        intervalHours: 6,
        rewrites: [
          { pattern: '^CARD PAYMENT \\d+ ', replacement: '' },
          { pattern: '^DIRECT DEBIT (.+)$', replacement: '$1 (direct debit)' },
          { pattern: '^TRANSFER FROM (.+) SALARY$', replacement: 'Salary $1' },
        ],
      };
    },
  },
  {
    id: 'bank-no-accounts',
    title: 'Bank with no account',
    description:
      'The bank connects but the session comes back with no account, as with a restricted production app whose accounts are not activated yet: Add a bank lists the three steps in the Control Panel, with Reopen, Open the Control Panel and Choose another bank. Add a bank, pick Example Bank, open it.',
    apply(world) {
      world.sessionAccounts = [];
    },
  },
  {
    id: 'add-slow-list',
    title: 'Add a bank: slow bank list',
    description:
      'Enable Banking takes 4 seconds to list the banks of a country: Add a bank shows the box loading, at first and at each new country, as it reads each list once per session.',
    apply(world) {
      world.delayMs = ({ method, path }) => (method === 'GET' && path === '/aspsps' ? 4_000 : 0);
    },
  },
  {
    id: 'add-list-failed',
    title: 'Add a bank: bank list fails once',
    description:
      'The first list of banks answers 503, as when Enable Banking is down: the box says why, with an outlined Retry, which then lists the banks.',
    apply(world) {
      let failed = false;
      world.fail = ({ method, path }) => {
        if (failed || method !== 'GET' || path !== '/aspsps') return undefined;
        failed = true;
        return apiError(503, 'Service Unavailable');
      };
    },
  },
  {
    id: 'add-no-country',
    title: 'Add a bank: no country to preselect',
    description:
      'No bank yet, and Enable Banking lists Germany, Spain, the Netherlands and Austria only: unless the region of &locale= is one of them, Add a bank asks for a country before listing any bank. Austria has no bank at all.',
    apply(world) {
      world.countries = ['DE', 'ES', 'NL', 'AT'];
    },
  },
  {
    id: 'add-many-banks',
    title: 'Add a bank: 60 banks',
    description:
      'France lists 60 banks, some with long names, some allowing 30 days only: the box scrolls, in one column under 80rem of page and three above. The search ignores case and accents: try “societe” or “CRÉDIT”.',
    apply(world) {
      world.countries = ['FR', ...world.countries.filter((c) => c !== 'FR')];
      world.banks.FR = sixtyBanks();
    },
  },
  {
    id: 'add-connected',
    title: 'Add a bank: banks already connected',
    description:
      'Four of the five banks of France are connected and say so, one of them with a long name. Add a bank, pick Example Bank: View its accounts opens Manage bank on the overview. The consent of Example Savings ended 3 days ago, and a sync found the one of Demo Credit Union revoked: both offer Renew, which opens the page of that bank. Sample Online Bank is the only one to open.',
    apply: banksToChooseAgain,
  },
  {
    id: 'add-found-accounts',
    title: 'Add a bank: accounts to link',
    description:
      "The bank sends four accounts: two named JANE DOE that only their IBAN tells apart, a card and a savings account without an IBAN. Link one to Household budget: a CSV already fills it, so Import says Starting from, with the day after its last transaction; the others import the full history unless told otherwise. Create a Wealthfolio account asks for its name, Don't import leaves one out, Link n accounts and sync ends on the overview. Add a bank, pick Example Bank, open it.",
    apply(world) {
      world.sessionAccounts = [
        CHECKING,
        { ...CHECKING, uid: 'uid-checking-2', account_id: { iban: HOMONYM_IBAN } },
        CARD,
        LIVRET,
      ];
      world.transactions['uid-checking-2'] = fakeTransactions('9700', 12);
      world.transactions['uid-livret'] = fakeTransactions('9800', 3);
    },
  },
  {
    id: 'account-details',
    title: 'What the bank says of its accounts',
    description:
      'Example Bank sent thirteen accounts: two described as Livret A, so called by their holder, three cards described alike, two of them of one name that only their number tells apart, two JANE DOE that nothing does, so they are numbered, a card with a description of its own, a loan with a long description, one named by its IBAN alone, which shows masked. Two are linked. See Manage bank and an account dialog; for the found accounts, Add a bank, pick Sample Online Bank, open it: it sends the same ones.',
    apply(world) {
      connected(world);
      const linked = ['wf-checking', 'wf-savings'];
      world.connections[0].accounts = sessionAccounts(DESCRIBED).map((a, i) => ({
        ...a,
        ...(linked[i] && { accountId: linked[i], ...synced(Date.now() - 26 * MINUTE) }),
      }));
      world.sessionAccounts = DESCRIBED;
      world.transactions['uid-d-savings'] = fakeTransactions('9400', 6);
    },
  },
  {
    id: 'bank-unreadable-accounts',
    title: 'Bank whose accounts cannot be read',
    description:
      'The bank sends two accounts without an id, as Enable Banking does for accounts blocked or closed: Add a bank says none can be read, without the steps in the Control Panel, with Reopen and Choose another bank. Add a bank, pick Example Bank, open it.',
    apply(world) {
      world.sessionAccounts = [CHECKING, JOINT].map(({ uid: _uid, ...account }) => account);
    },
  },
  {
    id: 'add-not-saved',
    title: 'Add a bank: bank list not saved',
    description:
      'Wealthfolio cannot write the bank list: once the bank answers, Add a bank says nothing was connected, with Reopen and Choose another bank, and the consent just opened is closed. Add a bank, pick Example Bank, open it.',
    apply(world) {
      world.failListWrite = true;
    },
  },
  {
    id: 'renew-account-gone',
    title: 'Renewal: an account gone, one new',
    description:
      'Connected, but the renewed consent no longer brings the joint account, and brings a card account: Renew on the card. Back on the overview, the band says Example Bank reconnected, 1 account to link, 1 linked account no longer provided; the history names it.',
    apply(world) {
      connected(world);
      world.bankAccounts = { [EXAMPLE_BANK]: [CHECKING, CARD] };
    },
  },
  {
    id: 'renew-by-hash',
    title: 'Renewal: namesakes and accounts without a name',
    description:
      "The bank sends no IBAN: two accounts are JANE DOE, two have no name, and the consent ends in 9 days. Three are linked, the last one is left out of imports (Don't import). Only the hash Enable Banking gives each account tells them apart. Renew on the card: the bank lists them in another order, each keeps its Wealthfolio account, and the band says nothing is left to link.",
    apply(world) {
      connected(world);
      const lastRun = world.lastAutoSync!;
      const twins: SessionAccountFixture[] = [
        { uid: 'uid-twin-a', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-twin-b', name: 'JANE DOE', currency: 'EUR' },
        { uid: 'uid-nameless-a', name: '', currency: 'EUR' },
        { uid: 'uid-nameless-b', name: '', currency: 'EUR' },
      ];
      const linked = ['wf-checking', 'wf-joint', 'wf-savings'];
      world.connections = [
        {
          ...exampleBank(Date.now() + 9 * DAY + HOUR, lastRun),
          accounts: twins.map((a, i) => ({
            ...pick(a),
            ...(linked[i] ? { accountId: linked[i], ...synced(lastRun) } : { ignored: true }),
          })),
        },
      ];
      world.transactions['uid-twin-a'] = world.transactions['uid-checking'];
      world.transactions['uid-twin-b'] = world.transactions['uid-joint'];
      world.transactions['uid-nameless-a'] = fakeTransactions('9400', 6);
      world.notImported = { 'uid-twin-a': 2, 'uid-twin-b': 1 };
      world.sessionAccounts = [...twins].reverse();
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
    description:
      'Connected, Spending on, but the joint account is not tracked. The card feeds a securities account, which Spending cannot track: nothing is said of it.',
    apply(world) {
      connected(world);
      addBroker(world);
      const bank = world.connections[0];
      bank.accounts = [...bank.accounts, { ...pick(CARD), accountId: 'wf-broker', ...synced(world.lastAutoSync!) }];
      world.sessionAccounts = [CHECKING, JOINT, CARD];
      world.spending = { enabled: true, accountIds: ['wf-checking'] };
    },
  },
  {
    id: 'consent-ending',
    title: 'Consent ending soon',
    description:
      "Connected, but the bank consent ends in 9 days and the card account is not linked: two items need attention. Renew opens the bank's own page at its sign-in; Link opens the account editor.",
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
    id: 'accounts-gone',
    title: 'Archived and deleted Wealthfolio accounts',
    description:
      'The Wealthfolio account of the joint account is archived and the one of the card was deleted: neither syncs, and each line says why. The Wealthfolio accounts box below restores, archives or deletes them.',
    apply(world) {
      connected(world);
      const [bank] = world.connections;
      const lastSync = bank.accounts[0].lastSyncedAt!;
      bank.accounts = [...bank.accounts, { ...pick(CARD), accountId: 'wf-gone', ...synced(lastSync) }];
      world.wfAccounts = world.wfAccounts.map((a) => (a.id === 'wf-joint' ? { ...a, isArchived: true } : a));
    },
  },
  {
    id: 'guide-account-archived',
    title: 'Setup guide: the only account archived',
    description:
      'The guide is on its import, and the Wealthfolio account of the only account linked is archived: nothing to import for now. Restore it, or delete it, in the Wealthfolio accounts box below.',
    apply(world) {
      settingUp(world);
      const now = Date.now();
      const [checking] = exampleBank(now + 90 * DAY, now).accounts;
      world.connections = [
        {
          ...exampleBank(now + 90 * DAY, now),
          accounts: [{ ...pick(CHECKING), accountId: checking.accountId }],
        },
      ];
      world.wfAccounts = world.wfAccounts.map((a) => (a.id === 'wf-checking' ? { ...a, isArchived: true } : a));
    },
  },
  {
    id: 'untracked-rows',
    title: 'Rows Spending does not track',
    description:
      "No account is tracked by Spending: Current account is paused, Joint account's last sync failed, Household expenses syncs (its line's Sync imports two entries and says so), and the savings account is to link. For the width the names keep next to the tags and the button.",
    apply: untrackedRows,
  },
  {
    id: 'no-bank',
    title: 'No bank any more',
    description:
      'Credentials and return address saved, the only bank removed after a few syncs: the overview says the imported transactions stay and asks for a bank again. Auto sync stays on, paused.',
    apply: bankRemoved,
  },
  {
    id: 'no-bank-host-unapproved',
    title: 'No bank any more, API host not approved',
    description:
      'The same overview with api.enablebanking.com not approved: the band says no bank can be connected, with a filled Open Add-ons, and the card below keeps its text alone.',
    apply(world) {
      bankRemoved(world);
      world.apiUnapproved = 'coded';
      world.approvedHosts = ['enablebanking.com'];
    },
  },
  {
    id: 'no-bank-no-credentials',
    title: 'No bank any more, credentials missing',
    description:
      'The same overview without credentials: the band says no bank can be connected, with a filled Open settings, and the card below keeps its text alone.',
    apply(world) {
      bankRemoved(world);
      world.credentials = false;
    },
  },
  {
    id: 'slow-sync',
    title: 'Slow sync',
    description:
      'Connected, but the bank takes 4 seconds per account to answer: Sync shows each line waiting, syncing, then what it brought, +2 and +1, and the band counts the accounts done.',
    apply(world) {
      connected(world);
      world.delayMs = (request) => (isTransactions(request) ? 4_000 : 0);
    },
  },
  {
    id: 'slow-banks',
    title: 'Slow sync of three banks, one fails',
    description:
      'Five accounts in three banks, 3 seconds each: Sync goes from line to line, and the band counts to 5. Demo Credit Union does not answer: its line says so at once, and the band only once every account is done.',
    apply: slowBanks,
  },
  {
    id: 'one-new',
    title: 'One new transaction',
    description:
      'Connected, with one new transaction: Sync says "Imported 1 new transaction", and a second one "No new transactions".',
    apply(world) {
      connected(world);
      world.notImported = { 'uid-joint': 1 };
    },
  },
  {
    id: 'no-currency',
    title: 'No currency from the bank',
    description:
      'Connected, but the bank sends no currency: the accounts show EUR, and Manage bank says once, under them, that it is assumed. So do the found accounts and a Wealthfolio account to create.',
    apply(world) {
      connected(world);
      world.connections[0].accounts = world.connections[0].accounts.map((a) => ({ ...a, currency: '' }));
      world.sessionAccounts = world.sessionAccounts.map((a) => ({ ...a, currency: '' }));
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
    id: 'five-accounts',
    title: 'Five accounts, one linked',
    description:
      "One bank with five accounts: one linked, one to link, and three the user left out of imports (Don't import), one with a long name. The card says 2 accounts of 5 and shows the two it imports, the band counts 1 item, Manage bank lists all five, Transactions leaves the three out.",
    apply(world) {
      connected(world);
      const [bank] = world.connections;
      const left = (uid: string, name: string) => ({ uid, name, currency: 'EUR', ignored: true });
      bank.accounts = [
        bank.accounts[0],
        { ...pick(JOINT) },
        left('uid-savings', 'JANE DOE SAVINGS'),
        left('uid-shares', 'JANE DOE SHARE ACCOUNT'),
        left('uid-housing', 'JANE AND JOHN DOE LONG-TERM HOUSING SAVINGS PLAN WITH A VERY LONG NAME'),
      ];
      // Were they read, these would show on Transactions: the addon must ask for none of them.
      world.transactions['uid-savings'] = fakeTransactions('9400', 6);
      world.transactions['uid-shares'] = fakeTransactions('9500', 6);
      world.transactions['uid-housing'] = fakeTransactions('9600', 6);
      world.notImported = { 'uid-checking': 2 };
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
    title: 'Sync failed: the bank did not answer',
    description:
      'The last auto sync got 400 "Error interacting with ASPSP" for Current account and Joint account; Card account synced. The band names both, says why, offers Retry and folds the API answer under Details; each line says why. Retry meets the same answer.',
    apply(world) {
      failing(world, apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR'), ['uid-checking', 'uid-joint']);
    },
  },
  {
    id: 'sync-session-closed',
    title: 'Sync failed: session closed',
    description:
      'Enable Banking answers 401 "Session is closed" for every account, long before the consent end date, as it does once the session was closed: a consent to renew, not refused credentials. The band offers Renew, filled, and the consent line becomes an alert with an outlined Renew.',
    apply(world) {
      failing(world, apiError(401, 'Session is closed'));
    },
  },
  {
    id: 'sync-rate-limit',
    title: 'Sync failed: too many requests',
    description:
      'The bank answers 429 for two accounts of three. The band has no button: each line retries its own account.',
    apply(world) {
      failing(world, apiError(429, 'Rate limit exceeded', 'ASPSP_RATE_LIMIT_EXCEEDED'), ['uid-checking', 'uid-joint']);
    },
  },
  {
    id: 'sync-unavailable',
    title: 'Sync failed: Enable Banking unavailable',
    description: 'Enable Banking answers 502 "Bad Gateway" for every account. Retry meets the same answer.',
    apply(world) {
      failing(world, apiError(502, 'Bad Gateway'));
    },
  },
  {
    id: 'sync-credentials-refused',
    title: 'Sync failed: credentials refused',
    description:
      'Enable Banking answers 401 for every account, as for a key that does not match the id. The band names no account and opens Settings; the lines say nothing of it.',
    apply(world) {
      failing(world, apiError(401, 'Unauthorized access', 'UNAUTHORIZED_ACCESS'));
    },
  },
  {
    id: 'sync-unreachable',
    title: 'Sync failed: Enable Banking unreached',
    description:
      'Wealthfolio refused every call, as when api.enablebanking.com is left unticked. The band has no Details, since nothing answered, and opens the add-ons page of Wealthfolio.',
    apply(world) {
      failing(world, new UnreachableError(msg('errors.unreachable')));
      world.apiUnapproved = 'generic';
    },
  },
  {
    id: 'sync-period-refused',
    title: 'Sync failed: history period refused',
    description:
      'The bank refuses the longest history and then its default one, with 422 "transactions period", for every account.',
    apply(world) {
      failing(world, apiError(422, 'Wrong transactions period requested'));
    },
  },
  {
    id: 'sync-other',
    title: 'Sync failed: unexpected answer',
    description:
      'Enable Banking answers 400 with a text the addon does not know, for Card account only. The band offers Retry and shows the answer under Details.',
    apply(world) {
      failing(world, apiError(400, 'Invalid date range'), ['uid-card']);
    },
  },
  {
    id: 'sync-rejected',
    title: 'Sync failed: transactions refused by Wealthfolio',
    description:
      'Wealthfolio refuses the transactions of Card account and throws nothing: the band and the line say none was imported, never that all is up to date. Sync and Retry meet the same refusal, and so does the import of one of its transactions alone on Transactions.',
    apply(world) {
      failing(world, new RejectedImportError(), ['uid-card']);
      world.refusesImport = world.connections[0].accounts.find((a) => a.uid === 'uid-card')!.accountId;
      world.notImported = { ...world.notImported, 'uid-card': 2 };
    },
  },
  {
    id: 'credit-card',
    title: 'Credit card account',
    description:
      'Card account is a credit card in Wealthfolio, and the bank just gave a payment and a refund. On Transactions both would be a Payment, as the bank does not tell them apart; Sync imports them, and a second one brings nothing.',
    apply: creditCard,
  },
  {
    id: 'sync-partly-refused',
    title: 'Transactions refused one by one',
    description:
      'Wealthfolio refuses two transactions of Card account alone and calls the import a success. The line of the account and the log count them, the band says one item needs attention, and each Sync meets the same refusal.',
    apply(world) {
      creditCard(world);
      world.refusesAlone = ['94001001', '94001000'];
      const card = world.connections[0].accounts.find((a) => a.uid === 'uid-card')!;
      card.lastResult = { at: card.lastSyncedAt!, accountId: 'wf-card', imported: 0, refused: 2 };
    },
  },
  {
    id: 'sync-unreadable',
    title: 'Transactions the addon cannot read',
    description:
      'The bank sends one transaction of Current account without an amount and one without a day. Sync imports the others: the line of the account and the log count those two, and the band says one item needs attention. All transactions says that two have no line.',
    apply(world) {
      threeAccounts(world);
      const [first, ...rest] = world.transactions['uid-checking'];
      const { transaction_amount: _none, ...noAmount } = { ...first, entry_reference: '92009001' };
      const noDay = { ...first, entry_reference: '92009002', booking_date: null, value_date: null };
      world.transactions['uid-checking'] = [first, noAmount as BankTransaction, noDay, ...rest];
      world.notImported = { 'uid-checking': 2 };
      const account = world.connections[0].accounts.find((a) => a.uid === 'uid-checking')!;
      account.lastResult = { at: account.lastSyncedAt!, accountId: 'wf-checking', imported: 0, unreadable: 2 };
    },
  },
  {
    id: 'sync-two-causes',
    title: 'Sync failed for two causes',
    description:
      'The bank did not answer for Current account and refused Joint account for too many requests. The band tells the first cause and counts the other account; its line has its own Details.',
    apply(world) {
      threeAccounts(world);
      lastRunFailed(world, {
        'uid-checking': apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR'),
        'uid-joint': apiError(429, 'Rate limit exceeded', 'ASPSP_RATE_LIMIT_EXCEEDED'),
      });
    },
  },
  {
    id: 'sync-no-credentials',
    title: 'Credentials missing',
    description:
      'A bank is connected but the credentials are no longer saved: the band says so and opens Settings, the auto sync is paused and no line can sync.',
    apply(world) {
      threeAccounts(world);
      world.credentials = false;
      world.checked = false;
    },
  },
  {
    id: 'sync-unnamed-failed',
    title: 'Sync failed for accounts without a name',
    description:
      'The bank names neither account, and the second feeds a Wealthfolio account without a name either: the band and the history name it "Unnamed account 2", by its rank in the bank.',
    apply(world) {
      connected(world);
      const [first, second] = UNNAMED;
      const { lastSyncedOn, lastSyncedAt } = world.connections[0].accounts[0];
      world.connections[0].accounts = [
        { ...first, accountId: 'wf-checking', lastSyncedOn, lastSyncedAt },
        { ...second, accountId: 'wf-unnamed', lastSyncedOn, lastSyncedAt },
      ];
      world.wfAccounts = [...world.wfAccounts, { ...world.wfAccounts[0], id: 'wf-unnamed', name: '' }];
      world.transactions['uid-unnamed-a'] = world.transactions['uid-checking'];
      world.transactions['uid-unnamed-b'] = world.transactions['uid-joint'];
      const failure = apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR');
      lastRunFailed(world, { 'uid-unnamed-a': failure, 'uid-unnamed-b': failure });
    },
  },
  {
    id: 'sync-period-limit',
    title: 'Sync limited by the bank',
    description:
      'Connected, but the bank refuses the longest history with 422 "transactions period", so the sync falls back to the default period. Click Sync.',
    apply(world) {
      connected(world);
      world.fail = longestRefused;
    },
  },
  {
    id: 'consent-expired',
    title: 'Consent expired',
    description:
      'The consent ended 3 days ago: Renew on its card is the filled button, the band shows auto sync paused. Renew opens Renew Example Bank and connects again, keeping the links, then goes back to the overview.',
    apply: expiredBank,
  },
  {
    id: 'renew-wait',
    title: 'Renew: waiting for the bank',
    description:
      'The consent ended 3 days ago, on a host that only opens the browser: Renew on the card opens Renew Example Bank at the wait, with the link to copy and the field to paste folded. Cancel or the arrow goes back to the overview. Finish with the fictional bank below: the overview says Example Bank reconnected.',
    apply(world) {
      expiredBank(world);
      world.host = 'open-external';
    },
  },
  {
    id: 'renew-refused',
    title: 'Renew: the bank refuses',
    description:
      'The consent ended, and the bank answers access_denied: Renew Example Bank says it did not give authorization, with Try again and no other bank to choose. Click Renew on the card.',
    apply(world) {
      expiredBank(world);
      world.host = 'redirect-error';
    },
  },
  {
    id: 'renew-no-accounts',
    title: 'Renew: no account',
    description:
      'The consent ended, and the renewed session comes back with no account: Renew Example Bank lists the Control Panel steps, with Reopen Example Bank and no other bank to choose. Click Renew on the card.',
    apply(world) {
      expiredBank(world);
      world.bankAccounts = { [EXAMPLE_BANK]: [] };
    },
  },
  {
    id: 'renew-not-saved',
    title: 'Renew: bank list not saved',
    description:
      'The consent ended, and Wealthfolio cannot write the bank list: Renew Example Bank says nothing was connected, with Reopen Example Bank only. Click Renew on the card.',
    apply(world) {
      expiredBank(world);
      world.failListWrite = true;
    },
  },
  {
    id: 'renew-spent',
    title: 'Renew: answer no longer valid',
    description:
      'The consent ended, and Enable Banking refuses the code the bank returned, as one already used or expired: Renew Example Bank says the answer is no longer valid, with Reopen Example Bank only. Click Renew on the card.',
    apply(world) {
      expiredBank(world);
      world.fail = ({ method, path }) =>
        method === 'POST' && path === '/sessions' ? apiError(422, 'Authorization code expired') : undefined;
    },
  },
  {
    id: 'pending-one',
    title: 'Sign-in left waiting',
    description:
      'A renewal of Example Bank started 12 minutes ago in a tab closed since: the overview tells it above the banks, with the field to paste, Reopen Example Bank and Give up. Answer it with the fictional bank below and paste the address: the overview says Example Bank reconnected.',
    apply(world) {
      expiredBank(world);
      world.host = 'open-external';
      world.pending['demo-left-1'] = { name: EXAMPLE_BANK, country: 'FR', maximum_consent_validity: 90 * DAY_S };
      world.pendingAt = { 'demo-left-1': Date.now() - 12 * MINUTE };
    },
  },
  {
    id: 'pending-two',
    title: 'Sign-ins left waiting: two banks',
    description:
      'Two banks connected, and a renewal of Example Bank and a new Demo Credit Union of France, both left waiting in tabs closed since: one sentence names both banks, each with its Reopen, above both columns of banks from 80rem. Reopen Demo Credit Union opens Add a bank at its wait; Give up drops both.',
    apply(world) {
      manyBanks(world, 2);
      world.host = 'open-external';
      world.pending['demo-left-1'] = { name: EXAMPLE_BANK, country: 'FR', maximum_consent_validity: 90 * DAY_S };
      world.pending['demo-left-2'] = { name: 'Demo Credit Union', country: 'FR', maximum_consent_validity: 30 * DAY_S };
      world.pendingAt = { 'demo-left-1': Date.now() - 40 * MINUTE, 'demo-left-2': Date.now() - 6 * MINUTE };
    },
  },
  {
    id: 'consent-not-closed',
    title: 'Consent not closed: removal, then Retry',
    description:
      'Enable Banking is unavailable the first time each consent is closed. Remove Example Bank from Manage bank: a toast says its consent could not be closed, and a card above the banks tells it still open, with Retry, which closes it, and Ignore. Renew does the same with the previous consent, without a toast.',
    apply(world) {
      manyBanks(world, 2);
      world.fail = refusesClosing(apiError(503, 'Service Unavailable'));
      world.delayMs = ({ method }) => (method === 'DELETE' ? 900 : 0);
    },
  },
  {
    id: 'consent-closed-on-load',
    title: 'Consent not closed: closed on load',
    description:
      'A consent left open by an earlier removal: the addon closes it on its own shortly after it opens, the card goes and the history says Consent closed.',
    apply(world) {
      connected(world);
      world.unclosed = [leftOpen('demo-open-1', 'Demo Credit Union', 63)];
      world.delayMs = ({ method }) => (method === 'DELETE' ? 2_500 : 0);
    },
  },
  {
    id: 'consent-unknown',
    title: 'Consent not closed: no bank left',
    description:
      'No bank left, and two consents still open: Enable Banking does not know the one of Example Bank, opened with another application, whose line says so, and the bank of Demo Credit Union refuses once more. Retry closes the second one on its second click; Ignore drops the card.',
    apply(world) {
      bankRemoved(world);
      world.unclosed = [
        { ...leftOpen('demo-open-1', EXAMPLE_BANK, 63), unknown: true },
        leftOpen('demo-open-2', 'Demo Credit Union', 140),
      ];
      // The try on load, then the first click.
      const bankRefuses = refusesClosing(apiError(400, 'Error interacting with ASPSP'), 2);
      world.fail = (request) =>
        request.method === 'DELETE' && request.path.endsWith('demo-open-1')
          ? apiError(404, 'No session found matching provided id')
          : bankRefuses(request);
    },
  },
  {
    id: 'return-on-load-renewal',
    title: 'Return: renewal read on load',
    description:
      'The addon opens on the bank’s answer to a renewal of Example Bank in its address, as when the bank returns to the addon route an older web install saved: the page shows the wheel, titled Renew Example Bank once its sign-in is read, then the overview says Example Bank reconnected.',
    search: '?code=demo-code-1&state=demo-left-1',
    apply(world) {
      expiredBank(world);
      world.host = 'web';
      world.redirectUrl = OLD_ROUTE;
      world.pending['demo-left-1'] = { name: EXAMPLE_BANK, country: 'FR', maximum_consent_validity: 90 * DAY_S };
      world.pendingAt = { 'demo-left-1': Date.now() - 3 * MINUTE };
      world.delayMs = ({ method, path }) => (method === 'POST' && path === '/sessions' ? 2_000 : 0);
    },
  },
  {
    id: 'return-code',
    title: 'Return: code comes back',
    description:
      'A newer desktop host: the redirect flow brings the code back on its own after a short wait, and the found accounts come next. Add a bank, pick a bank, open it.',
  },
  {
    id: 'return-error',
    title: 'Return: access_denied',
    description:
      'A newer desktop host whose return page forwards error=access_denied from the bank: Add a bank says the bank did not give authorization, explains it in the user language, folds the bank text under What the bank answered and offers Try again and Choose another bank. A toast announces it and the overview log keeps the bank text. Add a bank, pick a bank, open it.',
    apply(world) {
      world.host = 'redirect-error';
    },
  },
  {
    id: 'return-server-error',
    title: 'Return: server_error',
    description:
      'The same, but the bank answers error=server_error: the sentence says the bank or Enable Banking did not answer and to try again later. Add a bank, pick a bank, open it.',
    apply(world) {
      world.host = 'redirect-server-error';
    },
  },
  {
    id: 'return-on-load-refused',
    title: 'Return: refused, read on load',
    description:
      'The addon opens on a refusal in its address, as when the bank returns to the addon route an older web install saved: Add a bank explains it, and Try again starts a new sign-in with Demo Credit Union, for the 30 days that bank allows.',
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
      'A newer desktop host that gives up waiting after a short wait, as the real one does after 10 minutes: the sentence says so in the user language, offers to paste under The return doesn’t happen on its own?, and keeps the host text under Details. Add a bank, pick a bank, open it, then finish with the fictional bank below.',
    apply(world) {
      world.host = 'redirect-timeout';
    },
  },
  {
    id: 'web-redirect',
    title: 'Web: return page saved',
    description:
      'A newer web host, with its return page saved in Settings, which shows it read-only and declared: the redirect flow brings the code back on its own after a short wait, and nothing is offered to paste. Add a bank, pick a bank, open it.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-redirect-declined',
    title: 'Web: user declines',
    description:
      'The same web host with its return page saved, but the user declines its dialog: nothing can be pasted, so the reason and Reopen the bank page stay on screen. Add a bank, pick a bank, open it.',
    apply(world) {
      world.host = 'web-declined';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-timeout',
    title: 'Web: timed out',
    description:
      'The same web host with its return page saved, but it gives up waiting after a short wait: nothing can be pasted, so the sentence asks to open the bank again, with the host text under Details. Add a bank, pick a bank, open it.',
    apply(world) {
      world.host = 'web-timeout';
      world.redirectUrl = WEB_RETURN;
    },
  },
  {
    id: 'web-old-address',
    title: 'Web: old address saved',
    description:
      'A newer web host, with the addon route still saved in Settings, which says another address is saved and offers Wealthfolio’s own: the bank page opens in the browser, then the user pastes the return address. Finish with the fictional bank below.',
    apply(world) {
      world.host = 'web';
      world.redirectUrl = OLD_ROUTE;
    },
  },
  {
    id: 'host-unapproved',
    title: 'Bank host not approved',
    description:
      'The user left tilisy.enablebanking.com unticked: Wealthfolio refuses to open the bank, and the sign-in names the host to tick, with the address to copy and paste. In Settings, Open the Control Panel is refused the same way for enablebanking.com. Connect any bank.',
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
      'The user left api.enablebanking.com unticked: every API call is refused with the generic text Wealthfolio hands to addons. Check now, Sync and the bank list of Add a bank all say Enable Banking could not be reached and name the host to tick.',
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
    id: 'api-host-coded',
    title: 'API host not approved, newer Wealthfolio',
    description:
      'A Wealthfolio that tells which hosts are approved: only enablebanking.com is ticked. The band says Wealthfolio blocks the requests before any sync, the schedule is paused and no line can sync. Settings and Add a bank warn before any call, Add a bank of the sign-in host too. Check now: the refusal comes with its code and names api.enablebanking.com.',
    apply(world) {
      connected(world);
      world.apiUnapproved = 'coded';
      world.approvedHosts = ['enablebanking.com'];
    },
  },
  {
    id: 'api-host-approved-after-refusal',
    title: 'API host approved after a refusal',
    description:
      'The last sync was refused for an unapproved host; the user then ticked every host, and Wealthfolio reloaded the addon. The refusal is still stored on each account, but the band no longer shows it: Sync works.',
    apply(world) {
      failing(world, new HostNotApprovedError('api.enablebanking.com'));
      world.approvedHosts = ALL_HOSTS;
    },
  },
  {
    id: 'sync-unreachable-approved',
    title: 'Sync failed: Enable Banking unreached, host approved',
    description:
      'Every host is known to be ticked, so only the network is left to blame: the band says to check the connection, tells when the auto sync tries again, and offers Retry rather than the add-ons.',
    apply(world) {
      failing(world, new UnreachableError(msg('errors.unreachable')));
      world.approvedHosts = ALL_HOSTS;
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
  {
    id: 'entries',
    title: 'Transactions: the list',
    description:
      'All transactions over four accounts, one to link: more than 25, so the rest shows by 25. Three reasons for a transaction not imported: to import, account not linked, before the start date of Joint account. On Card account, two CITY TRANSIT are alike in everything: each can be imported alone, under its own id. So can the BOOKSHOP AVENUE that is missing, which shares its reference with the other one.',
    entries: true,
    apply: manyTransactions,
  },
  {
    id: 'entries-reasons',
    title: 'Transactions: each reason, each state',
    description:
      'Open each line. Current account: BOOKSHOP AVENUE and SAVINGS CLUB can be imported; Wealthfolio refuses GARDEN CENTER and holds HARDWARE STORE from another import; the import of CINEMA fails, by a toast if its detail is closed first; over 365 days, the bank may no longer give CAR RENTAL. Among the imported ones, the salary was corrected to a transfer, the first CITY TRANSIT to another amount, and GROCERY MARKET has its text as a note. Joint account is paused, and only a sync can import its TRAIN TICKETS. Card account is a credit card whose last sync failed, with a start date. Livret A is to link: Link this account opens the dialog over the page. At Demo Credit Union, a consent revoked, and an account never synced.',
    entries: true,
    apply: everyReason,
  },
  {
    id: 'entries-changed',
    title: "Transactions: amounts to set back to the bank's",
    description:
      "Open each line of yesterday, tagged Different amount. The amount of GARDEN CENTER was changed in Wealthfolio: Restore the bank's amount writes it back; the one of CINEMA fails, by a toast if its detail is closed first. The transfer to HOUSEHOLD BUDGET is linked, so a dialog tells first what changes in the other account, and the one to TRAVEL IN DOLLARS changes in proportion there. HOTEL ABROAD is in dollars in Wealthfolio, and goes back to euros with its amount. The other side of the transfer to A CLOSED ACCOUNT cannot be found, so it has no button.",
    entries: true,
    apply: changedAmounts,
  },
  {
    id: 'entries-doubles',
    title: 'Transactions: possible duplicates',
    description:
      'Four lines of Example Bank · Checking are tagged Possible duplicate, and a fourth tab shows them alone. GARDEN CENTER was typed by hand the day before, RESTAURANT RIVERSIDE is there three times, CINEMA has another amount too, and BAKERY LANE is there from 1.x and from 2.0.0, so its detail says which one to delete. The two PARKING METER are two purchases the bank gives both: nothing is told. BOOKSHOP AVENUE is not imported yet: its detail says that an activity may be it already.',
    entries: true,
    apply: doubles,
  },
  {
    id: 'entries-failed',
    title: 'Transactions: two accounts fail at the reload',
    description:
      'Every account answers at first. Click Reload from banks: the bank then fails for Joint account and Card account, which keep what they had, with the time it was loaded and what the bank answered under Details. Retry asks for those two alone, and fails again.',
    entries: true,
    apply(world) {
      manyTransactions(world);
      const mute = apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR');
      world.fail = failsAfterFirst({ 'uid-joint': mute, 'uid-card': mute });
    },
  },
  {
    id: 'entries-causes',
    title: 'Transactions: one cause per account',
    description:
      'Current account answers. The consent was revoked for Joint account, which offers Renew; the bank fails for Card account, which offers Retry; Livret A met too many requests, which offers nothing. Each cause has its own alert.',
    entries: true,
    apply(world) {
      manyTransactions(world);
      const failures: Record<string, Failure> = {
        'uid-joint': apiError(422, 'Session is expired', 'EXPIRED_SESSION'),
        'uid-card': apiError(400, 'Error interacting with ASPSP', 'ASPSP_ERROR'),
        [LIVRET.uid]: apiError(429, 'Rate limit exceeded'),
      };
      world.fail = (request) => (isTransactions(request) ? failures[baseUid(request.path.split('/')[2])] : undefined);
    },
  },
  {
    id: 'entries-locked',
    title: 'Transactions: credentials refused',
    description:
      'Enable Banking refuses the saved credentials: one alert for every bank, which leads to Settings, and no list, as nothing was ever loaded.',
    entries: true,
    apply(world) {
      manyTransactions(world);
      world.fail = () => apiError(401, 'Unauthorized');
    },
  },
  {
    id: 'entries-limited',
    title: 'Transactions: period refused by the bank',
    description:
      'The bank refuses more than 90 days for Current account, and then gives its default period. Choose the last 365 days: the list shows what it gave, and names the account whose history is shorter.',
    entries: true,
    apply(world) {
      manyTransactions(world);
      world.fail = (request) =>
        isTransactions(request) &&
        request.path.includes('uid-checking') &&
        (request.params.get('date_from') ?? isoDaysAgo(0)) < isoDaysAgo(91)
          ? apiError(422, 'Wrong transactions period requested')
          : undefined;
      world.transactions['uid-checking'] = world.transactions['uid-checking'].filter(
        (tx) => tx.booking_date! > isoDaysAgo(89),
      );
    },
  },
];

/** `?empty` predates the scenarios; it showed credentials saved and no bank. */
export function scenarioIdFrom(params: URLSearchParams) {
  return params.get('scenario') ?? (params.has('empty') ? 'return-code' : DEFAULT_SCENARIO);
}
