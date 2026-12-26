import { activityTypeFor, CREDIT_CARD, type ImportedType } from './activity-type';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import { keptTransaction, type WithMetadata } from './activity-raw';
import { bookedOn, resolveEntry, type BankTransaction } from './mapping';
import { msg, type Wording } from './message';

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

/** An activity of the host, as the list compares it with what the bank gives. */
export type StoredActivity = { sourceRecordId?: string } & WithMetadata;

export interface EntryRow<A = unknown> {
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

type Stored = { sourceRecordId?: string };

// The other addon that used the former id stores `ref:<entry_reference>|<date>|<amount>`.
const OTHER_ADDON_REF = /^ref:([^|]+)\|/;

function legacyRef(sourceRecordId: string | undefined): string | undefined {
  if (!sourceRecordId?.startsWith(LEGACY_SOURCE_PREFIX)) return undefined;
  const id = sourceRecordId.slice(LEGACY_SOURCE_PREFIX.length);
  return OTHER_ADDON_REF.exec(id)?.[1] ?? id;
}

/** The bank reference of an activity this addon imported, under its id or its former one. */
export function importedRef(sourceRecordId: string | undefined): string | undefined {
  if (sourceRecordId?.startsWith(SOURCE_PREFIX)) return sourceRecordId.slice(SOURCE_PREFIX.length);
  return legacyRef(sourceRecordId);
}

/**
 * References imported under the former id. Wealthfolio matches ids within one
 * addon id only, so it would import these entries again.
 */
export function legacyRefs(activities: Stored[]): Set<string> {
  const refs = new Set<string>();
  for (const { sourceRecordId } of activities) {
    const ref = legacyRef(sourceRecordId);
    if (ref !== undefined) refs.add(ref);
  }
  return refs;
}

/** The activities this addon imported by their id, and by the bank reference that id comes from. */
function indexed<A extends StoredActivity>(activities: readonly A[]) {
  const byId = new Map<string, A>();
  const byReference = new Map<string, A[]>();
  const add = (reference: string, activity: A) =>
    byReference.set(reference, [...(byReference.get(reference) ?? []), activity]);
  for (const activity of activities) {
    const id = importedRef(activity.sourceRecordId);
    if (id === undefined) continue;
    byId.set(id, activity);
    add(id, activity);
    // A reference the bank repeats is stored with its number: `REF`, then `REF#1`. One it wrote so is its own.
    const numbered = /^(.+)#\d+$/.exec(id);
    const own = keptTransaction(activity)?.entry_reference === id;
    if (numbered && !own && !id.startsWith('h:')) add(numbered[1], activity);
  }
  return { byId, byReference };
}

/** How far a bank may move the day of a transaction it already gave: less than a payment that comes back each month. */
export const CORRECTED_DAYS = 10;

/** The days between two dates; undefined when one is missing or not a date. */
export function daysApart(a: string | undefined, b: string | undefined): number | undefined {
  const days = Math.abs(Date.parse(a ?? '') - Date.parse(b ?? '')) / 86_400_000;
  return Number.isNaN(days) ? undefined : days;
}

/**
 * Whether the bank's transaction kept with an activity is `tx`: same amount and direction, on the same day, or up to
 * `within` days apart. Undefined when the activity kept none, as one another addon imported.
 */
function keepsSame(activity: StoredActivity, tx: BankTransaction, within = 0): boolean | undefined {
  const kept = keptTransaction(activity) as Partial<BankTransaction> | undefined;
  const amount = Number(kept?.transaction_amount?.amount);
  if (!kept || Number.isNaN(amount)) return undefined;
  const [before, now] = [bookedOn(kept), bookedOn(tx)];
  return (
    (before === now || (daysApart(before, now) ?? Infinity) <= within) &&
    kept.credit_debit_indicator === tx.credit_debit_indicator &&
    Math.abs(amount) === Math.abs(Number(tx.transaction_amount.amount))
  );
}

/**
 * The transactions the bank gave for an account, each with what Wealthfolio holds of it. Under a bank reference, the
 * activity must also keep the same amount and direction, on the same day or one the bank corrected: the bank may repeat
 * a reference, and a list of 30 days does not number the repeated ones as a sync of the whole history does.
 */
export function toEntryRows<A extends StoredActivity>(
  accountUid: string,
  transactions: readonly BankTransaction[],
  activities: readonly A[],
  accountType?: string,
): EntryRow<A>[] {
  const { byId, byReference } = indexed(activities);
  const given = new Map<string, number>();
  for (const { entry_reference: r } of transactions) if (r) given.set(r, (given.get(r) ?? 0) + 1);
  const claimed = new Set<A>();
  const seen = new Map<string, number>();
  const rows: EntryRow<A>[] = [];

  for (const raw of transactions) {
    const entry = resolveEntry(raw, seen);
    if (!entry) continue;
    const reference = raw.entry_reference || undefined;
    const stored = byId.get(entry.id);
    const namesakes = reference === undefined ? [] : (byReference.get(reference) ?? []);
    // The bank may correct a day: nothing else tells it from another transaction when the reference is given twice.
    const once = reference !== undefined && given.get(reference) === 1 && namesakes.length === 1;
    const wrong =
      reference !== undefined &&
      stored !== undefined &&
      keepsSame(stored, raw, once ? CORRECTED_DAYS : undefined) === false;
    const activity =
      stored && !wrong && !claimed.has(stored)
        ? stored
        : namesakes.find((a) => !claimed.has(a) && keepsSame(a, raw) === true);
    if (activity) claimed.add(activity);
    const repeated = reference !== undefined && (wrong || namesakes.length > 1 || given.get(reference)! > 1);
    const amount = Math.abs(Number(raw.transaction_amount.amount));
    rows.push({
      ref: entry.id,
      accountUid,
      date: entry.date,
      counterparty: entry.counterparty,
      remittance: entry.remittance,
      ...(reference !== undefined && { reference }),
      amount: entry.isCredit ? amount : -amount,
      currency: raw.transaction_amount.currency,
      status: activity ? 'imported' : 'not-imported',
      activityType: activityTypeFor(entry.isCredit, accountType),
      ...(activity && { activity }),
      ...(repeated && { repeated }),
      raw,
    });
  }
  return rows;
}
