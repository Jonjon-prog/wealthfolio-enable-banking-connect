import { describe, expect, it } from 'vitest';
import { activityTypeLabel, importedRefs, legacyRefs, summarizeEntries, toEntryRows, wouldBeLabel } from './entries';
import { formatEnglish } from './message';
import type { BankTransaction } from './mapping';

const tx = (ref: string | undefined, amount: string, indicator: 'DBIT' | 'CRDT' = 'DBIT'): BankTransaction => ({
  entry_reference: ref,
  transaction_amount: { amount, currency: 'EUR' },
  credit_debit_indicator: indicator,
  booking_date: '2026-11-26',
  remittance_information: ['CARD PAYMENT 1234 COFFEE SHOP'],
});

describe('wouldBeLabel', () => {
  const label = (activityType: 'DEPOSIT' | 'WITHDRAWAL', linked: boolean, accountType?: string) => {
    const wording = wouldBeLabel({ activityType, linked, accountType });
    return wording && formatEnglish(wording);
  };

  it('says nothing of a credit whose linked account may be a card, its type unknown', () => {
    expect(label('DEPOSIT', true)).toBeUndefined();
  });

  it('says it for a debit, a known account and an account not linked', () => {
    expect(label('WITHDRAWAL', true)).toBe('Withdrawal');
    expect(label('DEPOSIT', true, 'CASH')).toBe('Deposit');
    expect(label('DEPOSIT', false)).toBe('Deposit');
  });
});

describe('importedRefs', () => {
  it('collects the bank references of activities this addon imported, without the host prefix', () => {
    const refs = importedRefs([
      { sourceRecordId: 'addon:enable-banking-connect:111' },
      { sourceRecordId: 'addon:other-addon:222' },
      { sourceRecordId: undefined },
      { sourceRecordId: 'csv:333' },
    ]);
    expect([...refs]).toEqual(['111']);
  });

  it('also counts the entries imported under the former id, so they show as imported', () => {
    const refs = importedRefs([
      { sourceRecordId: 'addon:enable-banking-sync:111' },
      { sourceRecordId: 'addon:enable-banking-connect:222' },
    ]);
    expect([...refs]).toEqual(['111', '222']);
  });
});

describe('legacyRefs', () => {
  it('reads the references stored under the former id, in this addon’s format', () => {
    const refs = legacyRefs([
      { sourceRecordId: 'addon:enable-banking-sync:111' },
      { sourceRecordId: 'addon:enable-banking-sync:h:2026-11-26|DBIT|5.00|EUR||COFFEE#0' },
      { sourceRecordId: 'addon:enable-banking-connect:333' },
      { sourceRecordId: 'addon:other-addon:444' },
      {},
    ]);
    expect([...refs]).toEqual(['111', 'h:2026-11-26|DBIT|5.00|EUR||COFFEE#0']);
  });

  it('reads the bank reference out of the other Enable Banking Sync addon’s format', () => {
    const refs = legacyRefs([
      { sourceRecordId: 'addon:enable-banking-sync:ref:ABC123|2026-11-26|-5.00' },
      { sourceRecordId: 'addon:enable-banking-sync:fp:0a1b2c:1' },
    ]);
    expect([...refs]).toEqual(['ABC123', 'fp:0a1b2c:1']);
  });
});

describe('toEntryRows', () => {
  it('marks entries imported or not by their bank reference and signs the amount', () => {
    const rows = toEntryRows('u1', [tx('111', '43.60'), tx('222', '157.35', 'CRDT')], new Set(['111']));

    expect(rows.map((r) => [r.ref, r.status, r.amount])).toEqual([
      ['111', 'imported', -43.6],
      ['222', 'not-imported', 157.35],
    ]);
  });

  it('tells the type the importer would give each entry on its account', () => {
    const credit = { ...tx('222', '1.00'), credit_debit_indicator: 'CRDT' as const };
    const debit = { ...tx('111', '1.00'), credit_debit_indicator: 'DBIT' as const };
    const types = (accountType?: string) =>
      toEntryRows('u1', [debit, credit], new Set(), accountType).map((r) => r.activityType);
    expect(types('CREDIT_CARD')).toEqual(['WITHDRAWAL', 'TRANSFER_IN']);
    expect(types('CASH')).toEqual(['WITHDRAWAL', 'DEPOSIT']);
    expect(types()).toEqual(['WITHDRAWAL', 'DEPOSIT']);
  });

  it('keeps the untouched raw entry for the debug view', () => {
    const t = tx('111', '1.00');
    expect(toEntryRows('u1', [t], new Set())[0].raw).toBe(t);
  });

  it('uses the same fallback id as the importer for entries without a reference', () => {
    const rows = toEntryRows('u1', [tx(undefined, '5.00'), tx(undefined, '5.00')], new Set());
    expect(rows[0].ref).not.toBe(rows[1].ref);
    expect(rows[0].ref.startsWith('h:')).toBe(true);
  });

  it('skips entries with no usable date, as the importer does', () => {
    expect(toEntryRows('u1', [{ ...tx('1', '1.00'), booking_date: undefined }], new Set())).toEqual([]);
  });
});

describe('summarizeEntries', () => {
  it('counts per status', () => {
    const rows = toEntryRows('u', [tx('1', '1.00'), tx('2', '1.00'), tx('3', '1.00')], new Set(['1', '2']));
    expect(summarizeEntries(rows)).toEqual({ all: 3, imported: 2, 'not-imported': 1 });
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
    expect(named('FEE')).toBe('FEE');
    expect(formatEnglish(activityTypeLabel('DEPOSIT', 'CASH'))).toBe('Deposit');
    expect(activityTypeLabel('CREDIT', 'CASH')).toBe('CREDIT');
  });

  it('shows any other type as Wealthfolio stores it', () => {
    expect(activityTypeLabel('TRANSFER_IN')).toBe('TRANSFER_IN');
  });
});
