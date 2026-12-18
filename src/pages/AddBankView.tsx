import { useState } from 'react';
import { filterAspsps } from '../lib/aspsps';
import type { Aspsp } from '../lib/client';
import { bankInitials, defaultBankColor } from '../lib/bank';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { AuthHandoff } from '../components/AuthHandoff';
import { accountLabel, currencyLabel, numbersUnnamed } from '../lib/accounts';
import { accountState } from '../lib/state';
import { BankMark, DONT_IMPORT, HostWarnings, Note } from '../components/ui';

const COUNTRIES = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IS',
  'IE',
  'IT',
  'LV',
  'LI',
  'LT',
  'LU',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'GB',
];

export function AddBankView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const [country, setCountry] = useState('FR');
  const [query, setQuery] = useState('');
  const [banks, setBanks] = useState<Aspsp[]>([]);
  const [loading, setLoading] = useState(false);
  // The accounts whose choice is being saved: a later choice waits, so a slow "create and link" cannot undo it.
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const save = async (sessionId: string, uid: string, patch: Parameters<BankSync['saveAccount']>[2]) => {
    const key = `${sessionId}:${uid}`;
    setSaving((now) => new Set(now).add(key));
    try {
      await app.saveAccount(sessionId, uid, patch);
    } finally {
      setSaving((now) => {
        const next = new Set(now);
        next.delete(key);
        return next;
      });
    }
  };
  // Banks with an account still to link; one linked or left out of imports needs nothing more.
  const unlinked = app.connections.filter((c) => c.accounts.some((a) => accountState(a) === 'toLink'));

  const load = async () => {
    setLoading(true);
    setBanks(await app.listBanks(country));
    setLoading(false);
  };

  return (
    <>
      <div className="ebs-row ebs-between">
        <div className="ebs-col" style={{ gap: '0.25rem' }}>
          <h1>{t('addBank.title')}</h1>
          <span className="ebs-muted">{t('addBank.subtitle')}</span>
        </div>
        <button className="ebs-btn" onClick={() => app.setView('overview')}>
          {t('common.backToOverview')}
        </button>
      </div>

      <HostWarnings app={app} signIn />

      {(!app.configured || !app.redirectUrl) && (
        <Note tone="warn">
          <span>
            {app.configured ? t('addBank.missingReturnAddress') : t('addBank.missingCredentials')}{' '}
            <button className="ebs-btn" onClick={() => app.setView('settings')}>
              {t('addBank.openSettings')}
            </button>
          </span>
        </Note>
      )}

      <div className="ebs-card" style={{ maxWidth: '51.25rem' }}>
        <strong style={{ fontSize: '0.9375rem' }}>{t('addBank.choose')}</strong>
        <div className="ebs-row">
          <select
            className="ebs-input"
            style={{ width: '6.875rem' }}
            aria-label={t('addBank.country')}
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            {COUNTRIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <input
            className="ebs-input"
            style={{ flex: '1 1 12.5rem', width: 'auto' }}
            placeholder={t('addBank.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="ebs-btn ebs-btn-primary" disabled={!app.configured || loading} onClick={load}>
            {loading ? t('common.loading') : t('addBank.list')}
          </button>
        </div>
        <div className="ebs-row" style={{ maxHeight: '16.25rem', overflow: 'auto' }}>
          {filterAspsps(banks, query).map((b) => (
            <button
              key={b.name}
              className="ebs-chip"
              // Without a return address, Enable Banking refuses the sign-in: the banks stay visible, closed.
              disabled={!app.redirectUrl}
              onClick={() => app.connect(b)}
            >
              <BankMark initials={bankInitials(b.name)} color={defaultBankColor(1)} />
              <span className="ebs-col" style={{ gap: '0.0625rem', alignItems: 'flex-start' }}>
                <strong>{b.name}</strong>
                <span className="ebs-muted" style={{ fontSize: '0.6875rem' }}>
                  {b.maximum_consent_validity
                    ? t('addBank.consentUpTo', { count: Math.round(b.maximum_consent_validity / 86_400) })
                    : t('addBank.consentDefault')}
                </span>
              </span>
            </button>
          ))}
        </div>
        <AuthHandoff app={app} />
        <span className="ebs-muted ebs-small">{t('addBank.consentHint')}</span>
      </div>

      {unlinked.length > 0 && (
        <div className="ebs-card ebs-card-strong" style={{ maxWidth: '51.25rem' }}>
          <strong style={{ fontSize: '0.9375rem' }}>{t('addBank.link.title')}</strong>
          <span className="ebs-muted ebs-small">{t('addBank.link.hint')}</span>
          {unlinked
            .filter((c) => numbersUnnamed(c.accounts))
            .map((c) => (
              <Note key={c.sessionId} tone="info">
                {t('addBank.link.unnamed', { bank: c.aspsp.name })}
              </Note>
            ))}
          {unlinked.flatMap((c) =>
            c.accounts.map((a) => (
              <div
                key={a.uid}
                className="ebs-card"
                style={{ background: 'var(--background)', padding: '1rem', gap: '0.75rem' }}
              >
                <div className="ebs-row ebs-between">
                  <div className="ebs-col" style={{ gap: '0.125rem', minWidth: 0 }}>
                    <strong>{text(accountLabel(a, c.accounts))}</strong>
                    <span className="ebs-muted ebs-small">
                      {c.aspsp.name} · {text(currencyLabel(a.currency))}
                    </span>
                  </div>
                  <select
                    className="ebs-input"
                    style={{ width: '16.25rem' }}
                    aria-label={t('addBank.link.label')}
                    value={a.accountId ?? (accountState(a) === 'ignored' ? DONT_IMPORT : '')}
                    disabled={saving.has(`${c.sessionId}:${a.uid}`)}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value === DONT_IMPORT) void save(c.sessionId, a.uid, { ignored: true });
                      else if (value) void save(c.sessionId, a.uid, { accountId: value });
                    }}
                  >
                    <option value="">{t('addBank.link.placeholder')}</option>
                    <option value="new">{t('addBank.link.create')}</option>
                    {app.accounts
                      .filter((w) => w.isActive && !w.isArchived)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    <option value={DONT_IMPORT}>{t('common.dontImport')}</option>
                  </select>
                </div>
                {app.warningFor(a.accountId) && <Note tone="warn">{text(app.warningFor(a.accountId)!)}</Note>}
              </div>
            )),
          )}
        </div>
      )}

      {app.connections.length > 0 && unlinked.length === 0 && (
        <div className="ebs-row">
          <button className="ebs-btn ebs-btn-primary" onClick={() => app.setView('overview')}>
            {t('addBank.done')}
          </button>
        </div>
      )}
    </>
  );
}
