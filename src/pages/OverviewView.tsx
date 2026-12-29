import { Icons, useNumberFormatting } from '@wealthfolio/ui';
import { useEffect, useRef, useState } from 'react';
import { BankCard, type Flash } from '../components/BankCard';
import type { EndView } from '../components/SetupEnd';
import { PendingCard } from '../components/PendingCard';
import { SetupCard } from '../components/SetupCard';
import { Details, Sentences, Switch } from '../components/ui';
import { UnclosedCard } from '../components/UnclosedCard';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { timeAgo } from '../lib/bank';
import { spanAhead } from '../lib/formatting';
import { logWording, type LogEntry } from '../lib/log';
import { msg } from '../lib/message';
import {
  bandState,
  emptyState,
  historyView,
  newImports,
  scheduleState,
  type Band,
  type Schedule,
} from '../lib/overview';
import { arrivalNote } from '../lib/bank-flow';
import { endCount } from '../lib/setup-end';
import { setupAside } from '../lib/setup-guide';
import { MIN_INTERVAL_HOURS } from '../lib/settings';
import { progressCount } from '../lib/sync-progress';

const INTERVALS = [MIN_INTERVAL_HOURS, 24];
/** How long a line shows what a sync just imported before its total comes back. */
const FLASH_MS = 4_000;
/** How long the entry pushed out of the history takes to leave. */
const LEAVE_MS = 400;

const NO_FLASH: Flash = { imported: new Map(), back: new Set() };

/** `end`: what the end of the setup guide, still over the page, changes on it. */
export function OverviewView({ app, end }: { app: BankSync; end?: EndView }) {
  const { t } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const number = (n: number) => formatDecimal(n, { maximumFractionDigits: 0 });
  const { connections, arrival } = app;
  /** The setup left before its end: its Continue is then the page's one filled button, whatever else the page tells. */
  const aside = setupAside(app);
  const flash = useFlash(connections, app.progress);
  const schedule = scheduleState(app.settings, app.lastAutoRun, app.now, connections, app.configured, app.apiHost);
  const band = bandState(connections, app.now, app.busy !== null, {
    configured: app.configured,
    apiHost: app.apiHost,
    schedule,
    aside: aside !== undefined,
    imported: connections.some((c) => c.accounts.some((a) => (app.stats[a.uid]?.imported ?? 0) > 0)),
    names: app.accountNames,
    credentialsCheckedAt: app.application?.checkedAt,
    progress: progressCount(app.progress, connections),
    arrival: arrival && arrivalNote(arrival, number),
    arrivalBesidePoints: arrival?.kind === 'ready' ? endCount(arrival.ending, number(arrival.ending.total)) : undefined,
  });

  return (
    <div className={end?.calm ? 'ebs-ov calm' : 'ebs-ov'} inert={end?.covered}>
      <div className="ebs-ov-wrap">
        <header className="ebs-ov-head">
          <h1 tabIndex={-1} className="ebs-focus">
            {t('overview.title')}
          </h1>
          <div className="ebs-ov-actions">
            <button className="ebs-btn ebs-ops" onClick={() => app.setView('entries')}>
              <Icons.List />
              <span className="ebs-lbl">{t('overview.allEntries')}</span>
            </button>
            <button
              className="ebs-btn ebs-btn-ghost ebs-ib"
              aria-label={t('overview.settings')}
              onClick={() => app.setView('settings')}
            >
              <Icons.Settings />
            </button>
          </div>
        </header>

        {aside && <SetupCard app={app} aside={aside} />}
        <StatusBand app={app} band={band} schedule={schedule} filled={!aside} />

        <div className="ebs-ov-grid">
          <div className={`ebs-ov-col ebs-ov-banks${connections.length === 1 ? ' ebs-n1' : ''}`}>
            <PendingCard app={app} />
            <UnclosedCard app={app} />
            {connections.map((c, i) => (
              <BankCard
                key={c.sessionId}
                app={app}
                connection={c}
                index={i}
                flash={flash}
                end={end}
                filledRenew={!aside && band.renew === c.sessionId}
                told={band.failure?.cause}
              />
            ))}
            {connections.length ? (
              <button className="ebs-add" onClick={() => app.setView('add')}>
                <Icons.Plus />
                {t('overview.addBank')}
              </button>
            ) : (
              <EmptyCard app={app} aside={aside !== undefined} band={band} />
            )}
          </div>
          <aside className="ebs-ov-col">
            <ScheduleCard app={app} schedule={schedule} />
            <HistoryCard app={app} />
          </aside>
        </div>
      </div>
    </div>
  );
}

