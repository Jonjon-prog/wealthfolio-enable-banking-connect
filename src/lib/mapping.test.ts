import { describe, expect, it } from 'vitest';
import type { BankTransaction } from './bank-transaction';
import { mapEntry, mapTransactions } from './mapping';
import { toEntryRows } from './entries';
import type { Rewrite } from './rewrite';

const base: BankTransaction = {
  entry_reference: 'ref-1',
  transaction_amount: { amount: '12.50', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-11-20',
  creditor: { name: 'Boulangerie' },
  remittance_information: ['CB BOULANGERIE', '20/11'],
};

describe('mapTransactions', () => {
  it('maps a debit to a WITHDRAWAL with the text of the bank as description and the other party as payee', () => {
    const [row] = mapTransactions('wf-1', [base]);

    expect(row).toMatchObject({
      accountId: 'wf-1',
      activityType: 'WITHDRAWAL',
      amount: 12.5,
      currency: 'EUR',
      date: '2026-11-20T10:00:00Z',
      sourceRecordId: 'ref-1',
      payee: 'Boulangerie',
      description: 'CB BOULANGERIE 20/11',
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
    expect(row.payee).toBe('Employer');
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

  it.each([
    ['Pacific/Honolulu', '2026-11-20'],
    ['America/Los_Angeles', '2026-11-20'],
    ['Europe/Paris', '2026-11-20'],
    ['Asia/Tokyo', '2026-11-20'],
    ['Pacific/Fiji', '2026-11-20'],
    // Winter, then summer.
    ['Pacific/Auckland', '2026-07-20'],
    ['Pacific/Auckland', '2026-12-20'],
    ['Pacific/Chatham', '2026-12-20'],
  ])('dates each row at an hour of UTC that keeps the day of the bank in %s, on %s', (timeZone, day) => {
    const [row] = mapTransactions('w', [{ ...base, booking_date: day }]);
    expect(new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(row.date as string))).toBe(day);
  });

  it('keeps the time of the bank when it gives one', () => {
    const [row] = mapTransactions('w', [{ ...base, booking_date: '2026-11-20T23:30:00+13:00' }]);
    expect(row.date).toBe('2026-11-20T23:30:00+13:00');
  });

  it('falls back to value_date when booking_date is missing', () => {
    const [row] = mapTransactions('w', [{ ...base, booking_date: undefined, value_date: '2026-11-19' }]);
    expect(row.date).toBe('2026-11-19T10:00:00Z');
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

describe('the texts of an imported row', () => {
  const texts = (more: Partial<BankTransaction>, rules: Rewrite[] = []) => {
    const [{ payee, description }] = mapTransactions('w', [{ ...base, ...more }], rules);
    return { payee, description };
  };

  it("leaves the note to the user: Wealthfolio keeps `comment` for the user's own", () => {
    expect(mapTransactions('w', [base])[0]).not.toHaveProperty('comment');
  });

  it('sends no payee when the bank names nobody, and never looks for one in the text', () => {
    for (const creditor of [undefined, null, {}, { name: '' }, { name: '  ' }]) {
      const [row] = mapTransactions('w', [{ ...base, creditor }]);
      expect(row).not.toHaveProperty('payee');
      expect(row.description).toBe('CB BOULANGERIE 20/11');
    }
  });

  it('takes the other party, never the one on the side of the account', () => {
    const both = { creditor: { name: 'Shop' }, debtor: { name: 'Jane Doe' } };
    expect(texts(both).payee).toBe('Shop');
    expect(texts({ ...both, credit_debit_indicator: 'CRDT' }).payee).toBe('Jane Doe');
    expect(texts({ creditor: undefined, debtor: { name: 'Jane Doe' } }).payee).toBeUndefined();
  });

  it('describes a transaction without a text by the name, as the Activities page shows no payee', () => {
    for (const remittance_information of [undefined, null, [], [''], [' ', '']]) {
      expect(texts({ remittance_information })).toEqual({ payee: 'Boulangerie', description: 'Boulangerie' });
    }
    expect(texts({}, [{ pattern: '.+', replacement: '' }]).description).toBe('Boulangerie');
  });

  it('sends neither field when the bank gives neither, or when the rules empty the text', () => {
    const [bare] = mapTransactions('w', [{ ...base, creditor: undefined, remittance_information: [' '] }]);
    expect(bare).not.toHaveProperty('payee');
    expect(bare).not.toHaveProperty('description');
    const [emptied] = mapTransactions('w', [{ ...base, creditor: null }], [{ pattern: '.+', replacement: ' ' }]);
    expect(emptied).not.toHaveProperty('description');
  });

  it('cuts a name past the 200 characters Wealthfolio takes, which would refuse the whole import', () => {
    const cut = (name: string) => texts({ creditor: { name } }).payee;
    expect(cut('n'.repeat(200))).toBe('n'.repeat(200));
    expect(cut('n'.repeat(201))).toBe('n'.repeat(200));
    expect(cut(`  ${'n'.repeat(200)}  `)).toBe('n'.repeat(200));
    expect(cut(`${'n'.repeat(199)} and more`)).toBe('n'.repeat(199));
    // Counted as Wealthfolio does, by character and not by UTF-16 unit, so an emoji is never cut in two.
    expect(cut('🥖'.repeat(201))).toBe('🥖'.repeat(200));
  });

  it('keeps the whole name in the raw transaction', () => {
    const long = { ...base, creditor: { name: 'n'.repeat(300) } };
    expect(mapTransactions('w', [long])[0].metadata?.raw).toEqual(long);
  });
});

describe('the record id, which tells a transaction already imported', () => {
  const ids = (transactions: BankTransaction[], rules?: Rewrite[]) =>
    mapTransactions('w', transactions, rules).map((row) => row.sourceRecordId);
  const unreferenced: BankTransaction = { ...base, entry_reference: undefined };

  // Written out, as versions up to 2.0 stored them: another id would import everything twice.
  it('is the one the versions that joined both texts in the note stored', () => {
    const spaced = { ...unreferenced, creditor: { name: ' Shop ' }, remittance_information: ['A ', ' B'] };
    const long = { ...unreferenced, creditor: { name: 'n'.repeat(201) } };
    const nameless = { ...unreferenced, creditor: null, remittance_information: null };
    expect(ids([base, base, unreferenced, unreferenced, spaced, long, nameless])).toEqual([
      'ref-1',
      'ref-1#1',
      'h:2026-11-20|DBIT|12.50|EUR|Boulangerie|CB BOULANGERIE 20/11#0',
      'h:2026-11-20|DBIT|12.50|EUR|Boulangerie|CB BOULANGERIE 20/11#1',
      'h:2026-11-20|DBIT|12.50|EUR| Shop |A   B#0',
      `h:2026-11-20|DBIT|12.50|EUR|${'n'.repeat(201)}|CB BOULANGERIE 20/11#0`,
      'h:2026-11-20|DBIT|12.50|EUR||#0',
    ]);
  });

  it('does not depend on the rules', () => {
    const rules = [{ pattern: '.+', replacement: '' }];
    expect(ids([base, unreferenced], rules)).toEqual(ids([base, unreferenced]));
  });

  it('tells apart two transactions alike in everything but their reference', () => {
    expect(ids([base, { ...base, entry_reference: 'ref-2' }])).toEqual(['ref-1', 'ref-2']);
  });
});

describe('mapEntry', () => {
  it('gives a transaction imported alone the id a sync gives it, the second of two identical ones included', () => {
    const twins = [
      { ...base, entry_reference: undefined },
      { ...base, entry_reference: undefined },
    ];
    const synced = mapTransactions('wf-1', twins);
    const alone = toEntryRows('u1', twins, []).flatMap((row) => mapEntry('wf-1', row));
    expect(alone).toEqual(synced);
    expect(alone[0].sourceRecordId).not.toBe(alone[1].sourceRecordId);
  });

  it('writes the texts and the type a sync would', () => {
    const credit = { ...base, credit_debit_indicator: 'CRDT' as const };
    const rules = [{ pattern: '^CB ', replacement: '' }];
    const [row] = toEntryRows('u1', [credit], [], 'CREDIT_CARD');
    expect(mapEntry('wf-1', row, rules, 'CREDIT_CARD')).toEqual(
      mapTransactions('wf-1', [credit], rules, 'CREDIT_CARD'),
    );
  });
});
