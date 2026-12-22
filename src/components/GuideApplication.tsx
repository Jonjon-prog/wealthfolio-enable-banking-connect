import { Icons } from '@wealthfolio/ui';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { msg, type Message } from '../lib/message';
import type { ReturnAddressState } from '../lib/settings-page';
import { AlertBox } from './AlertBox';
import { ControlPanelButton, ControlPanelFallback, useControlPanel } from './ControlPanel';
import { CopyButton, CopyField } from './CopyField';
import { HostPageStep, PAGE_EXAMPLE, Step } from './ReturnPage';
import { Note, Sentences } from './ui';

// The Control Panel is in English only: its own words, for the user to find them there.
const FIELDS = {
  environment: 'Environment',
  key: 'Private key',
  name: 'Application name',
  redirect: 'Allowed redirect URLs',
  description: 'Description',
  email: 'Email for data protection matters',
  privacy: 'Privacy URL',
  terms: 'Terms URL',
} as const;
const PRODUCTION = 'Production';
const GENERATE = 'Generate in the browser';
const APP_NAME = 'Wealthfolio';

/** One field of the form: its name there, then what to put in it. */
const Field = ({ id, name, children }: { id?: string; name: string; children: ReactNode }) => (
  <div className="ebs-kv">
    <dt id={id} lang="en">
      {name}
    </dt>
    {children}
  </div>
);

