import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { activityTypeFor } from './activity-type';
import { amountOf, type BankText, type BankTransaction } from './bank-transaction';
import { identify, type Identified, type StoredActivity } from './record-id';
import { applyRewrites, type Rewrite } from './rewrite';

/** The longest payee Wealthfolio takes, in characters: one longer refuses every row of the import. */
const MAX_PAYEE = 200;

/**
 * What an import writes of the bank's words; a field with nothing to say is left out. The rules never touch the payee:
 * Wealthfolio finds a payee again by this name, so a rule changed later would make a second one. A transaction left
 * without a text is described by the name, as Wealthfolio shows no payee outside Spending.
 */
export function importedTexts(
  { counterparty, remittance }: BankText,
  rewrites: Rewrite[],
): Pick<ActivityImport, 'payee' | 'description'> {
  const name = counterparty.trim();
  const payee = Array.from(name).slice(0, MAX_PAYEE).join('').trimEnd();
  const description = applyRewrites(remittance, rewrites).trim() || name;
  return { ...(payee && { payee }), ...(description && { description }) };
}

/** Every transaction as a first import sends it, each under its own id: see `identify`. */
export function mapTransactions(
  accountId: string,
  transactions: BankTransaction[],
  rewrites: Rewrite[] = [],
  accountType?: string,
): ActivityImport[] {
  return mapIdentified(accountId, identify(transactions), rewrites, accountType);
}

/** The same, once `identify` gave the ids from what the Wealthfolio account already holds. */
export function mapIdentified(
  accountId: string,
  entries: readonly Identified<StoredActivity>[],
  rewrites: Rewrite[] = [],
  /** The type of the Wealthfolio account; absent when unknown. */
  accountType?: string,
): ActivityImport[] {
  return entries.map((entry) => {
    const tx = entry.raw;
    return {
      accountId,
      activityType: activityTypeFor(entry.isCredit, accountType),
      date: atTenUtc(entry.date),
      symbol: '',
      amount: amountOf(tx),
      currency: tx.transaction_amount.currency,
      ...importedTexts(entry, rewrites),
      sourceRecordId: entry.id,
      metadata: {
        source: 'enable-banking',
        merchantCategoryCode: tx.merchant_category_code ?? undefined,
        creditorIban: tx.creditor_account?.iban ?? undefined,
        debtorIban: tx.debtor_account?.iban ?? undefined,
        bankTransactionCode: tx.bank_transaction_code?.code ?? undefined,
        referenceNumber: tx.reference_number ?? undefined,
        raw: tx,
      },
      isValid: true,
      isDraft: false,
    };
  });
}

/**
 * One transaction of a list already read, for an import of its own. It keeps the id the list gave it, which counts the
 * identical ones before it: counted again on its own, the second would take the id of the first.
 */
export function mapEntry(
  accountId: string,
  { raw, ref }: { raw: BankTransaction; ref: string },
  rewrites: Rewrite[] = [],
  accountType?: string,
): ActivityImport[] {
  return mapTransactions(accountId, [raw], rewrites, accountType).map((row) => ({ ...row, sourceRecordId: ref }));
}

/**
 * Banks give a day without a time. 10:00 UTC falls on that day from UTC-10 to UTC+13:45, the summer time of the Chatham
 * Islands; noon would show the day after in New Zealand. A bare day is no way out: with no time zone set, Wealthfolio
 * stores it at midnight UTC, the day before in the Americas.
 */
function atTenUtc(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T10:00:00Z` : day;
}
