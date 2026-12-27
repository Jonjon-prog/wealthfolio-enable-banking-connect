import { describe, expect, it } from 'vitest';
import { amountOf, bookedOn, readAnswer } from './bank-transaction';

const good = {
  entry_reference: 'R1',
  transaction_amount: { amount: '5.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-10',
  creditor: { name: 'SHOP' },
  remittance_information: ['TEXT'],
};

describe('readAnswer', () => {
  it('takes what a bank may leave out, or write its own way', () => {
    const taken = [
      good,
      { ...good, remittance_information: null, entry_reference: null, creditor: null, debtor: undefined },
      { ...good, remittance_information: ['TEXT', null] },
      { ...good, transaction_amount: { amount: 5, currency: 'EUR' } },
      { ...good, transaction_amount: { amount: '5.00', currency: 'GBp' } },
      { ...good, booking_date: '2026-12-10T08:00:00Z' },
      { ...good, booking_date: '2026-12-10T08:00:00.123+01:00' },
      { ...good, booking_date: '2028-02-29' },
    ];
    expect(readAnswer(taken)).toEqual({ transactions: taken, unreadable: [] });
  });

  it('takes the first day the bank does give, an empty one being none', () => {
    const { transactions } = readAnswer([
      { ...good, booking_date: null, value_date: '2026-12-09', transaction_date: '2026-12-08' },
      { ...good, booking_date: '', value_date: '2026-12-09' },
      { ...good, booking_date: '', value_date: undefined, transaction_date: '2026-12-08' },
    ]);
    expect(transactions.map(bookedOn)).toEqual(['2026-12-09', '2026-12-09', '2026-12-08']);
  });

  it.each([
    ['that is none', null],
    ['that is a list', [good]],
    ['without an amount', { ...good, transaction_amount: undefined }],
    ['whose amount is missing', { ...good, transaction_amount: { currency: 'EUR' } }],
    ['whose amount is no text', { ...good, transaction_amount: { amount: { toString: null }, currency: 'EUR' } }],
    ['without a currency', { ...good, transaction_amount: { amount: '5.00' } }],
    ['whose currency is blank', { ...good, transaction_amount: { amount: '5.00', currency: ' ' } }],
    ['whose currency is no text', { ...good, transaction_amount: { amount: '5.00', currency: {} } }],
    ['whose currency is no code', { ...good, transaction_amount: { amount: '5.00', currency: 'EURO' } }],
    ['without a direction', { ...good, credit_debit_indicator: undefined }],
    ['of another direction', { ...good, credit_debit_indicator: 'BOTH' }],
    ['whose text is no list', { ...good, remittance_information: 'TEXT' }],
    ['whose text holds something else', { ...good, remittance_information: ['TEXT', { toString: null }] }],
    ['whose other party has no text for a name', { ...good, creditor: { name: { first: 'JANE' } } }],
    ['whose reference is no text', { ...good, entry_reference: 12 }],
  ])('leaves aside one %s, and keeps the others', (_what, bad) => {
    const { transactions, unreadable } = readAnswer([good, bad, good]);
    expect(transactions).toEqual([good, good]);
    expect(unreadable).toHaveLength(1);
  });

  it.each([
    ['no day', undefined],
    ['an empty day', ''],
    ['a day written otherwise', '10/12/2026'],
    ['a number', 20261210],
    ['a day no month has', '2026-02-30'],
    ['a month no year has', '2026-13-01'],
    ['a day before any Wealthfolio takes', '0001-01-01'],
    ['a time without its zone', '2026-12-10T08:00:00'],
    ['a time no day has', '2026-12-10T25:00:00Z'],
  ])('leaves aside one with %s, which Wealthfolio would refuse with the whole account', (_what, booking_date) => {
    const { transactions, unreadable } = readAnswer([good, { ...good, booking_date }]);
    expect(transactions).toEqual([good]);
    expect(unreadable).toEqual([undefined]);
  });

  it.each(['five', '', ' ', '1,50', '1 500.00', '1,500.00', 'NaN', 'Infinity', '1e999', NaN, Infinity])(
    'leaves aside one whose amount is no number: %j',
    (amount) => {
      const bad = { ...good, transaction_amount: { amount, currency: 'EUR' } };
      expect(readAnswer([good, bad])).toEqual({ transactions: [good], unreadable: ['2026-12-10'] });
    },
  );

  it('tells the day of one left aside, when it has one', () => {
    const bad = { ...good, transaction_amount: undefined };
    expect(readAnswer([bad, { ...bad, booking_date: '2026-12-10T08:00:00Z' }]).unreadable).toEqual([
      '2026-12-10',
      '2026-12-10',
    ]);
  });

  it('says nothing of one without a day that the bank does not call booked: it is still to come', () => {
    const pending = { ...good, booking_date: null, status: 'PDNG' };
    expect(readAnswer([pending, good])).toEqual({ transactions: [good], unreadable: [] });
    expect(readAnswer([{ ...pending, status: 'BOOK' }]).unreadable).toHaveLength(1);
    expect(readAnswer([{ ...pending, status: null }]).unreadable).toHaveLength(1);
    // With a day, it is read as any other.
    expect(readAnswer([{ ...pending, booking_date: '2026-12-10' }]).transactions).toHaveLength(1);
  });
});

describe('amountOf', () => {
  it.each([
    ['12.50', 12.5],
    ['-3.00', 3],
    ['+3', 3],
    [' 4.20 ', 4.2],
    ['.5', 0.5],
    ['0.00', 0],
    [7, 7],
    [-7.5, 7.5],
  ])('reads %j as an amount without its sign, as the direction is told apart', (amount, read) => {
    const { transactions } = readAnswer([{ ...good, transaction_amount: { amount, currency: 'EUR' } }]);
    expect(transactions.map(amountOf)).toEqual([read]);
  });
});