/** A value to copy into the form; where the copy is blocked, it is selected instead. */
function Value({
  name,
  value,
  code = false,
  toast,
  children,
}: {
  name: string;
  value: string;
  /** An address, which reads left to right. */
  code?: boolean;
  toast: BankSync['api']['toast'];
  /** More about it, under it. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  const box = useRef<HTMLElement>(null);
  return (
    <Field id={id} name={name}>
      <dd>
        <span className={code ? 'ebs-lgrow ebs-mono' : 'ebs-lgrow'}>
          <bdi ref={box} dir={code ? 'ltr' : undefined}>
            {value}
          </bdi>
        </span>
        <CopyButton
          className="ebs-btn ebs-btn-sm"
          value={value}
          describedBy={id}
          onBlocked={() => {
            if (box.current) getSelection()?.selectAllChildren(box.current);
            toast.info(t('guide.application.copyBlocked'));
          }}
        />
      </dd>
      {children}
    </Field>
  );
}

/**
 * Step 1 of the setup guide: the fields of the Control Panel's form, in its order, with the return address: Wealthfolio's
 * own on the web, or the one of a page the user hosts for an app.
 */
export function GuideApplication({
  app,
  address: { variant, saved },
  value,
  error,
  busy,
  entering,
  onEnter,
  onChange,
  onUse,
}: {
  app: BankSync;
  address: ReturnAddressState;
  /** The address typed, or the one saved. */
  value: string;
  error: Message | undefined;
  busy: boolean;
  /** Whether the user types another address than Wealthfolio's own. */
  entering: boolean;
  onEnter: (entering: boolean) => void;
  onChange: (value: string) => void;
  /** Saves Wealthfolio's own address in place of another one. */
  onUse: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const panel = useControlPanel(app);
  const { hostRedirectUri: host, askHostRedirectUri, redirectUnread } = app;
  const relay = variant === 'relay';

  // A host that did not answer as the addon opened may answer now.
  useEffect(() => {
    if (!host) void askHostRedirectUri();
  }, [host, askHostRedirectUri]);

  // Enable Banking asks for https, which a Wealthfolio opened on http cannot give: another address saved is then the
  // one to declare.
  const insecure = !!host && /^http:/i.test(host);

  let address;
  if (redirectUnread) {
    address = (
      <Field name={FIELDS.redirect}>
        <dd>
          <span className="ebs-lgrow">
            <Note tone="bad">{t('guide.application.unread')}</Note>
          </span>
          <button className="ebs-btn ebs-btn-sm" onClick={() => void app.rereadRedirectUrl()}>
            {t('settings.retry')}
          </button>
        </dd>
      </Field>
    );
  } else if (variant === 'web' && !entering) {
    address = (
      <Value
        name={FIELDS.redirect}
        value={insecure && saved === 'other' ? app.redirectUrl : (host ?? '')}
        code
        toast={app.api.toast}
      >
        {insecure && (
          <dd className="ebs-g-wide">
            <button className="ebs-link" disabled={busy} onClick={() => onEnter(true)}>
              {t('settings.returnAddress.enter')}
            </button>
          </dd>
        )}
        {saved === 'other' && !insecure && (
          <dd className="ebs-g-wide ebs-g-alert">
            <AlertBox
              tone="warn"
              role="status"
              title={t('settings.returnAddress.other.title')}
              text={msg('settings.returnAddress.other.text')}
              actions={
                <button className="ebs-btn ebs-btn-sm" disabled={busy} onClick={onUse}>
                  {t('settings.returnAddress.use')}
                </button>
              }
            >
              <span className="ebs-mono ebs-break">
                <bdi dir="ltr">{app.redirectUrl}</bdi>
              </span>
            </AlertBox>
          </dd>
        )}
      </Value>
    );
  } else {
    address = (
      <Field id={`${id}-redirect`} name={FIELDS.redirect}>
        <dd>
          <div className="ebs-lgrow ebs-col">
            <CopyField
              value={value}
              label={relay ? t('settings.returnAddress.relay') : t('settings.returnAddress.title')}
              blocked={t('settings.returnAddress.copyBlocked')}
              describedBy={`${id}-redirect`}
              toast={app.api.toast}
              input={{
                placeholder: t('settings.returnAddress.placeholder', { example: PAGE_EXAMPLE }),
                disabled: busy,
                autoFocus: entering,
                'aria-invalid': !!error,
                'aria-describedby': error ? `${id}-error` : relay ? undefined : `${id}-hint`,
                onChange: (e) => onChange(e.target.value),
                spellCheck: false,
              }}
            />
            {error && (
              <Note tone="bad">
                <span id={`${id}-error`} role="alert">
                  <Sentences wording={error} />
                </span>
              </Note>
            )}
            {!relay && (
              <p id={`${id}-hint`} className="ebs-small ebs-muted">
                <Sentences wording={msg('settings.returnAddress.hint')} />
              </p>
            )}
            {entering && (
              <span>
                <button className="ebs-link" disabled={busy} onClick={() => onEnter(false)}>
                  {t('settings.form.cancel')}
                </button>
              </span>
            )}
          </div>
        </dd>
        {relay && (
          <dd className="ebs-g-wide">
            <ol className="ebs-steps">
              <HostPageStep app={app} />
              <Step title={t('settings.returnAddress.how.enter')} text={msg('guide.application.enterText')} />
              <Step title={t('guide.application.declare')} text={msg('guide.application.declareText')} />
            </ol>
          </dd>
        )}
      </Field>
    );
  }

  return (
    <>
      <div className="ebs-g-form">
        <div>
          <h2>{t('guide.application.form')}</h2>
          <p className="ebs-muted">
            <Sentences wording={msg('guide.application.formText')} />
          </p>
        </div>
        <ControlPanelButton panel={panel} />
      </div>
      {panel.toCopy && <ControlPanelFallback app={app} panel={panel} />}
      <dl className="ebs-panel ebs-lcard ebs-g-fields">
        <Field name={FIELDS.environment}>
          <dd lang="en">{PRODUCTION}</dd>
        </Field>
        <Field name={FIELDS.key}>
          <dd lang="en">{GENERATE}</dd>
        </Field>
        <Value name={FIELDS.name} value={APP_NAME} toast={app.api.toast} />
        {address}
        <Value name={FIELDS.description} value={t('guide.application.description')} toast={app.api.toast} />
        <Field name={FIELDS.email}>
          <dd className="ebs-muted">{t('guide.application.yours')}</dd>
        </Field>
        <Field name={FIELDS.privacy}>
          <dd className="ebs-muted">{t('guide.application.ownPage')}</dd>
        </Field>
        <Field name={FIELDS.terms}>
          <dd className="ebs-muted">{t('guide.application.ownPage')}</dd>
          <dd className="ebs-g-wide ebs-small ebs-muted">
            <Sentences wording={msg('guide.application.pagesNote')} />
          </dd>
        </Field>
      </dl>
      <p className="ebs-g-pem">
        <Icons.FileText aria-hidden="true" />
        <span>
          <Sentences wording={msg('guide.application.pem')} />
        </span>
      </p>
    </>
  );
}
