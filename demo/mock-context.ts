import type { ActivityImport, ActivityUpdate, AddonContext, RedirectFlowResult } from '@wealthfolio/addon-sdk';
import { activityTypeFor, CREDIT_CARD } from '../src/lib/activity-type';
import { ADDON_ID, SOURCE_PREFIX } from '../src/lib/addon-id';
import { bankText, readAnswer, type BankTransaction } from '../src/lib/bank-transaction';
import { identify } from '../src/lib/record-id';
import { CONTROL_PANEL_URL } from '../src/lib/navigation';
import {
  baseWorld,
  DAY,
  MINUTE,
  DESKTOP_RETURN,
  EXAMPLE_BANK,
  OLD_ROUTE,
  RETURN_PAGE,
  baseUid,
  demoHash,
  sessionAccountsFor,
  HTTP_RETURN,
  WEB_RETURN,
  type DemoWorld,
  type Scenario,
  type WfAccount,
} from './scenarios';
import { createStore } from './store';
import { hostNotice, toastApi } from './toasts';

const IMPORT_RUN_ID = '3f1c9a52-0000-4000-8000-000000000001';
const REDIRECT_WAIT_MS = 1500;

/** Wealthfolio keeps what an addon stores with an activity under the addon's id, and `getAll` returns it so. */
const hostMetadata = (metadata: Record<string, unknown> | undefined): Record<string, unknown> =>
  metadata ? { addons: { [ADDON_ID]: metadata } } : {};

