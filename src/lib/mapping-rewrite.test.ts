import { describe, expect, it } from 'vitest';
import type { BankTransaction } from './bank-transaction';
import { mapTransactions } from './mapping';

const tx = (remittance: string): BankTransaction => ({
  entry_reference: 'ref-1',
  transaction_amount: { amount: '12.50', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-11-25',
  creditor: { name: 'BOULANGERIE' },
  remittance_information: [remittance],
});

describe('mapTransactions with rewrite rules', () => {
  it('rewrites the description with the rules', () => {
    const [row] = mapTransactions(
      'wf',
      [tx('PAIEMENT PAR CARTE X3480 25/11 PARIS')],
      [
        { pattern: 'PAIEMENT PAR CARTE', replacement: '' },
        { pattern: 'X\\d{4}', replacement: '' },
        { pattern: '\\d{2}/\\d{2}', replacement: '' },
      ],
    );
    expect(row.description).toBe('PARIS');
  });

  it('keeps the original text in the metadata and the record id unchanged', () => {
    const rules = [{ pattern: 'CARTE', replacement: 'CB' }];
    const [plain] = mapTransactions('wf', [tx('PAIEMENT PAR CARTE')]);
    const [rewritten] = mapTransactions('wf', [tx('PAIEMENT PAR CARTE')], rules);

    expect(rewritten.description).toBe('PAIEMENT PAR CB');
    expect(rewritten.sourceRecordId).toBe(plain.sourceRecordId);
    expect(rewritten.metadata?.raw).toEqual(plain.metadata?.raw);
  });

  it('never changes the payee, whose name is how Wealthfolio finds it again', () => {
    const [row] = mapTransactions('wf', [tx('PAIEMENT')], [{ pattern: 'BOULANGERIE|PAIEMENT', replacement: 'x' }]);
    expect(row).toMatchObject({ payee: 'BOULANGERIE', description: 'x' });
    const [emptied] = mapTransactions('wf', [tx('PAIEMENT')], [{ pattern: '.+', replacement: '' }]);
    expect(emptied).toMatchObject({ payee: 'BOULANGERIE', description: 'BOULANGERIE' });
  });

  it('changes nothing without rules', () => {
    const [row] = mapTransactions('wf', [tx('PAIEMENT PAR CARTE')]);
    expect(row.description).toBe('PAIEMENT PAR CARTE');
  });
});
