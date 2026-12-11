import { useId, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { ADDON_ID } from '../lib/addon-id';
import { CopyField } from '../components/CopyField';
import { Note } from '../components/ui';
import type { Message } from '../lib/message';
import { applicationIdFromFileName, normalizePrivateKey } from '../lib/pem';
import { checkReturnAddress } from '../lib/return-address';
import { RewriteRulesCard } from '../components/RewriteRulesCard';

const WEB_ADDRESS = /^https?:\/\//;
// Examples only. A known web host gets its own kind of address; the desktop app, the mobile app and a
// host that does not say (3.13.1) get a page the user hosts, as in the guide.
const WEB_EXAMPLE = `https://wealthfolio.example.com/addon-callback/${ADDON_ID}`;
const PAGE_EXAMPLE = 'https://example.com/wf-callback';

/**
 * The address Enable Banking sends the bank back to. Saved on its own, as typed: it must match the
 * one declared at Enable Banking, so it never changes without the user, not even to what the host expects.
 */
function ReturnAddressCard({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const fieldId = useId();
  const [draft, setDraft] = useState(app.redirectUrl);
  const [error, setError] = useState<Message>();
  // Until the save ends, the card stays still: it starts again from the saved address afterwards.
  const [saving, setSaving] = useState(false);
  const host = app.hostRedirectUri;
  const web = !!host && WEB_ADDRESS.test(host);

  const edit = (value: string) => {
    setDraft(value);
    setError(undefined);
  };

  const save = async () => {
    const checked = checkReturnAddress(draft, host);
    if ('error' in checked) return setError(checked.error);
    setSaving(true);
    if (await app.saveRedirectUrl(checked.url)) setDraft(checked.url);
    setSaving(false);
  };

  return (
    <div className="ebs-card" style={{ maxWidth: 760 }}>
      <strong style={{ fontSize: 15 }}>{t('settings.returnAddress.title')}</strong>
      {host && (
        <div className="ebs-col" style={{ gap: 8 }}>
          <span>{web ? t('settings.returnAddress.hostWeb') : t('settings.returnAddress.hostDesktop')}</span>
          <CopyField
            value={host}
            label={t('settings.returnAddress.hostLabel')}
            copied={t('settings.returnAddress.copied')}
            blocked={t('settings.returnAddress.copyBlocked')}
            toast={app.api.toast}
          >
            {web && (
              <button className="ebs-btn" style={{ whiteSpace: 'nowrap' }} disabled={saving} onClick={() => edit(host)}>
                {t('settings.returnAddress.use')}
              </button>
            )}
          </CopyField>
          {web && app.redirectUrl && app.redirectUrl !== host && (
            <Note tone="warn">{t('settings.returnAddress.differs')}</Note>
          )}
        </div>
      )}
      <div className="ebs-col" style={{ gap: 8 }}>
        <label className="ebs-label" htmlFor={fieldId}>
          {t('settings.returnAddress.label')}
        </label>
        <input
          id={fieldId}
          className="ebs-input"
          dir="ltr"
          placeholder={t('settings.returnAddress.placeholder', { example: web ? WEB_EXAMPLE : PAGE_EXAMPLE })}
          value={draft}
          disabled={saving}
          onChange={(e) => edit(e.target.value)}
          spellCheck={false}
        />
        {error && <Note tone="bad">{text(error)}</Note>}
      </div>
      <button
        className="ebs-btn ebs-btn-primary"
        style={{ alignSelf: 'flex-start' }}
        disabled={!draft.trim() || saving}
        onClick={save}
      >
        {t('settings.returnAddress.save')}
      </button>
      <span className="ebs-muted ebs-small">{t('settings.returnAddress.hint')}</span>
    </div>
  );
}

export function SettingsView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const [appId, setAppId] = useState('');
  const [privateKey, setPrivateKey] = useState('');

  const key = privateKey.trim() ? normalizePrivateKey(privateKey) : null;
  const keyError = key && 'error' in key ? key.error : null;
  const validKey = key && 'pem' in key ? key : null;

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setPrivateKey(await file.text());
    const id = applicationIdFromFileName(file.name);
    if (id && !appId) setAppId(id);
  };

  return (
    <>
      <div className="ebs-row ebs-between">
        <div className="ebs-col" style={{ gap: 4 }}>
          <h1>{t('settings.title')}</h1>
          <span className="ebs-muted">{t('settings.subtitle')}</span>
        </div>
        <button className="ebs-btn" onClick={() => app.setView('overview')}>
          {t('common.backToOverview')}
        </button>
      </div>

      <div className="ebs-card" style={{ maxWidth: 760 }}>
        <strong style={{ fontSize: 15 }}>
          {t('settings.credentials')} {app.configured && '✓'}
        </strong>
        <input
          className="ebs-input"
          placeholder={t('settings.appId')}
          value={appId}
          onChange={(e) => setAppId(e.target.value)}
        />

        <div className="ebs-col" style={{ gap: 8 }}>
          <div className="ebs-row ebs-between">
            <span className="ebs-label">{t('settings.privateKey')}</span>
            <label className="ebs-btn" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
              {t('settings.chooseFile')}
              <input
                type="file"
                accept=".pem,.key,.txt,text/plain"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void readFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <textarea
            className="ebs-textarea"
            placeholder={t('settings.keyPlaceholder')}
            value={privateKey}
            onChange={(e) => setPrivateKey(e.target.value)}
            spellCheck={false}
          />
          {keyError && <Note tone="bad">{text(keyError)}</Note>}
          {validKey && (
            <Note tone="ok">{validKey.converted ? t('settings.keyConverted') : t('settings.keyValid')}</Note>
          )}
        </div>

        <button
          className="ebs-btn ebs-btn-primary"
          style={{ alignSelf: 'flex-start' }}
          disabled={!appId || !validKey}
          onClick={async () => {
            if (!validKey) return;
            await app.saveCredentials(appId, validKey.pem);
            setPrivateKey('');
          }}
        >
          {t('settings.save')}
        </button>
        <span className="ebs-muted ebs-small">{t('settings.vaultHint')}</span>
      </div>

      {/* Starts again from the saved address whenever it changes, such as once the mount load gives it. */}
      <ReturnAddressCard key={app.redirectUrl} app={app} />

      <RewriteRulesCard rules={app.settings.rewrites} onSave={(rewrites) => app.updateSettings({ rewrites })} />
    </>
  );
}
