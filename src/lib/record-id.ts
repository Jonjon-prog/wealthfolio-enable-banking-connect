import { formerTransaction, importedTransaction, type WithMetadata } from './activity-raw';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import {
  amountOf,
  bankText,
  bookedOn,
  isReadable,
  moneyOf,
  readAmount,
  type BankText,
  type BankTransaction,
} from './bank-transaction';

/*
 * The id each transaction of the bank is imported under, and the activity Wealthfolio already holds of it. Wealthfolio
 * knows a transaction again by this id alone, so an id once stored never changes, and two transactions never share one.
 */

/** An activity of the host, as it is compared with what the bank gives. Its own day and amount are the user's to change. */
export interface StoredActivity extends WithMetadata {
  sourceRecordId?: string;
  date?: string | Date;
  amount?: string | number | null;
}

/*
 * The other addon that used the former id stores `ref:<reference>|<day>|<amount>`, the amount with a `-` for a debit,
 * and no more of the transaction that an import could be known by. Read from its end, as a bank may write a `|` in a
 * reference. An id of more than 120 characters is a hash, `ref:<hex>`, which names no reference.
 */
const OTHER_ADDON_ID = /^ref:(.+)\|(\d{4}-\d{2}-\d{2})\|(-?)(\d+(?:\.\d+)?)$/s;
const OTHER_ADDON_REF = /^ref:([^|]+)\|/;

function legacyId(sourceRecordId: string | undefined): string | undefined {
  return sourceRecordId?.startsWith(LEGACY_SOURCE_PREFIX)
    ? sourceRecordId.slice(LEGACY_SOURCE_PREFIX.length)
    : undefined;
}

/** What an id of the other addon tells of the transaction: the currency is not in it. */
function otherAddonId(sourceRecordId: string | undefined): { reference: string; given: Given } | undefined {
  const found = OTHER_ADDON_ID.exec(legacyId(sourceRecordId) ?? '');
  if (!found) return undefined;
  const [, reference, day, sign, amount] = found;
  return { reference, given: { money: sumOf(sign ? 'DBIT' : 'CRDT', Number(amount)), day } };
}

/** The reference of the bank, as it is, in an id of the other addon: that one never numbers it. */
export const otherAddonRef = (sourceRecordId: string | undefined) =>
  otherAddonId(sourceRecordId)?.reference ?? OTHER_ADDON_REF.exec(legacyId(sourceRecordId) ?? '')?.[1];

const legacyRef = (sourceRecordId: string | undefined) => otherAddonRef(sourceRecordId) ?? legacyId(sourceRecordId);

/** The id of an activity this addon imported, without the addon's own, current or former. */
export function importedRef(sourceRecordId: string | undefined): string | undefined {
  if (sourceRecordId?.startsWith(SOURCE_PREFIX)) return sourceRecordId.slice(SOURCE_PREFIX.length);
  return legacyRef(sourceRecordId);
}

/**
 * References imported under the former id. Wealthfolio matches ids within one
 * addon id only, so it would import these entries again.
 */
export function legacyRefs(activities: readonly StoredActivity[]): Set<string> {
  const refs = new Set<string>();
  for (const { sourceRecordId } of activities) {
    const ref = legacyRef(sourceRecordId);
    if (ref !== undefined) refs.add(ref);
  }
  return refs;
}

/** How far a bank may move the day of a transaction it already gave: less than a payment that comes back each month. */
export const CORRECTED_DAYS = 10;

/** The days between two dates; undefined when one is missing or not a date. */
export function daysApart(a: string | undefined, b: string | undefined): number | undefined {
  const days = Math.abs(Date.parse(a ?? '') - Date.parse(b ?? '')) / 86_400_000;
  return Number.isNaN(days) ? undefined : days;
}

/** The reference of the bank without the spaces around it, as Wealthfolio stores an id; one of spaces alone is none. */
export const referenceOf = (tx: BankTransaction) => tx.entry_reference?.trim() || undefined;

