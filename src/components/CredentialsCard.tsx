import { useEffect, useId, useRef, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { msg, type Wording } from '../lib/message';
import { credentialsState } from '../lib/settings-page';
import { AlertBox } from './AlertBox';
import { useCardEntry, type CardEntry } from './card-entry';
import { CheckButton, CheckFailed, type CredentialsWork } from './CheckButton';
import { ControlPanelButton, ControlPanelFallback, useControlPanel } from './ControlPanel';
import { ApplicationRow, Mark, OtherApplicationAlert, SavedKeyRows, useKeyReplacement } from './credentials-parts';
import { KeyForm } from './KeyForm';
import { HostWarnings, Note } from './ui';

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
  onEntry,
}: {
  app: BankSync;
  work: CredentialsWork | undefined;
  /** Why the check asked from this card got no verdict. */
  problem: Wording | undefined;
  onCheck: () => void;
  onSave: BankSync['saveCredentials'];
  onEntry?: (entry: CardEntry) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const key = useKeyReplacement(onSave);
  const { closed } = key;
  const [given, setGiven] = useState(false);
  // The key of another application waits for an answer, its form gone.
  useCardEntry(onEntry, { unsaved: given || !!key.asked, saving: work === 'save' });
  const replaceButton = useRef<HTMLButtonElement>(null);
  const panel = useControlPanel(app);
  const state = credentialsState(app);
  const checking = work === 'credentials' || work === 'address';
  const verified = state === 'ok' || state === 'inactive';

  // The form gives the focus back to the button that opened it.
  useEffect(() => {
    if (closed) replaceButton.current?.focus();
  }, [closed]);

  const replace = (
    <button className="ebs-btn ebs-btn-sm ebs-btn-primary" disabled={!!work} onClick={key.replace}>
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
  } else if (key.asked) {
    body = <OtherApplicationAlert replacement={key} hasBanks={app.connections.length > 0} busy={!!work} />;
  } else if (state === 'empty' || key.replacing) {
    body = (
      <KeyForm
        key={state === 'empty' ? 'first' : 'replace'}
        busy={!!work}
        autoFocus={key.replacing}
        onSave={(candidate) => key.save(candidate)}
        onCancel={state === 'empty' ? undefined : key.close}
        onGiven={setGiven}
      />
    );
  } else {
    body = (
      <>
        <ApplicationRow app={app} state={state} checking={checking} />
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
        <SavedKeyRows app={app} verified={verified} busy={!!work} onReplace={key.replace} replaceRef={replaceButton} />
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
