import { describe, expect, it } from 'vitest';
import { SOURCE_PREFIX } from './addon-id';
import { mapTransactions, type BankTransaction } from './mapping';
import { recentBankTexts, rewriteBankText } from './rewrite-preview';

const tx = (reference: string, text: string, more: Partial<BankTransaction> = {}): BankTransaction => ({
  entry_reference: reference,
  transaction_amount: { amount: '10.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-01',
  remittance_information: [text],
  ...more,
});
/** An activity as the host returns it once this addon imported `raw`. */
const activity = (raw: unknown, date = '2026-12-01T12:00:00Z', source = SOURCE_PREFIX) => ({
  sourceRecordId: `${source}ref`,
  date,
  metadata: { source: 'enable-banking', raw },
});

describe('recentBankTexts', () => {
  it("reads the bank's own texts, newest first, four at most", () => {
    const list = [1, 5, 3, 2, 4].map((d) => activity(tx(`r${d}`, `TEXT ${d}`), `2026-12-0${d}T12:00:00Z`));
    expect(recentBankTexts(list).map((t) => t.remittance)).toEqual(['TEXT 5', 'TEXT 4', 'TEXT 3', 'TEXT 2']);
  });

  it('reads dates given as Date objects too, as an older host does', () => {
    const list = [
      { ...activity(tx('a', 'OLD')), date: new Date('2026-12-01') },
      { ...activity(tx('b', 'NEW')), date: new Date('2026-12-02') },
    ];
    expect(recentBankTexts(list).map((t) => t.remittance)).toEqual(['NEW', 'OLD']);
  });

  it('shows a text once, so a repeated payment leaves room for others', () => {
    const list = [activity(tx('a', 'RENT')), activity(tx('b', 'RENT')), activity(tx('c', 'SALARY'))];
    expect(recentBankTexts(list).map((t) => t.remittance)).toEqual(['RENT', 'SALARY']);
  });

  it("leaves out the user's own activities, and what holds no readable text", () => {
    const list = [
      activity(tx('a', 'MANUAL'), undefined, 'addon:other:'),
      { sourceRecordId: undefined, date: '2026-12-01', metadata: { raw: tx('b', 'CSV') } },
      { sourceRecordId: `${SOURCE_PREFIX}x`, date: '2026-12-01' },
      activity(null),
      activity('text'),
      activity({ remittance_information: 'not a list' }),
      activity({ remittance_information: [3, null] }),
      activity(tx('c', '   ')),
    ];
    expect(recentBankTexts(list)).toEqual([]);
  });

  it("reads the host's activities as Wealthfolio keeps them, under the addon's own name, as an object or as text", () => {
    const namespaced = (raw: unknown, ref: string) => ({
      sourceRecordId: `${SOURCE_PREFIX}${ref}`,
      date: '2026-12-01T12:00:00Z',
      metadata: { addons: { 'enable-banking-connect': { source: 'enable-banking', raw } } },
    });
    const list = [
      namespaced(tx('a', 'NESTED'), 'a'),
      {
        ...namespaced(tx('b', 'AS TEXT'), 'b'),
        metadata: JSON.stringify(namespaced(tx('b', 'AS TEXT'), 'b').metadata),
      },
      { ...namespaced(tx('c', 'BROKEN'), 'c'), metadata: '{not json' },
      { ...namespaced(tx('d', 'OTHER ADDON'), 'd'), metadata: { addons: { other: { raw: tx('d', 'OTHER ADDON') } } } },
    ];
    expect(recentBankTexts(list).map((t) => t.remittance)).toEqual(['NESTED', 'AS TEXT']);
  });

  it('leaves out a transaction whose counterparty is not a text, as the rules could not run on it', () => {
    const odd = tx('a', 'ODD', { creditor: { name: 42 as unknown as string } });
    expect(recentBankTexts([activity(odd), activity(tx('b', 'FINE'))]).map((t) => t.remittance)).toEqual(['FINE']);
  });

  it('reads the counterparty on its side of the transaction', () => {
    const credit = tx('a', 'SALARY', { credit_debit_indicator: 'CRDT', debtor: { name: 'Employer' } });
    const debit = tx('b', 'BREAD', { creditor: { name: 'Bakery' }, debtor: { name: 'Me' } });
    expect(recentBankTexts([activity(credit), activity(debit)])).toEqual([
      { counterparty: 'Employer', remittance: 'SALARY' },
      { counterparty: 'Bakery', remittance: 'BREAD' },
    ]);
  });
});

describe('rewriteBankText', () => {
  it('gives the text the import writes, rule by rule on each part', () => {
    const raw = tx('a', 'CARD PAYMENT 1234 BAKERY', { creditor: { name: 'Card payment bakery' } });
    const rules = [{ pattern: '^card payment (\\d+ )?', replacement: '' }];
    const [text] = recentBankTexts([activity(raw)]);
    expect(rewriteBankText(text, rules)).toBe('bakery — BAKERY');
    expect(rewriteBankText(text, rules)).toBe(mapTransactions('wf', [raw], rules)[0].comment);
    expect(rewriteBankText(text, [])).toBe('Card payment bakery — CARD PAYMENT 1234 BAKERY');
  });
});
