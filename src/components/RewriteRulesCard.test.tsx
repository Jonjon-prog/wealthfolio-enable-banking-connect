// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankText, BankTransaction } from '../lib/bank-transaction';
import { mapTransactions } from '../lib/mapping';
import type { Rewrite } from '../lib/rewrite';
import { installTestI18n } from '../test-utils/i18n';
import { RewriteRulesCard } from './RewriteRulesCard';

beforeAll(() => installTestI18n());
afterEach(cleanup);

const RULES: Rewrite[] = [
  { pattern: '^CARD PAYMENT \\d+ ', replacement: '' },
  { pattern: 'DEBIT', replacement: 'debit' },
];
const TEXTS: BankText[] = [
  { counterparty: '', remittance: 'CARD PAYMENT 1234 CITY TRANSIT' },
  { counterparty: 'City Hall', remittance: 'TAX' },
];

const card = (
  rules: Rewrite[] | undefined,
  texts: BankText[] = TEXTS,
  onSave = vi.fn(async (_rules: Rewrite[]) => true),
) => {
  const props = { onSave, readTexts: vi.fn(async () => texts) };
  const view = render(<RewriteRulesCard rules={rules} {...props} />);
  return {
    ...props,
    reload: (next: Rewrite[] | undefined) => view.rerender(<RewriteRulesCard rules={next} {...props} />),
  };
};
const bankTransaction = ({ counterparty, remittance }: BankText): BankTransaction => ({
  entry_reference: 'ref-1',
  transaction_amount: { amount: '1.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-01',
  creditor: { name: counterparty },
  remittance_information: [remittance],
});
const toggle = () => screen.getByRole('button', { name: /Description rewrite/ });
const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Save rules' });
const find = (n: number) => screen.getByLabelText<HTMLInputElement>(`Rule ${n}: find`);
const add = () => screen.getByRole('button', { name: 'Add a rule' });
const preview = () =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('RewriteRulesCard', () => {
  it('is folded on what it does, and reads no transaction until it opens', async () => {
    const user = userEvent.setup();
    const { readTexts } = card(RULES);
    expect(toggle().textContent).toContain('2 rules, applied before each import');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByLabelText('Rule 1: find')).toBeNull();
    expect(readTexts).not.toHaveBeenCalled();

    await user.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(find(1).value).toBe(RULES[0].pattern);
    expect(readTexts).toHaveBeenCalledTimes(1);
  });

  it('keeps the rules being written when it folds, and says they are not saved', async () => {
    const user = userEvent.setup();
    card(RULES);
    await user.click(toggle());
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    await user.type(find(2), 'X');
    await user.click(toggle());

    expect(screen.queryByLabelText('Rule 2: find')).toBeNull();
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    // The rules the imports apply are still the two saved ones.
    expect(toggle().textContent).toContain('2 rules, applied before each import');
    await user.click(toggle());
    expect(find(2).value).toBe('DEBITX');
  });

  it('tries the rules on the latest transactions as they are written', async () => {
    const user = userEvent.setup();
    card(RULES);
    await user.click(toggle());
    expect(screen.getByText('Preview on your latest transactions')).toBeTruthy();
    expect(preview()).toEqual(['CARD PAYMENT 1234 CITY TRANSITCITY TRANSIT', 'Payee: City HallTAXunchanged']);
    await user.clear(find(1));
    await user.type(find(1), '.+');
    // The import describes a transaction left without a text by its payee, which no rule changes.
    expect(preview()).toEqual(['CARD PAYMENT 1234 CITY TRANSIT(empty)', 'Payee: City HallTAXCity Hall']);
  });

  it('shows what an import writes, the payee as Wealthfolio takes it included', async () => {
    const user = userEvent.setup();
    const text = { counterparty: ` DEBIT ${'n'.repeat(300)}`, remittance: 'DEBIT 1' };
    card(RULES, [text]);
    await user.click(toggle());
    const [row] = mapTransactions('wf', [bankTransaction(text)], RULES);
    expect(preview()).toEqual([`Payee: ${row.payee}${text.remittance}${row.description}`]);
  });

  it('says the preview is on examples when no transaction was imported', async () => {
    const user = userEvent.setup();
    card(RULES, []);
    await user.click(toggle());
    expect(screen.getByText('Preview on examples')).toBeTruthy();
    expect(preview()).toHaveLength(3);
  });

  it('opens on a first rule to write when there is none', async () => {
    const user = userEvent.setup();
    const { onSave } = card([]);
    expect(screen.getByText('No rule. Imports keep the bank text as is.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Description rewrite/ })).toBeNull();

    await user.click(add());
    expect(document.activeElement).toBe(find(1));
    await user.keyboard('ATM');
    await user.click(add());
    await user.click(save());
    // A rule left empty is not kept.
    expect(onSave).toHaveBeenCalledWith([{ pattern: 'ATM', replacement: '' }]);
  });

  it('lets the last rule be removed, and saved so', async () => {
    const user = userEvent.setup();
    const { onSave } = card([RULES[0]]);
    await user.click(toggle());
    expect(save().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Remove rule 1' }));
    expect(document.activeElement).toBe(add());
    await user.click(save());
    expect(onSave).toHaveBeenCalledWith([]);
  });

  it('writes nothing before the saved rules are read, which it would otherwise replace', async () => {
    const user = userEvent.setup();
    const { reload } = card(undefined);
    expect(screen.queryByRole('button', { name: 'Add a rule' })).toBeNull();
    reload(RULES);
    await user.click(toggle());
    await user.click(add());
    expect(find(1).value).toBe(RULES[0].pattern);
    expect(find(3).value).toBe('');
  });

  it('keeps the rules typed when they could not be saved, still to save', async () => {
    const user = userEvent.setup();
    card(
      RULES,
      TEXTS,
      vi.fn(async () => false),
    );
    await user.click(toggle());
    await user.type(find(2), 'X');
    await user.click(save());
    expect(find(2).value).toBe('DEBITX');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(save().disabled).toBe(false);
  });

  it('stays still while the rules are saved', async () => {
    const user = userEvent.setup();
    let release = () => {};
    const onSave = vi.fn(() => new Promise<boolean>((r) => (release = () => r(true))));
    const { reload } = card(RULES, TEXTS, onSave);
    await user.click(toggle());
    await user.type(find(2), 'X');
    await user.click(save());
    try {
      expect(find(2).disabled).toBe(true);
      expect(save().disabled).toBe(true);
      reload([RULES[0], { ...RULES[1], pattern: 'DEBITX' }]);
    } finally {
      await act(async () => release());
    }
    expect(find(2).disabled).toBe(false);
    expect(find(2).value).toBe('DEBITX');
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });
});
