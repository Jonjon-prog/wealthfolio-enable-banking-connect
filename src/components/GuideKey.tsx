import { useEffect, useRef } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { API_HOST } from '../lib/host-approval';
import { msg, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { addressCorrectable, type CredentialsState } from '../lib/settings-page';
import { redirectUndeclared } from '../lib/setup';
import { AlertBox } from './AlertBox';
import { CheckButton, CheckFailed, type CredentialsWork } from './CheckButton';
import { ControlPanelButton, ControlPanelFallback, useControlPanel } from './ControlPanel';
import { CopyButton } from './CopyField';
import { ApplicationRow, Mark, OtherApplicationAlert, SavedKeyRows, type useKeyReplacement } from './credentials-parts';
import { KeyFields, type KeyFormState } from './KeyForm';
import { DeclaredAddresses } from './ReturnPage';
import { Note } from './ui';

/**
 * Step 2 of the setup guide: the key to give, then what Enable Banking says of the application, with what is left to
 * fix in place. Its filled button is under it, so each button here is outlined.
 */
export function GuideKey({
  app,
  state,
  form,
  replacement,
  work,
  problem,
  onCheck,
}: {
  app: BankSync;
  state: CredentialsState;
  form: KeyFormState;
  replacement: ReturnType<typeof useKeyReplacement>;
  work: CredentialsWork | undefined;
  /** Why the last check got no verdict. */
  problem: Wording | undefined;
  onCheck: (from: 'credentials' | 'address') => void;
}) {
  const { t } = useI18n();
  const panel = useControlPanel(app);
  const { application, redirectUrl } = app;
  const { closed } = replacement;
  const replaceButton = useRef<HTMLButtonElement>(null);
  const address = useRef<HTMLElement>(null);
  const seenClosed = useRef(closed);

  // The form is gone, and the focus it held with it.
  useEffect(() => {
    if (seenClosed.current === closed) return;
    seenClosed.current = closed;
    replaceButton.current?.focus();
  }, [closed]);

  const check = (from: 'credentials' | 'address') => (
    <CheckButton work={work} from={from} onCheck={() => onCheck(from)} />
  );
  const controlPanel = <ControlPanelButton panel={panel} />;

  let body;
  if (app.apiHost && !app.apiHost.approved) {
    body = (
      <AlertBox
        tone="warn"
        title={t('guide.key.hostTitle', { host: API_HOST })}
        text={msg('hostApproval.blocked', { host: API_HOST })}
      />
    );
  } else if (state === 'loading') {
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
  } else if (replacement.asked) {
    body = <OtherApplicationAlert replacement={replacement} hasBanks={app.connections.length > 0} busy={!!work} />;
  } else if (state === 'empty' || replacement.replacing) {
    body = <KeyFields form={form} autoFocus={replacement.replacing} />;
  } else {
    const answered = state === 'ok' || state === 'inactive';
    const undeclared = answered && redirectUndeclared(application, redirectUrl);
    const correctable = addressCorrectable(redirectUrl, app.hostRedirectUri);
    body = (
      <>
        <ApplicationRow app={app} state={state} checking={!!work && work !== 'save'} />
        {state === 'refused' && (
          <AlertBox
            tone="bad"
            title={t('settings.refused.title')}
            text={msg('settings.refused.text')}
            actions={
              <>
                <button className="ebs-btn ebs-btn-sm" disabled={!!work} onClick={replacement.replace}>
                  {t('settings.replaceKey')}
                </button>
                {controlPanel}
                {check('credentials')}
              </>
            }
          />
        )}
        <CheckFailed problem={problem} />
        <SavedKeyRows
          app={app}
          verified={answered}
          busy={!!work}
          onReplace={replacement.replace}
          replaceRef={replaceButton}
        />
        {undeclared && (
          <AlertBox
            tone="bad"
            title={t('settings.returnAddress.missing.title')}
            text={sentences(
              msg('settings.returnAddress.missing.keyValid'),
              correctable ? msg('settings.returnAddress.missing.either') : msg('settings.returnAddress.missing.text'),
            )}
            actions={
              <>
                {correctable && (
                  <button className="ebs-btn ebs-btn-sm" disabled={!!work} onClick={() => app.openGuide(1)}>
                    {t('settings.returnAddress.missing.correct')}
                  </button>
                )}
                <CopyButton
                  className="ebs-btn ebs-btn-sm"
                  value={redirectUrl}
                  label={t('settings.returnAddress.copy')}
                  onBlocked={() => {
                    if (address.current) getSelection()?.selectAllChildren(address.current);
                    app.api.toast.info(t('settings.returnAddress.copyBlocked'));
                  }}
                />
                {controlPanel}
                {check('address')}
              </>
            }
          >
            <span>{t('settings.returnAddress.missing.yours')}</span>
            <span className="ebs-mono ebs-break">
              <bdi ref={address} dir="ltr">
                {redirectUrl}
              </bdi>
            </span>
            <DeclaredAddresses urls={application?.redirectUrls ?? []} />
          </AlertBox>
        )}
        {answered && !undeclared && (
          <div className="ebs-lrow">
            <Mark ok />
            <span className="ebs-lgrow">{t('settings.returnAddress.declared')}</span>
          </div>
        )}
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
            text={sentences(msg('settings.inactive.text'), msg('guide.key.inactiveNote'))}
            actions={
              <>
                {controlPanel}
                {check('credentials')}
              </>
            }
          />
        )}
      </>
    );
  }

  return (
    <section className="ebs-panel ebs-lcard" aria-label={t('settings.credentials')}>
      {body}
      {panel.toCopy && (
        <div className="ebs-lrow">
          <ControlPanelFallback app={app} panel={panel} />
        </div>
      )}
    </section>
  );
}
