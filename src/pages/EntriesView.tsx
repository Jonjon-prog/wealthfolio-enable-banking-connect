import { useAmountFormatting } from '@wealthfolio/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SOURCE_PREFIX } from '../lib/addon-id';
import { activityTypeLabel, summarizeEntries, type EntryStatus } from '../lib/entries';
import type { BankSync, EntryItem } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountLabel } from '../lib/accounts';
import { accountState } from '../lib/state';
import { calendarDate, signedAmount } from '../lib/formatting';
import { apiProblem } from '../lib/api-problem';

const keyOf = (e: EntryItem) => `${e.accountUid}:${e.ref}`;

export function EntriesView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const [items, setItems] = useState<EntryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [status, setStatus] = useState<'all' | EntryStatus>('all');
  const [account, setAccount] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { fetchEntries, api } = app;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await fetchEntries(days));
    } catch (e) {
      api.toast.error(text(apiProblem(e, 'banks')));
    } finally {
      setLoading(false);
    }
  }, [fetchEntries, days, api, text]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the bank on mount, setState runs after awaiting it
    void load();
  }, [load]);

  const options = app.connections.flatMap((c) =>
    c.accounts
      .filter((a) => accountState(a) !== 'ignored')
      .map((a) => ({ uid: a.uid, label: `${c.aspsp.name} · ${text(accountLabel(a, c.accounts))}` })),
  );
  // An account chosen here can leave the list, left out of imports or dropped by a renewal in another tab: the
  // filter then goes back to every account, rather than keep one that no longer shows.
  const chosen = options.some((o) => o.uid === account) ? account : '';
  const scoped = useMemo(() => items.filter((i) => !chosen || i.accountUid === chosen), [items, chosen]);
  const counts = summarizeEntries(scoped);
  const shown = scoped.filter(
    (i) =>
      (status === 'all' || i.status === status) &&
      (!query || `${i.text} ${i.ref}`.toLowerCase().includes(query.toLowerCase())),
  );

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      api.toast.success(t('entries.copied'));
    } catch {
      api.toast.error(t('entries.copyBlocked'));
    }
  };

  // As the Spending tracker button does: a refusal to open the page only goes to the log.
  const openActivities = async () => {
    try {
      await api.navigation.navigate('/activities');
    } catch (e) {
      api.logger.warn(`Could not open the activities: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const tabs: Array<[typeof status, string]> = [
    ['all', t('entries.all')],
    ['imported', t('entries.imported')],
    ['not-imported', t('entries.notImported')],
  ];
  const periods = [
    { days: 30, label: t('entries.last30') },
    { days: 90, label: t('entries.last90') },
    { days: 365, label: t('entries.last365') },
  ];

  return (
    <>
      <div className="ebs-row ebs-between">
        <div className="ebs-col" style={{ gap: '0.25rem', maxWidth: '45rem' }}>
          <h1>{t('entries.title')}</h1>
          <span className="ebs-muted" style={{ lineHeight: 1.5 }}>
            {t('entries.subtitle')}
          </span>
        </div>
        <div className="ebs-row">
          <button
            className="ebs-btn"
            onClick={() =>
              copy(
                JSON.stringify(
                  shown.map((s) => s.raw),
                  null,
                  2,
                ),
              )
            }
          >
            {t('entries.copyVisible')}
          </button>
          <button className="ebs-btn" onClick={() => app.setView('overview')}>
            {t('common.backToOverview')}
          </button>
          <button className="ebs-btn ebs-btn-primary" disabled={loading} onClick={load}>
            {loading ? t('common.loading') : t('entries.reload')}
          </button>
        </div>
      </div>

      <div className="ebs-tabs" role="tablist" aria-label={t('entries.statusLabel')}>
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            className="ebs-tab"
            aria-selected={status === key}
            onClick={() => setStatus(key)}
          >
            {label} <strong style={{ marginInlineStart: '0.375rem' }}>{counts[key]}</strong>
          </button>
        ))}
      </div>

      <div className="ebs-row">
        <input
          className="ebs-input"
          style={{ flex: '2 1 17.5rem', width: 'auto', minWidth: 0 }}
          placeholder={t('entries.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="ebs-input"
          style={{ flex: '0 1 16.25rem', width: 'auto', minWidth: 0 }}
          aria-label={t('entries.account')}
          value={chosen}
          onChange={(e) => setAccount(e.target.value)}
        >
          <option value="">{t('entries.allAccounts')}</option>
          {options.map((o) => (
            <option key={o.uid} value={o.uid}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          className="ebs-input"
          style={{ flex: '0 1 11.875rem', width: 'auto', minWidth: 0 }}
          aria-label={t('entries.period')}
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {periods.map((p) => (
            <option key={p.days} value={p.days}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div className="ebs-card" style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
        {!shown.length && (
          <div style={{ padding: '1.25rem' }} className="ebs-muted">
            {loading ? t('entries.loadingEntries') : t('entries.empty')}
          </div>
        )}
        {shown.map((e) => {
          const expanded = open === keyOf(e);
          return (
            <div
              key={keyOf(e)}
              className="ebs-table-row"
              style={{ background: expanded ? 'var(--muted)' : 'transparent' }}
            >
              <div className="ebs-entry">
                <span style={{ flex: '0 0 7.375rem' }}>
                  <span className={`ebs-pill ${e.status === 'imported' ? 'ebs-ok' : 'ebs-warn'}`}>
                    {e.status === 'imported' ? t('entries.imported') : t('entries.notImported')}
                  </span>
                </span>
                <span style={{ flex: '0 0 7rem' }} className="ebs-muted">
                  {text(calendarDate(e.date))}
                </span>
                <span
                  style={{ flex: '0 0 8.125rem' }}
                  className="ebs-muted ebs-ellipsis"
                  title={`${e.bank} · ${text(e.accountName)}`}
                >
                  {e.bank}
                </span>
                <span style={{ flex: '1 1 12.5rem', minWidth: 0 }} className="ebs-ellipsis" title={e.text}>
                  {e.text}
                </span>
                <strong
                  style={{
                    flex: '0 0 6.875rem',
                    textAlign: 'end',
                    color: e.amount < 0 ? 'var(--destructive-subtle-foreground)' : 'var(--success-subtle-foreground)',
                  }}
                >
                  {signedAmount(e.amount, e.currency, formatAmount)}
                </strong>
                <button
                  className="ebs-btn"
                  aria-expanded={expanded}
                  style={{ flex: '0 0 6rem', padding: 0 }}
                  onClick={() => setOpen(expanded ? null : keyOf(e))}
                >
                  {expanded ? t('entries.hide') : t('entries.details')}
                </button>
              </div>
              {expanded && (
                <div
                  className="ebs-row"
                  style={{ alignItems: 'flex-start', gap: '1rem', padding: '0.25rem 1rem 1.125rem' }}
                >
                  <div className="ebs-col" style={{ flex: '1 1 23.75rem', minWidth: 0, gap: '0.5rem' }}>
                    <span className="ebs-label">{t('entries.raw')}</span>
                    <pre className="ebs-pre">{JSON.stringify(e.raw, null, 2)}</pre>
                  </div>
                  <div className="ebs-col" style={{ flex: '1 1 20rem', minWidth: 0, gap: '0.5rem' }}>
                    <span className="ebs-label">{t('entries.inWealthfolio')}</span>
                    <div className="ebs-pre ebs-col" style={{ gap: '0.5rem' }}>
                      {(e.activity
                        ? [
                            [
                              t('entries.field.activityType'),
                              text(activityTypeLabel(e.activity.activityType, e.accountType)),
                            ],
                            [t('entries.field.amount'), formatAmount(e.activity.amount, e.activity.currency)],
                            [t('entries.field.date'), text(calendarDate(new Date(e.activity.date)))],
                            [t('entries.field.account'), e.activity.accountName],
                            [t('entries.field.sourceRecordId'), e.activity.sourceRecordId ?? ''],
                            [t('entries.field.activityId'), e.activity.id],
                            [t('entries.field.importRun'), e.activity.importRunId ?? '—'],
                          ]
                        : [
                            [t('entries.field.status'), t('entries.notImportedYet')],
                            [t('entries.field.wouldBe'), text(activityTypeLabel(e.activityType, e.accountType))],
                            [t('entries.field.sourceRecordId'), `${SOURCE_PREFIX}${e.ref}`],
                          ]
                      ).map(([k, v]) => (
                        <div
                          key={k}
                          className="ebs-row ebs-between"
                          style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}
                        >
                          <span className="ebs-muted" style={{ flex: '0 0 7.5rem' }}>
                            {k}
                          </span>
                          <span style={{ flex: 1, textAlign: 'end', wordBreak: 'break-all' }}>{v}</span>
                        </div>
                      ))}
                    </div>
                    <div className="ebs-row">
                      <button className="ebs-btn" onClick={() => copy(JSON.stringify(e.raw, null, 2))}>
                        {t('entries.copyRaw')}
                      </button>
                      {e.activity ? (
                        <button className="ebs-btn ebs-btn-primary" onClick={openActivities}>
                          {t('entries.openActivities')}
                        </button>
                      ) : (
                        <button
                          className="ebs-btn ebs-btn-primary"
                          onClick={async () => {
                            await app.importEntry(e);
                            await load();
                          }}
                        >
                          {t('entries.importEntry')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
