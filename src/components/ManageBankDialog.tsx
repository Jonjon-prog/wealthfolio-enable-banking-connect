import { DialogTitle, Icons } from '@wealthfolio/ui';
import { useId } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountHeading, accountWithCurrency, currencyNote } from '../lib/accounts';
import { BANK_COLORS, bankInitials, colorName, connectionColor } from '../lib/bank';
import { bankMeta, countryName } from '../lib/overview';
import { accountState } from '../lib/state';
import { AccountFacts } from './AccountFacts';
import { BankMark, HostDialog } from './ui';

/** A bank's color and accounts, and its removal. Its renewal has a page of its own, which shows its sign-in. */
export function ManageBankDialog({ app, sessionId, closing }: { app: BankSync; sessionId: string; closing?: boolean }) {
  const { t, text, language } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const colorLabel = useId();
  const accountsLabel = useId();
  if (!connection) return null;

  const close = () => app.closeDialog({ kind: 'bank', sessionId });
  const color = connectionColor(connection, app.connections.indexOf(connection));
  const bank = connection.aspsp.name;
  const currency = currencyNote(connection.accounts);

  return (
    <HostDialog closing={closing} wide keep={false} onClose={close}>
      <DialogTitle className="sr-only">{t('manageBank.label')}</DialogTitle>
      <div className="ebs-row ebs-bank-id" style={{ flexWrap: 'nowrap', gap: '0.75rem' }}>
        <BankMark initials={bankInitials(bank)} color={color} style={{ width: '2.5rem', height: '2.5rem' }} />
        <div className="ebs-col" style={{ gap: '0.125rem', minWidth: 0 }}>
          <strong style={{ fontSize: '1.0625rem' }}>{bank}</strong>
          <span className="ebs-muted ebs-small">
            {text(bankMeta(connection, countryName(connection.aspsp.country, language)))}
          </span>
        </div>
      </div>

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
            const name = text(accountWithCurrency(a, connection.accounts));
            const state = accountState(a);
            const edit = () => app.setDialog({ kind: 'account', sessionId, uid: a.uid, from: 'bank' });
            const feeds = a.accountId && app.wfAccountName(a.accountId);
            return (
              <li key={a.uid}>
                <div className="ebs-bkl-t">
                  <strong>{text(accountHeading(a, connection.accounts))}</strong>
                  <AccountFacts account={a} bankAccounts={connection.accounts} />
                </div>
                {state === 'linked' ? (
                  <span className="ebs-bkl-e">
                    <span className="ebs-bkl-n">
                      <span className="ebs-muted">{feeds || t('common.feedsUnnamed')}</span>
                      {a.absent && (
                        <span className="ebs-badge warn">
                          {a.absent === 'archived' ? t('common.archived') : t('common.notFound')}
                        </span>
                      )}
                    </span>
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
                    <span className={`ebs-badge ${state === 'toLink' ? 'warn' : 'plain'}`}>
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
        {currency && <p className="ebs-muted ebs-small">{text(currency)}</p>}
      </div>

      <div className="ebs-remove">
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
