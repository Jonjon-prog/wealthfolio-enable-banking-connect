import { DialogTitle } from '@wealthfolio/ui';
import { useId, useState } from 'react';
import { BANK_COLORS, BANK_INK, bankInitials, colorName, consentTone, daysLeft, syncLabel } from '../lib/bank';
import { calendarDate } from '../lib/formatting';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { AuthHandoff, useHandoffEntry } from './AuthHandoff';
import { HostDialog } from './ui';

export function ManageBankDialog({ app, sessionId }: { app: BankSync; sessionId: string }) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const [confirming, setConfirming] = useState(false);
  // Kept here, above the host dialog, so a switch to or from the mobile sheet keeps it.
  const handoff = useHandoffEntry();
  const colorLabel = useId();
  if (!connection) return null;

  const close = () => app.setDialog(null);
  const days = daysLeft(connection.validUntil, app.now);
  const tone = consentTone(days);
  const color = connection.color ?? BANK_COLORS[0];
  const imported = connection.accounts.reduce((n, a) => n + (app.stats[a.uid]?.imported ?? 0), 0);

  return (
    <HostDialog keep={!!app.authUrl && handoff.draft.trim() !== ''} onClose={close}>
      <DialogTitle className="sr-only">{t('manageBank.label')}</DialogTitle>
      <div className="ebs-row ebs-between" style={{ flexWrap: 'nowrap' }}>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 12 }}>
          <svg width="40" height="40" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="14" fill={color} />
            <text x="14" y="18" textAnchor="middle" fontSize="11" fontWeight="700" fill={BANK_INK}>
              {bankInitials(connection.aspsp.name)}
            </text>
          </svg>
          <div className="ebs-col" style={{ gap: 2 }}>
            <strong style={{ fontSize: 17 }}>{connection.aspsp.name}</strong>
            <span className="ebs-muted ebs-small">
              {t('manageBank.appliesTo', { count: connection.accounts.length })}
            </span>
          </div>
        </div>
      </div>

      <div className="ebs-card" style={{ padding: 16, gap: 10 }}>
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

      <div className="ebs-col" style={{ gap: 10 }}>
        <span className="ebs-label" id={colorLabel}>
          {t('manageBank.color')}
        </span>
        <div className="ebs-row" role="group" aria-labelledby={colorLabel} style={{ gap: 12, padding: 4 }}>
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

      <div className="ebs-col" style={{ gap: 10 }}>
        <span className="ebs-label">{t('manageBank.accounts')}</span>
        {connection.accounts.map((a) => (
          <div
            key={a.uid}
            className="ebs-row ebs-between"
            style={{
              border: '1px solid var(--border)',
              background: 'var(--card)',
              borderRadius: 12,
              padding: '12px 14px',
            }}
          >
            <div className="ebs-col" style={{ gap: 2, minWidth: 0 }}>
              <strong className="ebs-small">{a.name}</strong>
              <span className="ebs-muted" style={{ fontSize: 11 }}>
                {a.accountId
                  ? t('common.feeds', { account: app.wfAccountName(a.accountId) ?? t('common.aWealthfolioAccount') })
                  : t('common.notLinkedInline')}
              </span>
            </div>
            <button className="ebs-btn" onClick={() => app.setDialog({ kind: 'account', sessionId, uid: a.uid })}>
              {t('common.editAccount')}
            </button>
          </div>
        ))}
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
        style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 18 }}
      >
        <button className="ebs-btn" onClick={close}>
          {t('manageBank.close')}
        </button>
      </div>
    </HostDialog>
  );
}
