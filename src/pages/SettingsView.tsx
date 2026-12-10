import { useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { ADDON_ID } from '../lib/addon-id';
import { Note } from '../components/ui';
import { applicationIdFromFileName, normalizePrivateKey } from '../lib/pem';
import { RewriteRulesCard } from '../components/RewriteRulesCard';

export function SettingsView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const [appId, setAppId] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [redirect, setRedirect] = useState(app.redirectUrl);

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

        <input
          className="ebs-input"
          placeholder={t('settings.redirectPlaceholder', {
            example: `https://wealthfolio.example.com/addons/${ADDON_ID}`,
          })}
          value={redirect}
          onChange={(e) => setRedirect(e.target.value)}
        />
        <button
          className="ebs-btn ebs-btn-primary"
          style={{ alignSelf: 'flex-start' }}
          disabled={!appId || !validKey || !redirect}
          onClick={async () => {
            if (!validKey) return;
            await app.saveCredentials(appId, validKey.pem, redirect);
            setPrivateKey('');
          }}
        >
          {t('settings.save')}
        </button>
        <span className="ebs-muted ebs-small">{t('settings.vaultHint')}</span>
      </div>

      <RewriteRulesCard rules={app.settings.rewrites} onSave={(rewrites) => app.updateSettings({ rewrites })} />
    </>
  );
}
