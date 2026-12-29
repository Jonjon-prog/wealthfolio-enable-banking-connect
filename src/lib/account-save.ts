import { asShown, sameSettings, savedSettings, type AccountSettings, type ShownSettings } from './account-draft';
import { ignoreAccount, updateAccount } from './bank';
import { withAbsent, withoutDeadLink } from './host-accounts';
import type { Absence, Connection, LinkedAccount } from './state';

/** What a screen saves on a bank account: its settings, or that it is left out of imports. */
export type AccountPatch = { accountId?: string; syncEnabled?: boolean; importFrom?: string } | { ignored: true };

/**
 * What a save comes to: `written`; `kept` as it is, when the user changed nothing or the same was saved elsewhere;
 * `changed` elsewhere since the screen showed it, so nothing is written over; `gone` with its bank.
 */
export type SaveVerdict = 'written' | 'kept' | 'changed' | 'gone';

/**
 * Saves `patch` on the account `uid` of the list storage holds, unless its settings are no longer the ones the screen
 * showed: what another tab saved is never written over. A list left as it is comes back itself. `settings`: what the
 * screens then show of an account written.
 */
export function saveOver(
  connections: Connection[],
  {
    sessionId,
    uid,
    patch,
    shown,
    absent,
  }: {
    sessionId: string;
    uid: string;
    patch: AccountPatch;
    shown: ShownSettings;
    absent: ReadonlyMap<string, Absence>;
  },
): { verdict: SaveVerdict; list: Connection[]; settings?: AccountSettings } {
  const find = (list: Connection[]): LinkedAccount | undefined =>
    list.find((c) => c.sessionId === sessionId)?.accounts.find((a) => a.uid === uid);
  const account = find(connections);
  if (!account) return { verdict: 'gone', list: connections };
  const list =
    'ignored' in patch
      ? ignoreAccount(connections, sessionId, uid)
      : updateAccount(
          // A pause of the link to a deleted account does not hold back the new one.
          patch.accountId ? withoutDeadLink(connections, sessionId, uid, absent) : connections,
          sessionId,
          uid,
          patch,
        );
  const wanted = savedSettings(find(list)!);
  const stored = savedSettings(account);
  // The screens show an account whose Wealthfolio account was deleted without the link that storage keeps.
  const seen = (from: Connection[]) => savedSettings(find(withAbsent(from, absent))!);
  if (sameSettings(wanted, shown)) return { verdict: 'kept', list: connections };
  if (asShown(stored, shown) || asShown(seen(connections), shown))
    return { verdict: 'written', list, settings: seen(list) };
  return { verdict: sameSettings(wanted, stored) ? 'kept' : 'changed', list: connections };
}
