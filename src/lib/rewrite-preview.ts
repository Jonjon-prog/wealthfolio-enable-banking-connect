import { isRecord, keptTransaction, type WithMetadata } from './activity-raw';
import { bankText, type BankText, type BankTransaction } from './bank-transaction';
import { importedRef } from './record-id';

/** What the preview needs of an activity of the host, whose date is a Date on an older one. */
interface ImportedActivity extends WithMetadata {
  sourceRecordId?: string;
  date: string | Date;
}

const PREVIEWED = 4;

const textOrNone = (value: unknown) => value === undefined || value === null || typeof value === 'string';
const nameIsText = (party: unknown) =>
  party === undefined || party === null || (isRecord(party) && textOrNone(party.name));

/** The bank's transaction an import kept with its activity, whose text can be read. */
function rawTransaction(activity: ImportedActivity): BankTransaction | undefined {
  const raw = keptTransaction(activity);
  if (!raw) return undefined;
  const lines: unknown = raw.remittance_information ?? [];
  if (!Array.isArray(lines) || !lines.every((line) => typeof line === 'string')) return undefined;
  // The preview shows the counterparty's name too: anything but a text would break it.
  if (!nameIsText(raw.creditor) || !nameIsText(raw.debtor)) return undefined;
  return raw as unknown as BankTransaction;
}

/**
 * The bank's texts of the last transactions this addon imported, as the bank sent them, for the rules to be tried on:
 * each once, read from Wealthfolio without asking the bank. One with a name alone has nothing for the rules to read.
 */
export function recentBankTexts(activities: readonly ImportedActivity[]): BankText[] {
  const seen = new Map<string, BankText>();
  const newestFirst = activities
    .filter((a) => importedRef(a.sourceRecordId) !== undefined)
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  for (const activity of newestFirst) {
    const raw = rawTransaction(activity);
    if (!raw) continue;
    const text = bankText(raw);
    const read = text.remittance.trim();
    if (read && !seen.has(read)) seen.set(read, text);
    if (seen.size === PREVIEWED) break;
  }
  return [...seen.values()];
}
