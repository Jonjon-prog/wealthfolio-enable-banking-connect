import { accountState, type LinkedAccount } from './state';

/** The choice of an account menu that creates a Wealthfolio account on save: never a Wealthfolio id, a UUID. */
export const NEW_ACCOUNT = 'new';

/** The choice of an account menu that leaves the account out of imports: never a Wealthfolio id, a UUID. */
export const DONT_IMPORT = 'ignore';

/** What the account dialog sets: a Wealthfolio account or a choice of its menu, the sync, and the import start. */
export interface AccountSettings {
  /** Empty for an account to link, which is no choice. */
  target: string;
  syncEnabled: boolean;
  importFrom: string;
}

export const savedSettings = (account: LinkedAccount): AccountSettings => ({
  target: account.accountId ?? (accountState(account) === 'ignored' ? DONT_IMPORT : ''),
  syncEnabled: account.syncEnabled !== false,
  importFrom: account.importFrom ?? '',
});

/** Whether both mean the same: an account left out imports nothing, whatever its sync and its start say. */
export const sameSettings = (a: AccountSettings, b: AccountSettings): boolean =>
  a.target === b.target &&
  (a.target === DONT_IMPORT || (a.syncEnabled === b.syncEnabled && a.importFrom === b.importFrom));
