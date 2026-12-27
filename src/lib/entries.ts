import { activityTypeFor, CREDIT_CARD, type ImportedType } from './activity-type';
import { LEGACY_SOURCE_PREFIX } from './addon-id';
import { amountOf, type BankTransaction } from './bank-transaction';
import { msg, type Message, type Wording } from './message';
import { identify, type StoredActivity } from './record-id';

const TYPES: ReadonlyMap<string, Message> = new Map([
  ['DEPOSIT', msg('entries.type.deposit')],
  ['WITHDRAWAL', msg('entries.type.withdrawal')],
  ['TRANSFER_IN', msg('entries.type.transferIn')],
  ['TRANSFER_OUT', msg('entries.type.transferOut')],
  ['INTEREST', msg('entries.type.interest')],
  ['DIVIDEND', msg('entries.type.dividend')],
  ['FEE', msg('entries.type.fee')],
  ['TAX', msg('entries.type.tax')],
  ['CREDIT', msg('entries.type.credit')],
]);
/** Those a credit card has words of its own for. */
const CARD_TYPES: ReadonlyMap<string, Message> = new Map([
  ['WITHDRAWAL', msg('entries.type.purchase')],
  ['TRANSFER_IN', msg('entries.type.payment')],
  ['CREDIT', msg('entries.type.refund')],
]);

/** Wealthfolio's activity type in its words, for those a bank transaction can be; any other as stored. */
export const activityTypeLabel = (type: string, accountType?: string): Wording =>
  (accountType === CREDIT_CARD && CARD_TYPES.get(type)) || TYPES.get(type) || type;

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
  /** It may be one imported before the list starts: see `identify`. */
  doubt?: true;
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
    ({ raw, id, date, isCredit, counterparty, remittance, activity, doubt }) => {
      const amount = amountOf(raw);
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
        ...(doubt && { doubt }),
        raw,
      };
    },
  );
}
