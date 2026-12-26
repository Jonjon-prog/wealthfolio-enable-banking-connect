import { DialogDescription, DialogHeader, DialogTitle } from '@wealthfolio/ui';
import { useId } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { removalSummary } from '../lib/bank';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { HostDialog } from './ui';

/** Confirms the removal of a bank, opened from Manage bank, where keeping it goes back. */
export function RemoveBankDialog({ app, sessionId, closing }: { app: BankSync; sessionId: string; closing?: boolean }) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const keptLabel = useId();
  const lostLabel = useId();
  if (!connection) return null;

  const close = () => app.closeDialog({ kind: 'remove', sessionId });
  const bank = connection.aspsp.name;
  const { kept, syncing } = removalSummary(connection, app.stats);

  return (
    <HostDialog closing={closing} keep={false} onClose={close}>
      <DialogHeader>
        <DialogTitle>{t('removeBank.title', { bank })}</DialogTitle>
        <DialogDescription>
          {text(sentences(msg('removeBank.leaves'), msg('removeBank.nothingDeleted')))}
        </DialogDescription>
      </DialogHeader>

      <div className="ebs-col">
        <strong id={keptLabel}>{t('removeBank.keptTitle')}</strong>
        <ul className="ebs-list" aria-labelledby={keptLabel}>
          {kept > 0 && <li>{t('removeBank.keptTransactions', { count: kept })}</li>}
          <li>{t('removeBank.keptAccounts')}</li>
          <li>{t('removeBank.keptLater', { bank })}</li>
        </ul>
      </div>

      <div className="ebs-col">
        <strong id={lostLabel}>{t('removeBank.lostTitle')}</strong>
        <ul className="ebs-list" aria-labelledby={lostLabel}>
          <li>{t('removeBank.lostConsent')}</li>
          {syncing > 0 && <li>{t('removeBank.lostSync', { count: syncing })}</li>}
          <li>{t('removeBank.lostConnection')}</li>
        </ul>
      </div>

      <div
        className="ebs-row"
        style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: '1.125rem' }}
      >
        <button className="ebs-btn" onClick={close}>
          {t('removeBank.keep')}
        </button>
        <button className="ebs-btn ebs-btn-danger" onClick={() => void app.removeBank(sessionId)}>
          {t('removeBank.confirm', { bank })}
        </button>
      </div>
    </HostDialog>
  );
}
