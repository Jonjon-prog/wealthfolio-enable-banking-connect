import { describe, expect, it } from 'vitest';
import { former } from '../test-utils/wealthfolio';
import { activityTypeLabel, toEntryRows } from './entries';
import { formatEnglish } from './message';
import type { BankTransaction } from './bank-transaction';

const tx = (ref: string | undefined, amount: string, indicator: 'DBIT' | 'CRDT' = 'DBIT'): BankTransaction => ({
  entry_reference: ref,
  transaction_amount: { amount, currency: 'EUR' },
  credit_debit_indicator: indicator,
  booking_date: '2026-11-26',
  remittance_information: ['CARD PAYMENT 1234 COFFEE SHOP'],
});

describe('toEntryRows', () => {
  it('marks entries imported or not by their bank reference and signs the amount', () => {
    const rows = toEntryRows(
      'u1',
      [tx('111', '43.60'), tx('222', '157.35', 'CRDT')],
      [{ sourceRecordId: 'addon:enable-banking-connect:111' }],
    );

    expect(rows.map((r) => [r.ref, r.status, r.amount])).toEqual([
      ['111', 'imported', -43.6],
      ['222', 'not-imported', 157.35],
    ]);
  });

  it('tells the type the importer would give each entry on its account', () => {
    const credit = { ...tx('222', '1.00'), credit_debit_indicator: 'CRDT' as const };
    const debit = { ...tx('111', '1.00'), credit_debit_indicator: 'DBIT' as const };
    const types = (accountType?: string) =>
      toEntryRows('u1', [debit, credit], [], accountType).map((r) => r.activityType);
    expect(types('CREDIT_CARD')).toEqual(['WITHDRAWAL', 'TRANSFER_IN']);
    expect(types('CASH')).toEqual(['WITHDRAWAL', 'DEPOSIT']);
    expect(types()).toEqual(['WITHDRAWAL', 'DEPOSIT']);
  });

  it('keeps the untouched raw entry for the debug view', () => {
    const t = tx('111', '1.00');
    expect(toEntryRows('u1', [t], [])[0].raw).toBe(t);
  });

  it('uses the same fallback id as the importer for entries without a reference', () => {
    const rows = toEntryRows('u1', [tx(undefined, '5.00'), tx(undefined, '5.00')], []);
    expect(rows[0].ref).not.toBe(rows[1].ref);
    expect(rows[0].ref.startsWith('h:')).toBe(true);
  });
});

/** An activity as Wealthfolio hands it back, with the bank's transaction an import kept. */
const stored = (id: string, raw?: BankTransaction, addon = 'enable-banking-connect') => ({
  id: `act-${id}`,
  sourceRecordId: `addon:${addon}:${id}`,
  ...(raw && { metadata: JSON.stringify({ addons: { 'enable-banking-connect': { raw } } }) }),
});

