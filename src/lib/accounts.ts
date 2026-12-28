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

const compactOf = (text: string | undefined) => (text ?? '').replace(/\s+/g, '');

// No lookbehind here: WebKit before Safari 16.4 has none, and the whole addon would not load.
const IBAN_WHOLE = /(^|[^A-Za-z0-9])([A-Z]{2}\d{2}[A-Z0-9]{11,30})(?![A-Za-z0-9])/g;
// In groups of four, each past the first with a digit, or the words after a full last group would pass for its end.
const IBAN_GROUPS =
  /(^|[^A-Za-z0-9])([A-Z]{2}\d{2}\s{1,2}[A-Z0-9]{4}(?:\s{1,2}(?=[A-Z]*\d)[A-Z0-9]{4}){1,6}(?:\s{1,2}(?=[A-Z]*\d)[A-Z0-9]{1,3})?)(?![A-Za-z0-9])/g;
// Seven digits in a row, or nine in groups.
const LONG_NUMBER = /(?:\d[\s./-]{0,2}){8,}\d|\d{7,}/g;
const DATE =
  /(^|\D)((?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\3(?:19|20)\d{2}|(?:19|20)\d{2}([./-])(?:0[1-9]|1[0-2])\4(?:0[1-9]|[12]\d|3[01]))(?!\d)/g;

const maskLong = (text: string) => text.replace(LONG_NUMBER, (found) => `•••• ${found.replace(/\D/g, '').slice(-4)}`);

/** A text of the bank as the screen and the log may show it: only the end of an account or card number in it. */
export function maskNumbers(text: string): string {
  const maskFound = (found: string, before: string, iban: string) =>
    compactOf(iban).length < 15 ? found : `${before}${maskIban(iban)}`;
  const masked = text.replace(IBAN_WHOLE, maskFound).replace(IBAN_GROUPS, maskFound);
  // Around the dates: with a digit beside it, one would pass for a number.
  let shown = '';
  let at = 0;
  for (const { index, 1: before, 2: date } of masked.matchAll(DATE)) {
    const start = index + before.length;
    shown += maskLong(masked.slice(at, start)) + date;
    at = start + date.length;
  }
  return shown + maskLong(masked.slice(at));
}

/** Whether the account is only named after its IBAN, as `sessionAccounts` does when the bank gives nothing better. */
const isNamedByIban = ({ name, iban }: Pick<LinkedAccount, 'name' | 'iban'>) =>
  !!compactOf(iban) && compactOf(name) === compactOf(iban);

type Named = Pick<LinkedAccount, 'uid' | 'name'>;

/** Whether a bank numbers its accounts without a name: two of them or more would otherwise read the same. */
export const numbersUnnamed = (accounts: readonly Named[]) => accounts.filter(isUnnamed).length > 1;

/**
 * What to show for a bank account: its name, never its id, nor a whole number (`maskNumbers`). Given the accounts of its bank, one of several without
 * a name gets its rank among them, in the order the bank listed them. Neither the label nor the number is stored:
 * the language can change, and so can the accounts of a renewed consent.
 */
export function accountLabel(account: Named, bankAccounts: readonly Named[] = []): Wording {
  if (!isUnnamed(account)) return maskNumbers(account.name);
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
export const defaultAccountName = (bankName: string, source: Named & Pick<LinkedAccount, 'iban'>) =>
  isUnnamed(source) || isNamedByIban(source) ? bankName : `${bankName} ${maskNumbers(source.name)}`;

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