/**
 * What the last sync imported, shown on each line for a few seconds once its results reach the screen. The
 * first list with a bank only tells what the screen already shows. What the sync before imported goes for good on the lines
 * a new sync (`progress`) starts on.
 */
function useFlash(connections: BankSync['connections'], progress: BankSync['progress']): Flash {
  const seen = useRef<Set<string> | undefined>(undefined);
  // One timer per bank account, not the effect's to clear: the list may change again within the few seconds, as
  // another account's result arrives, and each total must come back on time.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [flash, setFlash] = useState<Flash>(NO_FLASH);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);
  // Before the results below: those of a sync come while its own lines still show.
  const syncing = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const lineKey = (l: BankSync['progress'][number]) => `${l.run}:${l.uid}`;
    const started = new Set(progress.filter((l) => !syncing.current.has(lineKey(l))).map((l) => l.uid));
    syncing.current = new Set(progress.map(lineKey));
    const over = [...started].filter((uid) => timers.current.has(uid));
    if (!over.length) return;
    for (const uid of over) {
      clearTimeout(timers.current.get(uid));
      timers.current.delete(uid);
    }
    setFlash((f) => ({ ...f, imported: new Map([...f.imported].filter(([uid]) => !over.includes(uid))) }));
  }, [progress]);
  useEffect(() => {
    const next = newImports(seen.current, connections, Date.now());
    seen.current = next.seen;
    if (!next.imported.size) return;
    setFlash((f) => ({
      imported: new Map([...f.imported, ...next.imported]),
      back: new Set([...f.back].filter((uid) => !next.imported.has(uid))),
    }));
    for (const uid of next.imported.keys()) {
      clearTimeout(timers.current.get(uid));
      timers.current.set(
        uid,
        setTimeout(() => {
          timers.current.delete(uid);
          setFlash((f) => ({
            imported: new Map([...f.imported].filter(([key]) => key !== uid)),
            back: new Set([...f.back, uid]),
          }));
        }, FLASH_MS),
      );
    }
  }, [connections]);

  return flash;
}

const BAND_ICONS = {
  ok: Icons.CheckCircle,
  warn: Icons.AlertTriangle,
  bad: Icons.AlertTriangle,
  failed: Icons.XCircle,
  blocked: Icons.ShieldAlert,
  locked: Icons.Lock,
  busy: Icons.Clock,
  none: Icons.Building,
};

function bandIcon(band: Band): keyof typeof BAND_ICONS {
  if (band.kind === 'fail') {
    const cause = band.failure!.cause;
    if (cause === 'unreachable' || cause === 'hostNotApproved') return 'blocked';
    return cause === 'credentials' || cause === 'noCredentials' ? 'locked' : 'failed';
  }
  if (band.kind === 'unsynced') return 'none';
  return band.kind === 'warn' && band.expired ? 'bad' : band.kind;
}

