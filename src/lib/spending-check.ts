import { msg, type Message } from './message';

export interface SpendingContextLike {
  enabled: boolean;
  accountIds: string[];
}

/**
 * Wealthfolio's Spending takes cash and credit card accounts alone, so its tracker does not offer the others. One of an
 * unknown type is taken to be among the first.
 */
export const spendingCanTrack = (accountType: string | undefined): boolean =>
  accountType !== 'SECURITIES' && accountType !== 'CRYPTOCURRENCY';

/**
 * Why the transactions of `accountId` would not show in Spending, if they would not and it could track that account.
 * `button`: the page offers the button that opens Wealthfolio's Spending tracker, so the sentence does not tell the
 * way there.
 */
export function spendingWarning(
  context: SpendingContextLike | null,
  accountId: string,
  { button = false, accountType }: { button?: boolean; accountType?: string } = {},
): Message | null {
  if (!context || !spendingCanTrack(accountType)) return null;
  if (!context.enabled) return button ? msg('spending.disabledHere') : msg('spending.disabled');
  if (!context.accountIds.includes(accountId))
    return button ? msg('spending.untrackedHere') : msg('spending.untracked');
  return null;
}
