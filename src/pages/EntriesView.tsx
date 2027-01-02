import {
  Icons,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useNumberFormatting,
} from '@wealthfolio/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertBox } from '../components/AlertBox';
import { CopyButton } from '../components/CopyField';
import { EntryLine } from '../components/EntryLine';
import { RestoreDialog } from '../components/RestoreDialog';
import { toTop } from '../components/to-top';
import { Details, Sentences } from '../components/ui';
import type { BankSync } from '../hooks/useBankSync';
import { useOpenEntry } from '../hooks/useOpenEntry';
import { takeFocus } from '../hooks/useRestore';
import { useI18n } from '../i18n';
import {
  filterEntries,
  justImported,
  maybeTwice,
  PAGE,
  PERIODS,
  type Done,
  type EntryFilter,
  type ReloadAlert,
} from '../lib/entry-list';

const ALL = 'all';
type Tab = [key: EntryFilter['status'], label: string];
const SKELETON = Array.from({ length: 8 }, (_, i) => i);

/** What the banks gave, beside what Wealthfolio holds: read from memory first, then from the banks. */
export function EntriesView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const number = (n: number) => formatDecimal(n, { maximumFractionDigits: 0 });
  const { entries } = app;
  const { items, days, busy, pending, alerts } = entries;
  const [status, setStatus] = useState<EntryFilter['status']>(ALL);
  const [account, setAccount] = useState(ALL);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [done, setDone] = useState<readonly Done[]>([]);
  const notImported = useRef<HTMLButtonElement>(null);
  const all = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  // Set on the element, as a state would draw the whole list again each time the page leaves its top.
  useEffect(() => {
    if (!top.current || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((seen) =>
      header.current?.toggleAttribute('data-stuck', !seen.at(-1)?.isIntersecting),
    );
    watch.observe(top.current);
    return () => watch.disconnect();
  }, []);
  /** The first line "Show more" adds, which takes the focus once shown: the button goes away with the last ones. */
  const firstNew = useRef<number>(undefined);
  useEffect(() => {
    if (firstNew.current === undefined) return;
    list.current?.querySelectorAll<HTMLButtonElement>('.ebs-tx-row')[firstNew.current]?.focus();
    firstNew.current = undefined;
  }, [limit]);

  // An account chosen here can leave the list, left out of imports or dropped by a renewal in another tab: the
  // filter then goes back to every account, rather than keep one that no longer shows.
  const chosen = entries.accounts.find((o) => o.uid === account);
  const uid = chosen ? account : undefined;
  // The last double of the account deleted in Wealthfolio, the tab goes away: a search that finds none leaves it there,
  // and so does an account still to load, as one renewed in another tab has no line for a moment.
  const twice = useMemo(
    () => items.some((i) => maybeTwice(i) && (uid === undefined || i.accountUid === uid)),
    [items, uid],
  );
  if (status === 'doubles' && !twice && !pending) setStatus(ALL);
  const shownStatus = useRef(status);
  useEffect(() => {
    if (shownStatus.current === 'doubles' && status === ALL) takeFocus(all.current);
    shownStatus.current = status;
  }, [status]);
  const just = useMemo(() => justImported(items, done), [items, done]);
  const { counts, todo, matching } = useMemo(
    () => filterEntries(items, { status, account: uid, query, just }),
    [items, status, uid, query, just],
  );
  const shown = useMemo(() => matching.slice(0, limit), [matching, limit]);
  const title = useRef<HTMLHeadingElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const open = useOpenEntry(app, shown, just, (made) => setDone((all) => [...all, made]), heading, title);
  const left = matching.length - shown.length;
  const json = useMemo(
    () =>
      matching.length
        ? JSON.stringify(
            matching.map((e) => e.raw),
            null,
            2,
          )
        : '',
    [matching],
  );
  const first = pending && !matching.length;
  // With nothing ever loaded, or no account left to show, the alert or the note alone speaks: a zero or an empty list
  // would say the banks have none.
  const asked = uid ? [uid] : entries.accounts.map((o) => o.uid);
  const unloaded = asked.length ? asked.every((o) => entries.unloaded.has(o)) : !!entries.absent;
  const unknown = pending || unloaded;
  const leftOut = entries.unreadable ?? entries.absent;

  const filtered = (change: () => void) => {
    change();
    setLimit(PAGE);
    setDone([]);
    open.show();
  };
  const runSearch = () => filtered(() => setQuery(typed.trim()));
  const clearSearch = () => {
    setTyped('');
    filtered(() => setQuery(''));
    search.current?.focus();
  };

  const marked: Partial<Record<EntryFilter['status'], number>> = { 'not-imported': todo, doubles: counts.doubles };
  const tabs: Tab[] = [
    ['all', t('entries.all')],
    ['imported', t('entries.imported')],
    ['not-imported', t('entries.notImported')],
    ...(counts.doubles || status === 'doubles' ? [['doubles', t('entries.maybeTwice')] satisfies Tab] : []),
  ];
  const periods: Record<(typeof PERIODS)[number], string> = {
    30: t('entries.last30'),
    90: t('entries.last90'),
    365: t('entries.last365'),
  };
  const accountName = (value: unknown) => {
    const option = entries.accounts.find((o) => o.uid === value);
    return option ? text(option.label) : t('entries.allAccounts');
  };

  return (
    <div className="ebs-af ebs-tx" data-busy={busy ? '' : undefined}>
      <div ref={top} aria-hidden="true" />
      <div className="ebs-af-wrap">
        <header ref={header} className="ebs-af-head">
          <button
            className="ebs-btn ebs-btn-ghost ebs-ib ebs-back"
            aria-label={t('common.backToOverview')}
            title={t('common.backToOverview')}
            onClick={() => app.setView('overview')}
          >
            <Icons.ArrowLeft />
          </button>
          <div>
            <h1 ref={title} tabIndex={-1} className="ebs-focus">
              {t('overview.allEntries')}
            </h1>
            <p className="ebs-muted">{t('overview.title')}</p>
          </div>
          <button
            className={`ebs-btn ebs-btn-sm ebs-tx-reload${open.note?.action ? '' : ' ebs-btn-primary'}`}
            disabled={busy || !entries.accounts.length}
            onClick={() => {
              setDone([]);
              // What the reload brings, or why it failed, is told there.
              toTop(header.current);
              void entries.reload();
            }}
          >
            <Icons.RefreshCw className={busy ? 'ebs-spin' : undefined} aria-hidden="true" />
            {busy ? t('common.loading') : t('entries.reload')}
          </button>
        </header>

        {alerts.map((alert) => (
          <ReloadFailure key={alert.key} app={app} alert={alert} />
        ))}
        {todo > 0 && !unknown && status !== 'not-imported' && (
          <div className="ebs-tx-todo" role="status">
            <Icons.AlertTriangle aria-hidden="true" />
            <span>{t('entries.todo', { count: todo, number: number(todo) })}</span>
            <button
              className="ebs-link"
              onClick={() => {
                filtered(() => setStatus('not-imported'));
                // The band goes away with its button.
                notImported.current?.focus();
              }}
            >
              {t('entries.showTodo', { count: todo })}
            </button>
          </div>
        )}

        <div className="ebs-tx-top">
          <div className="ebs-tx-bar">
            <div className="ebs-tx-tabs" role="group" aria-label={t('entries.statusLabel')}>
              {tabs.map(([key, label]) => (
                <button
                  key={key}
                  ref={key === 'not-imported' ? notImported : key === ALL ? all : undefined}
                  className={`ebs-tx-tab${marked[key] ? ' todo' : ''}`}
                  aria-pressed={status === key}
                  onClick={() => filtered(() => setStatus(key))}
                >
                  {label} <span>{unknown ? '–' : number(counts[key])}</span>
                </button>
              ))}
            </div>
            <p className="ebs-muted ebs-tx-when" role="status">
              {busy
                ? entries.loaded
                  ? t('entries.reloading')
                  : t('entries.loading')
                : entries.loaded && text(entries.loaded)}
            </p>
          </div>
          <div className="ebs-tx-filters">
            <div className="ebs-tx-search" role="search">
              <button className="ebs-tx-go" aria-label={t('entries.runSearch')} onClick={runSearch}>
                <Icons.Search aria-hidden="true" />
              </button>
              <input
                ref={search}
                className="ebs-input"
                type="search"
                aria-label={t('entries.search')}
                placeholder={t('entries.search')}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  // Enter also ends a word being composed, in Japanese for one.
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) runSearch();
                }}
              />
              {(typed || query) && (
                <button className="ebs-tx-clear" aria-label={t('entries.clearSearch')} onClick={clearSearch}>
                  <Icons.X aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="ebs-tx-menu">
              <Select
                value={uid ?? ALL}
                onValueChange={(value) => {
                  if (typeof value === 'string') filtered(() => setAccount(value));
                }}
              >
                <SelectTrigger className="ebs-select" aria-label={t('entries.account')}>
                  <SelectValue>{accountName}</SelectValue>
                </SelectTrigger>
                <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
                  <SelectItem value={ALL}>{t('entries.allAccounts')}</SelectItem>
                  {entries.accounts.map((o) => (
                    <SelectItem key={o.uid} value={o.uid}>
                      {text(o.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="ebs-tx-menu">
              <Select
                value={String(days)}
                onValueChange={(value) => {
                  const period = PERIODS.find((p) => String(p) === value);
                  if (period) filtered(() => entries.setDays(period));
                }}
              >
                <SelectTrigger className="ebs-select" aria-label={t('entries.period')}>
                  <SelectValue>{() => periods[days]}</SelectValue>
                </SelectTrigger>
                <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
                  {PERIODS.map((p) => (
                    <SelectItem key={p} value={String(p)}>
                      {periods[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {entries.absent && (
            <p className="ebs-muted ebs-small">
              <Sentences wording={entries.absent} />
            </p>
          )}
          {entries.limited && <p className="ebs-muted ebs-small">{text(entries.limited)}</p>}
          {entries.unreadable && <p className="ebs-muted ebs-small">{text(entries.unreadable)}</p>}
        </div>

        {first && (
          <div className="ebs-panel ebs-tx-list" aria-busy="true">
            {SKELETON.map((i) => (
              <div key={i} className="ebs-tx-skel" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </div>
            ))}
          </div>
        )}
        {matching.length > 0 && (
          <div className="ebs-panel ebs-tx-list">
            <div className="ebs-tx-head" aria-hidden="true">
              <span>{t('entries.field.date')}</span>
              <span>{t('entries.field.account')}</span>
              <span>{t('entries.bankAccount')}</span>
              <span>{t('entries.description')}</span>
              <span>{t('entries.reference')}</span>
              <span>{t('entries.field.amount')}</span>
            </div>
            <ul ref={list}>
              {shown.map((item) => (
                <EntryLine
                  key={item.key}
                  app={app}
                  item={item}
                  just={just.has(item)}
                  open={open.item === item ? open : undefined}
                  heading={heading}
                  onToggle={() => open.show(open.item === item ? undefined : item.key)}
                />
              ))}
            </ul>
          </div>
        )}
        {!first && !matching.length && !unloaded && (
          <div className="ebs-panel ebs-tx-empty" role="status">
            {query && <Icons.Search aria-hidden="true" />}
            <strong>
              {query && !counts.all
                ? t('entries.noMatch', { query })
                : status === 'not-imported' && counts.all > 0 && !query && !alerts.length && !leftOut
                  ? t('entries.allImported')
                  : t('entries.empty')}
            </strong>
            {query && (
              <>
                <span>
                  {chosen
                    ? t('entries.searchedOne', { count: days, account: text(chosen.label) })
                    : t('entries.searchedAll', { count: days })}
                </span>
                <button className="ebs-btn ebs-btn-sm" onClick={clearSearch}>
                  {t('entries.clearSearch')}
                </button>
              </>
            )}
          </div>
        )}
        {matching.length > PAGE && (
          <div className="ebs-tx-more">
            {left > 0 && (
              <button
                className="ebs-btn ebs-btn-sm"
                onClick={() => {
                  firstNew.current = shown.length;
                  setLimit(limit + PAGE);
                }}
              >
                {t('entries.showMore', { count: left, number: number(left) })}
              </button>
            )}
            <span className="ebs-muted ebs-small" role="status">
              {t('entries.shownOf', {
                count: shown.length,
                number: number(shown.length),
                total: number(matching.length),
              })}
            </span>
          </div>
        )}
        {matching.length > 0 && <CopyShown json={json} toast={app.api.toast} />}
      </div>
      <RestoreDialog restore={open.restore} />
    </div>
  );
}

/** What the last reload could not read: its cause, its accounts and its one action, as the overview's band. */
function ReloadFailure({ app, alert }: { app: BankSync; alert: ReloadAlert }) {
  const { t, text } = useI18n();
  const { action, uids } = alert;
  const button = (label: string, act: () => void, disabled = false) => (
    <button className="ebs-btn ebs-btn-sm" disabled={disabled} onClick={act}>
      {label}
    </button>
  );
  return (
    <div className="ebs-tx-alert">
      <AlertBox
        tone="bad"
        title={text(alert.title)}
        text={alert.sentence}
        actions={
          action &&
          (action.kind === 'retry'
            ? button(t('overview.failure.retry'), () => void app.entries.reload(uids), app.entries.busy)
            : action.kind === 'reread'
              ? button(t('overview.failure.retry'), () => void app.entries.reread(uids))
              : action.kind === 'renew'
                ? button(t('overview.consent.renew'), () => void app.renew(action.sessionId))
                : action.kind === 'settings'
                  ? button(t('addBank.openSettings'), () => app.setView('settings'))
                  : button(t('overview.failure.openAddons'), () => void app.openAddons()))
        }
      >
        <Details details={alert.details} />
      </AlertBox>
    </div>
  );
}

/** Copies the whole list as filtered; where the frame blocks the clipboard, it shows it, selected. */
function CopyShown({ json, toast }: { json: string; toast: BankSync['api']['toast'] }) {
  const { t } = useI18n();
  /** The text the clipboard refused: another list since has not been asked for. */
  const [blocked, setBlocked] = useState<string>();
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (blocked !== undefined && box.current) getSelection()?.selectAllChildren(box.current);
  }, [blocked]);
  return (
    <div className="ebs-tx-foot">
      <CopyButton
        value={json}
        label={t('entries.copyShown')}
        className="ebs-btn ebs-btn-sm"
        onBlocked={() => {
          setBlocked(json);
          if (box.current) getSelection()?.selectAllChildren(box.current);
          toast.info(t('entries.copyBlocked'));
        }}
      />
      <span className="ebs-muted ebs-small">{t('entries.copyShownHint')}</span>
      {blocked === json && (
        <pre ref={box} className="ebs-pre" tabIndex={0} dir="ltr">
          {json}
        </pre>
      )}
    </div>
  );
}
