import { DialogTitle } from '@wealthfolio/ui';
import { useId, useState } from 'react';
import { BANK_COLORS, bankColor, bankInitials, colorName, consentTone, daysLeft, syncLabel } from '../lib/bank';
import { calendarDate } from '../lib/formatting';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountLabel } from '../lib/accounts';
import { accountState } from '../lib/state';
import { AuthHandoff, useHandoffEntry } from './AuthHandoff';
import { BankMark, FeedsLabel, HostDialog } from './ui';

export function ManageBankDialog({ app, sessionId }: { app: BankSync; sessionId: string }) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const [confirming, setConfirming] = useState(false);
  // Kept here, above the host dialog, so a switch to or from the mobile sheet keeps it.
  const handoff = useHandoffEntry();
  const colorLabel = useId();
  const accountsLabel = useId();
  if (!connection) return null;

  const close = () => app.setDialog(null);
  const days = daysLeft(connection.validUntil, app.now);
  const tone = consentTone(days);
  const color = bankColor(connection.color ?? BANK_COLORS[0]);
  const imported = connection.accounts.reduce((n, a) => n + (app.stats[a.uid]?.imported ?? 0), 0);

  return (
    <HostDialog keep={handoff.draft(app.authUrl).trim() !== ''} onClose={close}>
      <DialogTitle className="sr-only">{t('manageBank.label')}</DialogTitle>
      <div className="ebs-row ebs-between" style={{ flexWrap: 'nowrap' }}>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.75rem' }}>
          <BankMark
            initials={bankInitials(connection.aspsp.name)}
            color={color}
            style={{ width: '2.5rem', height: '2.5rem' }}
          />
          <div className="ebs-col" style={{ gap: '0.125rem' }}>
            <strong style={{ fontSize: '1.0625rem' }}>{connection.aspsp.name}</strong>
            <span className="ebs-muted ebs-small">
              {t('manageBank.appliesTo', { count: connection.accounts.length })}
            </span>
          </div>
        </div>
      </div>

      <div className="ebs-card" style={{ padding: '1rem', gap: '0.625rem' }}>
        <div className="ebs-row ebs-between ebs-small">
          <span className="ebs-muted">{t('manageBank.status')}</span>
          <strong
            style={{
              color: tone === 'ok' ? 'var(--success)' : tone === 'soon' ? 'var(--warning)' : 'var(--destructive)',
            }}
          >
            {tone === 'ok'
              ? t('manageBank.active')
              : tone === 'soon'
                ? t('manageBank.endingSoon')
                : t('manageBank.expired')}
          </strong>
        </div>
        <div className="ebs-row ebs-between ebs-small">
          <span className="ebs-muted">{t('manageBank.consentEnds')}</span>
          <span>{text(calendarDate(connection.validUntil))}</span>
        </div>
        <div className="ebs-row ebs-between ebs-small">
          <span className="ebs-muted">{t('manageBank.daysLeft')}</span>
          <span>{days}</span>
        </div>
        <div className="ebs-row ebs-between ebs-small">
          <span className="ebs-muted">{t('manageBank.lastSync')}</span>
          <span>{text(syncLabel(connection.accounts, app.now))}</span>
        </div>
        <button
          className="ebs-btn ebs-btn-primary"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => app.connect(connection.aspsp)}
        >
          {t('manageBank.renew')}
        </button>
        <AuthHandoff app={app} entry={handoff} />
      </div>

      <div className="ebs-col" style={{ gap: '0.625rem' }}>
        <span className="ebs-label" id={colorLabel}>
          {t('manageBank.color')}
        </span>
        <div
          className="ebs-row"
          role="group"
          aria-labelledby={colorLabel}
          style={{ gap: '0.75rem', padding: '0.25rem' }}
        >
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
        <ul
          className="ebs-col"
          aria-labelledby={accountsLabel}
          style={{ gap: '0.625rem', listStyle: 'none', margin: 0, padding: 0 }}
        >
          {connection.accounts.map((a) => {
            const name = text(accountLabel(a, connection.accounts));
            const state = accountState(a);
            const edit = () => app.setDialog({ kind: 'account', sessionId, uid: a.uid });
            return (
              <li
                key={a.uid}
                className="ebs-row ebs-between"
                style={{
                  border: '1px solid var(--border)',
                  background: 'var(--card)',
                  borderRadius: 'var(--radius)',
                  padding: '0.75rem 0.875rem',
                }}
              >
                <div className="ebs-col" style={{ gap: '0.125rem', minWidth: 0 }}>
                  <strong className="ebs-small">{name}</strong>
                  {a.accountId && (
                    <span className="ebs-muted" style={{ fontSize: '0.6875rem' }}>
                      <FeedsLabel app={app} accountId={a.accountId} />
                    </span>
                  )}
                </div>
                {state === 'linked' ? (
                  <button className="ebs-btn" onClick={edit}>
                    {t('common.editAccount')}
                  </button>
                ) : (
                  <span className="ebs-row" style={{ gap: '0.5rem' }}>
                    <span className={`ebs-badge ${state === 'toLink' ? 'warn' : 'outline'}`}>
                      {state === 'toLink' ? t('common.toLink') : t('common.notImported')}
                    </span>
                    <button
                      className="ebs-btn"
                      aria-label={t('overview.account.linkLabel', { account: name })}
                      onClick={edit}
                    >
                      {t('overview.account.link')}
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="ebs-note ebs-bad" style={{ flexDirection: 'column' }}>
        <strong>{t('manageBank.removeTitle')}</strong>
        <span>
          {t('manageBank.removeEffect', { count: connection.accounts.length })}{' '}
          {t('manageBank.removeKept', { count: imported })} {t('manageBank.removeLater')}
        </span>
        {confirming ? (
          <div className="ebs-row">
            <button className="ebs-btn ebs-btn-danger" onClick={() => app.removeBank(sessionId)}>
              {t('manageBank.confirmRemove', { bank: connection.aspsp.name })}
            </button>
            <button className="ebs-btn" onClick={() => setConfirming(false)}>
              {t('manageBank.keep')}
            </button>
          </div>
        ) : (
          <button
            className="ebs-btn ebs-btn-danger"
            style={{ alignSelf: 'flex-start' }}
            onClick={() => setConfirming(true)}
          >
            {t('manageBank.remove', { bank: connection.aspsp.name })}
          </button>
        )}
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
