import { ADDON_ID } from './addon-id';
import { importedRef } from './entries';
import { bankText, importedText, type BankText, type BankTransaction } from './mapping';

/** What the preview needs of an activity of the host, whose date is a Date on an older one. */
interface ImportedActivity {
  sourceRecordId?: string;
  date: string | Date;
  metadata?: string | Record<string, unknown>;
}

const PREVIEWED = 4;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * What this addon kept with an activity. Wealthfolio stores it under the addon's id and hands it back as stored,
 * as an object or as JSON text; a host that kept it as given has it at the top.
 */
function ownMetadata(metadata: ImportedActivity['metadata']): Record<string, unknown> | undefined {
  let stored: unknown = metadata;
  if (typeof stored === 'string') {
    try {
      stored = JSON.parse(stored);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(stored)) return undefined;
  const addons = stored.addons;
  return isRecord(addons) ? (isRecord(addons[ADDON_ID]) ? addons[ADDON_ID] : undefined) : stored;
}

const textOrNone = (value: unknown) => value === undefined || value === null || typeof value === 'string';
const nameIsText = (party: unknown) =>
  party === undefined || party === null || (isRecord(party) && textOrNone(party.name));

/** The bank's transaction an import kept with its activity, whose text can be read. */
function rawTransaction(activity: ImportedActivity): BankTransaction | undefined {
  const raw = ownMetadata(activity.metadata)?.raw;
  if (!isRecord(raw)) return undefined;
  const lines: unknown = raw.remittance_information ?? [];
  if (!Array.isArray(lines) || !lines.every((line) => typeof line === 'string')) return undefined;
  // The rules run on the counterparty's name too: anything but a text would break them.
  if (!nameIsText(raw.creditor) || !nameIsText(raw.debtor)) return undefined;
  return raw as unknown as BankTransaction;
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
