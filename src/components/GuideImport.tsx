import { Icons, useNumberFormatting } from '@wealthfolio/ui';
import { Hourglass } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountTitle } from '../lib/accounts';
import { allPaused, resumeAll } from '../lib/bank';
import { pendingNote } from '../lib/bank-flow';
import {
  historyLimited,
  importedTotal,
  importFailure,
  importLeftOut,
  lineReason,
  nothingImported,
  outNote,
  reopenedImport,
  resumeLeft,
  spendingRows,
  startsEarlier,
  type ImportFailureView,
  type ImportLine,
} from '../lib/first-import';
import { calendarDate } from '../lib/formatting';
import { andList, msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { MIN_INTERVAL_HOURS } from '../lib/settings';
import { historyAtStake } from '../lib/history-window';
import { linkedBanks } from '../lib/setup-guide';
import { takesImports, type Connection } from '../lib/state';
import { GuideActions } from './GuideActions';
import { StepHead, StepTitle } from './StepHead';
import { Details, Note, Sentences, Switch } from './ui';

const INTERVALS = [MIN_INTERVAL_HOURS, 24];

/** Whole numbers, in the user's format. */
function useCount() {
  const { formatDecimal } = useNumberFormatting();
  return (n: number) => formatDecimal(n, { maximumFractionDigits: 0 });
}

/**
 * Step 4 of the setup guide: what Spending tracks, then the import account by account, then what it brought or why it
 * failed. `onBack`: to the step before, until it starts. `onFinish`: to the overview, once every account is imported,
 * or when a guide reopened has nothing to import.
 */
export function GuideImport({ app, onBack, onFinish }: { app: BankSync; onBack: () => void; onFinish: () => void }) {
  const { t } = useI18n();
  const { firstImport } = app;

  if (!firstImport || firstImport.stage === 'ready') return <Ready app={app} onBack={onBack} onFinish={onFinish} />;
  const { lines, stage } = firstImport;
  if (stage === 'running') {
    return (
      <>
        <StepHead app={app} title={t('guide.import.running')} intro={msg('guide.import.runningText')} />
        <div role="status" aria-atomic="false">
          <ul className="ebs-panel ebs-lcard">
            {lines.map((line) => (
              <RunningLine key={line.uid} line={line} />
            ))}
          </ul>
        </div>
      </>
    );
  }
  const failure = importFailure(
    lines,
    app.apiHost,
    app.connections.map((c) => c.sessionId),
  );
  return failure ? (
    <Failed app={app} lines={lines} failure={failure} />
  ) : (
    <Imported app={app} lines={lines} onFinish={onFinish} />
  );
}

/**
 * What there is to import, with every linked account paused or not. In a guide reopened, only the accounts that never
 * synced count, and there may be none.
 */
function readyView(app: BankSync, connections: Connection[]): ReturnType<typeof reopenedImport> {
  if (app.reopened) return reopenedImport(connections, app.starts);
  const banks = linkedBanks(connections).filter((c) => c.accounts.some(takesImports));
  const count = banks.flatMap((c) => c.accounts).filter(takesImports).length;
  const out = outNote(connections);
  if (!count && out) return { kind: 'none', title: msg('guide.import.nothingNow'), intro: out };
  // Still true while they are resumed, and what the import would then bring counts.
  const paused = app.resuming || allPaused(connections);
  return {
    kind: paused ? 'paused' : 'ready',
    title: msg('guide.titles.import'),
    intro: sentences(
      paused
        ? msg('guide.import.paused', { count })
        : msg('guide.import.ready', { count, banks: andList(banks.map((c) => c.aspsp.name)) }),
      out,
    ),
  };
}

function Ready({ app, onBack, onFinish }: { app: BankSync; onBack: () => void; onFinish: () => void }) {
  const { t, text } = useI18n();
  // Its screen is on step 3, where a sign-in under way keeps the place of the ones left waiting.
  const waiting = app.waiting.length > 0 && app.flow.step !== 'signIn' && app.flow.step !== 'connecting';
  const spending = spendingRows(app.spending, app.connections, app.accountNames, app.accounts);
  // Resumed, the accounts are no longer paused before their import starts: the screen the user clicked on stays.
  const [before, setBefore] = useState(app.connections);
  if (!app.resuming && before !== app.connections) setBefore(app.connections);
  const { kind, title, intro } = readyView(app, app.resuming ? before : app.connections);
  const resumed = app.reopened ? resumeLeft(app.connections, app.starts) : resumeAll(app.connections);
  return (
    <>
      <StepHead app={app} title={text(title)} intro={intro} />
      {spending && (
        <section className="ebs-panel ebs-lcard">
          <div className="ebs-lrow ebs-g-line">
            <h2 className="ebs-lgrow">{t('guide.import.spending')}</h2>
            <span className="ebs-badge plain">{t('guide.import.optional')}</span>
          </div>
          <ul className="ebs-lrows">
            {spending.rows.map(({ accountId, title, tracked }) => (
              <li key={accountId} className="ebs-lrow ebs-g-line">
                <span className="ebs-lgrow">{text(title)}</span>
                <span className={`ebs-badge ${tracked ? 'good' : 'warn'}`}>
                  {tracked && <Icons.Check aria-hidden="true" />}
                  {tracked ? t('guide.import.tracked') : t('guide.import.untracked')}
                </span>
              </li>
            ))}
          </ul>
          {spending.note && (
            <div className="ebs-lrow">
              <span className="ebs-lgrow ebs-g-note">
                <Sentences wording={spending.note} />
              </span>
              <button className="ebs-btn ebs-btn-sm" onClick={() => void app.openSpending()}>
                {t('spending.open')}
              </button>
            </div>
          )}
        </section>
      )}
      {historyAtStake(resumed, app.now, (c, a) => app.reopened && startsEarlier(app.starts, c, a)) && (
        <p className="ebs-muted ebs-af-note">
          <Sentences wording={msg('guide.import.fullHistory')} />
        </p>
      )}
      {waiting && (
        <Note tone="warn">
          <span>
            <Sentences wording={pendingNote(app.waiting)} />{' '}
            <button
              className="ebs-btn ebs-btn-sm"
              disabled={app.resuming}
              onClick={() => {
                app.setFlow({ step: 'choose' });
                app.openGuide(3);
              }}
            >
              {t('guide.titles.bank')}
            </button>
          </span>
        </Note>
      )}
      <GuideActions locked={app.resuming} onBack={onBack}>
        {kind !== 'none' && (
          <button
            className={app.reopened && kind === 'paused' ? 'ebs-btn' : 'ebs-btn ebs-btn-primary'}
            disabled={app.resuming || app.busy !== null}
            onClick={() => void (kind === 'paused' ? app.resumeImport() : app.startImport())}
          >
            <Icons.Refresh aria-hidden="true" />
            {kind === 'paused' ? t('guide.import.resume') : t('guide.import.start')}
          </button>
        )}
        {app.reopened && kind !== 'ready' && <Finish disabled={app.resuming} onFinish={onFinish} />}
      </GuideActions>
    </>
  );
}

function Finish({ disabled, onFinish }: { disabled?: boolean; onFinish: () => void }) {
  const { t } = useI18n();
  return (
    <button className="ebs-btn ebs-btn-primary" disabled={disabled} onClick={onFinish}>
      {t('guide.import.finish')}
      <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />
    </button>
  );
}

const Mark = ({ state }: { state: ImportLine['progress']['state'] }) =>
  state === 'done' ? (
    <Icons.Check className="ebs-tick" aria-hidden="true" />
  ) : state === 'failed' ? (
    <Icons.XCircle className="ebs-cross" aria-hidden="true" />
  ) : state === 'running' ? (
    <Icons.Spinner className="ebs-untick ebs-spin" aria-hidden="true" />
  ) : (
    <Hourglass className="ebs-untick" aria-hidden="true" />
  );

function Line({ line, name, children }: { line: ImportLine; name?: string; children: ReactNode }) {
  const { text } = useI18n();
  const { state } = line.progress;
  return (
    <li className="ebs-lrow ebs-g-line">
      <Mark state={state} />
      <span className="ebs-lgrow">{name ?? text(line.account)}</span>
      <span className={state === 'failed' ? 'ebs-g-out bad' : 'ebs-g-out'}>{children}</span>
    </li>
  );
}

function RunningLine({ line }: { line: ImportLine }) {
  const { t, text } = useI18n();
  const number = useCount();
  const { progress } = line;
  return (
    <Line line={line}>
      {progress.state === 'done'
        ? t('overview.account.transactions', { count: progress.imported, number: number(progress.imported) })
        : progress.state === 'failed'
          ? text(lineReason(progress.failure))
          : progress.state === 'running'
            ? t('guide.states.current')
            : t('guide.states.wait')}
    </Line>
  );
}

/** Every account is imported, with or without a transaction. */
function Imported({ app, lines, onFinish }: { app: BankSync; lines: ImportLine[]; onFinish: () => void }) {
  const { t } = useI18n();
  const number = useCount();
  const total = importedTotal(lines);
  const leftOut = importLeftOut(lines);
  return (
    <>
      {total ? (
        <div className="ebs-g-head">
          <StepTitle app={app}>{t('guide.import.imported', { count: total, number: number(total) })}</StepTitle>
          {leftOut && (
            <p className="ebs-g-lede">
              <Sentences wording={leftOut} />
            </p>
          )}
          {historyLimited(lines) && <p className="ebs-g-lede">{t('guide.import.limited')}</p>}
          <div>
            <button className="ebs-link ebs-g-see" onClick={() => app.setView('entries')}>
              {t('guide.import.see')}
            </button>
          </div>
        </div>
      ) : (
        <StepHead app={app} title={t('guide.import.none')} intro={nothingImported(lines)} />
      )}
      {total > 0 && <PerAccount app={app} lines={lines} />}
      <AutoSync app={app} />
      <GuideActions>
        <Finish onFinish={onFinish} />
      </GuideActions>
    </>
  );
}

/** What each account received, and in which Wealthfolio account, folded. */
function PerAccount({ app, lines }: { app: BankSync; lines: ImportLine[] }) {
  const { t, text } = useI18n();
  const number = useCount();
  const id = useId();
  const [open, setOpen] = useState(false);
  const target = ({ uid, sessionId, accountId, account }: ImportLine) => {
    const accounts = app.connections.find((c) => c.sessionId === sessionId)?.accounts ?? [];
    const source = accounts.find((a) => a.uid === uid);
    // A bank removed meanwhile, in another tab, leaves what was imported.
    return source ? accountTitle({ ...source, accountId }, accounts, app.accountNames) : account;
  };
  return (
    <section className="ebs-panel ebs-lcard">
      <button
        className="ebs-how-toggle ebs-g-fold"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icons.ChevronRight className="ebs-caret" aria-hidden="true" />
        {t('guide.import.details')}
      </button>
      {open && (
        <ul id={id} className="ebs-lrows">
          {lines.map((line) => {
            const count = line.progress.state === 'done' ? number(line.progress.imported) : '';
            return (
              <Line
                key={line.uid}
                line={line}
                name={t('guide.import.feeds', { account: text(line.account), target: text(target(line)) })}
              >
                {line.importFrom
                  ? t('guide.import.since', { number: count, date: text(calendarDate(line.importFrom)) })
                  : count}
              </Line>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The auto sync, off until the user turns it on. Nothing while the saved settings are unread, or it would replace them. */
function AutoSync({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const { settings } = app;
  if (!app.settingsLoaded) return null;
  return (
    <section className="ebs-panel ebs-lpad ebs-g-auto">
      <div className="ebs-g-switch">
        <div className="ebs-lgrow">
          <strong>{t('overview.schedule.autoSyncLabel')}</strong>
          <p className="ebs-g-note">
            <Sentences wording={sentences(msg('overview.schedule.hint'), msg('guide.import.away'))} />
          </p>
        </div>
        <Switch
          on={settings.autoSync}
          label={t('overview.schedule.autoSyncLabel')}
          onChange={(on) => void app.turnAutoSync(on)}
        />
      </div>
      {settings.autoSync && (
        <div className="ebs-seg ebs-way" role="group" aria-label={t('overview.schedule.interval')}>
          {INTERVALS.map((hours) => (
            <button
              key={hours}
              aria-pressed={settings.intervalHours === hours}
              onClick={() => void app.updateSettings({ intervalHours: hours })}
            >
              {t('guide.import.every', { count: hours })}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Failed({ app, lines, failure }: { app: BankSync; lines: ImportLine[]; failure: ImportFailureView }) {
  const { t, text } = useI18n();
  const number = useCount();
  const { fix, retry } = failure;
  // The add-ons are only a second way out while the network may be all there is to blame.
  const retryFirst = retry && (!fix || fix.kind === 'addons');
  const style = (primary: boolean) => (primary ? 'ebs-btn ebs-btn-primary' : 'ebs-btn');
  const [label, act] =
    fix?.kind === 'renew'
      ? [t('overview.consent.renew'), () => void app.renew(fix.sessionId)]
      : fix?.kind === 'settings'
        ? [t('guide.titles.key'), () => app.openGuide(2)]
        : [t('overview.failure.openAddons'), () => void app.openAddons()];
  return (
    <>
      <div className="ebs-g-head">
        <StepTitle app={app}>{text(failure.title)}</StepTitle>
        <div role="alert">
          <p className="ebs-g-lede">
            <Sentences wording={failure.sentence} />
          </p>
          <Details details={failure.details} />
        </div>
      </div>
      <ul className="ebs-panel ebs-lcard">
        {lines.map((line) => (
          <Line key={line.uid} line={line}>
            {line.progress.state === 'done'
              ? t('guide.import.added', { number: number(line.progress.imported) })
              : line.progress.state === 'failed' && text(lineReason(line.progress.failure))}
          </Line>
        ))}
      </ul>
      <GuideActions onBack={app.leaveImport}>
        {lines.some((l) => l.progress.state === 'done') && (
          <button className="ebs-btn" onClick={() => app.finishImport()}>
            {t('guide.import.finish')}
          </button>
        )}
        {fix && (
          <button className={style(!retryFirst)} onClick={act}>
            {label}
          </button>
        )}
        {retry && (
          <button className={style(retryFirst)} onClick={() => void app.startImport()}>
            <Icons.Refresh aria-hidden="true" />
            {t('overview.failure.retry')}
          </button>
        )}
      </GuideActions>
    </>
  );
}
