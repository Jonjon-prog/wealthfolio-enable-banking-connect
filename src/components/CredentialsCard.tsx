import { Icons } from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { BankSync, OtherApplication } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import type { NewCredentials } from '../lib/credentials';
import { msg, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { checkedNote, credentialsState, refusedNote } from '../lib/settings-page';
import { AlertBox } from './AlertBox';
import { CheckButton, CheckFailed, type CredentialsWork } from './CheckButton';
import { ControlPanelButton, ControlPanelFallback, useControlPanel } from './ControlPanel';
import { KeyForm } from './KeyForm';
import { HostWarnings, Note, Sentences } from './ui';

/** Enable Banking's names for its two environments, translated; an unknown one shows as the API sends it. */
function environmentName(environment: string): Wording {
  if (environment === 'PRODUCTION') return msg('settings.environment.production');
  if (environment === 'SANDBOX') return msg('settings.environment.sandbox');
  return environment;
}

/** Whether a line of the card was verified, or stands on nothing known. */
const Mark = ({ ok }: { ok: boolean }) =>
  ok ? (
    <Icons.Check className="ebs-tick" aria-hidden="true" />
  ) : (
    <Icons.Minus className="ebs-untick" aria-hidden="true" />
  );

/** The key given is another application's: nothing is saved until the user says so. */
function OtherApplicationAlert({
  other: { application, replaces },
  hasBanks,
  busy,
  problem,
  onChange,
  onKeep,
}: {
  other: OtherApplication;
  hasBanks: boolean;
  busy: boolean;
  problem: Wording | undefined;
  onChange: () => void;
  onKeep: () => void;
}) {
  const { t, text } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  // The form that held the focus is gone.
  useEffect(() => box.current?.focus(), []);
  const names = { application: application.name || application.kid, id: application.kid, savedId: replaces.kid };
  const asked = replaces.name
    ? msg('settings.otherApplication.text', { ...names, saved: replaces.name })
    : msg('settings.otherApplication.textUnnamed', names);

  return (
    <div ref={box} className="ebs-focus" tabIndex={-1}>
      <AlertBox
        tone="warn"
        title={t('settings.otherApplication.title')}
        text={hasBanks ? sentences(asked, msg('settings.otherApplication.banks')) : asked}
        actions={
          <>
            <button className="ebs-btn ebs-btn-sm ebs-btn-primary" disabled={busy} onClick={onChange}>
              {t('settings.otherApplication.change')}
            </button>
            <button className="ebs-link" disabled={busy} onClick={onKeep}>
              {replaces.name
                ? t('settings.otherApplication.keep', { saved: replaces.name })
                : t('settings.otherApplication.keepUnnamed')}
            </button>
          </>
        }
      />
      {problem !== undefined && (
        <div className="ebs-lrow">
          <Note tone="bad">
            <span role="alert">{typeof problem === 'string' ? text(problem) : <Sentences wording={problem} />}</span>
          </Note>
        </div>
      )}
    </div>
  );
}

/**
 * The saved application, as Enable Banking last answered for it, and its key, which only ever says that it is saved.
 * Another key is given in a form that takes the place of the lines, and saved once Enable Banking accepted it.
 */
export function CredentialsCard({
  app,
  work,
  problem,
  onCheck,
  onSave,
}: {
  app: BankSync;
  work: CredentialsWork | undefined;
  /** Why the check asked from this card got no verdict. */
  problem: Wording | undefined;
  onCheck: () => void;
  onSave: BankSync['saveCredentials'];
}) {
  const { t, text } = useI18n();
  const id = useId();
  const [replacing, setReplacing] = useState(false);
  /** The key given for another application, until the user changes to it or keeps the saved one. */
  const [asked, setAsked] = useState<{ candidate: NewCredentials; other: OtherApplication; problem?: Wording }>();
  const [closed, setClosed] = useState(0);
  const replaceButton = useRef<HTMLButtonElement>(null);
  const panel = useControlPanel(app);
  const { application, refusedAt } = app;
  const state = credentialsState(app);
  const checking = work === 'credentials' || work === 'address';
  const verified = state === 'ok' || state === 'inactive';

  // The form gives the focus back to the button that opened it.
  useEffect(() => {
    if (closed) replaceButton.current?.focus();
  }, [closed]);

  const close = () => {
    setReplacing(false);
    setAsked(undefined);
    setClosed((n) => n + 1);
  };

  /** Gives back the problem to show, if any. */
  const save = async (candidate: NewCredentials, confirmed?: OtherApplication): Promise<Wording | undefined> => {
    const outcome = await onSave(candidate, confirmed);
    if (outcome === 'saved') close();
    else if ('problem' in outcome) return outcome.problem;
    else setAsked({ candidate, other: outcome.other });
    return undefined;
  };

  const change = async () => {
    if (!asked) return;
    setAsked({ ...asked, problem: undefined });
    const failed = await save(asked.candidate, asked.other);
    if (failed !== undefined) setAsked((now) => now && { ...now, problem: failed });
  };

  const replace = (
    <button className="ebs-btn ebs-btn-sm ebs-btn-primary" disabled={!!work} onClick={() => setReplacing(true)}>
      {t('settings.replaceKey')}
    </button>
  );
  const check = (primary: boolean) => (
    <CheckButton work={work} from="credentials" first={state === 'unchecked'} primary={primary} onCheck={onCheck} />
  );
  const controlPanel = <ControlPanelButton panel={panel} />;

  let body;
  if (state === 'loading') {
    body = <div className="ebs-lrow ebs-muted">{t('common.loading')}</div>;
  } else if (state === 'unread') {
    body = (
      <div className="ebs-lrow">
        <span className="ebs-lgrow">
          <Note tone="bad">{t('settings.unread')}</Note>
        </span>
        <button className="ebs-btn ebs-btn-sm" onClick={() => void app.rereadCredentials()}>
          {t('settings.retry')}
        </button>
      </div>
    );
  } else if (asked) {
    body = (
      <OtherApplicationAlert
        other={asked.other}
        hasBanks={app.connections.length > 0}
        busy={!!work}
        problem={asked.problem}
        onChange={() => void change()}
        onKeep={close}
      />
    );
  } else if (state === 'empty' || replacing) {
    body = (
      <KeyForm
        key={state === 'empty' ? 'first' : 'replace'}
        busy={!!work}
        autoFocus={replacing}
        onSave={(candidate) => save(candidate)}
        onCancel={state === 'empty' ? undefined : close}
      />
    );
  } else {
    const Shield = verified ? Icons.ShieldCheck : state === 'refused' ? Icons.ShieldAlert : Icons.Shield;
    const note = checking
      ? msg('settings.checkingNow')
      : state === 'refused' && refusedAt !== undefined
        ? refusedNote(refusedAt)
        : application
          ? checkedNote(application)
          : msg('settings.notChecked');
    body = (
      <>
        <div className="ebs-lrow">
          <span className="ebs-bub">
            <Shield aria-hidden="true" />
          </span>
          <span className="ebs-lgrow ebs-app">
            <strong>{application?.name || t('settings.savedApplication')}</strong>
            <span className="ebs-small ebs-muted" role="status">
              {text(note)}
            </span>
          </span>
          {application?.environment && (
            <span className="ebs-badge plain">{text(environmentName(application.environment))}</span>
          )}
        </div>
        {state === 'refused' && (
          <AlertBox
            tone="bad"
            title={t('settings.refused.title')}
            text={msg('settings.refused.text')}
            actions={
              <>
                {replace}
                {controlPanel}
                {check(false)}
              </>
            }
          />
        )}
        <CheckFailed problem={problem} />
        <div className="ebs-lrow">
          <Mark ok={verified} />
          <span className="ebs-lgrow">
            {t('settings.appId')}{' '}
            <span className="ebs-mono" dir="ltr">
              {app.savedAppId}
            </span>
          </span>
        </div>
        <div className="ebs-lrow">
          <Mark ok={verified} />
          <span className="ebs-lgrow">{t('settings.keyHidden')}</span>
          <button ref={replaceButton} className="ebs-link" disabled={!!work} onClick={() => setReplacing(true)}>
            {t('settings.replace')}
          </button>
        </div>
        {state === 'ok' && (
          <div className="ebs-lrow">
            <Mark ok />
            <span className="ebs-lgrow">{t('settings.active')}</span>
          </div>
        )}
        {state === 'inactive' && (
          <AlertBox
            tone="warn"
            title={t('settings.inactive.title')}
            text={msg('settings.inactive.text')}
            actions={
              <>
                {check(true)}
                {controlPanel}
              </>
            }
          />
        )}
        {(state === 'ok' || state === 'unchecked') && (
          <div className="ebs-lrow ebs-acts">
            {check(state === 'unchecked')}
            {controlPanel}
          </div>
        )}
      </>
    );
  }

  return (
    <section className="ebs-panel ebs-lcard" aria-labelledby={`${id}-title`}>
      <div className="ebs-lrow">
        <h2 id={`${id}-title`}>{t('settings.credentials')}</h2>
      </div>
      <HostWarnings app={app} />
      {body}
      {panel.toCopy && (
        <div className="ebs-lrow">
          <ControlPanelFallback app={app} panel={panel} />
        </div>
      )}
    </section>
  );
}