/** What tells apart the transactions of one reference: the money that moved, without its currency too, and the day. */
interface Content {
  money: string;
  sum: string;
  day: string;
}

/** What the bank gave of the transaction an activity was made of. `money`: a `sum` where nothing tells the currency. */
interface Given {
  money: string;
  day: string;
}

const sumOf = (direction: BankTransaction['credit_debit_indicator'], amount: number) =>
  JSON.stringify([direction, amount]);

const contentOf = (tx: BankTransaction): Content => ({
  money: moneyOf(tx),
  sum: sumOf(tx.credit_debit_indicator, amountOf(tx)),
  day: bookedOn(tx).slice(0, 10),
});
const isSameMoney = (given: Given | undefined, { money, sum }: Content) =>
  given?.money === money || given?.money === sum;

/** What the bank gave of the transaction of an activity, as the activity kept it, else as its id tells. */
function givenOf(activity: StoredActivity): Given | undefined {
  const kept: unknown = importedTransaction(activity);
  return isReadable(kept) ? contentOf(kept) : otherAddonId(activity.sourceRecordId)?.given;
}

/** The day the bank gave of the transaction of an activity, when anything still tells it: the user may have moved it. */
export const givenDay = (activity: StoredActivity): string | undefined => givenOf(activity)?.day;
const wordsOf = (text: BankText) => JSON.stringify(text);

const apart = (a: string | undefined, b: string | undefined) => daysApart(a, b) ?? Infinity;

/** A transaction whose activity is looked for. */
interface Sought<A> {
  raw: BankTransaction;
  content: Content;
  words: string;
  activity?: A;
}

/** An activity imported under a reference of the bank: what the bank gave then, else only what the user sees of it. */
interface Known<A> {
  activity: A;
  kept?: Given;
  words?: string;
  own: Own;
}

/** The amount and the day of an activity, both the user's to change. */
interface Own {
  amount?: number;
  day: string;
}

const ownOf = ({ amount, date }: StoredActivity): Own => ({
  amount: readAmount(amount),
  day: (date instanceof Date ? date.toISOString() : (date ?? '')).slice(0, 10),
});

const group = <T>(groups: Map<string, T[]>, key: string): T[] => {
  const items = groups.get(key) ?? [];
  groups.set(key, items);
  return items;
};

/** The activities this addon imported, by the reference the bank gave each: one it numbered is under that reference. */
function byReference<A extends StoredActivity>(activities: readonly A[], given: ReadonlySet<string>) {
  const found = new Map<string, Known<A>[]>();
  for (const activity of activities) {
    const id = importedRef(activity.sourceRecordId);
    if (id === undefined) continue;
    const kept: unknown = importedTransaction(activity);
    const bank = givenOf(activity);
    // Without the transaction, only the list tells whether the bank ends that reference with a number of its own. This
    // addon numbered it under its former id too.
    const asGiven = given.has(id) || otherAddonRef(activity.sourceRecordId) !== undefined;
    const numbered = asGiven ? undefined : /^(.+)#\d+$/.exec(id)?.[1];
    const reference = (isReadable(kept) && referenceOf(kept)) || (numbered ?? id).trim();
    group(found, reference).push({
      activity,
      ...(bank && { kept: bank }),
      ...(isReadable(kept) && { words: wordsOf(bankText(kept)) }),
      own: ownOf(activity),
    });
  }
  return found;
}

/**
 * Finds the activity of each transaction the bank gives under one reference, whatever their order and whichever ones
 * it leaves out; one left without any is new. A doubt makes it new too: a double shows, and can be deleted, where
 * nothing would tell of a loss. `listFrom`: the first day of the whole list. `syncedOn`: see `identify`.
 */
