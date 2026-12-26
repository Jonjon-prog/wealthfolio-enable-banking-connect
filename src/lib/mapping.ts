import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { activityTypeFor } from './activity-type';
import { applyRewrites, type Rewrite } from './rewrite';

export interface BankTransaction {
  entry_reference?: string | null;
  transaction_id?: string | null;
  transaction_amount: { amount: string; currency: string };
  credit_debit_indicator: 'CRDT' | 'DBIT';
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  creditor?: { name?: string } | null;
  debtor?: { name?: string } | null;
  remittance_information?: string[] | null;
  merchant_category_code?: string | null;
  creditor_account?: { iban?: string | null } | null;
  debtor_account?: { iban?: string | null } | null;
  bank_transaction_code?: { code?: string | null; description?: string | null } | null;
  reference_number?: string | null;
}

export interface ResolvedEntry {
  date: string;
  isCredit: boolean;
  counterparty: string;
  remittance: string;
  id: string;
}

/** The bank's own words for a transaction: who is on the other side, and the free text. */
export type BankText = Pick<ResolvedEntry, 'counterparty' | 'remittance'>;

export function bankText(tx: BankTransaction): BankText {
  const counterparty = (tx.credit_debit_indicator === 'CRDT' ? tx.debtor?.name : tx.creditor?.name) ?? '';
  return { counterparty, remittance: (tx.remittance_information ?? []).join(' ') };
}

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

/** The day of a transaction; none when the bank gives no usable one, and nothing is then imported of it. */
export const bookedOn = (tx: Pick<BankTransaction, 'booking_date' | 'value_date' | 'transaction_date'>) =>
  tx.booking_date ?? tx.value_date ?? tx.transaction_date ?? undefined;

/** Shared by the importer and the entries view so both derive the same record id. */
export function resolveEntry(tx: BankTransaction, seen: Map<string, number>): ResolvedEntry | null {
  const date = bookedOn(tx);
  if (!date) return null;

  const isCredit = tx.credit_debit_indicator === 'CRDT';
  const { counterparty, remittance } = bankText(tx);
  return { date, isCredit, counterparty, remittance, id: sourceRecordId(tx, date, counterparty, remittance, seen) };
}

export function mapTransactions(
  accountId: string,
  transactions: BankTransaction[],
  rewrites: Rewrite[] = [],
  /** The type of the Wealthfolio account; absent when unknown. */
  accountType?: string,
): ActivityImport[] {
  const seen = new Map<string, number>();
  const rows: ActivityImport[] = [];

  for (const tx of transactions) {
    const entry = resolveEntry(tx, seen);
    if (!entry) continue;

    rows.push({
      accountId,
      activityType: activityTypeFor(entry.isCredit, accountType),
      date: atNoonUtc(entry.date),
      symbol: '',
      amount: Math.abs(Number(tx.transaction_amount.amount)),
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
    });
  }
  return rows;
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

/** Banks give a day without a time; noon UTC keeps that day from UTC-11 to UTC+11, where midnight UTC moves it back in the Americas. */
function atNoonUtc(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T12:00:00Z` : day;
}

function sourceRecordId(
  tx: BankTransaction,
  date: string,
  counterparty: string,
  remittance: string,
  seen: Map<string, number>,
) {
  // transaction_id is left out: Enable Banking documents that it can change between fetches.
  // An entry_reference repeated in one fetch keeps a suffix, so a bank's duplicate never hides an entry.
  const reference = tx.entry_reference;
  if (reference) {
    const occurrence = seen.get(`r:${reference}`) ?? 0;
    seen.set(`r:${reference}`, occurrence + 1);
    return occurrence ? `${reference}#${occurrence}` : reference;
  }

  const key = [
    date,
    tx.credit_debit_indicator,
    tx.transaction_amount.amount,
    tx.transaction_amount.currency,
    counterparty,
    remittance,
  ].join('|');
  const occurrence = seen.get(key) ?? 0;
  seen.set(key, occurrence + 1);
  return `h:${key}#${occurrence}`;
}
