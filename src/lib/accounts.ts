import { msg, type Wording } from './message';
import type { LinkedAccount } from './state';

/** Some banks, Boursorama among them, send no currency or XXX, the ISO code for none; EUR is then assumed. */
export function accountCurrency(code: string | undefined): { code: string; assumed: boolean } {
  return code && /^[A-Z]{3}$/.test(code) && code !== 'XXX' ? { code, assumed: false } : { code: 'EUR', assumed: true };
}

export function currencyLabel(code: string | undefined): Wording {
  const { code: shown, assumed } = accountCurrency(code);
  return assumed ? msg('common.currencyAssumed', { currency: shown }) : shown;
}

/**
 * Whether the bank gave the account no name: none, or blank, or its id, which versions up to 2.0 stored when the
 * bank sent nothing better. That stored name is never rewritten, only read this way.
 */
export const isUnnamed = ({ uid, name }: Pick<LinkedAccount, 'uid' | 'name'>) =>
  typeof name !== 'string' || !name.trim() || name === uid;

type Named = Pick<LinkedAccount, 'uid' | 'name'>;

/** Whether a bank numbers its accounts without a name: two of them or more would otherwise read the same. */
export const numbersUnnamed = (accounts: readonly Named[]) => accounts.filter(isUnnamed).length > 1;

/**
 * What to show for a bank account: its name, never its id. Given the accounts of its bank, one of several without
 * a name gets its rank among them, in the order the bank listed them. Neither the label nor the number is stored:
 * the language can change, and so can the accounts of a renewed consent.
 */
export function accountLabel(account: Named, bankAccounts: readonly Named[] = []): Wording {
  if (!isUnnamed(account)) return account.name;
  const unnamed = bankAccounts.filter(isUnnamed);
  const rank = unnamed.findIndex((a) => a.uid === account.uid);
  return unnamed.length > 1 && rank >= 0
    ? msg('common.unnamedAccountNumbered', { number: rank + 1 })
    : msg('common.unnamedAccount');
}

/**
 * What the overview and the history call an account: the Wealthfolio account it feeds, by its name in `names`
 * (Wealthfolio account id to name), else the bank account as `accountLabel` gives it.
 */
export function accountTitle(
  account: Named & Pick<LinkedAccount, 'accountId'>,
  bankAccounts: readonly Named[],
  names: ReadonlyMap<string, string>,
): Wording {
  return (account.accountId && names.get(account.accountId)) || accountLabel(account, bankAccounts);
}

/** A bank account as its bank gives it, with its currency: "JANE DOE · EUR". */
export const accountWithCurrency = (
  account: Named & Pick<LinkedAccount, 'currency'>,
  bankAccounts: readonly Named[],
): Wording =>
  msg('common.accountWithCurrency', {
    account: accountLabel(account, bankAccounts),
    currency: currencyLabel(account.currency),
  });

/** The name proposed for a Wealthfolio account created for a bank account: the bank, then the account's name. */
export const defaultAccountName = (bankName: string, source: Named) =>
  isUnnamed(source) ? bankName : `${bankName} ${source.name}`;

/**
 * The Wealthfolio accounts a menu offers a bank account: the active ones, then the one it is linked to once that one
 * is archived, so the menu shows the link a save would keep. Its name may be gone, as the host leaves it out.
 */
export function offeredAccounts(
  accounts: ReadonlyArray<{ id: string; name: string; isActive: boolean; isArchived: boolean }>,
  linked: string | undefined,
): Array<{ id: string; name?: string }> {
  const active = accounts.filter((a) => a.isActive && !a.isArchived).map(({ id, name }) => ({ id, name }));
  if (!linked || active.some((a) => a.id === linked)) return active;
  return [...active, { id: linked, name: accounts.find((a) => a.id === linked)?.name }];
}

/** An IBAN as the screen may show it: its first and last four characters. Nothing for one too short to hide. */
export function maskIban(iban: string | undefined): string | undefined {
  const compact = (iban ?? '').replace(/\s+/g, '');
  if (compact.length <= 8) return undefined;
  return `${compact.slice(0, 4)} •••• •••• ${compact.slice(-4)}`;
}

/** A cash account for `source`, named `name` when the user typed one. */
export function buildAccountPayload(
  bankName: string,
  source: Pick<LinkedAccount, 'uid' | 'name' | 'currency' | 'iban'>,
  name?: string,
) {
  return {
    name: name?.trim() || defaultAccountName(bankName, source),
    accountType: 'CASH',
    currency: accountCurrency(source.currency).code,
    isDefault: false,
    isActive: true,
    trackingMode: 'TRANSACTIONS',
    ...(source.iban && { accountNumber: source.iban }),
  };
}
