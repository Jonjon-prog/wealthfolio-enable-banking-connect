import { isRecord } from './activity-raw';

/** A transaction as Enable Banking gives it, once `readAnswer` could read it. */
export interface BankTransaction {
  entry_reference?: string | null;
  transaction_id?: string | null;
  transaction_amount: { amount: string; currency: string };
  credit_debit_indicator: 'CRDT' | 'DBIT';
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  /** `BOOK`, or what is not booked yet, such as `PDNG`. */
  status?: string | null;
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

const firstDay = (tx: { booking_date?: unknown; value_date?: unknown; transaction_date?: unknown }) =>
  tx.booking_date || tx.value_date || tx.transaction_date;

/** The day of a transaction, with its time when the bank gives one. */
export const bookedOn = (tx: BankTransaction) => firstDay(tx) as string;

const DAY = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/** The day of a date Wealthfolio takes: a real one since 1970, alone or with a time and its zone. Any other stops a whole import. */
function dayOf(date: unknown): string | undefined {
  const day = typeof date === 'string' ? DAY.exec(date)?.[1] : undefined;
  if (!day || day < '1970-01-01' || Number.isNaN(Date.parse(date as string))) return undefined;
  const midnight = Date.parse(`${day}T00:00:00Z`);
  // A day its month does not have reads as one of the next, or as none.
  return !Number.isNaN(midnight) && new Date(midnight).toISOString().startsWith(day) ? day : undefined;
}

const isText = (value: unknown) => value === undefined || value === null || typeof value === 'string';

/**
 * Whether the addon can read a transaction. Nothing checks it before: one without an amount would stop its whole
 * account, and the list reads them as the page renders, where an error would take every page of the addon down.
 */
export function isReadable(tx: unknown): tx is BankTransaction {
  if (!isRecord(tx) || !isRecord(tx.transaction_amount)) return false;
  const { amount, currency } = tx.transaction_amount;
  const names = [tx.creditor, tx.debtor].map((party) => (isRecord(party) ? party.name : undefined));
  const texts = tx.remittance_information ?? [];
  return (
    dayOf(firstDay(tx)) !== undefined &&
    ['string', 'number'].includes(typeof amount) &&
    typeof currency === 'string' &&
    /^[A-Za-z]{3}$/.test(currency) &&
    (tx.credit_debit_indicator === 'CRDT' || tx.credit_debit_indicator === 'DBIT') &&
    [tx.entry_reference, ...names].every(isText) &&
    Array.isArray(texts) &&
    texts.every(isText)
  );
}

/** One without a day that the bank does not call booked is still to come: nothing is missing yet. */
const isToCome = (tx: unknown) => isRecord(tx) && !firstDay(tx) && !!tx.status && tx.status !== 'BOOK';

/** What a bank gave for an account. */
export interface ReadAnswer {
  transactions: BankTransaction[];
  /** The day of each transaction the addon cannot read, when it has one: they stop none of the others. */
  unreadable: Array<string | undefined>;
}

/** Reads what a bank gave, for a sync and for the list of Transactions alike. */
export function readAnswer(answer: readonly unknown[]): ReadAnswer {
  const read: ReadAnswer = { transactions: [], unreadable: [] };
  for (const tx of answer) {
    if (isReadable(tx)) read.transactions.push(tx);
    else if (!isToCome(tx)) read.unreadable.push(isRecord(tx) ? dayOf(firstDay(tx)) : undefined);
  }
  return read;
}
