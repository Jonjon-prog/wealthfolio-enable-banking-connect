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

/** The settings a screen shows: the found accounts leave the pause out, as they neither show nor write it. */
export type ShownSettings = Omit<AccountSettings, 'syncEnabled'> & { syncEnabled?: boolean };

export const savedSettings = (account: LinkedAccount): AccountSettings => ({
  target: account.accountId ?? (accountState(account) === 'ignored' ? DONT_IMPORT : ''),
  syncEnabled: account.syncEnabled !== false,
  importFrom: account.importFrom ?? '',
});

const samePause = (a: ShownSettings, b: ShownSettings) =>
  a.syncEnabled === undefined || b.syncEnabled === undefined || a.syncEnabled === b.syncEnabled;

/** Whether what is saved is still what a screen showed: the start held by an account left out counts too. */
export const asShown = (saved: AccountSettings, shown: ShownSettings): boolean =>
  saved.target === shown.target && saved.importFrom === shown.importFrom && samePause(saved, shown);

/** Whether both mean the same: an account left out imports nothing, whatever its sync and its start say. */
export const sameSettings = (a: ShownSettings, b: ShownSettings): boolean =>
  a.target === b.target && (a.target === DONT_IMPORT || (samePause(a, b) && a.importFrom === b.importFrom));

/**
 * Whether a choice not saved yet is lost once what is saved becomes `now`, in place of the `base` it was made on: one
 * that changed nothing, or that was saved elsewhere too, loses nothing.
 */
export const choiceLost = (choice: ShownSettings, base: ShownSettings, now: ShownSettings): boolean =>
  !sameSettings(choice, base) && !sameSettings(choice, now);
