import { describe, expect, it } from 'vitest';
import { accountCurrency, accountLabel, buildAccountPayload, currencyLabel } from './accounts';
import { formatEnglish, msg } from './message';

describe('buildAccountPayload', () => {
  it('creates a cash account tracked by transactions, the type Spending can follow', () => {
    expect(
      buildAccountPayload('Crédit Agricole', { uid: 'u1', name: 'JOHN DOE', currency: 'EUR', iban: 'FR76123' }),
    ).toEqual({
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
    expect(buildAccountPayload('B', { uid: 'u1', name: 'A', currency: 'EUR' })).not.toHaveProperty('accountNumber');
  });

  it('names an account the bank gave no name after the bank alone, without a trailing space', () => {
    expect(buildAccountPayload('Bank', { uid: 'u1', name: '', currency: 'EUR' }).name).toBe('Bank');
    expect(buildAccountPayload('Bank', { uid: 'u1', name: '  ', currency: 'EUR' }).name).toBe('Bank');
  });

  it('never puts in the name the id an older version stored as the name', () => {
    expect(buildAccountPayload('Bank', { uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }).name).toBe('Bank');
  });
});

describe('accountLabel', () => {
  it('shows the name the bank gave', () => {
    expect(accountLabel({ uid: 'u1', name: 'JANE DOE' })).toBe('JANE DOE');
  });

  it('says the account has no name when the bank gave none, or only spaces', () => {
    expect(accountLabel({ uid: 'u1', name: '' })).toEqual(msg('common.unnamedAccount'));
    expect(accountLabel({ uid: 'u1', name: ' ' })).toEqual(msg('common.unnamedAccount'));
    expect(formatEnglish(accountLabel({ uid: 'u1', name: '' }))).toBe('Unnamed account');
  });

  it('never shows the id an older version stored as the name', () => {
    expect(accountLabel({ uid: 'acc-7f3e', name: 'acc-7f3e' })).toEqual(msg('common.unnamedAccount'));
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
    expect(buildAccountPayload('Boursorama', { uid: 'u1', name: 'M DOE', currency: 'XXX' }).currency).toBe('EUR');
  });
});
