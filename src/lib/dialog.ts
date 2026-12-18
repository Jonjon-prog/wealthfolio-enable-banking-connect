import type { Successor } from './bank';

/**
 * The dialog the overview shows. An account dialog opened from Manage bank goes back there once closed; the
 * removal always does, as it opens from there.
 */
export type Dialog =
  | { kind: 'account'; sessionId: string; uid: string; from?: 'bank' }
  | { kind: 'bank'; sessionId: string }
  | { kind: 'remove'; sessionId: string }
  | null;

type Open = Exclude<Dialog, null>;

const uidOf = (dialog: Open) => (dialog.kind === 'account' ? dialog.uid : undefined);

/** Whether `open` shows what `expected` shows, wherever each was opened from. */
export function sameDialog(open: Dialog, expected: Open): boolean {
  return (
    !!open && open.kind === expected.kind && open.sessionId === expected.sessionId && uidOf(open) === uidOf(expected)
  );
}

/** Where closing `open` leads: Manage bank for a dialog opened from there, else nothing. */
const back = (open: Open): Dialog =>
  open.kind === 'remove' || (open.kind === 'account' && open.from === 'bank')
    ? { kind: 'bank', sessionId: open.sessionId }
    : null;

/** The dialog to show once `expected` closes: `open` itself when another one is shown. */
export function closedTo(open: Dialog, expected: Open): Dialog {
  return open && sameDialog(open, expected) ? back(open) : open;
}

/** The dialog to show once `expected` sends the user to another page of Wealthfolio: none, Manage bank included. */
export function closedAll(open: Dialog, expected: Open): Dialog {
  return sameDialog(open, expected) ? null : open;
}

/** The same dialog on what took over from the session it showed, or none once nothing did. */
export function dialogOn(open: Open, next: Successor): Dialog {
  const sessionId = next.connection?.sessionId;
  if (!sessionId) return null;
  if (open.kind !== 'account') return { kind: open.kind, sessionId };
  if (next.account) return { ...open, sessionId, uid: next.account.uid };
  return back({ ...open, sessionId });
}