/** `filled`: the page leaves its filled button to the band, unless a consent expired or no bank is connected. */
function StatusBand({
  app,
  band,
  schedule,
  filled,
}: {
  app: BankSync;
  band: Band;
  schedule: Schedule;
  filled: boolean;
}) {
  const { t, text } = useI18n();
  const icon = bandIcon(band);
  const Icon = BAND_ICONS[icon];
  const failure = band.kind === 'fail' ? band.failure : undefined;
  // A consent expired: the Renew of the first one is the page's filled button, and the band's own stays outlined.
  const primary = filled && !band.expired && band.kind !== 'none';
  const buttonClass = `ebs-btn ebs-btn-sm ebs-band-btn${primary ? ' ebs-btn-primary' : ''}`;

  const action = () => {
    const todo = failure?.action;
    if (!todo) return null;
    if (todo.kind === 'retry') {
      return (
        <button className={buttonClass} disabled={!band.canSync} onClick={() => app.sync({}, 'manual')}>
          <Icons.RefreshCw />
          {t('overview.failure.retry')}
        </button>
      );
    }
    const [label, go] =
      todo.kind === 'renew'
        ? [t('overview.consent.renew'), () => void app.renew(todo.sessionId)]
        : todo.kind === 'settings'
          ? [t('addBank.openSettings'), () => app.setView('settings')]
          : [t('overview.failure.openAddons'), () => void app.openAddons()];
    return (
      <button className={buttonClass} onClick={go}>
        {label}
      </button>
    );
  };

  return (
    <section className={`ebs-panel ebs-band ${icon}${failure ? ' fail' : ''}`}>
      <span className="ebs-band-ic">
        <Icon className={icon} />
      </span>
      <div className="ebs-band-m" role={failure ? 'alert' : 'status'}>
        <strong>{text(band.title)}</strong>
        {band.counting ? (
          <span className="ebs-held wraps" data-held={text(band.counting)} aria-hidden="true">
            <span>{text(band.sentence)}</span>
          </span>
        ) : (
          <span>
            <Sentences wording={band.sentence} />
          </span>
        )}
        {failure && <Details details={failure.details} />}
      </div>
      {band.kind !== 'none' && !failure && (
        <span className={`ebs-auto${schedule.kind === 'on' ? '' : ' off'}`}>
          <i className="ebs-led" />
          {schedule.kind === 'off'
            ? t('overview.auto.off')
            : schedule.kind === 'paused'
              ? t('overview.auto.paused')
              : schedule.nextMinutes
                ? t('overview.auto.everyNext', {
                    count: schedule.hours,
                    next: text(spanAhead(schedule.nextMinutes * 60_000)),
                  })
                : t('overview.auto.every', { count: schedule.hours })}
        </span>
      )}
      {failure
        ? action()
        : !band.blocked && (
            <button
              className={buttonClass}
              disabled={band.kind === 'busy' || !band.canSync}
              onClick={() => app.sync({}, 'manual')}
            >
              <Icons.RefreshCw className={band.kind === 'busy' ? 'ebs-spin' : undefined} />
              {band.kind === 'busy' ? t('overview.band.syncBusy') : t('overview.band.sync')}
            </button>
          )}
    </section>
  );
}

function EmptyCard({ app, aside, band }: { app: BankSync; aside: boolean; band: Band }) {
  const { t } = useI18n();
  const { text, action } = emptyState({
    told: band.failure !== undefined || band.blocked === true,
    aside,
    synced: app.log.some((l) => l.kind === 'manual' || l.kind === 'auto'),
    addressMissing: !app.redirectUrl && !app.savedUnread && !app.redirectUnread,
    credentialsUnread: app.credentialsUnread,
  });
  const buttonClass = aside ? 'ebs-btn' : 'ebs-btn ebs-btn-primary';
  return (
    <section className="ebs-panel ebs-empty">
      <div className="ebs-empty-media">
        <Icons.Building />
      </div>
      <h2>{t('overview.empty.title')}</h2>
      <p>
        <Sentences wording={text} />
      </p>
      {action === 'add' && (
        <button className={buttonClass} onClick={() => app.setView('add')}>
          <Icons.Plus />
          {t('overview.addBank')}
        </button>
      )}
      {action === 'settings' && (
        <button className={buttonClass} onClick={() => app.setView('settings')}>
          <Icons.Settings />
          {t('addBank.openSettings')}
        </button>
      )}
    </section>
  );
}

function ScheduleCard({ app, schedule }: { app: BankSync; schedule: Schedule }) {
  const { t } = useI18n();
  const { settings, settingsLoaded, connections } = app;
  // Its switch would slide from the default to what is saved as the page opens. Never drawn anew instead: the user may
  // have the focus on it already.
  const card = useRef<HTMLElement>(null);
  const [still, setStill] = useState(!settingsLoaded);
  useEffect(() => {
    if (!settingsLoaded) return;
    const timer = setTimeout(() => {
      // The browser takes in what is saved before the transitions come back, or it would see both at once and slide.
      card.current?.getBoundingClientRect();
      setStill(false);
    });
    return () => clearTimeout(timer);
  }, [settingsLoaded]);
  return (
    <section ref={card} className={`ebs-panel${still ? ' ebs-still' : ''}`}>
      <div className="ebs-ph">
        <h2>{t('overview.schedule.title')}</h2>
        <Switch
          on={settings.autoSync}
          label={t('overview.schedule.autoSyncLabel')}
          onChange={(v) => app.updateSettings({ autoSync: v })}
        />
      </div>
      <div className="ebs-pad">
        <div
          className={`ebs-seg${settings.autoSync ? '' : ' off'}`}
          role="group"
          aria-label={t('overview.schedule.interval')}
        >
          {INTERVALS.map((h) => (
            <button
              key={h}
              aria-pressed={settings.intervalHours === h}
              onClick={() => app.updateSettings({ intervalHours: h })}
            >
              {t('overview.schedule.hours', { count: h })}
            </button>
          ))}
        </div>
        {schedule.kind === 'paused' ? (
          <p className="ebs-pnote paused">
            <Sentences
              wording={
                schedule.reason === 'noBank'
                  ? msg('overview.schedule.pausedNoBank')
                  : schedule.reason === 'hostNotApproved'
                    ? msg('overview.schedule.pausedHostNotApproved')
                    : schedule.reason === 'noCredentials'
                      ? msg('overview.schedule.pausedNoCredentials')
                      : schedule.reason === 'noAccount'
                        ? msg('overview.schedule.pausedNoAccount')
                        : msg('overview.schedule.pausedExpired', { count: connections.length })
              }
            />
          </p>
        ) : (
          <p className="ebs-pnote">
            <Sentences wording={msg('overview.schedule.hint')} />
          </p>
        )}
      </div>
    </section>
  );
}

