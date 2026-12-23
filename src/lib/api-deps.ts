import type { AddonContext } from '@wealthfolio/addon-sdk';
import { readAccountTypes } from './activity-type';
import { EnableBankingClient } from './client';
import { signJwt } from './jwt';
import { loadSettings } from './settings';
import type { SyncDeps } from './sync';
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

export async function createSyncDeps(api: Api): Promise<SyncDeps> {
  const [client, settings, accountTypes] = await Promise.all([
    createClient(api),
    loadSettings(api.storage),
    readAccountTypes(api.accounts, (message) => api.logger.warn(message)),
  ]);
  return {
    getTransactions: (uid, options) => client.getTransactions(uid, options),
    getActivities: (accountId) => api.activities.getAll(accountId),
    checkImport: (rows) => api.activities.checkImport(rows),
    importActivities: (rows) => api.activities.import(rows),
    today: () => new Date().toISOString().slice(0, 10),
    rewrites: settings.rewrites,
    accountTypes,
    accountNames: async () => new Map((await api.accounts.getAll()).map((a) => [a.id, a.name])),
  };
}
