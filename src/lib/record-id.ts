import { keptTransaction, type WithMetadata } from './activity-raw';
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

// The other addon that used the former id stores `ref:<entry_reference>|<date>|<amount>`.
const OTHER_ADDON_REF = /^ref:([^|]+)\|/;

function legacyId(sourceRecordId: string | undefined): string | undefined {
  return sourceRecordId?.startsWith(LEGACY_SOURCE_PREFIX)
    ? sourceRecordId.slice(LEGACY_SOURCE_PREFIX.length)
    : undefined;
}

/** The reference of the bank, as it is, in an id of the other addon: that one never numbers it. */
const otherAddonRef = (sourceRecordId: string | undefined) => OTHER_ADDON_REF.exec(legacyId(sourceRecordId) ?? '')?.[1];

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

/** What tells apart the transactions of one reference: the money that moved, and the day. */
interface Content {
  money: string;
  day: string;
}

const contentOf = (tx: BankTransaction): Content => ({ money: moneyOf(tx), day: bookedOn(tx).slice(0, 10) });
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
  kept?: Content;
  words?: string;
  own: { amount?: number; day: string };
}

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
    const kept: unknown = keptTransaction(activity);
    // Without the transaction, only the list tells whether the bank ends that reference with a number of its own. This
    // addon numbered it under its former id too.
    const asGiven = given.has(id) || otherAddonRef(activity.sourceRecordId) !== undefined;
    const numbered = asGiven ? undefined : /^(.+)#\d+$/.exec(id)?.[1];
    const reference = (isReadable(kept) && kept.entry_reference) || (numbered ?? id);
    group(found, reference).push({
      activity,
      ...(isReadable(kept) && { kept: contentOf(kept), words: wordsOf(bankText(kept)) }),
      own: {
        amount: readAmount(activity.amount),
        day: (activity.date instanceof Date ? activity.date.toISOString() : (activity.date ?? '')).slice(0, 10),
      },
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
    kept?.money === content.money ? apart(kept.day, content.day) : Infinity;
  take((one, k) => (one.words === k.words ? sameDay(days(one, k)) : undefined));
  take((one, k) => sameDay(days(one, k)));
  // On a day the bank corrected. A reference given once each time tells it; under a repeated one, the bank must give
  // the former day no more, in a list that goes back to it. Past that, only for a transaction the last sync of the
  // account saw too: after a long pause, a payment that comes back is a new one. Those seen come first, as one that
  // was not may be new, then the nearest.
  const given = new Set(sought.map(({ content }) => JSON.stringify(content)));
  const once = sought.length === 1 && known.length === 1;
  const seen = ({ content }: Sought<A>) => content.day < syncedOn;
  take((one, k) => {
    if (!k.kept || !(once || (!given.has(JSON.stringify(k.kept)) && (k.kept.day >= listFrom || seen(one))))) return;
    const at = corrected(days(one, k));
    return at === undefined || seen(one) ? at : at + CORRECTED_DAYS;
  });

  // An activity that kept nothing is one of them by its id: the one it still looks like, else the oldest.
  const looks = ({ raw, content }: Sought<A>, { kept, own }: Known<A>) =>
    !kept && amountOf(raw) === own.amount ? apart(own.day, content.day) : Infinity;
  take((one, k) => sameDay(looks(one, k)));
  take((one, k) => corrected(looks(one, k)));
  take(
    (_one, k) => (k.kept ? undefined : 0),
    [...sought].sort((x, y) => x.content.day.localeCompare(y.content.day)),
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
    const reference = one.raw.entry_reference;
    if (reference) group(groups, reference).push(one);
  }
  const known = byReference(activities, new Set(groups.keys()));
  const listFrom = found.reduce((first, { date }) => (date.slice(0, 10) < first ? date.slice(0, 10) : first), '9999');
  for (const [reference, sought] of groups) pair(sought, known.get(reference) ?? [], { listFrom, syncedOn });

  const held = new Set(found.map(({ activity }) => activity));
  const doubtful = ({ content }: Sought<A>, others: readonly Known<A>[]) =>
    others.some(
      ({ activity, kept }) =>
        !held.has(activity) && kept?.money === content.money && apart(kept.day, content.day) <= CORRECTED_DAYS,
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
  const alike = new Map<string, number>();
  return found.map((one) => {
    const { raw, date, text, activity } = one;
    const base = { raw, date, isCredit: raw.credit_debit_indicator === 'CRDT', ...text };
    const reference = raw.entry_reference;
    if (reference) {
      if (activity) return { ...base, id: importedRef(activity.sourceRecordId)!, activity };
      const doubt = doubtful(one, known.get(reference) ?? []);
      return { ...base, id: numbered(reference), ...(doubt && { doubt }) };
    }
    // transaction_id is left out: Enable Banking documents that it can change between fetches.
    const { amount, currency } = raw.transaction_amount;
    const key = [date, raw.credit_debit_indicator, amount, currency, text.counterparty, text.remittance].join('|');
    const occurrence = alike.get(key) ?? 0;
    alike.set(key, occurrence + 1);
    const id = `h:${key}#${occurrence}`;
    const stored = byId.get(id);
    return { ...base, id, ...(stored && { activity: stored }) };
  });
}
