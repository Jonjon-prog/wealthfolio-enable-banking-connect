import { describe, expect, it } from 'vitest';
import { accountCurrency, buildAccountPayload, currencyLabel } from './accounts';
import { formatEnglish } from './message';

describe('buildAccountPayload', () => {
  it('creates a cash account tracked by transactions, the type Spending can follow', () => {
    expect(buildAccountPayload('Crédit Agricole', { name: 'JOHN DOE', currency: 'EUR', iban: 'FR76123' })).toEqual({
      name: 'Crédit Agricole JOHN DOE',
      accountType: 'CASH',
      currency: 'EUR',
      isDefault: false,
      isActive: true,
      trackingMode: 'TRANSACTIONS',
      accountNumber: 'FR76123',
    });
  });

  it('omits the account number when the bank does not provide an IBAN', () => {
    expect(buildAccountPayload('B', { name: 'A', currency: 'EUR' })).not.toHaveProperty('accountNumber');
  });
});

describe('accountCurrency', () => {
  it('keeps a currency code the bank sent', () => {
    expect(accountCurrency('SEK')).toEqual({ code: 'SEK', assumed: false });
  });

  it('assumes EUR when the bank sends none, or XXX, the ISO code for no currency', () => {
    expect(accountCurrency(undefined)).toEqual({ code: 'EUR', assumed: true });
    expect(accountCurrency('')).toEqual({ code: 'EUR', assumed: true });
    expect(accountCurrency('XXX')).toEqual({ code: 'EUR', assumed: true });
  });

  it('says when the currency is assumed', () => {
    expect(formatEnglish(currencyLabel('XXX'))).toBe('EUR (assumed, the bank sends no currency)');
    expect(currencyLabel('EUR')).toBe('EUR');
  });

  it('never creates an account in XXX', () => {
    expect(buildAccountPayload('Boursorama', { name: 'M DOE', currency: 'XXX' }).currency).toBe('EUR');
  });
});
