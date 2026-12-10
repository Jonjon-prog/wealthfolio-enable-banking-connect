import { msg, type Wording } from './message';

/** Some banks, Boursorama among them, send no currency or XXX, the ISO code for none; EUR is then assumed. */
export function accountCurrency(code: string | undefined): { code: string; assumed: boolean } {
  return code && /^[A-Z]{3}$/.test(code) && code !== 'XXX' ? { code, assumed: false } : { code: 'EUR', assumed: true };
}

export function currencyLabel(code: string | undefined): Wording {
  const { code: shown, assumed } = accountCurrency(code);
  return assumed ? msg('common.currencyAssumed', { currency: shown }) : shown;
}

export function buildAccountPayload(bankName: string, source: { name: string; currency: string; iban?: string }) {
  return {
    name: `${bankName} ${source.name}`,
    accountType: 'CASH',
    currency: accountCurrency(source.currency).code,
    isDefault: false,
    isActive: true,
    trackingMode: 'TRANSACTIONS',
    ...(source.iban && { accountNumber: source.iban }),
  };
}
