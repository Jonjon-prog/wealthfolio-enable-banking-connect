import type { BankSync } from '../hooks/useBankSync';
import { EditAccountDialog } from './EditAccountDialog';
import { ManageBankDialog } from './ManageBankDialog';

/**
 * The dialog the hook has open. Keyed by what it shows: once moved to a consent renewed in another tab, it starts
 * from that consent's saved values, never from a draft made for the old one.
 */
export function OpenDialog({ app }: { app: BankSync }) {
  const { dialog } = app;
  if (dialog?.kind === 'account') {
    return (
      <EditAccountDialog
        key={`${dialog.sessionId}:${dialog.uid}`}
        app={app}
        sessionId={dialog.sessionId}
        uid={dialog.uid}
      />
    );
  }
  if (dialog?.kind === 'bank')
    return <ManageBankDialog key={dialog.sessionId} app={app} sessionId={dialog.sessionId} />;
  return null;
}
