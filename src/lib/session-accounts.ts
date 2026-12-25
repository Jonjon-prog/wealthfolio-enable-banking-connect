import type { SessionAccount } from './client';
import type { LinkedAccount } from './state';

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
