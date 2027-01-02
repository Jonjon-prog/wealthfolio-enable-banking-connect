import type { Account, AddonContext } from '@wealthfolio/addon-sdk';
import { EnableBankingClient } from './client';
import { hostAccountsApi, linkedAccountIds, readHostAccounts, type HostAccounts } from './host-accounts';
import { signJwt } from './jwt';
import { loadSettings } from './settings';
import { loadConnections } from './state';
import { AccountsUnreadError, type SyncDeps } from './sync';
import { ensureToken } from './token';

type Api = AddonContext['api'];

/** Fails with `MissingCredentialsError` before any call without credentials. */
export async function createClient(api: Api) {
  const token = () =>
    ensureToken({
      secrets: api.secrets,
      sign: signJwt,
      now: () => Math.floor(Date.now() / 1000),
    });
  await token();
  return new EnableBankingClient(api.network, token, (message) => api.logger.warn(message));
}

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