describe('toEntryRows: what Wealthfolio holds', () => {
  const read = (transactions: BankTransaction[], activities: ReturnType<typeof stored>[]) =>
    toEntryRows('u1', transactions, activities).map((r) => [r.ref, r.activity?.id]);

  it('counts what this addon imported, under its id or its former one, and no other', () => {
    const activities = [
      stored('111'),
      stored('222', undefined, 'other-addon'),
      stored('333', undefined, 'enable-banking-sync'),
      stored('ref:444|2026-11-26|-1.00', undefined, 'enable-banking-sync'),
      { id: 'csv', sourceRecordId: 'csv:555' },
      { id: 'none', sourceRecordId: undefined },
    ];
    const rows = ['111', '222', '333', '444', '555'].map((ref) => tx(ref, '1.00'));
    expect(toEntryRows('u1', rows, activities).map((r) => r.status)).toEqual([
      'imported',
      'not-imported',
      'imported',
      'imported',
      'not-imported',
    ]);
  });

  it('gives each line a ref of its own, even where the other addon’s ids name one reference', () => {
    const [first, second] = [tx('R', '1.00'), { ...tx('R', '2.00'), booking_date: '2026-11-20' }];
    const activities = [
      stored('ref:R|2026-11-26|-1.00', undefined, 'enable-banking-sync'),
      stored('ref:R|2026-11-20|-2.00', undefined, 'enable-banking-sync'),
    ];
    const rows = toEntryRows('u1', [first, second, tx('R', '3.00')], activities);
    expect(rows.map((r) => r.status)).toEqual(['imported', 'imported', 'not-imported']);
    expect(new Set(rows.map((r) => r.ref)).size).toBe(3);
    // The line stays the same once its transaction is imported, or it would close.
    const [before] = toEntryRows('u1', [first], []);
    const [after] = toEntryRows('u1', [first], [stored('R', first)]);
    expect(after.ref).toBe(before.ref);
  });

  it('counts what 1.x imported under a transaction_id, which is no reference of the bank', () => {
    const given: BankTransaction = { ...tx(undefined, '1.00'), transaction_id: 'T1' };
    const activity = former(given, 'wf-1');
    const [again, alike] = toEntryRows('u1', [given, { ...given, transaction_id: 'T2' }], [activity]);
    expect(again).toMatchObject({ status: 'imported', activity, ref: activity.sourceRecordId });
    expect(again).not.toHaveProperty('reference');
    expect(alike.status).toBe('not-imported');
    expect(alike.ref).toMatch(/^h:.*#1$/);
  });

  it('gives the reference of the bank alone, never the id computed in its place', () => {
    const [with_, without] = toEntryRows('u1', [tx('111', '1.00'), tx(undefined, '2.00')], []);
    expect(with_.reference).toBe('111');
    expect(without).not.toHaveProperty('reference');
  });

  // The list of 30 days gives the first number to a transaction a sync of the whole history counts second.
  it('is not taken in by a reference the bank gave to an older transaction', () => {
    const older = { ...tx('R', '5.00'), booking_date: '2026-01-10' };
    const recent = tx('R', '9.00');
    expect(read([recent], [stored('R', older)])).toEqual([['R#1', undefined]]);
    expect(read([recent], [stored('R', older), stored('R#1', recent)])).toEqual([['R#1', 'act-R#1']]);
  });

  it('knows a transaction whose day the bank corrected, never another month’s nor one repeated', () => {
    const imported = tx('R', '5.00');
    const on = (booking_date: string) => ({ ...imported, booking_date });
    expect(read([on('2026-12-06')], [stored('R', imported)])).toEqual([['R', 'act-R']]);
    expect(read([on('2026-12-07')], [stored('R', imported)])).toEqual([['R#1', undefined]]);
    expect(
      read([{ ...on('2026-11-27'), transaction_amount: { amount: '6.00', currency: 'EUR' } }], [stored('R', imported)]),
    ).toEqual([['R#1', undefined]]);
    expect(read([on('2026-12-01')], [stored('R', imported), stored('R#1', on('2026-12-01'))])).toEqual([
      ['R#1', 'act-R#1'],
    ]);
    // The bank gives that reference twice: the day alone tells which one is in Wealthfolio.
    expect(read([on('2026-11-28'), imported], [stored('R', imported)])).toEqual([
      ['R#1', undefined],
      ['R', 'act-R'],
    ]);
  });

  it('doubts a transaction that may be one imported before the list starts, its day corrected since', () => {
    const imported = { ...tx('R', '5.00'), booking_date: '2026-11-26' };
    const other = { ...tx('R', '7.00'), booking_date: '2026-11-25' };
    const corrected = { ...imported, booking_date: '2026-12-02' };
    const held = [stored('R', imported), stored('R#1', other)];
    const doubts = (transactions: BankTransaction[], activities = held) =>
      toEntryRows('u1', transactions, activities).map((r) => [r.status, r.doubt ?? false]);

    expect(doubts([corrected])).toEqual([['not-imported', true]]);
    // A list that goes back to the former day tells: the bank gives it no more, or still does.
    const before = { ...tx('S', '1.00'), booking_date: '2026-11-20' };
    expect(doubts([corrected, before])[0]).toEqual(['imported', false]);
    expect(doubts([corrected, imported])[0]).toEqual(['not-imported', false]);
    // Another amount, or a day too far, is another transaction.
    expect(doubts([{ ...corrected, transaction_amount: { amount: '6.00', currency: 'EUR' } }])).toEqual([
      ['not-imported', false],
    ]);
    expect(doubts([{ ...corrected, booking_date: '2026-12-07' }])).toEqual([['not-imported', false]]);
  });

  it('takes a reference the bank ends with a number of its own for no other', () => {
    const own = tx('R#1', '5.00');
    expect(read([own], [stored('R#1', own)])).toEqual([['R#1', 'act-R#1']]);
    expect(read([tx('R', '5.00')], [stored('R#1', own)])).toEqual([['R', undefined]]);
    // Numbered by the addon: the bank gave it as `R`.
    expect(read([tx('R', '5.00')], [stored('R#1', tx('R', '5.00'))])).toEqual([['R#1', 'act-R#1']]);
  });

  it('gives each of two alike under one reference its own activity', () => {
    const twin = tx('R', '5.00');
    expect(read([twin, { ...twin }], [stored('R', twin), stored('R#1', twin)])).toEqual([
      ['R', 'act-R'],
      ['R#1', 'act-R#1'],
    ]);
    expect(read([twin, { ...twin }], [stored('R', twin)])).toEqual([
      ['R', 'act-R'],
      ['R#1', undefined],
    ]);
  });

  it('trusts the id alone where the activity kept nothing of the bank', () => {
    expect(read([tx('R', '9.00')], [stored('R')])).toEqual([['R', 'act-R']]);
    expect(read([tx('R', '9.00')], [{ ...stored('R'), metadata: 'not json' }])).toEqual([['R', 'act-R']]);
  });

  it('tells the direction apart, and not how the amount is written', () => {
    const debit = tx('R', '9.00');
    expect(read([{ ...debit, credit_debit_indicator: 'CRDT' }], [stored('R', debit)])).toEqual([['R#1', undefined]]);
    expect(read([tx('R', '9')], [stored('R', debit)])).toEqual([['R', 'act-R']]);
  });
});

describe('activityTypeLabel', () => {
  it('names the types the addon imports, as Wealthfolio does', () => {
    expect(formatEnglish(activityTypeLabel('DEPOSIT'))).toBe('Deposit');
    expect(formatEnglish(activityTypeLabel('WITHDRAWAL'))).toBe('Withdrawal');
  });

  it('names them on a credit card as Wealthfolio does there', () => {
    const named = (type: string) => formatEnglish(activityTypeLabel(type, 'CREDIT_CARD'));
    expect(named('WITHDRAWAL')).toBe('Purchase');
    expect(named('TRANSFER_IN')).toBe('Payment');
    expect(named('CREDIT')).toBe('Refund');
    expect(named('FEE')).toBe('Fee');
  });

  it('names those the user corrects an imported one to', () => {
    const named = (type: string) => formatEnglish(activityTypeLabel(type, 'CASH'));
    expect(['TRANSFER_IN', 'TRANSFER_OUT', 'INTEREST', 'DIVIDEND', 'FEE', 'TAX', 'CREDIT'].map(named)).toEqual([
      'Transfer In',
      'Transfer Out',
      'Interest',
      'Dividend',
      'Fee',
      'Tax',
      'Credit',
    ]);
  });

  it('shows any other type as Wealthfolio stores it', () => {
    expect(activityTypeLabel('SPLIT')).toBe('SPLIT');
    expect(activityTypeLabel('toString')).toBe('toString');
  });
});
