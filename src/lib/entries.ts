import { activityTypeFor, CREDIT_CARD, type ImportedType } from './activity-type';
import { LEGACY_SOURCE_PREFIX } from './addon-id';
import type { BankTransaction } from './bank-transaction';
import { msg, type Wording } from './message';
import { identify, type StoredActivity } from './record-id';

/**
 * Wealthfolio's activity type in words, for those this addon imports, and the refund a card's credit can be corrected
 * to; any other as stored. A credit card has words of its own.
 */
export function activityTypeLabel(type: string, accountType?: string): Wording {
  if (accountType === CREDIT_CARD) {
    if (type === 'WITHDRAWAL') return msg('entries.type.purchase');
    if (type === 'TRANSFER_IN') return msg('entries.type.payment');
    if (type === 'CREDIT') return msg('entries.type.refund');
  }
  if (type === 'DEPOSIT') return msg('entries.type.deposit');
  if (type === 'WITHDRAWAL') return msg('entries.type.withdrawal');
  return type;
}

/**
 * What an import would make of an entry, in words; undefined for a credit of an account linked whose type could not
 * be read: a card would take it as a payment, which only Wealthfolio's check tells at the import.
 */
export function wouldBeLabel(entry: {
  activityType: ImportedType;
  linked?: boolean;
  accountType?: string;
}): Wording | undefined {
  if (entry.activityType === 'DEPOSIT' && entry.linked && entry.accountType === undefined) return undefined;
  return activityTypeLabel(entry.activityType, entry.accountType);
}

export type EntryStatus = 'imported' | 'not-imported';

export interface EntryRow<A = unknown> {
  /** The id an import gives it, or gave it: no two lines of an account share one. */
  ref: string;
  accountUid: string;
  date: string;
  /** The bank's own words: the other party's name, and the free text. */
  counterparty: string;
  remittance: string;
  /** The bank's reference, when it gives one: never the id computed in its place. */
  reference?: string;
  amount: number;
  currency: string;
  status: EntryStatus;
  /** The type an import gives it, on the Wealthfolio account linked. */
  activityType: ImportedType;
  /** The activity an import made of it. */
  activity?: A;
  /**
   * The bank gives this reference to another transaction too. Its number depends on every one the bank ever sent and
   * on their order, so nothing here tells the id to import it under.
   */
  repeated?: true;
  raw: BankTransaction;
}

/** The transactions the bank gave for an account, each with what Wealthfolio holds of it, as a sync knows them. */
export function toEntryRows<A extends StoredActivity>(
  accountUid: string,
  transactions: readonly BankTransaction[],
  activities: readonly A[],
  accountType?: string,
  syncedOn?: string,
): EntryRow<A>[] {
  return identify(transactions, activities, syncedOn).map(
    ({ raw, id, date, isCredit, counterparty, remittance, activity, repeated }) => {
      const amount = Math.abs(Number(raw.transaction_amount.amount));
      return {
        // The ids of the other addon all read as the bank's reference, which it may repeat.
        ref: activity?.sourceRecordId?.startsWith(LEGACY_SOURCE_PREFIX) ? activity.sourceRecordId : id,
        accountUid,
        date,
        counterparty,
        remittance,
        ...(raw.entry_reference && { reference: raw.entry_reference }),
        amount: isCredit ? amount : -amount,
        currency: raw.transaction_amount.currency,
        status: activity ? 'imported' : 'not-imported',
        activityType: activityTypeFor(isCredit, accountType),
        ...(activity && { activity }),
        ...(repeated && { repeated }),
        raw,
      };
    },
  );
}