function pair<A>(
  sought: readonly Sought<A>[],
  known: readonly Known<A>[],
  { listFrom, syncedOn }: { listFrom: string; syncedOn: string },
) {
  const left = new Set(known);
  /** Gives each transaction still without one the activity of the lowest rank, the lowest of all first. */
  const take = (rank: (one: Sought<A>, k: Known<A>) => number | undefined, among = sought) => {
    const pairs: Array<{ one: Sought<A>; k: Known<A>; at: number }> = [];
    for (const one of among) {
      if (one.activity) continue;
      for (const k of left) {
        const at = rank(one, k);
        if (at !== undefined) pairs.push({ one, k, at });
      }
    }
    for (const { one, k } of pairs.sort((x, y) => x.at - y.at)) {
      if (one.activity || !left.has(k)) continue;
      one.activity = k.activity;
      left.delete(k);
    }
  };
  const sameDay = (days: number) => (days === 0 ? 0 : undefined);
  const corrected = (days: number) => (days <= CORRECTED_DAYS ? days : undefined);

  // What the bank gave then, on the same day: two alike take one activity each. The same words first, or of two that
  // differ by them alone, one imported before the other, the new one would take the activity of the former.
  const days = ({ content }: Sought<A>, { kept }: Known<A>) =>
    isSameMoney(kept, content) ? apart(kept?.day, content.day) : Infinity;
  take((one, k) => (one.words === k.words ? sameDay(days(one, k)) : undefined));
  take((one, k) => sameDay(days(one, k)));
  // On a day the bank corrected. A reference given once each time tells it; under a repeated one, the bank must give
  // the former day no more, in a list that goes back to it. Past that, only for a transaction the last sync of the
  // account saw too: after a long pause, a payment that comes back is a new one. Those seen come first, as one that
  // was not may be new, then the nearest.
  const keyOf = (money: string, day: string) => JSON.stringify([money, day]);
  const given = new Set(sought.flatMap(({ content: { money, sum, day } }) => [keyOf(money, day), keyOf(sum, day)]));
  const once = sought.length === 1 && known.length === 1;
  const seen = ({ content }: Sought<A>) => content.day < syncedOn;
  take((one, k) => {
    if (!k.kept || !(once || (!given.has(keyOf(k.kept.money, k.kept.day)) && (k.kept.day >= listFrom || seen(one)))))
      return;
    const at = corrected(days(one, k));
    return at === undefined || seen(one) ? at : at + CORRECTED_DAYS;
  });

  // An activity of which nothing tells what the bank gave is one of them by its id: the one it still looks like, else
  // the oldest.
  const looks = ({ raw, content }: Sought<A>, { kept, own }: Known<A>) =>
    !kept && amountOf(raw) === own.amount ? apart(own.day, content.day) : Infinity;
  take((one, k) => sameDay(looks(one, k)));
  take((one, k) => corrected(looks(one, k)));
  take(
    (_one, k) => (k.kept ? undefined : 0),
    [...sought].sort((x, y) => x.content.day.localeCompare(y.content.day)),
  );
}

/** What tells a transaction without a reference: its amount as a text, whether the bank gives a number or not. */
function fieldsOf(tx: BankTransaction, { counterparty, remittance }: BankText) {
  const { amount, currency } = tx.transaction_amount;
  return [bookedOn(tx), tx.credit_debit_indicator, String(amount), currency, counterparty, remittance];
}

/**
 * What its id is made of, but for its number among those alike. Two that differ may share it, as a bank may write a `|`
 * itself, so compare the fields: this only stays as the ids are stored so.
 */
const hashOf = (fields: readonly unknown[]) => fields.join('|');
const hashId = (fields: readonly unknown[], rank: number) => `h:${hashOf(fields)}#${rank}`;

/** Whether the activity stored under the hash of these fields is of another transaction, which only shares it. */
function holdsAnother(activity: StoredActivity | undefined, fields: readonly unknown[]): boolean {
  const kept: unknown = activity && importedTransaction(activity);
  if (!isReadable(kept)) return false;
  const then = fieldsOf(kept, bankText(kept));
  return hashOf(then) === hashOf(fields) && JSON.stringify(then) !== JSON.stringify(fields);
}