/** The types Wealthfolio accepts on a credit card account (`crates/core/src/activities/activities_service.rs`). */
const CARD_TYPES = ['WITHDRAWAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'CREDIT', 'FEE', 'INTEREST'];

/** The longest payee Wealthfolio takes (`crates/core/src/activities/activities_model.rs`). */
const MAX_PAYEE = 200;

/** One `POST /auth` the addon made, so the fictional bank can answer it. */
export interface DemoSignIn {
  n: number;
  bank: string;
  country?: string;
  state: string;
  validUntil: string;
  redirectUrl: string;
}

/** Every sign-in the addon started in this page, newest last. */
export const signIns = createStore<DemoSignIn[]>([]);

/** The accounts of the mocked Wealthfolio, which its panel archives, restores and deletes. */
export const hostAccounts = createStore<WfAccount[]>([]);

export const codeFor = (signIn: DemoSignIn) => `demo-code-${signIn.n}`;

export const DEMO_APP_ID = '00000000-0000-0000-0000-000000000000';
const DEMO_APP_NAME = 'Demo application';
/** The application of any other id, such as the one a demo key is named after. */
const OTHER_APP_NAME = 'Second demo application';

/** A fresh RSA key in the PKCS#8 PEM Enable Banking hands out. It opens nothing: the demo never checks signatures. */
export async function demoPrivateKey() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const b64 = btoa(String.fromCharCode(...der))
    .match(/.{1,64}/g)!
    .join('\n');
  return `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type HostMethod = (...args: never[]) => Promise<unknown>;

/**
 * An older host answers any method it does not know with this rejection, and its
 * sandbox proxy defeats `typeof` checks, so the mock does the same.
 */
function olderHostProxy(methods: Record<string, HostMethod>) {
  return new Proxy(methods, {
    get(target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return target[prop] ?? (() => Promise.reject(new Error(`Unknown addon host API method: navigation.${prop}`)));
    },
  });
}

function navigationFor(world: DemoWorld) {
  const methods: Record<string, HostMethod> = {
    navigate: async (route: string) => hostNotice(`Wealthfolio would open ${route}.`),
  };
  if (world.host !== 'copy-link') {
    methods.openExternal = async (url: string) => {
      // Wealthfolio's wording, which does not name the host (apps/frontend/src/addons/addon-external-url.ts).
      if (world.host === 'redirect-unapproved')
        throw new Error('Addon external URL host is not an approved network host');
      return hostNotice(
        url === CONTROL_PANEL_URL
          ? 'The Enable Banking Control Panel opened in the browser.'
          : 'The bank page opened in the browser. Answer it with the fictional bank at the bottom of the page.',
      );
    };
  }
  const web = world.host.startsWith('web');
  if (world.host.startsWith('redirect-') || web) {
    const redirectUri = world.host === 'web-http' ? HTTP_RETURN : web ? WEB_RETURN : DESKTOP_RETURN;
    methods.getRedirectUri = async () => redirectUri;
    methods.startRedirectFlow = async ({ state }: { url: string; state: string }): Promise<RedirectFlowResult> => {
      if (world.host === 'redirect-unapproved') {
        throw new Error('Addon external URL host is not an approved network host');
      }
      if (world.host === 'redirect-declined' || world.host === 'web-declined') {
        throw new Error('The user declined to open the link');
      }
      hostNotice('The bank page opened. Wealthfolio waits for its answer.');
      await delay(REDIRECT_WAIT_MS);
      if (world.host === 'redirect-timeout' || world.host === 'web-timeout') {
        throw new Error('The sign-in did not complete in time');
      }
      if (world.host === 'redirect-error') {
        return { state, error: 'access_denied', errorDescription: 'Consent denied by the user' };
      }
      if (world.host === 'redirect-server-error') {
        return { state, error: 'server_error', errorDescription: 'The bank did not respond' };
      }
      const signIn = signIns.get().find((s) => s.state === state);
      // The web host waits on its own page: a bank sent to another address never comes back to it,
      // and the real host gives up after 10 minutes.
      if (web && signIn?.redirectUrl !== redirectUri) {
        throw new Error('The sign-in did not complete in time');
      }
      return { state, code: signIn ? codeFor(signIn) : 'demo-code-unknown' };
    };
  }
  return olderHostProxy(methods);
}

export async function createDemoContext(scenario: Scenario): Promise<AddonContext> {
  const world = baseWorld();
  scenario.apply?.(world);

  const storage = new Map<string, string>();
  const secrets = new Map<string, string>();
  /** What `world.unreadOnce` already refused to read. */
  const unread = new Set<string>();
  // Every return address a scenario saves is declared on the demo application.
  const declared = [RETURN_PAGE, WEB_RETURN, OLD_ROUTE];
  if (world.credentials) {
    secrets.set('eb-app-id', DEMO_APP_ID);
    secrets.set('eb-private-key', await demoPrivateKey());
    if (world.checked) {
      const yesterday = new Date(Date.now() - DAY);
      storage.set(
        'eb-application',
        JSON.stringify({
          kid: DEMO_APP_ID,
          name: DEMO_APP_NAME,
          environment: 'PRODUCTION',
          active: world.lastCheck?.active ?? true,
          redirectUrls: world.lastCheck?.redirectUrls ?? declared,
          checkedAt: yesterday.getTime(),
          checkedOn: [yesterday.getFullYear(), yesterday.getMonth() + 1, yesterday.getDate()]
            .map((n) => String(n).padStart(2, '0'))
            .join('-'),
        }),
      );
    }
  }
  if (world.refusedSince !== undefined) {
    const refusal = { kid: DEMO_APP_ID, at: Date.now() - world.refusedSince };
    storage.set('eb-credentials-refused', JSON.stringify(refusal));
  }
  if (world.redirectUrl) storage.set('eb-redirect-url', world.redirectUrl);
  if (world.setupDone) storage.set('eb-setup-done', '1');
  Object.entries(world.pending).forEach(([state, bank]) => storage.set(`eb-pending:${state}`, JSON.stringify(bank)));
  const pendingAt = world.pendingAt ?? {};
  const pendingStates = Object.keys(world.pending);
  if (pendingStates.length) {
    const index = pendingStates.map((state) => ({ state, at: pendingAt[state] ?? Date.now() - MINUTE }));
    storage.set('eb-pending-index', JSON.stringify(index));
  }
  // A sign-in left waiting was started at the bank: the fictional bank can answer it, oldest first.
  Object.entries(pendingAt)
    .sort(([, a], [, b]) => a - b)
    .forEach(([state]) => {
      const bank = world.pending[state];
      signIns.set([
        ...signIns.get(),
        {
          n: signIns.get().length + 1,
          bank: bank.name,
          country: bank.country,
          state,
          validUntil: new Date(Date.now() + (bank.maximum_consent_validity ?? 90 * 86_400) * 1_000).toISOString(),
          redirectUrl: world.redirectUrl ?? RETURN_PAGE,
        },
      ]);
    });
  if (world.unclosed) storage.set('eb-unclosed-consents', JSON.stringify(world.unclosed));
  if (world.connections.length) storage.set('eb-connections', JSON.stringify(world.connections));
  if (world.settings) storage.set('eb-settings', JSON.stringify(world.settings));
  if (world.lastAutoSync) storage.set('eb-last-auto-sync', String(world.lastAutoSync));
  if (world.log.length) storage.set('eb-sync-log', JSON.stringify(world.log));

  hostAccounts.set([...world.wfAccounts]);
  const accountIn = (id: string | undefined) => hostAccounts.get().find((a) => a.id === id);
  const accountType = (id: string) => accountIn(id)?.accountType;
  const accountName = (id: string) => accountIn(id)?.name ?? id;
  /** The bank behind each account, stored or returned by a session. */
  const bankOfAccount = new Map(world.connections.flatMap((c) => c.accounts.map((a) => [a.uid, c.aspsp.name])));
  // Every bank reads the same fixtures. Other banks tag the references with their name, so two banks never
  // share one, and a renewal (a new session, new uids) still returns the same references.
  const bankTransactions = (uid: string) => {
    const fixtures = world.transactions[baseUid(uid)] ?? [];
    const bank = bankOfAccount.get(uid) ?? EXAMPLE_BANK;
    if (bank === EXAMPLE_BANK) return fixtures;
    const tag = bank.replace(/[^A-Za-z]/g, '').toUpperCase();
    return fixtures.map((tx) => (tx.entry_reference ? { ...tx, entry_reference: `${tag}-${tx.entry_reference}` } : tx));
  };

  type Texts = Pick<ActivityImport, 'description' | 'payee' | 'comment'>;
  /** How many accounts were created: an id is never given again, even after a deletion. */
  let created = 0;
  /** A day as the host returns it. */
  const hostDay = (date: unknown) => `${String(date).slice(0, 10)}T00:00:00+00:00`;
  /** The mark Wealthfolio puts on both sides of a transfer it links. */
  const INTERNAL = { flow: { is_external: false } };
  const linkedAs = (tx: BankTransaction): { activityType?: string; sourceGroupId?: string; metadata?: object } => {
    const reference = tx.entry_reference;
    if (!reference || !world.linked || !(reference in world.linked)) return {};
    return {
      activityType: tx.credit_debit_indicator === 'CRDT' ? 'TRANSFER_IN' : 'TRANSFER_OUT',
      sourceGroupId: reference,
      metadata: { ...hostMetadata({ raw: tx }), ...INTERNAL },
    };
  };
  const activities = world.connections.flatMap((c) =>
    c.accounts.flatMap((a) => {
      if (!a.accountId) return [];
      // Under the id a sync gives each one, whether the bank gives a reference, repeats it or gives none.
      return identify(readAnswer(bankTransactions(a.uid)).transactions)
        .slice(world.notImported[a.uid] ?? 0)
        .filter(({ date }) => !a.importFrom || date >= a.importFrom)
        .map(({ raw: tx, id }, i) => ({
          id: `${a.uid}-activity-${i}`,
          accountId: a.accountId!,
          accountName: accountName(a.accountId!),
          activityType: activityTypeFor(tx.credit_debit_indicator === 'CRDT', accountType(a.accountId!)) as string,
          amount: tx.transaction_amount.amount,
          currency: tx.transaction_amount.currency,
          date: hostDay(tx.booking_date),
          sourceRecordId: `${SOURCE_PREFIX}${id}`,
          metadata: hostMetadata({ raw: tx }),
          importRunId: IMPORT_RUN_ID,
          ...({ description: bankText(tx).remittance } as Texts),
          ...world.changed?.[tx.entry_reference ?? ''],
          ...linkedAs(tx),
        }));
    }),
  );

  const others = [
    ...world.otherActivities.map((a) => ({ ...a, currency: 'EUR' })),
    ...activities.flatMap(({ date, activityType, sourceGroupId }) => {
      const side = sourceGroupId && world.linked?.[sourceGroupId];
      const type = activityType === 'TRANSFER_OUT' ? 'TRANSFER_IN' : 'TRANSFER_OUT';
      return side ? [{ ...side, date, activityType: type, sourceGroupId, metadata: INTERNAL }] : [];
    }),
  ].map((a, i) => ({ ...a, id: `other-activity-${i}`, accountName: accountName(a.accountId) }));

  // Wealthfolio changes both sides of a linked transfer, the other one in proportion in another currency.
  const updateActivity = async ({ id, activityDate, activityType, currency, amount, fxRate }: ActivityUpdate) => {
    await delay(world.importDelayMs ?? 0);
    const all: Array<{
      id: string;
      amount: string;
      currency: string;
      sourceGroupId?: string;
      fxRate?: string | number | null;
    }> = [...activities, ...others];
    const activity = all.find((a) => a.id === id);
    if (!activity) throw new Error('Record not found');
    const refused = activities.find((a) => a.id === id)?.sourceRecordId.replace(SOURCE_PREFIX, '');
    if (refused && world.failsUpdate?.includes(refused)) throw new Error('Database is locked');
    if (amount !== undefined && amount !== null) {
      const ratio = Number(amount) / Number(activity.amount);
      for (const side of all) {
        if (!activity.sourceGroupId || side.sourceGroupId !== activity.sourceGroupId || side === activity) continue;
        side.amount = side.currency === activity.currency ? String(amount) : String(Number(side.amount) * ratio);
      }
      activity.amount = String(amount);
    }
    if (fxRate !== undefined) activity.fxRate = fxRate;
    return Object.assign(activity, { date: String(activityDate), activityType, currency });
  };

  const refusesType = (row: ActivityImport) =>
    accountType(row.accountId!) === CREDIT_CARD && !CARD_TYPES.includes(row.activityType);

  /** Past 200 characters, Wealthfolio refuses the row, and every other row of the import with it. */
  const payeeTooLong = (row: ActivityImport) => Array.from(row.payee?.trim() ?? '').length > MAX_PAYEE;

  /** What Wealthfolio says of a row, the account a card or not. */
  const checkRow = (row: ActivityImport): ActivityImport => {
    const refused = (errors: ActivityImport['errors']) => ({ ...row, isValid: false, errors });
    // An archived account is still one Wealthfolio opens; one deleted is an error of the whole row.
    if (!accountIn(row.accountId)) return refused({ general: ['Validation failed: Record not found'] });
    if (refusesType(row)) {
      return refused({ activityType: [`${row.activityType} activities are not supported for credit card accounts`] });
    }
    if (payeeTooLong(row)) return refused({ payee: [`Payee must be ${MAX_PAYEE} characters or fewer`] });
    const checked = world.rowChecks?.[row.sourceRecordId!];
    if (checked === 'refused') return refused({ amount: ['Amount is above the limit of the account'] });
    const sourceRecordId = `${SOURCE_PREFIX}${row.sourceRecordId}`;
    const held = activities.find((a) => a.accountId === row.accountId && a.sourceRecordId === sourceRecordId);
    const duplicateOfId = checked === 'duplicate' ? 'other-activity' : held?.id;
    return duplicateOfId ? { ...row, duplicateOfId } : row;
  };

  // Wealthfolio skips a row whose source id it already holds and counts it as a duplicate.
  const importActivities = async (rows: ActivityImport[]) => {
    await delay(world.importDelayMs ?? 0);
    if (rows.some((row) => !accountIn(row.accountId))) throw new Error('Record not found');
    if (rows.some((row) => world.failsImport?.includes(row.sourceRecordId!))) throw new Error('Database is locked');
    // Wealthfolio imports nothing once a row is invalid, and says it of an empty list too, without an error.
    if (rows.every((row) => row.accountId === world.refusesImport)) {
      return { summary: { imported: 0, duplicates: 0, skipped: rows.length, success: false } };
    }
    const tooLong = rows.filter(payeeTooLong).length;
    if (tooLong) return { summary: { imported: 0, duplicates: 0, skipped: tooLong, success: false } };
    let imported = 0;
    let duplicates = 0;
    let refused = 0;
    for (const row of rows) {
      // Refused alone, the import still a success: only `skipped` counts it.
      const checked = world.rowChecks?.[row.sourceRecordId!];
      if (refusesType(row) || checked === 'refused' || world.refusesAlone?.includes(row.sourceRecordId!)) {
        refused++;
        continue;
      }
      const sourceRecordId = `${SOURCE_PREFIX}${row.sourceRecordId}`;
      if (
        checked === 'duplicate' ||
        activities.some((a) => a.accountId === row.accountId && a.sourceRecordId === sourceRecordId)
      ) {
        duplicates++;
        continue;
      }
      activities.push({
        id: `imported-${activities.length}`,
        accountId: row.accountId,
        accountName: accountName(row.accountId),
        activityType: row.activityType,
        amount: String(row.amount),
        currency: row.currency ?? 'EUR',
        date: hostDay(row.date),
        sourceRecordId,
        description: row.description,
        payee: row.payee,
        comment: row.comment,
        metadata: hostMetadata(row.metadata),
        importRunId: IMPORT_RUN_ID,
      });
      imported++;
    }
    return { summary: { imported, duplicates, skipped: duplicates + refused, success: true } };
  };

  const reply = (status: number, body?: unknown) => ({
    status,
    headers: {},
    body: body === undefined ? '' : JSON.stringify(body),
  });

  const request = async ({
    url,
    method = 'GET',
    body,
    auth,
  }: {
    url: string;
    method?: string;
    body?: string;
    auth?: { secretKey: string };
  }) => {
    const { pathname: path, searchParams: params } = new URL(url);
    // The web server answers `invalid_input` (apps/server/src/error.rs), whose text Wealthfolio translates;
    // the exact wording (crates/core/src/addons/network.rs) never reaches an addon today.
    if (world.apiUnapproved === 'generic') throw new Error('Check your input and try again.');
    if (world.apiUnapproved === 'exact') throw new Error("Addon network host 'api.enablebanking.com' is not approved");
    // Since Wealthfolio #3021: a code, and the host's translated text, which names no host.
    if (world.apiUnapproved === 'coded') {
      throw Object.assign(
        new Error(
          "This add-on's network host is not approved. If the add-on settings list it, approve it there; otherwise, contact the add-on's developer.",
        ),
        { code: 'ADDON_HOST_NOT_APPROVED' },
      );
    }
    const wait = world.delayMs?.({ method, path, params });
    if (wait) await delay(wait);
    if (world.offline) throw new Error('error sending request');
    const failure = world.fail?.({ method, path, params });
    if (failure) return reply(failure.status, failure.body);

    if (method === 'GET' && path === '/application') {
      // The application the token names in its key id, as Enable Banking reads it.
      const token = auth ? secrets.get(auth.secretKey) : undefined;
      if (!token) return reply(401, { code: 401, message: 'Unauthorized' });
      const { kid } = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')));
      return reply(200, {
        name: kid === DEMO_APP_ID ? DEMO_APP_NAME : OTHER_APP_NAME,
        description: 'Made up for the demo',
        kid,
        environment: 'PRODUCTION',
        redirect_urls: declared,
        active: true,
        countries: world.countries,
        services: ['AIS'],
      });
    }

    if (method === 'GET' && path === '/aspsps') {
      const country = params.get('country');
      const banks = country ? (world.banks[country] ?? []) : Object.values(world.banks).flat();
      return reply(200, { aspsps: banks });
    }
    if (method === 'POST' && path === '/auth') {
      const auth = JSON.parse(body ?? '{}');
      const n = signIns.get().length + 1;
      signIns.set([
        ...signIns.get(),
        {
          n,
          bank: auth.aspsp?.name,
          country: auth.aspsp?.country,
          state: auth.state,
          validUntil: auth.access?.valid_until,
          redirectUrl: auth.redirect_url,
        },
      ]);
      return reply(200, {
        url: `https://${world.authHost}/demo-bank/authorize/demo-auth-${n}`,
        authorization_id: `demo-auth-${n}`,
      });
    }
    if (method === 'POST' && path === '/sessions') {
      const { code } = JSON.parse(body ?? '{}');
      const signIn = signIns.get().find((s) => codeFor(s) === code);
      if (!signIn) return reply(400, { code: 400, message: 'Unknown authorization code' });
      const accounts = sessionAccountsFor(world, signIn.bank).map((a) =>
        a.uid ? { ...a, uid: `${a.uid}-s${signIn.n}` } : a,
      );
      accounts.forEach((a) => a.uid && bankOfAccount.set(a.uid, signIn.bank));
      return reply(200, {
        session_id: `demo-session-${signIn.n}`,
        aspsp: { name: signIn.bank, country: signIn.country ?? 'FR' },
        access: { valid_until: signIn.validUntil ?? new Date(Date.now() + 90 * DAY).toISOString() },
        accounts: accounts.map((a, i) => ({ ...a, identification_hash: demoHash(a.uid ?? `unreadable-${i}`) })),
      });
    }
    if (method === 'DELETE' && path.startsWith('/sessions/')) return reply(200);
    if (method === 'GET' && path.startsWith('/sessions/')) {
      // The scenarios store their banks without the start of the consent nor the hashes of the accounts, as versions
      // up to 2.0 did: the addon asks for them, and Enable Banking answers.
      const sessionId = decodeURIComponent(path.slice('/sessions/'.length));
      const stored = JSON.parse(storage.get('eb-connections') ?? '[]') as Array<{
        sessionId: string;
        validUntil: string;
        accounts: Array<{ uid: string }>;
      }>;
      const session = stored.find((c) => c.sessionId === sessionId);
      if (!session) return reply(404, { code: 404, message: 'Session not found' });
      const authorized = Math.min(Date.now(), Date.parse(session.validUntil) - 90 * DAY);
      return reply(200, {
        session_id: sessionId,
        status: 'AUTHORIZED',
        created: new Date(authorized - 90_000).toISOString(),
        authorized: new Date(authorized).toISOString(),
        access: { valid_until: session.validUntil },
        accounts: session.accounts.map((a) => a.uid),
        accounts_data: session.accounts.map((a) => ({ uid: a.uid, identification_hash: demoHash(a.uid) })),
      });
    }

    const match = path.match(/^\/accounts\/([^/]+)\/transactions$/);
    if (method === 'GET' && match) {
      const dateFrom = params.get('date_from');
      const transactions = bankTransactions(match[1]).filter(
        (tx) => !dateFrom || !tx.booking_date || tx.booking_date >= dateFrom,
      );
      return reply(200, { transactions, continuation_key: null });
    }
    return reply(404, { code: 404, message: 'Not found' });
  };

  const api = {
    storage: {
      get: async (k: string) => {
        if (world.unreadOnce?.includes(k) && !unread.has(k)) {
          unread.add(k);
          throw new Error('Storage is not available');
        }
        return storage.get(k) ?? null;
      },
      set: async (k: string, v: string) => {
        if (k === 'eb-connections' && world.failListWrite) throw new Error('Storage is not available');
        storage.set(k, v);
      },
      delete: async (k: string) => void storage.delete(k),
    },
    secrets: {
      get: async (k: string) => secrets.get(k) ?? null,
      set: async (k: string, v: string) => void secrets.set(k, v),
      delete: async (k: string) => void secrets.delete(k),
    },
    accounts: {
      getAll: async (includeArchived?: boolean) => hostAccounts.get().filter((a) => includeArchived || !a.isArchived),
      create: async (payload: { name: string; currency?: string }) => {
        const account = {
          id: `wf-created-${++created}`,
          name: payload.name,
          accountType: 'CASH',
          currency: payload.currency ?? 'EUR',
          isActive: true,
          isArchived: false,
        };
        hostAccounts.set([...hostAccounts.get(), account]);
        return account;
      },
    },
    activities: {
      getAll: async (accountId?: string) =>
        [...activities, ...others]
          .filter(
            (a) =>
              (!accountId || a.accountId === accountId) &&
              // Wealthfolio says nothing of what an archived account holds, as if it were empty.
              accountIn(a.accountId)?.isArchived === false,
          )
          .map((a) => ({ ...a })),
      checkImport: async (rows: ActivityImport[]) => rows.map(checkRow),
      import: importActivities,
      update: updateActivity,
    },
    spending: {
      // New accounts start untracked in Wealthfolio, so the list stays as the scenario set it.
      getContext: async () => ({ ...world.spending, excludedCategoryIds: [] }),
    },
    network: {
      request,
      getApprovedHosts: async () =>
        world.approvedHosts ?? Promise.reject(new Error("Unknown addon host API method 'network.getApprovedHosts'")),
    },
    toast: toastApi,
    logger: {
      error: console.error,
      warn: console.warn,
      info: console.info,
      debug: console.debug,
      trace: console.debug,
    },
    navigation: navigationFor(world),
  };

  return { api } as unknown as AddonContext;
}
