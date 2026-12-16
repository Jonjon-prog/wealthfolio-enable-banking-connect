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

/** What to show for a bank account: its name, never its id. The translated label is never stored, as the language can change. */
export function accountLabel(account: Pick<LinkedAccount, 'uid' | 'name'>): Wording {
  return isUnnamed(account) ? msg('common.unnamedAccount') : account.name;
}

export function buildAccountPayload(
  bankName: string,
  source: Pick<LinkedAccount, 'uid' | 'name' | 'currency' | 'iban'>,
) {
  return {
    name: isUnnamed(source) ? bankName : `${bankName} ${source.name}`,
    accountType: 'CASH',
    currency: accountCurrency(source.currency).code,
    isDefault: false,
    isActive: true,
    trackingMode: 'TRANSACTIONS',
    ...(source.iban && { accountNumber: source.iban }),
  };
}
