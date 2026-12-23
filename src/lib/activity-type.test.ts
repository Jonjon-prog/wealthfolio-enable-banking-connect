import { describe, expect, it, vi } from 'vitest';
import { activityTypeFor, readAccountTypes } from './activity-type';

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

describe('readAccountTypes', () => {
  it('reads the type of each Wealthfolio account by its id', async () => {
    const warn = vi.fn();
    const types = await readAccountTypes(
      {
        getAll: async () => [
          { id: 'wf-1', accountType: 'CASH' },
          { id: 'wf-2', accountType: 'CREDIT_CARD' },
        ],
      },
      warn,
    );
    expect([...types]).toEqual([
      ['wf-1', 'CASH'],
      ['wf-2', 'CREDIT_CARD'],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('knows no type when Wealthfolio cannot give its accounts, and says so without stopping a sync', async () => {
    const warn = vi.fn();
    const types = await readAccountTypes({ getAll: async () => Promise.reject(new Error('Database is locked')) }, warn);
    expect(types.size).toBe(0);
    expect(warn).toHaveBeenCalledExactlyOnceWith('The types of the Wealthfolio accounts could not be read');
  });
});
