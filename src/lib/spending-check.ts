import { msg, type Message } from './message';

export interface SpendingContextLike {
  enabled: boolean;
  accountIds: string[];
}

export function spendingWarning(context: SpendingContextLike | null, accountId: string): Message | null {
  if (!context) return null;
  if (!context.enabled) return msg('spending.disabled');
  if (!context.accountIds.includes(accountId)) return msg('spending.untracked');
  return null;
}
