import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { SOURCE_PREFIX } from '../lib/addon-id';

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

/** Wealthfolio as it stores activities: an id once per account, whatever the user then changes, and the newest first. */
export function wealthfolio() {
  const held: Held[] = [];
  let next = 0;
  const importActivities = async (rows: ActivityImport[]) => {
    const summary = { imported: 0, duplicates: 0, skipped: 0, success: rows.length > 0 };
    for (const row of rows) {
      const sourceRecordId = `${SOURCE_PREFIX}${row.sourceRecordId}`;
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
    held.filter((h) => h.accountId === accountId).sort((a, b) => b.date.localeCompare(a.date));
  return { held, importActivities, getActivities };
}
