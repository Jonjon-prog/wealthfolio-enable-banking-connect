import { importedRef } from './entries';
import { bankText, importedText, type BankText, type BankTransaction } from './mapping';

/** What the preview needs of an activity of the host, whose date is a Date on an older one. */
interface ImportedActivity {
  sourceRecordId?: string;
  date: string | Date;
  metadata?: Record<string, unknown>;
}

const PREVIEWED = 4;

/** The bank's transaction an import kept with its activity, whose text can be read. */
function rawTransaction(activity: ImportedActivity): BankTransaction | undefined {
  const raw = activity.metadata?.raw as Partial<BankTransaction> | null | undefined;
  if (!raw || typeof raw !== 'object') return undefined;
  const lines: unknown = raw.remittance_information ?? [];
  if (!Array.isArray(lines) || !lines.every((line) => typeof line === 'string')) return undefined;
  return raw as BankTransaction;
}

/**
 * The bank's texts of the last transactions this addon imported, as the bank sent them, for the rules to be tried on:
 * each once, read from Wealthfolio without asking the bank.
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
    const whole = rewriteBankText(text, []).trim();
    if (whole && !seen.has(whole)) seen.set(whole, text);
    if (seen.size === PREVIEWED) break;
  }
  return [...seen.values()];
}

/** The text an import would write with these rules. */
export const rewriteBankText = importedText;
