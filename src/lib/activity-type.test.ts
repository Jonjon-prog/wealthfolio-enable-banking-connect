import { describe, expect, it } from 'vitest';
import { activityTypeFor } from './activity-type';

describe('activityTypeFor', () => {
  it('gives a credit card the types Wealthfolio accepts there: a payment for a credit, a purchase for a debit', () => {
    expect(activityTypeFor(true, 'CREDIT_CARD')).toBe('TRANSFER_IN');
    expect(activityTypeFor(false, 'CREDIT_CARD')).toBe('WITHDRAWAL');
  });

  it.each(['CASH', 'SECURITIES', 'CRYPTOCURRENCY', undefined])(
    'gives a deposit or a withdrawal to an account of type %s',
    (type) => {
      expect(activityTypeFor(true, type)).toBe('DEPOSIT');
      expect(activityTypeFor(false, type)).toBe('WITHDRAWAL');
    },
  );
});
