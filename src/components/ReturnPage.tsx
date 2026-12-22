import { useEffect, useRef, useState, type ReactNode } from 'react';
import returnPage from '../../docs/return-page.html?raw';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { ADDON_ID } from '../lib/addon-id';
import { msg, type Message } from '../lib/message';
import { CopyButton, CopyField } from './CopyField';
import { Sentences } from './ui';

/* The return address, as Settings and the setup guide tell it: the page the user hosts for an app, what is declared. */

/** An example only. */
export const PAGE_EXAMPLE = 'https://example.com/wf-callback';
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

/** One of the numbered steps of an `ebs-steps` list. */
export const Step = ({ title, text, children }: { title: string; text: Message; children?: ReactNode }) => (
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

/** The first step: the page's code to copy, and the address of the app it must call. */
export function HostPageStep({ app }: { app: Pick<BankSync, 'api' | 'hostRedirectUri'> }) {
  const { t } = useI18n();
  /** How many times the copy was blocked: each shows the code selected anew. */
  const [blocked, setBlocked] = useState(0);
  return (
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
  );
}

/** The addresses the application had at the last check, to compare with the one saved. */
export function DeclaredAddresses({ urls }: { urls: string[] }) {
  const { t } = useI18n();
  if (!urls.length) return <span>{t('settings.returnAddress.missing.none')}</span>;
  return (
    <>
      <span>{t('settings.returnAddress.missing.declared')}</span>
      <ul className="ebs-list ebs-mono ebs-break">
        {urls.map((url) => (
          <li key={url}>
            <bdi dir="ltr">{url}</bdi>
          </li>
        ))}
      </ul>
    </>
  );
}
