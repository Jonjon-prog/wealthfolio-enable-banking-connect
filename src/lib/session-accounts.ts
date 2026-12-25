import type { SessionAccount } from './client';
import type { Connection, LinkedAccount } from './state';

const hashOf = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

/**
 * The accounts of a new session, as the bank list holds them. One sent without an id stays, with an empty one, for
 * `renewConnection` to count it among those that look alike before it leaves it out.
 */
export const sessionAccounts = (accounts: readonly SessionAccount[]): LinkedAccount[] =>
  accounts.map((a) => {
    const identificationHash = hashOf(a.identification_hash);
    return {
      uid: a.uid || '',
      // Empty when the bank gives no name: `accountLabel` words it where shown, never the id.
      name: a.name || a.details || a.account_id?.iban || '',
      iban: a.account_id?.iban,
      // Kept as sent: a currency assumed for display must not tell accounts apart at the next renewal.
      currency: a.currency ?? '',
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
