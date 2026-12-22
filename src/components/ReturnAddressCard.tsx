import { Icons } from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import returnPage from '../../docs/return-page.html?raw';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { ADDON_ID } from '../lib/addon-id';
import { msg, type Message, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { checkReturnAddress } from '../lib/return-address';
import { credentialsState, returnAddressState } from '../lib/settings-page';
import { AlertBox } from './AlertBox';
import { CheckButton, CheckFailed, type CredentialsWork } from './CheckButton';
import { ControlPanelButton, ControlPanelFallback, useControlPanel } from './ControlPanel';
import { CopyButton, CopyField } from './CopyField';
import { Note, Sentences } from './ui';

// An example only: a page the user hosts, as in the guide.
const PAGE_EXAMPLE = 'https://example.com/wf-callback';
const APP_CALLBACK = `wealthfolio://addon/${ADDON_ID}/callback`;

/** The code of the return page, selected as soon as it shows, where it could not be copied. */
function PageCode({ label }: { label: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    <textarea
      ref={field}
      className="ebs-textarea ebs-mono"
      aria-label={label}
      dir="ltr"
      readOnly
      value={returnPage}
      onFocus={(e) => e.target.select()}
    />
  );
}

const Step = ({ title, text, children }: { title: string; text: Message; children?: ReactNode }) => (
  <li>
    <div className="ebs-col ebs-lgrow">
      <h3>{title}</h3>
      <p className="ebs-muted">
        <Sentences wording={text} />
      </p>
      {children}
    </div>
  </li>
);

/** How the return address works, folded: a page to host for an app, the address Wealthfolio has on the web. */
function HowItWorks({ app, web }: { app: BankSync; web: boolean }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  /** How many times the copy was blocked: each shows the code selected anew. */
  const [blocked, setBlocked] = useState(0);
  const panel = useControlPanel(app);

  const declare = (
    <Step title={t('settings.returnAddress.how.declare')} text={msg('settings.returnAddress.how.declareText')}>
      <div>
        <ControlPanelButton panel={panel} />
      </div>
      <ControlPanelFallback app={app} panel={panel} />
    </Step>
  );

  return (
    <div className="ebs-how">
      <button
        className="ebs-how-toggle"
        aria-expanded={open}
        aria-controls={open ? `${id}-body` : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icons.ChevronRight className="ebs-caret" aria-hidden="true" />
        {t('settings.returnAddress.how.title')}
      </button>
      {open && (
        <ol id={`${id}-body`} className="ebs-steps ebs-how-body">
          {web ? (
            <>
              <Step title={t('settings.returnAddress.how.copy')} text={msg('settings.returnAddress.how.copyText')} />
              {declare}
              <Step title={t('settings.returnAddress.how.check')} text={msg('settings.returnAddress.how.checkText')} />
            </>
          ) : (
            <>
              <Step title={t('settings.returnAddress.how.host')} text={msg('settings.returnAddress.how.hostText')}>
                <div>
                  <CopyButton
                    className="ebs-btn ebs-btn-sm"
                    value={returnPage}
                    label={t('settings.returnAddress.how.copyCode')}
                    onBlocked={() => {
                      setBlocked((n) => n + 1);
                      app.api.toast.info(t('settings.returnAddress.how.codeBlocked'));
                    }}
                  />
                </div>
                {blocked > 0 && <PageCode key={blocked} label={t('settings.returnAddress.how.code')} />}
                <div className="ebs-deep">
                  <span className="ebs-small ebs-muted">{t('settings.returnAddress.how.deepLink')}</span>
                  <CopyField
                    wrap
                    value={app.hostRedirectUri ?? APP_CALLBACK}
                    label={t('settings.returnAddress.how.deepLink')}
                    blocked={t('settings.returnAddress.copyBlocked')}
                    toast={app.api.toast}
                  />
                </div>
              </Step>
              <Step title={t('settings.returnAddress.how.enter')} text={msg('settings.returnAddress.how.enterText')} />
              {declare}
            </>
          )}
        </ol>
      )}
    </div>
  );
}

/**
 * The address Enable Banking sends the bank back to. It must match the one declared at Enable Banking, so it never
 * changes without the user, not even to the one Wealthfolio expects on the web, which shows read-only.
 */
export function ReturnAddressCard({
  app,
  work,
  problem,
  onCheck,
}: {
  app: BankSync;
  work: CredentialsWork | undefined;
  /** Why the check asked from this card got no verdict. */
  problem: Wording | undefined;
  onCheck: () => void;
}) {
  const { t, text } = useI18n();
  const id = useId();
  /** What the user typed; the saved address shows until then. */
  const [draft, setDraft] = useState<string>();
  /** On the web, the user asked to type another address than Wealthfolio's. */
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState<Message>();
  const [saving, setSaving] = useState(false);
  const panel = useControlPanel(app);
  const field = useRef<{ select: () => void }>(null);
  const { application, redirectUrl, hostRedirectUri: host } = app;
  const credentials = credentialsState(app);
  const { variant, saved, declared } = returnAddressState({
    redirectUrl,
    hostRedirectUri: host,
    credentials,
    application,
  });
  const web = variant === 'web';
  const fixed = web && !entering;
  const value = draft ?? (entering && saved !== 'other' ? '' : redirectUrl);
  const unchanged = value.trim() === redirectUrl;
  const other = fixed && saved === 'other';
  // The line under the field is about the saved address, not the one being typed.
  // Nothing is said of the check while the credentials are not known.
  const known = credentials !== 'loading' && credentials !== 'unread';
  const told = known && !other && (fixed || unchanged);
  const missing = declared === 'missing' && !other;

  const edit = (next: string | undefined) => {
    setDraft(next);
    setError(undefined);
  };

  const store = async (url: string) => {
    setSaving(true);
    try {
      if (!(await app.saveRedirectUrl(url))) return;
      edit(undefined);
      setEntering(false);
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    const checked = checkReturnAddress(value, host);
    if ('error' in checked) setError(checked.error);
    else void store(checked.url);
  };

  const use = (
    <button className="ebs-btn ebs-btn-sm ebs-btn-primary" disabled={saving} onClick={() => host && void store(host)}>
      {t('settings.returnAddress.use')}
    </button>
  );
  const enterAnother = (
    <button className="ebs-link" disabled={saving} onClick={() => setEntering(true)}>
      {t('settings.returnAddress.enter')}
    </button>
  );
  const label = fixed
    ? t('settings.returnAddress.web')
    : variant === 'relay'
      ? t('settings.returnAddress.relay')
      : t('settings.returnAddress.title');
  const hint = msg('settings.returnAddress.hint');
  const status = {
    notSaved: msg('settings.returnAddress.notSaved'),
    unchecked: msg('settings.returnAddress.notChecked'),
    refused: msg('settings.returnAddress.refused'),
    declared: msg('settings.returnAddress.declared'),
    missing: msg('settings.returnAddress.missing.title'),
  }[declared];

  return (
    <section className="ebs-panel ebs-lcard" aria-labelledby={`${id}-title`}>
      <div className="ebs-lrow">
        <h2 id={`${id}-title`}>{t('settings.returnAddress.title')}</h2>
      </div>
      <div className="ebs-lpad ebs-col">
        {label !== t('settings.returnAddress.title') && (
          <span className="ebs-field-l" aria-hidden="true">
            {label}
          </span>
        )}
        <CopyField
          key={fixed ? 'fixed' : 'typed'}
          ref={field}
          wrap={fixed}
          value={fixed ? (host ?? '') : value}
          label={label}
          blocked={t('settings.returnAddress.copyBlocked')}
          toast={app.api.toast}
          input={{
            placeholder: t('settings.returnAddress.placeholder', { example: PAGE_EXAMPLE }),
            disabled: saving,
            autoFocus: entering,
            'aria-invalid': !!error,
            'aria-describedby': `${id}-hint`,
            onChange: (e) => edit(e.target.value),
            spellCheck: false,
          }}
        />
        {error && (
          <Note tone="bad">
            <span role="alert">
              <Sentences wording={error} />
            </span>
          </Note>
        )}
        <p id={`${id}-hint`} className="ebs-small ebs-muted">
          <Sentences wording={fixed ? sentences(msg('settings.returnAddress.fixed'), hint) : hint} />
        </p>
      </div>

      {other && (
        <AlertBox
          tone="warn"
          role="status"
          title={t('settings.returnAddress.other.title')}
          text={msg('settings.returnAddress.other.text')}
          actions={
            <>
              {use}
              {enterAnother}
            </>
          }
        >
          <span className="ebs-mono ebs-break">
            <bdi dir="ltr">{redirectUrl}</bdi>
          </span>
          {known && <span>{text(status)}</span>}
        </AlertBox>
      )}
      {told && !missing && (
        <div className="ebs-lrow">
          {declared === 'declared' ? (
            <Icons.Check className="ebs-tick" aria-hidden="true" />
          ) : (
            <Icons.Minus className="ebs-untick" aria-hidden="true" />
          )}
          <span className={declared === 'declared' ? 'ebs-lgrow' : 'ebs-lgrow ebs-muted'}>{text(status)}</span>
        </div>
      )}
      {missing && (
        <AlertBox
          tone="warn"
          role="status"
          title={t('settings.returnAddress.missing.title')}
          text={msg('settings.returnAddress.missing.text')}
          actions={
            <>
              <CheckButton work={work} from="address" primary onCheck={onCheck} />
              {/* A blocked copy selects the field, which must hold this address. */}
              {(fixed || unchanged) && (
                <CopyButton
                  className="ebs-link"
                  value={redirectUrl}
                  label={t('settings.returnAddress.copy')}
                  onBlocked={() => {
                    field.current?.select();
                    app.api.toast.info(t('settings.returnAddress.copyBlocked'));
                  }}
                />
              )}
              <ControlPanelButton panel={panel} link />
            </>
          }
        >
          {application?.redirectUrls.length ? (
            <>
              <span>{t('settings.returnAddress.missing.declared')}</span>
              <ul className="ebs-list ebs-mono ebs-break">
                {application.redirectUrls.map((url) => (
                  <li key={url}>
                    <bdi dir="ltr">{url}</bdi>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <span>{t('settings.returnAddress.missing.none')}</span>
          )}
        </AlertBox>
      )}
      <CheckFailed problem={problem} />
      {panel.toCopy && (
        <div className="ebs-lrow">
          <ControlPanelFallback app={app} panel={panel} />
        </div>
      )}

      {!fixed && (
        <div className="ebs-lrow ebs-acts">
          <button
            className={missing ? 'ebs-btn ebs-btn-sm' : 'ebs-btn ebs-btn-sm ebs-btn-primary'}
            disabled={!value.trim() || unchanged || saving}
            onClick={save}
          >
            {t('settings.returnAddress.save')}
          </button>
          {entering && (
            <button
              className="ebs-btn ebs-btn-sm"
              disabled={saving}
              onClick={() => {
                edit(undefined);
                setEntering(false);
              }}
            >
              {t('settings.form.cancel')}
            </button>
          )}
        </div>
      )}
      {fixed && !other && (
        <div className="ebs-lrow ebs-acts">
          {saved === 'none' && use}
          {enterAnother}
        </div>
      )}
      <HowItWorks app={app} web={web} />
    </section>
  );
}