/** As Wealthfolio stores it, without the spaces around. `isReadable` does not check this field, as no import needs it. */
export const transactionIdOf = ({ transaction_id: id }: BankTransaction) => (typeof id === 'string' ? id.trim() : '');

/** A transaction without a reference, and the activity 1.x made of it. */
interface Unreferenced<A> {
  raw: BankTransaction;
  content: Content;
  fields: unknown[];
  former?: A;
  /** Its number among those alike. */
  rank: number;
}

/** An activity 1.x imported under the `transaction_id` of a transaction, as the bank gave it no reference. */
interface Former<A> {
  activity: A;
  id: string;
  /** What the bank gave then. */
  kept?: { fields: unknown[]; content: Content };
}

function formersOf<A extends StoredActivity>(activities: readonly A[], held: ReadonlySet<A | undefined>): Former<A>[] {
  return activities.flatMap((activity) => {
    const id = legacyId(activity.sourceRecordId);
    if (!id || held.has(activity)) return [];
    const kept: unknown = formerTransaction(activity);
    if (!isReadable(kept)) return [{ activity, id }];
    // Under a reference, a hash or the id of another addon, the transaction it kept says nothing here.
    if (referenceOf(kept) || transactionIdOf(kept) !== id) return [];
    return [{ activity, id, kept: { fields: fieldsOf(kept, bankText(kept)), content: contentOf(kept) } }];
  });
}

/**
 * Finds the transactions 1.x imported under their `transaction_id`, each activity for one alone. Enable Banking says
 * that this id can change, and names no transaction: what the bank gave then comes first, and the id alone never tells.
 */
function recognize<A extends StoredActivity>(transactions: readonly Unreferenced<A>[], formers: readonly Former<A>[]) {
  const left = new Set(formers);
  const take = (
    ofFormer: (former: Former<A>) => unknown[] | undefined,
    ofTransaction: (one: Unreferenced<A>) => unknown[],
  ) => {
    if (!left.size) return;
    const waiting = new Map<string, Former<A>[]>();
    for (const former of left) {
      const key = ofFormer(former);
      if (key) group(waiting, JSON.stringify(key)).push(former);
    }
    for (const one of transactions) {
      const former = one.former ? undefined : waiting.get(JSON.stringify(ofTransaction(one)))?.shift();
      if (!former) continue;
      one.former = former.activity;
      left.delete(former);
    }
  };
  // Of two alike, the one of that id first, so that the line of the new one is the one to import.
  take(
    ({ id, kept }) => kept && [id, kept.fields],
    ({ raw, fields }) => [transactionIdOf(raw), fields],
  );
  take(
    ({ kept }) => kept?.fields,
    ({ fields }) => fields,
  );
  // Worded otherwise since.
  take(
    ({ id, kept }) => kept && [id, kept.content],
    ({ raw, content }) => [transactionIdOf(raw), content],
  );
  // Nothing kept: what the user sees of it, unless they changed it.
  take(
    ({ activity, id, kept }) => (kept ? undefined : [id, ownOf(activity)]),
    ({ raw, content }) => [transactionIdOf(raw), { amount: amountOf(raw), day: content.day } satisfies Own],
  );
}

/** A transaction of the bank with its id, and the activity Wealthfolio holds of it. */
export interface Identified<A> extends BankText {
  raw: BankTransaction;
  date: string;
  isCredit: boolean;
  id: string;
  activity?: A;
  /**
   * It may be one imported before the first day of the list, its day corrected since: the activity has the same
   * reference, which the bank repeats, and the same money. Only a list that goes further back tells.
   */
  doubt?: true;
}

/**
 * Each transaction, in the order of the bank, with its id: the one its activity is stored under, else
 * a new one. A sync and the list of Transactions both ask here, so they agree. `activities`: those of the
 * Wealthfolio account it feeds, all of them, or a new transaction could take the id of another. `syncedOn`: the day of
 * the last sync of this bank account that succeeded (`lastSyncDay`, `setup.ts`), never one read from the activities:
 * another bank account may have brought them, or the user a single one.
 */