const entryKey = (l: LogEntry) => `${l.at}-${l.kind}-${l.title}`;
const dot = (l: LogEntry) => (!l.ok ? 'bad' : l.kind === 'bank' ? 'info' : 'ok');

function HistoryCard({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const [expanded, setExpanded] = useState(false);
  // The entries the unfolding added, which fade in; and the moves since the list was first shown.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const view = historyView(app.log, expanded);
  const { arrived, leaving } = useHistoryMoves(view.entries);
  // An entry on its way out shows again, and only there, if the list unfolds meanwhile.
  const shown = new Set(view.entries.map(entryKey));

  const toggle = () => {
    setUnfolded(
      expanded ? new Set() : new Set(historyView(app.log, true).entries.slice(view.entries.length).map(entryKey)),
    );
    setExpanded(!expanded);
  };

  const row = (l: LogEntry, motion: string) => (
    <li key={entryKey(l)} className={`${dot(l)}${motion}`}>
      <i className="ebs-hdot" />
      <div>
        <p className="ebs-hist-h">
          <strong>{text(logWording(l, 'title'))}</strong>
          <span className="ebs-when">{text(timeAgo(l.at, app.now))}</span>
        </p>
        <p className="ebs-hist-d">
          <Sentences wording={logWording(l, 'detail')} />
        </p>
      </div>
    </li>
  );

  return (
    <section className="ebs-panel">
      <div className="ebs-ph">
        <h2>{t('overview.history.title')}</h2>
      </div>
      {view.entries.length ? (
        <ul className="ebs-hist">
          {view.entries.map((l) => {
            const key = entryKey(l);
            return row(l, arrived.has(key) ? ' in' : unfolded.has(key) ? ' more' : '');
          })}
          {leaving.filter((l) => !shown.has(entryKey(l))).map((l) => row(l, ' out'))}
        </ul>
      ) : (
        <p className="ebs-histnone">{t('overview.history.empty')}</p>
      )}
      {view.toggle && (
        <button className="ebs-btn ebs-btn-ghost ebs-btn-xs ebs-all" aria-expanded={expanded} onClick={toggle}>
          {view.toggle === 'more' ? t('overview.history.more') : t('overview.history.less')}
        </button>
      )}
      {view.full && (
        <p className="ebs-histnote">
          <Sentences wording={msg('overview.history.full', { count: view.entries.length })} />
        </p>
      )}
    </section>
  );
}

/**
 * The entries that just arrived at the top of the history, and the ones they pushed out, kept a moment to
 * leave. Nothing moves when the list is first shown, nor when it unfolds or folds.
 */
function useHistoryMoves(entries: LogEntry[]) {
  const shown = useRef<LogEntry[] | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [moves, setMoves] = useState<{ arrived: ReadonlySet<string>; leaving: LogEntry[] }>({
    arrived: new Set(),
    leaving: [],
  });

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const before = shown.current;
    shown.current = entries;
    if (!before) return;
    const was = new Set(before.map(entryKey));
    const now = new Set(entries.map(entryKey));
    // New entries come at the top; a list that only grew or shrank at its end unfolded or folded.
    const arrived = entries.filter((l) => !was.has(entryKey(l))).map(entryKey);
    if (!arrived.length || entryKey(entries[0]) !== arrived[0]) return;
    const leaving = before.filter((l) => !now.has(entryKey(l)));
    clearTimeout(timer.current);
    setMoves({ arrived: new Set(arrived), leaving });
    timer.current = setTimeout(() => setMoves((m) => ({ ...m, leaving: [] })), LEAVE_MS);
  }, [entries]);

  return moves;
}
