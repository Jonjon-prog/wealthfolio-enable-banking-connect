import { describe, expect, it } from 'vitest';
import { foreign, former } from '../test-utils/wealthfolio';
import type { BankTransaction } from './bank-transaction';
import { needsWholeHistory, recentStart } from './recent-period';
import { identify } from './record-id';
import type { AccountResult, LinkedAccount } from './state';

const TODAY = '2026-11-27';
const AT = Date.parse('2026-11-27T02:00:00Z');

const read = { on: '2026-11-25', at: AT, since: '2025-12-01' };
const account = (more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u',
  name: 'A',
  currency: 'EUR',
  accountId: 'wf',
  lastSyncedOn: '2026-11-26',
  lastSyncedAt: AT,
  lastResult: { at: AT, accountId: 'wf', imported: 0 },
  wholeRead: read,
  ...more,
});
const start = (more?: Partial<LinkedAccount>, today = TODAY) => recentStart(account(more), today);

describe('the first day the next auto sync asks the bank for', () => {
  it('is sixty days before the last sync, once the whole history was read', () => {
    expect(start()).toBe('2026-09-27');
  });

  it('is the whole history for an account no sync of this version read whole', () => {
    expect(start({ wholeRead: undefined })).toBeUndefined();
    const never = { lastSyncedOn: undefined, lastSyncedAt: undefined, lastResult: undefined };
    expect(start({ ...never, wholeRead: undefined })).toBeUndefined();
    expect(start({ ...never, wholeRead: { on: TODAY } as never })).toBeUndefined();
  });

  it('is the whole history once an older version synced, as it may have lost some', () => {
    expect(start({ lastSyncedAt: AT + 1 })).toBeUndefined();
  });

  it('is the whole history once an older version changed the link', () => {
    expect(start({ accountId: 'other' })).toBeUndefined();
  });

  it('is the whole history a week after the last time it was read', () => {
    expect(start({}, '2026-12-01')).toBe('2026-09-27');
    expect(start({}, '2026-12-02')).toBeUndefined();
    expect(start({}, '2027-02-01')).toBeUndefined();
  });

  it('is the whole history when a date is ahead, as the clock was or is wrong', () => {
    expect(start({ wholeRead: { ...read, on: '2026-11-28' } })).toBeUndefined();
    expect(start({ lastSyncedOn: '2026-11-28' })).toBeUndefined();
  });

  it('is the whole history when a date cannot be read', () => {
    expect(start({ wholeRead: { ...read, on: 'soon' } })).toBeUndefined();
    expect(start({ lastSyncedOn: 'soon' })).toBeUndefined();
    expect(start({ lastSyncedOn: undefined })).toBeUndefined();
  });

  it('is the whole history when the bank gave less than that, as for an account just opened', () => {
    expect(start({ wholeRead: { ...read, since: '2026-09-28' } })).toBeUndefined();
    expect(start({ wholeRead: { ...read, since: '2026-09-27' } })).toBe('2026-09-27');
    expect(start({ wholeRead: { ...read, since: undefined } })).toBeUndefined();
  });

  describe('with a start date', () => {
    const from = { ...read, from: '2026-10-10' };

    it('does not follow it, as the transactions alike of a day are numbered together', () => {
      expect(start({ importFrom: '2026-10-10', wholeRead: from })).toBe('2026-09-27');
      expect(start({ importFrom: '2026-11-20', wholeRead: from })).toBe('2026-09-27');
      expect(start({ importFrom: '2026-11-20' })).toBe('2026-09-27');
    });

    it('is the whole history once it moved back or was removed', () => {
      expect(start({ importFrom: '2026-10-09', wholeRead: from })).toBeUndefined();
      expect(start({ wholeRead: from })).toBeUndefined();
    });
  });

  it('is the whole history for a week after a shorter request in vain, or the bank would be asked twice each time', () => {
    const vain = (day: string) => start({ wholeRead: { ...read, vain: day } });
    expect(vain('2026-11-27')).toBeUndefined();
    expect(vain('2026-11-21')).toBeUndefined();
    expect(vain('2026-11-20')).toBe('2026-09-27');
    // The clock was ahead then: it must not hold for months.
    expect(vain('2027-05-01')).toBe('2026-09-27');
  });

  it('stays short after a failure that says nothing of it, which keeps the proof', () => {
    const failure: AccountResult = { at: AT + 1, accountId: 'wf', failure: { cause: 'rateLimit' } };
    expect(start({ lastResult: failure })).toBe('2026-09-27');
  });
});

describe.each([
  ['1.x', former],
  ['the other addon', foreign],
])('whether only the whole history tells what a transaction is, beside an activity of %s', (_by, made) => {
  const tx = (day: string, value: string): BankTransaction => ({
    entry_reference: 'R',
    transaction_amount: { amount: value, currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: day,
    remittance_information: ['SHOP'],
  });
  const asks = (given: BankTransaction, imported: BankTransaction, changed = {}) =>
    identify([given], [made(imported, 'wf', changed)], '2026-11-26').map((one) => needsWholeHistory(one, '2026-09-27'));

  it('is not while it is the transaction the activity kept, whatever the user changed', () => {
    const one = tx('2026-11-20', '5.00');
    expect(asks(one, one)).toEqual([false]);
    expect(asks(one, one, { amount: '12', date: '2026-08-01T00:00:00+00:00' })).toEqual([false]);
  });

  it('is not for another amount, which is a new transaction', () => {
    expect(asks(tx('2026-11-20', '5.00'), tx('2026-02-01', '9.00'))).toEqual([false]);
  });

  it('is not for the payment of another month, whatever the amount', () => {
    for (const value of ['9.00', '5.00']) {
      expect(asks(tx('2026-11-20', value), tx('2026-02-01', '9.00'))).toEqual([false]);
    }
  });

  it('is when the activity was imported for another day, before the period', () => {
    expect(asks(tx('2026-09-28', '5.00'), tx('2026-09-20', '5.00'))).toEqual([true]);
  });
});
