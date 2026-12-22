import { Icons } from '@wealthfolio/ui';
import { useEffect, useRef, useState, type Ref } from 'react';
import type { BankSync, OtherApplication } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import type { NewCredentials } from '../lib/credentials';
import { msg, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { checkedNote, refusedNote, type CredentialsState } from '../lib/settings-page';
import { AlertBox } from './AlertBox';
import { Note, Sentences } from './ui';

/* What Settings and step 2 of the setup guide both show of the credentials. */

/** Enable Banking's names for its two environments, translated; an unknown one shows as the API sends it. */
function environmentName(environment: string): Wording {
  if (environment === 'PRODUCTION') return msg('settings.environment.production');
  if (environment === 'SANDBOX') return msg('settings.environment.sandbox');
  return environment;
}

/** Whether a line of the card was verified, or stands on nothing known. */
export const Mark = ({ ok }: { ok: boolean }) =>
  ok ? (
    <Icons.Check className="ebs-tick" aria-hidden="true" />
  ) : (
    <Icons.Minus className="ebs-untick" aria-hidden="true" />
  );

/**
 * Another key than the saved one, being given: whether its form is open, and the application it opens when it is not
 * the saved one, until the user changes to it or keeps the saved one. `onClose`: the key given is saved or dropped.
 */
export function useKeyReplacement(onSave: BankSync['saveCredentials'], onClose?: () => void) {
  const [replacing, setReplacing] = useState(false);
  const [asked, setAsked] = useState<{ candidate: NewCredentials; other: OtherApplication; problem?: Wording }>();
  /** How many times the form closed, for the focus it held. */
  const [closed, setClosed] = useState(0);

  const close = () => {
    setReplacing(false);
    setAsked(undefined);
    setClosed((n) => n + 1);
    onClose?.();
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

  return { replacing, asked, closed, save, change, close, replace: () => setReplacing(true) };
}

/** The key given is another application's: nothing is saved until the user says so. */
export function OtherApplicationAlert({
  replacement,
  hasBanks,
  busy,
}: {
  replacement: ReturnType<typeof useKeyReplacement>;
  hasBanks: boolean;
  busy: boolean;
}) {
  const { t, text } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  // The form that held the focus is gone.
  useEffect(() => box.current?.focus(), []);
  if (!replacement.asked) return null;
  const { other, problem } = replacement.asked;
  const { application, replaces } = other;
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
            <button
              className="ebs-btn ebs-btn-sm ebs-btn-primary"
              disabled={busy}
              onClick={() => void replacement.change()}
            >
              {t('settings.otherApplication.change')}
            </button>
            <button className="ebs-link" disabled={busy} onClick={replacement.close}>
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

/** The saved application, and when Enable Banking last answered for it. */
export function ApplicationRow({
  app: { application, refusedAt },
  state,
  checking,
}: {
  app: Pick<BankSync, 'application' | 'refusedAt'>;
  state: CredentialsState;
  checking: boolean;
}) {
  const { t, text } = useI18n();
  const Shield =
    state === 'ok' || state === 'inactive' ? Icons.ShieldCheck : state === 'refused' ? Icons.ShieldAlert : Icons.Shield;
  const note = checking
    ? msg('settings.checkingNow')
    : state === 'refused' && refusedAt !== undefined
      ? refusedNote(refusedAt)
      : application
        ? checkedNote(application)
        : msg('settings.notChecked');
  return (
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
  );
}

/** The saved id, then the key, which only ever says that it is saved, with the way to replace it. */
export function SavedKeyRows({
  app,
  verified,
  busy,
  onReplace,
  replaceRef,
}: {
  app: Pick<BankSync, 'savedAppId'>;
  verified: boolean;
  busy: boolean;
  onReplace: () => void;
  replaceRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useI18n();
  return (
    <>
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
        <button ref={replaceRef} className="ebs-link" disabled={busy} onClick={onReplace}>
          {t('settings.replace')}
        </button>
      </div>
    </>
  );
}
