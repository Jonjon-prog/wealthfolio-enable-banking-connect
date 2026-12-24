import { activityTypeFor, CREDIT_CARD, type ImportedType } from './activity-type';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import { resolveEntry, type BankTransaction } from './mapping';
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

export interface EntryRow {
  ref: string;
  accountUid: string;
  date: string;
  text: string;
  amount: number;
  currency: string;
  status: EntryStatus;
  /** The type an import gives it, on the Wealthfolio account linked. */
  activityType: ImportedType;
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

export function importedRefs(activities: Stored[]): Set<string> {
  const refs = new Set<string>();
  for (const { sourceRecordId } of activities) {
    const ref = importedRef(sourceRecordId);
    if (ref !== undefined) refs.add(ref);
  }
  return refs;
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

export function toEntryRows(
  accountUid: string,
  transactions: BankTransaction[],
  imported: Set<string>,
  accountType?: string,
): EntryRow[] {
  const seen = new Map<string, number>();
  const rows: EntryRow[] = [];

  for (const raw of transactions) {
    const entry = resolveEntry(raw, seen);
    if (!entry) continue;
    const amount = Math.abs(Number(raw.transaction_amount.amount));
    rows.push({
      ref: entry.id,
      accountUid,
      date: entry.date,
      text: [entry.counterparty, entry.remittance].filter(Boolean).join(' — '),
      amount: entry.isCredit ? amount : -amount,
      currency: raw.transaction_amount.currency,
      status: imported.has(entry.id) ? 'imported' : 'not-imported',
      activityType: activityTypeFor(entry.isCredit, accountType),
      raw,
    });
  }
  return rows;
}

export function summarizeEntries(rows: EntryRow[]): Record<'all' | EntryStatus, number> {
  const summary = { all: rows.length, imported: 0, 'not-imported': 0 };
  for (const row of rows) summary[row.status]++;
  return summary;
}
