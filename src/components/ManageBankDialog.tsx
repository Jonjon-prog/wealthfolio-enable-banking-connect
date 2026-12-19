import { DialogTitle, Icons } from '@wealthfolio/ui';
import { useId } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountLabel, maskIban } from '../lib/accounts';
import { BANK_COLORS, bankInitials, colorName, connectionColor, sameBank } from '../lib/bank';
import { bankMeta, countryName } from '../lib/overview';
import { accountState } from '../lib/state';
import { AuthHandoff, type HandoffEntry } from './AuthHandoff';
import { BankMark, HostDialog } from './ui';

export function ManageBankDialog({
  app,
  sessionId,
  handoff,
}: {
  app: BankSync;
  sessionId: string;
  /** The return address pasted here, kept by `OpenDialog` through the removal dialog. */
  handoff: HandoffEntry;
}) {
  const { t, text, language } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  // The overview's Renew opens this dialog and starts the sign-in, which waits here. Its draft is kept above the
  // host dialog, so a switch to or from the mobile sheet keeps it.
  const colorLabel = useId();
  const accountsLabel = useId();
  if (!connection) return null;

  const close = () => app.closeDialog({ kind: 'bank', sessionId });
  const color = connectionColor(connection, app.connections.indexOf(connection));
  const bank = connection.aspsp.name;

  return (
    <HostDialog wide keep={handoff.draft(app.authUrl).trim() !== ''} onClose={close}>
      <DialogTitle className="sr-only">{t('manageBank.label')}</DialogTitle>
      <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.75rem' }}>
        <BankMark initials={bankInitials(bank)} color={color} style={{ width: '2.5rem', height: '2.5rem' }} />
        <div className="ebs-col" style={{ gap: '0.125rem', minWidth: 0 }}>
          <strong style={{ fontSize: '1.0625rem' }}>{bank}</strong>
          <span className="ebs-muted ebs-small">
            {text(bankMeta(connection, countryName(connection.aspsp.country, language)))}
          </span>
        </div>
      </div>

      {/* Only the sign-in to this bank: another bank's, started from Add a bank, shows there. */}
      {app.authBank && sameBank(app.authBank, connection.aspsp) && <AuthHandoff app={app} entry={handoff} />}

      <div className="ebs-col" style={{ gap: '0.625rem' }}>
        <span className="ebs-label" aria-hidden="true">
          {t('manageBank.colorTitle')}
        </span>
        <span id={colorLabel} className="sr-only">
          {t('manageBank.color')}
        </span>
        <div className="ebs-swatches" role="group" aria-labelledby={colorLabel}>
          {BANK_COLORS.map((c) => (
            <button
              key={c}
              className="ebs-swatch"
              aria-label={text(colorName(c))}
              aria-pressed={c === color}
              style={{ background: c }}
              onClick={() => app.setColor(sessionId, c)}
            />
          ))}
        </div>
      </div>

      <div className="ebs-col" style={{ gap: '0.625rem' }}>
        <span className="ebs-label" id={accountsLabel}>
          {t('manageBank.accounts')}
        </span>
        <ul className="ebs-bkl" aria-labelledby={accountsLabel}>
          {connection.accounts.map((a) => {
            const name = text(accountLabel(a, connection.accounts));
            const iban = maskIban(a.iban);
            const state = accountState(a);
            const edit = () => app.setDialog({ kind: 'account', sessionId, uid: a.uid, from: 'bank' });
            const feeds = a.accountId && app.wfAccountName(a.accountId);
            return (
              <li key={a.uid}>
                <div className="ebs-bkl-t">
                  <strong>{name}</strong>
                  {iban && <span className="ebs-mono">{iban}</span>}
                </div>
                {state === 'linked' ? (
                  <span className="ebs-bkl-e">
                    <span className="ebs-muted">{feeds || t('common.feedsUnnamed')}</span>
                    <button
                      className="ebs-btn ebs-btn-ghost ebs-ib"
                      aria-label={t('overview.account.edit', { account: name })}
                      onClick={edit}
                    >
                      <Icons.Pencil />
                    </button>
                  </span>
                ) : (
                  <span className="ebs-bkl-e">
                    <span className={`ebs-badge ${state === 'toLink' ? 'warn' : 'outline'}`}>
                      {state === 'toLink' ? t('common.toLink') : t('common.notImported')}
                    </span>
                    <button
                      className="ebs-btn ebs-btn-sm"
                      aria-label={t('overview.account.linkLabel', { account: name })}
                      onClick={edit}
                    >
                      <Icons.Link />
                      {t('overview.account.link')}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="ebs-row ebs-between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <div className="ebs-col" style={{ gap: '0.125rem' }}>
          <strong>{t('manageBank.removeTitle')}</strong>
          <span className="ebs-muted ebs-small">{t('manageBank.removeNote')}</span>
        </div>
        <button
          className="ebs-btn ebs-btn-danger"
          aria-haspopup="dialog"
          onClick={() => app.setDialog({ kind: 'remove', sessionId })}
        >
          {t('manageBank.remove')}
        </button>
      </div>

      <div
        className="ebs-row"
        style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: '1.125rem' }}
      >
        <button className="ebs-btn" onClick={close}>
          {t('manageBank.close')}
        </button>
      </div>
    </HostDialog>
  );
}