export function identify<A extends StoredActivity>(
  transactions: readonly BankTransaction[],
  activities: readonly A[] = [],
  syncedOn = '',
): Identified<A>[] {
  const found = transactions.map((raw): Sought<A> & { date: string; text: BankText } => {
    const text = bankText(raw);
    return { raw, date: bookedOn(raw), content: contentOf(raw), text, words: wordsOf(text) };
  });
  const groups = new Map<string, Sought<A>[]>();
  for (const one of found) {
    const reference = referenceOf(one.raw);
    if (reference) group(groups, reference).push(one);
  }
  const known = byReference(activities, new Set(groups.keys()));
  const listFrom = found.reduce((first, { date }) => (date.slice(0, 10) < first ? date.slice(0, 10) : first), '9999');
  for (const [reference, sought] of groups) pair(sought, known.get(reference) ?? [], { listFrom, syncedOn });

  const held = new Set(found.map(({ activity }) => activity));
  const doubtful = ({ content }: Sought<A>, others: readonly Known<A>[]) =>
    others.some(
      ({ activity, kept }) =>
        !held.has(activity) && isSameMoney(kept, content) && apart(kept?.day, content.day) <= CORRECTED_DAYS,
    );

  const byId = new Map(activities.map((a) => [importedRef(a.sourceRecordId), a]));
  const taken = new Set(byId.keys());
  const next = new Map<string, number>();
  // The first number free, in the order of the bank: `REF`, then `REF#1`.
  const numbered = (reference: string) => {
    let n = next.get(reference) ?? 0;
    let id: string;
    do id = n ? `${reference}#${n}` : reference;
    while ((n++, taken.has(id)));
    next.set(reference, n);
    taken.add(id);
    return id;
  };

  // transaction_id is left out: Enable Banking documents that it can change between fetches.
  const unreferenced = new Map(
    found.flatMap((one): Array<[typeof one, Unreferenced<A>]> => {
      const { raw, content, text } = one;
      return referenceOf(raw) ? [] : [[one, { raw, content, fields: fieldsOf(raw, text), rank: 0 }]];
    }),
  );
  recognize([...unreferenced.values()], formersOf(activities, held));
  // Those 1.x imported take the first numbers: 2.0.0 imported them again under these, so an activity there may be the
  // same transaction twice, and only a number past them is surely another one. A number that another transaction holds
  // under the same hash is passed over, or this one would be taken for it and lost.
  const given = new Set<string>();
  const ranks = new Map<string, number>();
  for (const recognized of [true, false]) {
    for (const one of unreferenced.values()) {
      if (!!one.former !== recognized) continue;
      const key = JSON.stringify(one.fields);
      let rank = ranks.get(key) ?? 0;
      let id = hashId(one.fields, rank);
      while (given.has(id) || holdsAnother(byId.get(id), one.fields)) id = hashId(one.fields, ++rank);
      one.rank = rank;
      given.add(id);
      ranks.set(key, rank + 1);
    }
  }

  return found.map((one) => {
    const { raw, date, text, activity } = one;
    const base = { raw, date, isCredit: raw.credit_debit_indicator === 'CRDT', ...text };
    const reference = referenceOf(raw);
    if (reference) {
      if (activity) return { ...base, id: importedRef(activity.sourceRecordId)!, activity };
      const doubt = doubtful(one, known.get(reference) ?? []);
      return { ...base, id: numbered(reference), ...(doubt && { doubt }) };
    }
    const { fields, rank, former } = unreferenced.get(one)!;
    const id = hashId(fields, rank);
    const stored = byId.get(id) ?? former;
    return { ...base, id: importedRef(stored?.sourceRecordId) ?? id, ...(stored && { activity: stored }) };
  });
}
