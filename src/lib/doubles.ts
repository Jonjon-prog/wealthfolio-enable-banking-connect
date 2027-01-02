import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { formerTransaction, importedTransaction } from './activity-raw';
import { moneyDirection } from './activity-type';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import {
  amountOf,
  bankText,
  bookedOn,
  isReadable,
  readAmount,
  type BankText,
  type BankTransaction,
} from './bank-transaction';
import { calendarDate, isFormatted } from './formatting';
import { daysApart, importedRef, otherAddonRef, referenceOf, transactionIdOf } from './record-id';

/*
 * The transactions that may be twice in Wealthfolio: an activity no transaction of the bank claims, such as one typed by
 * hand, of a CSV or left by 1.x, looks like one the bank gives. Nothing here proves it, and nothing is ever deleted.
 */

/** How far from the day of the bank one that did not come from it may be: typed on the day of the purchase, or later. */
export const DOUBLE_DAYS = 2;

/** A transaction of the bank, with the activity made of it. */
export interface DoubleRow {
  accountUid: string;
  raw: BankTransaction;
  activity?: ActivityDetails;
}

/** What the lists of the bank tell: past it, an activity nothing claims may be a transaction they do not hold. */
export interface DoubleWindow {
  /** The first day held by every bank account that feeds the Wealthfolio account. That day itself may be cut. */
  after: string;
  /** The day the oldest of these lists was asked for. */
  until: string;
  /** When a day was asked for: one imported while the bank answered may be of a transaction the answer does not hold. */
  askedAt: (day: string) => number;
}

type Money = string;
const money = (direction: string, amount: number, currency: string): Money =>
  JSON.stringify([direction, amount, currency.toUpperCase()]);
const moneyOfBank = (raw: BankTransaction) =>
  money(raw.credit_debit_indicator, amountOf(raw), raw.transaction_amount.currency);

