import type { ActivityImport, ActivityUpdate } from '@wealthfolio/addon-sdk';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from '../lib/addon-id';
import type { BankTransaction } from '../lib/bank-transaction';
import type { HostAccount } from '../lib/host-accounts';

/** An activity as Wealthfolio stores it. */
export interface Held {
  id: string;
  accountId: string;
  sourceRecordId: string;
  date: string;
  amount: string;
  activityType: string;
  metadata?: Record<string, unknown>;
}

/**
 * The activity 1.x made of a debit, as Wealthfolio stored it: its id, the reference of the bank or else the
 * `transaction_id`, and what it kept are both under the former id of the addon.
 */
export const former = (raw: BankTransaction, accountId: string, more: Partial<Held> = {}): Held => ({
  id: `former-${raw.entry_reference ?? raw.transaction_id}`,
  accountId,
  sourceRecordId: `${LEGACY_SOURCE_PREFIX}${(raw.entry_reference ?? raw.transaction_id)?.trim()}`,
  date: `${raw.booking_date}T00:00:00+00:00`,
  amount: String(Number(raw.transaction_amount.amount)),
  activityType: 'WITHDRAWAL',
  metadata: { addons: { 'enable-banking-sync': { source: 'enable-banking', raw } } },
  ...more,
});

/**
 * The activity the other addon made of a transaction: nothing of the whole transaction, but its day and its signed
 * amount in the id.
 */
export const foreign = (raw: BankTransaction, accountId: string, more: Partial<Held> = {}): Held => {
  const { amount } = raw.transaction_amount;
  const id = `ref:${raw.entry_reference}|${raw.booking_date}|${raw.credit_debit_indicator === 'DBIT' ? '-' : ''}${amount}`;
  return {
    id: `foreign-${id}`,
    accountId,
    sourceRecordId: `${LEGACY_SOURCE_PREFIX}${id}`,
    date: `${raw.booking_date}T00:00:00+00:00`,
    amount: String(Number(amount)),
    activityType: raw.credit_debit_indicator === 'DBIT' ? 'WITHDRAWAL' : 'DEPOSIT',
    metadata: { addons: { 'enable-banking-sync': { source: 'enable-banking', entryReference: raw.entry_reference } } },
    ...more,
  };
};

/**
 * Wealthfolio as it stores activities: an id once per account, without the spaces around it, whatever the user then
 * changes, and the newest first.
 * Given its `accounts`, it also hides the activities of an archived one, and refuses one it does not hold, as 3.14.1
 * does; the test archives, restores or removes them in place. `ignoresArgument`: a later version that would never give
 * the archived accounts.
 */
export function wealthfolio(accounts?: HostAccount[], { ignoresArgument = false } = {}) {
  const held: Held[] = [];
  let next = 0;
  const exists = (id: string) => !accounts || accounts.some((a) => a.id === id);
  const getAll = async (includeArchived?: boolean) =>
    (accounts ?? []).filter((a) => !a.isArchived || (includeArchived === true && !ignoresArgument));
  const checkImport = async (rows: ActivityImport[]) =>
    rows.map((row) =>
      exists(row.accountId)
        ? row
        : { ...row, isValid: false, errors: { general: ['Validation failed: Record not found'] } },
    );
  const importActivities = async (rows: ActivityImport[]) => {
    // The whole import fails, unlike one with an invalid row.
    if (!rows.every((row) => exists(row.accountId))) throw new Error('Record not found');
    const summary = { imported: 0, duplicates: 0, skipped: 0, success: rows.length > 0 };
    for (const row of rows) {
      const sourceRecordId = `${SOURCE_PREFIX}${row.sourceRecordId?.trim()}`;
      if (held.some((h) => h.accountId === row.accountId && h.sourceRecordId === sourceRecordId)) {
        summary.duplicates++;
        summary.skipped++;
        continue;
      }
      held.push({
        id: `act-${next++}`,
        accountId: row.accountId!,
        sourceRecordId,
        date: String(row.date).replace('Z', '+00:00'),
        amount: String(row.amount),
        activityType: row.activityType,
        metadata: { addons: { 'enable-banking-connect': row.metadata } },
      });
      summary.imported++;
    }
    return { summary };
  };
  const getActivities = async (accountId: string) =>
    accounts?.find((a) => a.id === accountId)?.isArchived
      ? []
      : held
          .filter((h) => h.accountId === accountId)
          .map((h) => ({ ...h }))
          .sort((a, b) => b.date.localeCompare(a.date));
  // A field left out keeps its value; the type, the day and the currency are always written.
  const update = async ({ id, accountId, activityType, activityDate, currency, amount }: ActivityUpdate) => {
    const activity = held.find((h) => h.id === id);
    if (!activity) throw new Error('Record not found');
    Object.assign(activity, { accountId, activityType, date: String(activityDate), currency });
    if (amount !== undefined) activity.amount = String(amount);
    return activity;
  };
  return { held, getAll, checkImport, importActivities, getActivities, update };
}
