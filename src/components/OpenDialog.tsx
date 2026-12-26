import { useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { EditAccountDialog } from './EditAccountDialog';
import { ManageBankDialog } from './ManageBankDialog';
import { RemoveBankDialog } from './RemoveBankDialog';

/**
 * The dialog the hook has open. Keyed by what it shows: once moved to a consent renewed in another tab, it starts
 * from that consent's saved values, never from a draft made for the old one. Once the hook closes it, it fades out as
 * it was last shown, whatever became of its bank; a dialog opened meanwhile takes its place at once.
 */
export function OpenDialog({ app }: { app: BankSync }) {
  const [last, setLast] = useState<{ app: BankSync; opening: number; leaving?: BankSync }>({ app, opening: 0 });
  if (last.app !== app) {
    setLast({
      app,
      // Each opening is a dialog of its own: one reopened while it fades never takes the former draft back.
      opening: app.dialog && !last.app.dialog ? last.opening + 1 : last.opening,
      leaving: app.dialog ? undefined : last.app.dialog ? last.app : last.leaving,
    });
  }
  const { opening, leaving } = last;
  const shown = leaving ?? app;
  const { dialog } = shown;
  if (!dialog) return null;
  const { sessionId } = dialog;
  const props = { app: shown, sessionId, closing: leaving !== undefined };
  if (dialog.kind === 'account') {
    const { uid, from } = dialog;
    return <EditAccountDialog key={`${opening}:${sessionId}:${uid}`} {...props} uid={uid} from={from} />;
  }
  if (dialog.kind === 'bank') return <ManageBankDialog key={`${opening}:${sessionId}`} {...props} />;
  return <RemoveBankDialog key={`${opening}:${sessionId}`} {...props} />;
}