const plain = (text: string | null | undefined) => (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** An activity no transaction claims, and the transactions of the bank it may be. */
interface Extra {
  activity: ActivityDetails;
  /** Each day it may have been given for, the likeliest first. */
  days: readonly string[];
  /** Its words, for one that did not come from the bank through this addon. */
  words: readonly string[];
  /** For one this addon imported: how surely the bank gave it as this same transaction, the lowest first. */
  isOf?: (row: Known) => number | undefined;
}

interface Known {
  row: DoubleRow;
  day: string;
  /** The day of the purchase, when the bank tells it beside the one it booked. */
  doneOn?: string;
  text: BankText;
  words: ReadonlySet<string>;
  /** Whether Wealthfolio counts it already: an activity may else be the only one of it. */
  counted: boolean;
  /** The first day its bank account gave. */
  first: string;
  /** Tells it from any other, whatever the order the bank gives them in. */
  own: string;
}

function known(row: DoubleRow, first: string): Known {
  const { accountUid, raw, activity } = row;
  const day = bookedOn(raw).slice(0, 10);
  // `isReadable` only checks the date an import takes.
  const done: unknown = raw.transaction_date;
  const doneOn = typeof done === 'string' ? calendarDate(done) : undefined;
  const text = bankText(raw);
  return {
    row,
    day,
    ...(isFormatted(doneOn) && 'calendarDate' in doneOn && { doneOn: doneOn.calendarDate }),
    text,
    words: new Set([plain(text.counterparty), plain(text.remittance)].filter(Boolean)),
    counted: activity !== undefined && !isVoid(activity),
    first,
    own: JSON.stringify([day, text, referenceOf(raw) ?? '', activity?.id ?? '', accountUid]),
  };
}

const sameId = (a: BankTransaction, b: BankTransaction) =>
  transactionIdOf(a) !== '' && transactionIdOf(a) === transactionIdOf(b);

/** The number of the bank account itself, when the bank gives it. No import needs it, so `isReadable` does not check it. */
function holderOf({ credit_debit_indicator, creditor_account, debtor_account }: BankTransaction): string | undefined {
  const iban: unknown = (credit_debit_indicator === 'CRDT' ? creditor_account : debtor_account)?.iban;
  return (typeof iban === 'string' && iban.replace(/\s/g, '').toUpperCase()) || undefined;
}

/** A bank account that fed this Wealthfolio account before, and no longer does, leaves its activities there. */
function ofOthers(a: BankTransaction, b: BankTransaction): boolean {
  const [one, other] = [holderOf(a), holderOf(b)];
  return one !== undefined && other !== undefined && one !== other;
}

/** An activity of this addon, as the bank gave it then: what the user changed since says nothing of it. */
function importedBefore(activity: ActivityDetails): { money: Money; extra: Extra } | undefined {
  const kept: unknown = importedTransaction(activity);
  if (isReadable(kept)) {
    const [reference, words] = [referenceOf(kept), JSON.stringify(bankText(kept))];
    const isOf = ({ row: { raw }, text }: Known) => {
      if (ofOthers(raw, kept)) return undefined;
      // Some banks repeat a reference, and a reference of its own may have been worded otherwise since.
      if (sameId(raw, kept)) return 0;
      const sameWords = JSON.stringify(text) === words;
      if (reference !== undefined && referenceOf(raw) === reference) return sameWords ? 1 : 2;
      return sameWords ? 3 : undefined;
    };
    return { money: moneyOfBank(kept), extra: { activity, days: [bookedOn(kept).slice(0, 10)], words: [], isOf } };
  }
  // The other addon keeps no whole transaction: the reference, in the id, is what the bank gave of it.
  const reference = otherAddonRef(activity.sourceRecordId)?.trim();
  const found = reference ? moneyOfHost(activity) : undefined;
  if (!found) return undefined;
  const days = [activity.date.slice(0, 10)];
  return {
    money: found,
    extra: { activity, days, words: [], isOf: ({ row }) => (referenceOf(row.raw) === reference ? 0 : undefined) },
  };
}

/** Wealthfolio counts no activity made void. */
const isVoid = (activity: ActivityDetails | undefined) => activity?.status === 'VOID';

function moneyOfHost({ activityType, assetId, amount, currency }: ActivityDetails): Money | undefined {
  const direction = moneyDirection(activityType, assetId);
  const read = readAmount(amount);
  return direction && read ? money(direction, read, currency) : undefined;
}

/**
 * How well an activity fits a transaction, the lowest first: the day the bank booked it, with the same words then
 * without, the day of the purchase, then a day close to one of them. `off`: how far its likeliest day is from there.
 * Undefined when it does not fit.
 */
function rank({ days, words, isOf }: Extra, one: Known): { level: number; exact: boolean; off: number } | undefined {
  const from = (day: string | undefined, all = days) => Math.min(...all.map((d) => daysApart(d, day) ?? Infinity));
  const likeliest = days.slice(0, 1);
  const booked = from(one.day);
  if (isOf) {
    const level = booked === 0 ? isOf(one) : undefined;
    return level === undefined ? undefined : { level, exact: true, off: 0 };
  }
  const apart = Math.min(booked, from(one.doneOn));
  // Before the first day its account gave, it may be one the bank no longer gives.
  if (apart > DOUBLE_DAYS || (booked > 0 && days.some((d) => d < one.first))) return undefined;
  const sameWords = words.some((w) => one.words.has(w));
  if (booked === 0) return { level: sameWords ? 0 : 1, exact: true, off: from(one.day, likeliest) };
  if (apart === 0) return { level: 2, exact: true, off: from(one.doneOn, likeliest) };
  const off = Math.min(from(one.day, likeliest), from(one.doneOn, likeliest));
  return { level: sameWords ? 3 : 4, exact: false, off };
}

/**
 * Gives each activity to the one transaction it fits best. At the same rank, its likeliest day counts first, then one
 * not imported yet, as the activity is then the only one of it. A transaction takes a second one only once each took
 * one. Nothing depends on the order the bank nor Wealthfolio gives them in.
 */
function share(extras: readonly Extra[], rows: readonly Known[]): Array<[Known, Extra]> {
  const pairs = extras.flatMap((extra) => {
    const fitting = rows.flatMap((one) => {
      const fits = rank(extra, one);
      return fits
        ? [{ extra, one, order: [fits.level, fits.exact ? fits.off : 0, one.counted ? 1 : 0, fits.off] }]
        : [];
    });
    // A copy is of the transaction it is surest of, even one that took another copy.
    const surest = Math.min(...fitting.map(({ order }) => order[0]));
    return extra.isOf ? fitting.filter(({ order }) => order[0] === surest) : fitting;
  });
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  pairs.sort(
    (a, b) =>
      a.order[0] - b.order[0] ||
      a.order[1] - b.order[1] ||
      a.order[2] - b.order[2] ||
      a.order[3] - b.order[3] ||
      text(a.one.own, b.one.own) ||
      text(a.extra.activity.id, b.extra.activity.id),
  );
  const left = new Set(pairs.map(({ extra }) => extra));
  const given: Array<[Known, Extra]> = [];
  while (left.size) {
    const served = new Set<Known>();
    for (const { extra, one } of pairs) {
      if (!left.has(extra) || served.has(one)) continue;
      served.add(one);
      left.delete(extra);
      given.push([one, extra]);
    }
  }
  return given;
}

const grouped = <T, K>(items: readonly T[], keyOf: (item: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
};

/**
 * The other activities that may be the same transaction, for each one that has some. `rows`: all that the bank accounts
 * feeding one Wealthfolio account gave, whatever the page shows. `activities`: all those of that account.
 */
export function possibleDoubles<R extends DoubleRow>(
  rows: readonly R[],
  activities: readonly ActivityDetails[],
  { after, until, askedAt }: DoubleWindow,
  daysOf: (date: string) => string[],
): Map<R, ActivityDetails[]> {
  const claimed = new Set(rows.flatMap(({ activity }) => activity?.id ?? []));
  const firsts = new Map<string, string>();
  for (const { accountUid, raw } of rows) {
    const day = bookedOn(raw).slice(0, 10);
    if (day < (firsts.get(accountUid) ?? '9999')) firsts.set(accountUid, day);
  }
  const byMoney = grouped(
    rows.map((row) => known(row, firsts.get(row.accountUid)!)),
    ({ row }) => moneyOfBank(row.raw),
  );

  const extras = activities.flatMap((activity): Array<{ money: Money; extra: Extra }> => {
    if (claimed.has(activity.id) || isVoid(activity)) return [];
    if (importedRef(activity.sourceRecordId) !== undefined) {
      // Imported since the list was asked for, it may be a transaction the list does not hold.
      const found = importedBefore(activity);
      return !found || Date.parse(activity.createdAt) > askedAt(found.extra.days[0]) ? [] : [found];
    }
    const found = moneyOfHost(activity);
    // Reading a day takes time, and Wealthfolio may hold years of activities.
    if (!found || !byMoney.has(found)) return [];
    const words = [plain(activity.description), plain(activity.comment)].filter(Boolean);
    return [{ money: found, extra: { activity, days: daysOf(activity.date), words } }];
  });
  const sure = extras.filter(({ extra: { days } }) => days.length && days.every((day) => day > after && day <= until));

  const doubles = new Map<R, ActivityDetails[]>();
  for (const [key, group] of grouped(sure, (one) => one.money)) {
    const among = byMoney.get(key) ?? [];
    const found = group.map(({ extra }) => extra);
    // A copy this addon left is of its own transaction: it takes the place of no other activity.
    for (const some of [found.filter((e) => e.isOf), found.filter((e) => !e.isOf)]) {
      for (const [{ row }, { activity }] of share(some, among)) {
        if (isVoid(row.activity)) continue;
        doubles.set(row as R, [...(doubles.get(row as R) ?? []), activity]);
      }
    }
  }
  for (const found of doubles.values()) {
    found.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || (a.id < b.id ? -1 : 1));
  }
  return doubles;
}

/**
 * Whether the other activity is the one 1.x made of a transaction 2.0.0 imported again: of such a pair, the former is
 * the one to delete, as the guide says, or a copy may come back at each sync. Never on its words alone when the bank
 * gave it another reference, as it may be a real one, left by another bank account.
 */
export function isFormerCopy({ activity, raw }: Pick<DoubleRow, 'activity' | 'raw'>, other: ActivityDetails): boolean {
  if (!activity?.sourceRecordId?.startsWith(SOURCE_PREFIX)) return false;
  if (!other.sourceRecordId?.startsWith(LEGACY_SOURCE_PREFIX)) return false;
  const kept: unknown = formerTransaction(other);
  if (!isReadable(kept)) return false;
  const [now, then] = [referenceOf(raw), referenceOf(kept)];
  return now === undefined || then === undefined || now === then || sameId(raw, kept);
}
