/** A transaction as Enable Banking gives it. */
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

/** The bank's own words for a transaction: who is on the other side, and the free text. */
export interface BankText {
  counterparty: string;
  remittance: string;
}

export function bankText(tx: BankTransaction): BankText {
  const counterparty = (tx.credit_debit_indicator === 'CRDT' ? tx.debtor?.name : tx.creditor?.name) ?? '';
  return { counterparty, remittance: (tx.remittance_information ?? []).join(' ') };
}

/** The day of a transaction; none when the bank gives no usable one, and nothing is then imported of it. */
export const bookedOn = (tx: Pick<BankTransaction, 'booking_date' | 'value_date' | 'transaction_date'>) =>
  tx.booking_date ?? tx.value_date ?? tx.transaction_date ?? undefined;
