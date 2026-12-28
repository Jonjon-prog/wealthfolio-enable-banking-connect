import type { Account, AddonContext } from '@wealthfolio/addon-sdk';
import { EnableBankingClient } from './client';
import { linkedAccountIds, readHostAccounts, type HostAccounts, type HostAccountsApi } from './host-accounts';
import { signJwt } from './jwt';
import { unprovenWhileAbsent } from './recent-period';
import { loadSettings } from './settings';
import { loadConnections, updateConnections } from './state';
import { AccountsUnreadError, type SyncDeps } from './sync';
import { ensureToken } from './token';

type Api = AddonContext['api'];

export async function createClient(api: Api) {
  const secretKey = await ensureToken({
    secrets: api.secrets,
    storage: api.storage,
    sign: signJwt,
    now: () => Math.floor(Date.now() / 1000),
  });
  return new EnableBankingClient(api.network, secretKey, (message) => api.logger.warn(message));
}

/** Wealthfolio's accounts, for `readHostAccounts`. */
export const hostAccountsApi = (api: Api): HostAccountsApi<Account> => ({
  // Wealthfolio takes the argument since 3.14.0 at least; its types do not declare it.
  getAll: (includeArchived) =>
    (api.accounts as { getAll(includeArchived?: boolean): Promise<Account[]> }).getAll(includeArchived),
  checkImport: (rows) => api.activities.checkImport(rows),
});

/** What a sync works with. Fails with `AccountsUnreadError` before any call to a bank when no account can be read. */
export async function createSyncDeps(api: Api): Promise<SyncDeps> {
  // The credentials first: without them, nothing else matters.
  const [client, settings, connections] = await Promise.all([
    createClient(api),
    loadSettings(api.storage),
    loadConnections(api.storage),
  ]);
  const hostApi = hostAccountsApi(api);
  let host: HostAccounts<Account>;
  try {
    host = await readHostAccounts(hostApi, linkedAccountIds(connections));
  } catch {
    // The host's text stays out: the user has nothing to do with it but try again.
    api.logger.warn('The Wealthfolio accounts could not be read: nothing syncs');
    throw new AccountsUnreadError();
  }
  const { accounts, absent } = host;
  if (unprovenWhileAbsent(connections, absent) !== connections) {
    await updateConnections(api.storage, (list) => unprovenWhileAbsent(list, absent));
  }
  return {
    getTransactions: (uid, options) => client.getTransactions(uid, options),
    getActivities: (accountId) => api.activities.getAll(accountId),
    checkImport: (rows) => api.activities.checkImport(rows),
    importActivities: (rows) => api.activities.import(rows),
    today: () => new Date().toISOString().slice(0, 10),
    rewrites: settings.rewrites,
    accountTypes: new Map(accounts.map((a) => [a.id, a.accountType])),
    absent,
    absenceOf: async (accountId) => (await readHostAccounts(hostApi, [accountId])).absent.get(accountId),
    accountNames: async () => new Map(accounts.map((a) => [a.id, a.name])),
  };
}
