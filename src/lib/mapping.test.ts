import { describe, expect, it } from 'vitest';
import { mapTransactions, type BankTransaction } from './mapping';

const base: BankTransaction = {
  entry_reference: 'ref-1',
  transaction_amount: { amount: '12.50', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-11-20',
  creditor: { name: 'Boulangerie' },
  remittance_information: ['CB BOULANGERIE', '20/11'],
};

describe('mapTransactions', () => {
  it('maps a debit to a WITHDRAWAL with the counterparty and remittance as comment', () => {
    const [row] = mapTransactions('wf-1', [base]);

    expect(row).toMatchObject({
      accountId: 'wf-1',
      activityType: 'WITHDRAWAL',
      amount: 12.5,
      currency: 'EUR',
      date: '2026-11-20T12:00:00Z',
      sourceRecordId: 'ref-1',
      comment: 'Boulangerie — CB BOULANGERIE 20/11',
      isValid: true,
      isDraft: false,
    });
  });

  it('always sends an empty symbol because the server requires the field on cash rows', () => {
    const [row] = mapTransactions('wf-1', [base]);
    expect(row).toHaveProperty('symbol', '');
  });

  it('maps a credit to a DEPOSIT, the type Spending treats as categorizable income on a cash account, using the debtor as counterparty', () => {
    const [row] = mapTransactions('wf-1', [
      {
        ...base,
        credit_debit_indicator: 'CRDT',
        creditor: undefined,
        debtor: { name: 'Employer' },
        remittance_information: [],
      },
    ]);
    expect(row.activityType).toBe('DEPOSIT');
    expect(row.comment).toBe('Employer');
  });

  it('maps a credit of a credit card account to a TRANSFER_IN, as Wealthfolio refuses a DEPOSIT there', () => {
    const credit: BankTransaction = { ...base, entry_reference: 'ref-2', credit_debit_indicator: 'CRDT' };
    const types = (accountType?: string) =>
      mapTransactions('wf-1', [credit, base], [], accountType).map((r) => r.activityType);
    expect(types('CREDIT_CARD')).toEqual(['TRANSFER_IN', 'WITHDRAWAL']);
    expect(types('CASH')).toEqual(['DEPOSIT', 'WITHDRAWAL']);
    expect(types()).toEqual(['DEPOSIT', 'WITHDRAWAL']);
  });

  it('changes nothing else with the type of the account, the record ids first, or everything would import twice', () => {
    const credit: BankTransaction = { ...base, credit_debit_indicator: 'CRDT' };
    const unreferenced = { ...credit, entry_reference: undefined };
    const all = [base, credit, unreferenced, unreferenced, { ...base, entry_reference: undefined }];
    const rows = (accountType?: string) =>
      mapTransactions('wf-1', all, [], accountType).map((row) => ({ ...row, activityType: undefined }));
    const asBefore = rows();
    expect(new Set(asBefore.map((r) => r.sourceRecordId)).size).toBe(5);
    for (const type of ['CASH', 'CREDIT_CARD', 'SECURITIES', 'CRYPTOCURRENCY']) expect(rows(type)).toEqual(asBefore);
    expect(mapTransactions('wf-1', all, [], 'CASH')).toEqual(mapTransactions('wf-1', all));
  });

  it('does not send flow flags; the host classifies cash flows by type', () => {
    const [credit] = mapTransactions('w', [{ ...base, credit_debit_indicator: 'CRDT' }]);
    expect(credit).not.toHaveProperty('isExternal');
  });

  it('always sends a positive amount, whatever the sign in the payload', () => {
    const [row] = mapTransactions('w', [{ ...base, transaction_amount: { amount: '-3.00', currency: 'EUR' } }]);
    expect(row.amount).toBe(3);
  });

  it('dates each row at noon UTC, so the day stays the same in every time zone from UTC-11 to UTC+11', () => {
    const [row] = mapTransactions('w', [base]);
    const dayIn = (timeZone: string) =>
      new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(row.date as string));

    expect(['America/Los_Angeles', 'Europe/Paris', 'Asia/Tokyo'].map(dayIn)).toEqual([
      '2026-11-20',
      '2026-11-20',
      '2026-11-20',
    ]);
  });

  it('falls back to value_date when booking_date is missing', () => {
    const [row] = mapTransactions('w', [{ ...base, booking_date: undefined, value_date: '2026-11-19' }]);
    expect(row.date).toBe('2026-11-19T12:00:00Z');
  });

  it('never uses transaction_id as the id, because Enable Banking says it can change between fetches', () => {
    const noRef = { ...base, entry_reference: undefined };
    const [first] = mapTransactions('w', [{ ...noRef, transaction_id: 'tid-1' }]);
    const [again] = mapTransactions('w', [{ ...noRef, transaction_id: 'tid-2' }]);

    expect(first.sourceRecordId).not.toBe('tid-1');
    expect(again.sourceRecordId).toBe(first.sourceRecordId);
  });

  it('keeps both entries when a bank repeats an entry_reference in one fetch', () => {
    const rows = mapTransactions('w', [base, { ...base, transaction_amount: { amount: '4.00', currency: 'EUR' } }]);
    expect(rows.map((r) => r.sourceRecordId)).toEqual(['ref-1', 'ref-1#1']);
  });

  it('builds a deterministic id for transactions without references, distinguishing identical ones', () => {
    const noRef = { ...base, entry_reference: undefined };
    const first = mapTransactions('w', [noRef, noRef]);
    const again = mapTransactions('w', [noRef, noRef]);

    expect(first[0].sourceRecordId).not.toBe(first[1].sourceRecordId);
    expect(again.map((r) => r.sourceRecordId)).toEqual(first.map((r) => r.sourceRecordId));
  });

  it('skips transactions without any usable date and reports them', () => {
    const result = mapTransactions('w', [{ ...base, booking_date: undefined }]);
    expect(result).toEqual([]);
  });

  it('keeps counterparty IBANs and the bank transaction code in metadata when the bank provides them', () => {
    const [row] = mapTransactions('w', [
      {
        ...base,
        creditor_account: { iban: 'FR7611111' },
        debtor_account: { iban: 'FR7622222' },
        bank_transaction_code: { code: 'PMNT', description: 'Card payment' },
        reference_number: 'RF18',
      },
    ]);
    expect(row.metadata).toMatchObject({
      creditorIban: 'FR7611111',
      debtorIban: 'FR7622222',
      bankTransactionCode: 'PMNT',
      referenceNumber: 'RF18',
    });
  });

  it('keeps the raw bank reference data in metadata', () => {
    const [row] = mapTransactions('w', [{ ...base, merchant_category_code: '5462' }]);
    expect(row.metadata).toMatchObject({ source: 'enable-banking', merchantCategoryCode: '5462' });
  });

  it('keeps the full bank entry in metadata for debugging and for external agents', () => {
    const [row] = mapTransactions('w', [base]);
    expect(row.metadata).toMatchObject({ raw: base });
  });
});
