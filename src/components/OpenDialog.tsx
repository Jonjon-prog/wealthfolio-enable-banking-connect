import type { BankSync, Dialog } from '../hooks/useBankSync';
import { useHandoffEntry } from './AuthHandoff';
import { EditAccountDialog } from './EditAccountDialog';
import { ManageBankDialog } from './ManageBankDialog';
import { RemoveBankDialog } from './RemoveBankDialog';

/**
 * The dialog the hook has open. Keyed by what it shows: once moved to a consent renewed in another tab, it starts
 * from that consent's saved values, never from a draft made for the old one.
 */
export function OpenDialog({ app }: { app: BankSync }) {
  return app.dialog ? <Shown app={app} dialog={app.dialog} /> : null;
}

/** Mounted while a dialog is open, from one to the next, and gone once none is. */
function Shown({ app, dialog }: { app: BankSync; dialog: Exclude<Dialog, null> }) {
  // The return address pasted in Manage bank and its Finish under way, kept here, above the dialogs: the removal
  // and the account dialog replace Manage bank, and going back brings the address back. Closing forgets both, as
  // the next dialog may be another bank's. It answers one sign-in link: a new one shows an empty field.
  const handoff = useHandoffEntry();
  if (dialog.kind === 'account') {
    return (
      <EditAccountDialog
        key={`${dialog.sessionId}:${dialog.uid}`}
        app={app}
        sessionId={dialog.sessionId}
        uid={dialog.uid}
        from={dialog.from}
      />
    );
  }
  if (dialog.kind === 'bank')
    return <ManageBankDialog key={dialog.sessionId} app={app} sessionId={dialog.sessionId} handoff={handoff} />;
  return <RemoveBankDialog key={dialog.sessionId} app={app} sessionId={dialog.sessionId} />;
}
