import { useNumberFormatting } from '@wealthfolio/ui';
import { bankInitials, consentTone, daysLeft, defaultBankColor, syncLabel, timeAgo } from '../lib/bank';
import { calendarDate, span } from '../lib/formatting';
import { logWording, minutesUntilNextSync } from '../lib/log';
import { MIN_INTERVAL_HOURS } from '../lib/settings';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { Avatar, IconButton, PencilIcon, Switch, SyncIcon } from '../components/ui';

const INTERVALS = [MIN_INTERVAL_HOURS, 24];
const CONSENT_SPAN_DAYS = 90;
const TONE_COLOR = { ok: 'var(--success)', soon: 'var(--warning)', expired: 'var(--destructive)' };

export function OverviewView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const count = (n: number) => formatDecimal(n, { maximumFractionDigits: 0 });
  const { connections, stats, settings, now } = app;
  const accountCount = connections.reduce((n, c) => n + c.accounts.length, 0);
  const linked = connections.flatMap((c) => c.accounts).filter((a) => a.accountId);
  const tracked = linked.filter((a) => !app.warningFor(a.accountId)).length;
  const synced = Object.values(stats).reduce((n, s) => n + s.imported, 0);
  const recent = Object.values(stats).reduce((n, s) => n + s.recent, 0);
  const soon = connections.filter((c) => consentTone(daysLeft(c.validUntil, now)) !== 'ok');
  const next = minutesUntilNextSync(app.lastAutoRun, now, settings.intervalHours);

  const kpis = [
    {
      label: t('overview.kpi.synced'),
      value: count(synced),
      hint: t('overview.kpi.syncedHint'),
    },
    { label: t('overview.kpi.recent'), value: count(recent), hint: t('overview.kpi.recentHint') },
    {
      label: t('overview.kpi.tracked'),
      value: t('overview.kpi.trackedValue', { tracked, total: linked.length }),
      hint: tracked < linked.length ? t('overview.kpi.someUntracked') : t('overview.kpi.allTracked'),
    },
    {
      label: t('overview.kpi.consents'),
      value: count(soon.length),
      hint: soon.length
        ? soon
            .map((c) => t('overview.kpi.endsIn', { bank: c.aspsp.name, count: daysLeft(c.validUntil, now) }))
            .join(', ')
        : t('overview.kpi.nothingToRenew'),
    },
  ];

  const tag = (accountId?: string) => {
    if (!accountId) return { cls: 'ebs-warn', text: t('common.notLinked') };
    if (app.warningFor(accountId)) return { cls: 'ebs-warn', text: t('overview.tag.untracked') };
    return app.spending
      ? { cls: 'ebs-ok', text: t('overview.tag.tracked') }
      : { cls: 'ebs-info', text: t('overview.tag.linked') };
  };

  return (
    <>
      <div className="ebs-row ebs-between" style={{ gap: 16 }}>
        <div className="ebs-col" style={{ gap: 4 }}>
          <h1>{t('overview.title')}</h1>
          <span className="ebs-muted">
            {t('overview.subtitle', {
              banks: t('overview.banks', { count: connections.length }),
              accounts: t('common.accounts', { count: accountCount }),
            })}
          </span>
        </div>
        <div className="ebs-row">
          <span className="ebs-chip" style={{ minHeight: 0, padding: '8px 14px' }}>
            <svg width="10" height="10" aria-hidden="true">
              <circle cx="5" cy="5" r="5" fill={settings.autoSync ? 'var(--success)' : 'var(--muted-foreground)'} />
            </svg>
            {!settings.autoSync
              ? t('overview.autoSyncOff')
              : app.lastAutoRun && next
                ? t('overview.autoSyncOnNext', { count: settings.intervalHours, next: text(span(next * 60_000)) })
                : t('overview.autoSyncOn', { count: settings.intervalHours })}
          </span>
          <button className="ebs-btn" onClick={() => app.setView('entries')}>
            {t('overview.allEntries')}
          </button>
          <button className="ebs-btn" onClick={() => app.setView('settings')}>
            {t('overview.settings')}
          </button>
          <button
            className="ebs-btn ebs-btn-primary"
            disabled={app.busy !== null || !connections.length}
            onClick={() => app.sync({}, 'manual')}
          >
            {app.busy === 'all' ? t('overview.syncing') : t('overview.syncAll')}
          </button>
        </div>
      </div>

      <div className="ebs-row" role="group" aria-label={t('overview.banksLabel')}>
        {connections.map((c, i) => {
          const days = daysLeft(c.validUntil, now);
          const tone = consentTone(days);
          const status =
            tone === 'ok'
              ? t('overview.synced', { when: text(syncLabel(c.accounts, now)) })
              : tone === 'soon'
                ? t('overview.consentEndsIn', { count: days })
                : t('overview.consentExpired');
          return (
            <div key={c.sessionId} className={`ebs-chip ${tone === 'ok' ? '' : 'ebs-chip-warn'}`}>
              <Avatar
                initials={bankInitials(c.aspsp.name)}
                color={c.color ?? defaultBankColor(i)}
                label={t('overview.editBank', { bank: c.aspsp.name })}
                onClick={() => app.setDialog({ kind: 'bank', sessionId: c.sessionId })}
              />
              <span className="ebs-col" style={{ gap: 1, alignItems: 'flex-start' }}>
                <strong>{c.aspsp.name}</strong>
                <span style={{ fontSize: 11, opacity: 0.75 }}>
                  {c.aspsp.country} · {t('common.accounts', { count: c.accounts.length })} · {status}
                </span>
              </span>
            </div>
          );
        })}
        <button
          className="ebs-btn"
          style={{
            borderStyle: 'dashed',
            borderColor: 'var(--foreground)',
            borderRadius: 999,
            background: 'transparent',
          }}
          onClick={() => app.setView('add')}
        >
          {t('overview.addBank')}
        </button>
      </div>

      <div className="ebs-kpis">
        {kpis.map((k) => (
          <div key={k.label} className="ebs-kpi">
            <span className="ebs-label">{k.label}</span>
            <strong>{k.value}</strong>
            <span className="ebs-muted ebs-small">{k.hint}</span>
          </div>
        ))}
      </div>

      <div className="ebs-grid">
        <div className="ebs-main">
          <div className="ebs-row ebs-between">
            <strong style={{ fontSize: 15 }}>{t('overview.accounts')}</strong>
            <span className="ebs-muted ebs-small">{t('overview.accountsHint')}</span>
          </div>
          {!connections.length && (
            <div className="ebs-card">
              <strong>{t('overview.empty.title')}</strong>
              <span className="ebs-muted">{t('overview.empty.body')}</span>
              <button
                className="ebs-btn ebs-btn-primary"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => app.setView('add')}
              >
                {t('overview.empty.action')}
              </button>
            </div>
          )}
          {connections.flatMap((c) =>
            c.accounts.map((a) => {
              const pill = tag(a.accountId);
              const st = app.stats[a.uid];
              return (
                <div key={a.uid} className="ebs-account">
                  <div className="ebs-name">
                    <strong className="ebs-ellipsis" title={a.name} style={{ fontSize: 14 }}>
                      {a.name}
                    </strong>
                    <span className="ebs-muted ebs-small ebs-ellipsis">
                      {c.aspsp.name} ·{' '}
                      {a.accountId
                        ? t('common.feeds', {
                            account: app.wfAccountName(a.accountId) ?? t('common.aWealthfolioAccount'),
                          })
                        : t('common.notLinkedInline')}
                      {a.syncEnabled === false ? ` · ${t('overview.paused')}` : ''}
                    </span>
                  </div>
                  <span className={`ebs-pill ${pill.cls}`}>{pill.text}</span>
                  <div className="ebs-col ebs-small" style={{ gap: 2, width: 170, flex: 'none' }}>
                    <span>{st ? t('overview.recent', { count: st.recent }) : '—'}</span>
                    <span className="ebs-muted">{t('overview.synced', { when: text(syncLabel([a], now)) })}</span>
                  </div>
                  <div className="ebs-row" style={{ gap: 8, flex: 'none', flexWrap: 'nowrap' }}>
                    <IconButton
                      label={t('common.syncThisAccount')}
                      variant="primary"
                      disabled={app.busy !== null || !a.accountId}
                      onClick={() => app.sync({ sessionId: c.sessionId, uid: a.uid }, 'manual')}
                    >
                      <SyncIcon />
                    </IconButton>
                    <IconButton
                      label={t('overview.editThisAccount')}
                      variant="outline"
                      onClick={() => app.setDialog({ kind: 'account', sessionId: c.sessionId, uid: a.uid })}
                    >
                      <PencilIcon />
                    </IconButton>
                  </div>
                </div>
              );
            }),
          )}
        </div>

        <div className="ebs-side">
          <div className="ebs-card">
            <strong style={{ fontSize: 15 }}>{t('overview.schedule.title')}</strong>
            <label className="ebs-row ebs-between">
              <span>{t('overview.schedule.autoSync')}</span>
              <Switch
                on={settings.autoSync}
                label={t('overview.schedule.autoSyncLabel')}
                onChange={(v) => app.updateSettings({ autoSync: v })}
              />
            </label>
            <div className="ebs-row" style={{ gap: 6 }} role="group" aria-label={t('overview.schedule.interval')}>
              {INTERVALS.map((h) => (
                <button
                  key={h}
                  className={`ebs-btn ${settings.intervalHours === h ? 'ebs-btn-primary' : ''}`}
                  style={{ flex: 1, padding: 0 }}
                  onClick={() => app.updateSettings({ intervalHours: h })}
                >
                  {t('overview.schedule.hours', { count: h })}
                </button>
              ))}
            </div>
            <span className="ebs-muted ebs-small" style={{ lineHeight: 1.5 }}>
              {t('overview.schedule.hint')}
            </span>
          </div>

          <div className="ebs-card">
            <strong style={{ fontSize: 15 }}>{t('overview.activity.title')}</strong>
            {!app.log.length && <span className="ebs-muted ebs-small">{t('overview.activity.empty')}</span>}
            {app.log.slice(0, 6).map((l) => (
              <div
                key={`${l.at}-${l.title}`}
                className="ebs-row"
                style={{ flexWrap: 'nowrap', alignItems: 'flex-start', gap: 12 }}
              >
                <svg width="12" height="12" style={{ marginTop: 4, flex: 'none' }} aria-hidden="true">
                  <circle cx="6" cy="6" r="5" fill={l.ok ? 'var(--success)' : 'var(--destructive)'} />
                </svg>
                <div className="ebs-col" style={{ flex: 1, gap: 2 }}>
                  <span style={{ fontWeight: 500 }}>{text(logWording(l, 'title'))}</span>
                  <span className="ebs-muted ebs-small">{text(logWording(l, 'detail'))}</span>
                </div>
                <span className="ebs-muted ebs-small" style={{ whiteSpace: 'nowrap' }}>
                  {text(timeAgo(l.at, now))}
                </span>
              </div>
            ))}
          </div>

          {!!connections.length && (
            <div className="ebs-card">
              <strong style={{ fontSize: 15 }}>{t('overview.consents.title')}</strong>
              {connections.map((c) => {
                const days = daysLeft(c.validUntil, now);
                const tone = consentTone(days);
                return (
                  <div key={c.sessionId} className="ebs-col">
                    <div className="ebs-row ebs-between ebs-small">
                      <strong>{c.aspsp.name}</strong>
                      <span style={{ color: tone === 'ok' ? 'var(--success)' : 'var(--warning)' }}>
                        {t('overview.consents.daysLeft', { count: days })}
                      </span>
                    </div>
                    <div className="ebs-bar">
                      <div
                        style={{
                          width: `${Math.min(100, (days / CONSENT_SPAN_DAYS) * 100)}%`,
                          background: TONE_COLOR[tone],
                        }}
                      />
                    </div>
                    <span className="ebs-muted" style={{ fontSize: 11 }}>
                      {t('overview.consents.expires', { date: text(calendarDate(c.validUntil)) })}
                    </span>
                  </div>
                );
              })}
              {soon.length > 0 && (
                <button
                  className="ebs-btn"
                  onClick={() => app.setDialog({ kind: 'bank', sessionId: soon[0].sessionId })}
                >
                  {t('overview.consents.renew', { bank: soon[0].aspsp.name })}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
