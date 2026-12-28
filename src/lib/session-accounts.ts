import { isAccountKind } from './accounts';
import type { SessionAccount } from './client';
import type { Connection, LinkedAccount } from './state';

const MAX_TEXT = 200;
// The schemes that number an account or a card. The others may identify its holder, such as a passport.
const ACCOUNT_SCHEMES: readonly unknown[] = ['BBAN', 'MIBN', 'CPAN', 'BGNR', 'PGNR'];

/** What the bank sent as a text, without its outer spaces and cut; undefined for anything else. */
function shownText(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? [...text].slice(0, MAX_TEXT).join('') : undefined;
}

/**
 * The last four characters of an account's other identifier, when they are digits of a longer number. A bank's own
 * scheme (BANK) may hold anything: only a card's, as long as a card number, is taken for one.
 */
function endOf(other: unknown, kind: unknown): string | undefined {
  if (!other || typeof other !== 'object') return undefined;
  const { identification, scheme_name } = other as { identification?: unknown; scheme_name?: unknown };
  if (typeof identification !== 'string') return undefined;
  const compact = identification.replace(/\s+/g, '');
  const ofCard = kind === 'CARD' && scheme_name === 'BANK' && /^\d{13,19}$/.test(compact);
  if (!ofCard && !ACCOUNT_SCHEMES.includes(scheme_name)) return undefined;
  return compact.length > 8 && /\d{4}$/.test(compact) ? compact.slice(-4) : undefined;
}

const hashOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

/**
 * The accounts of a new session, as the bank list holds them. One sent without an id stays, with an empty one, for
 * `renewConnection` to count it among those that look alike before it leaves it out.
 */
export const sessionAccounts = (accounts: readonly SessionAccount[]): LinkedAccount[] =>
  accounts.map((a) => {
    const identificationHash = hashOf(a.identification_hash);
    const iban = a.account_id?.iban;
    const details = shownText(a.details);
    const product = shownText(a.product);
    const otherId = iban ? undefined : endOf(a.account_id?.other, a.cash_account_type);
    return {
      uid: a.uid || '',
      // As sent: a renewal matches an account without a hash or an IBAN by it. Empty when the bank gives no name: `accountLabel` words it where shown, never the id.
      name: (typeof a.name === 'string' && a.name) || (typeof a.details === 'string' && a.details) || iban || '',
      iban,
      // Kept as sent: a currency assumed for display must not tell accounts apart at the next renewal.
      currency: a.currency ?? '',
      ...(details && { details }),
      ...(product && { product }),
      ...(isAccountKind(a.cash_account_type) && { kind: a.cash_account_type }),
      ...(otherId && { otherId }),
      ...(identificationHash && { identificationHash }),
    };
  });

/** Enable Banking sends no id for an account it cannot read, such as one blocked or closed at the bank. */
export const isReadable = ({ uid }: Pick<LinkedAccount, 'uid'>) => uid !== '';

/** How long a renewal waits at most for the hashes of the accounts it renews. */
export const HASHES_WAIT_MS = 10_000;

/** Whether a listed account has no hash yet, as its bank was connected before the addon kept them. */
export const awaitsHashes = (connection: Connection) => connection.accounts.some((a) => !a.identificationHash);

/**
 * Records the hashes `GET /sessions/{id}` gives (`accounts_data`, as sent) on the accounts of `sessionId` that have
 * none, if the list still holds it; else returns the list as it is.
 */
export function withAccountHashes(connections: Connection[], sessionId: string, sent: unknown): Connection[] {
  if (!Array.isArray(sent)) return connections;
  const hashFor = (uid: string) => {
    const hashes = new Set(sent.filter((a) => a?.uid === uid).flatMap((a) => hashOf(a.identification_hash) ?? []));
    return hashes.size === 1 ? [...hashes][0] : undefined;
  };
  let changed = false;
  const list = connections.map((c) => {
    if (c.sessionId !== sessionId) return c;
    const accounts = c.accounts.map((a) => {
      const identificationHash = a.identificationHash ? undefined : hashFor(a.uid);
      if (!identificationHash) return a;
      changed = true;
      return { ...a, identificationHash };
    });
    return { ...c, accounts };
  });
  return changed ? list : connections;
}
