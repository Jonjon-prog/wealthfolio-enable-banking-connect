import { msg, type Message } from './message';

export interface SpendingContextLike {
  enabled: boolean;
  accountIds: string[];
}

/**
 * Why the transactions of `accountId` would not show in Spending, if they would not. `button`: the page offers the
 * button that opens Wealthfolio's Spending tracker, so the sentence does not tell the way there.
 */
export function spendingWarning(
  context: SpendingContextLike | null,
  accountId: string,
  { button = false } = {},
): Message | null {
  if (!context) return null;
  if (!context.enabled) return button ? msg('spending.disabledHere') : msg('spending.disabled');
  if (!context.accountIds.includes(accountId))
    return button ? msg('spending.untrackedHere') : msg('spending.untracked');
  return null;
}
