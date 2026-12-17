import { useId, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { ADDON_ID } from '../lib/addon-id';
import { CopyField } from '../components/CopyField';
import { HostWarnings, Note } from '../components/ui';
import { candidateFrom } from '../lib/credentials';
import { calendarDate } from '../lib/formatting';
import { msg, type Message, type Wording } from '../lib/message';
import { CONTROL_PANEL_URL, hostNavigation, openPage } from '../lib/navigation';
import { appIdFromKeyFile, isApplicationId, normalizePrivateKey } from '../lib/pem';
import { checkReturnAddress } from '../lib/return-address';
import { redirectUndeclared } from '../lib/setup';
import { RewriteRulesCard } from '../components/RewriteRulesCard';

const WEB_ADDRESS = /^https?:\/\//;
// Examples only. A known web host gets its own kind of address; the desktop app, the mobile app and a
// host that does not say (3.13.1) get a page the user hosts, as in the guide.
const WEB_EXAMPLE = `https://wealthfolio.example.com/addon-callback/${ADDON_ID}`;
const PAGE_EXAMPLE = 'https://example.com/wf-callback';
const ID_EXAMPLE = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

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
    <div className="ebs-card" style={{ maxWidth: '47.5rem' }}>
      <strong style={{ fontSize: '0.9375rem' }}>{t('settings.returnAddress.title')}</strong>
      {host && (
        <div className="ebs-col" style={{ gap: '0.5rem' }}>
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
      <div className="ebs-col" style={{ gap: '0.5rem' }}>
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

/** Enable Banking's names for its two environments, translated; an unknown one shows as the API sends it. */
function environmentName(environment: string): Wording {
  if (environment === 'PRODUCTION') return msg('settings.environment.production');
  if (environment === 'SANDBOX') return msg('settings.environment.sandbox');
  return environment;
}

/**
 * The application id and private key. The saved id fills the field; the key is never read back, the card only says
 * one is saved. Saving checks the application with Enable Banking first, so a refused pair changes nothing.
 */
function CredentialsCard({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const idField = useId();
  const keyField = useId();
  const [appId, setAppId] = useState(app.savedAppId ?? '');
  const [privateKey, setPrivateKey] = useState('');
  const [idFromFile, setIdFromFile] = useState(false);
  // Kept in the card until the user changes something: a toast is gone before it is read.
  const [problem, setProblem] = useState<Wording>();
  const [busy, setBusy] = useState<'save' | 'check'>();
  // Shown once the host could not open the Control Panel; a refusal by the user shows nothing.
  const [panelToCopy, setPanelToCopy] = useState(false);
  const [panelUnapproved, setPanelUnapproved] = useState<Message>();
  const { application } = app;

  const key = privateKey.trim() ? normalizePrivateKey(privateKey) : null;
  const keyError = key && 'error' in key ? key.error : null;
  const validKey = key && 'pem' in key ? key : null;
  const idMalformed = !!appId.trim() && !isApplicationId(appId);
  const candidate = candidateFrom({
    appId,
    savedAppId: app.savedAppId,
    keyTyped: !!privateKey.trim(),
    pem: validKey?.pem ?? null,
    keySaved: app.configured === true,
  });

  const editId = (value: string) => {
    setAppId(value);
    setIdFromFile(false);
    setProblem(undefined);
  };
  const editKey = (value: string) => {
    setPrivateKey(value);
    setProblem(undefined);
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    editKey(await file.text());
    const id = appIdFromKeyFile(file.name, appId);
    if (id) {
      setAppId(id);
      setIdFromFile(true);
    }
  };

  const save = async () => {
    if (!candidate) return;
    setBusy('save');
    const failed = await app.saveCredentials(candidate);
    setBusy(undefined);
    setProblem(failed);
    if (!failed) {
      setPrivateKey('');
      setIdFromFile(false);
    }
  };

  const check = async () => {
    setBusy('check');
    setProblem(await app.checkSavedCredentials());
    setBusy(undefined);
  };

  const openControlPanel = async () => {
    const outcome = await openPage(hostNavigation(app.api.navigation), CONTROL_PANEL_URL);
    setPanelUnapproved(typeof outcome === 'object' ? outcome.unapproved : undefined);
    setPanelToCopy(outcome === 'manual' || typeof outcome === 'object');
  };

  const status = !app.configured
    ? { tone: 'muted' as const, text: t('settings.status.empty') }
    : application
      ? {
          tone: 'ok' as const,
          text: text(
            msg('settings.status.checked', {
              name: application.name,
              environment: environmentName(application.environment),
              date: calendarDate(application.checkedOn),
            }),
          ),
        }
      : { tone: 'muted' as const, text: t('settings.status.unchecked') };
  const undeclared = redirectUndeclared(application, app.redirectUrl);

  return (
    <div className="ebs-card" style={{ maxWidth: '47.5rem' }}>
      <strong style={{ fontSize: '0.9375rem' }}>{t('settings.credentials')}</strong>
      {status.tone === 'ok' ? <Note tone="ok">{status.text}</Note> : <span className="ebs-muted">{status.text}</span>}
      <HostWarnings app={app} />
      {application && !application.active && <Note tone="warn">{t('settings.inactive')}</Note>}
      {undeclared && <Note tone="warn">{t('settings.redirectNotDeclared')}</Note>}
      {problem && <Note tone="bad">{text(problem)}</Note>}

      <div className="ebs-col" style={{ gap: '0.5rem' }}>
        <label className="ebs-label" htmlFor={idField}>
          {t('settings.appId')}
        </label>
        <input
          id={idField}
          className="ebs-input"
          dir="ltr"
          value={appId}
          disabled={!!busy}
          onChange={(e) => editId(e.target.value)}
          spellCheck={false}
        />
        {idMalformed && <Note tone="bad">{t('settings.appIdInvalid', { example: ID_EXAMPLE })}</Note>}
        {idFromFile && <Note tone="info">{t('settings.idFromFile')}</Note>}
      </div>

      <div className="ebs-col" style={{ gap: '0.5rem' }}>
        <div className="ebs-row ebs-between">
          <label className="ebs-label" htmlFor={keyField}>
            {t('settings.privateKey')}
          </label>
          <label className="ebs-btn" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
            {t('settings.chooseFile')}
            <input
              type="file"
              accept=".pem,.key,.txt,text/plain"
              style={{ display: 'none' }}
              disabled={!!busy}
              onChange={(e) => {
                void readFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
        <textarea
          id={keyField}
          className="ebs-textarea"
          placeholder={t('settings.keyPlaceholder')}
          value={privateKey}
          disabled={!!busy}
          onChange={(e) => editKey(e.target.value)}
          spellCheck={false}
        />
        {app.configured && !privateKey.trim() && <span className="ebs-muted ebs-small">{t('settings.keySaved')}</span>}
        {keyError && <Note tone="bad">{text(keyError)}</Note>}
        {validKey && <Note tone="ok">{validKey.converted ? t('settings.keyConverted') : t('settings.keyValid')}</Note>}
      </div>

      <div className="ebs-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
        <button className="ebs-btn ebs-btn-primary" disabled={!candidate || !!busy} onClick={save}>
          {busy === 'save' ? t('settings.checking') : t('settings.save')}
        </button>
        {app.configured && app.savedAppId && (
          <button className="ebs-btn" disabled={!!busy} onClick={check}>
            {busy === 'check' ? t('settings.checking') : application ? t('settings.checkAgain') : t('settings.check')}
          </button>
        )}
        <button className="ebs-btn" onClick={openControlPanel}>
          {t('settings.controlPanel.open')}
        </button>
      </div>
      {panelToCopy && (
        <div className="ebs-col" style={{ gap: '0.5rem' }}>
          {panelUnapproved && <Note tone="warn">{text(panelUnapproved)}</Note>}
          <span>{t('settings.controlPanel.manual')}</span>
          <CopyField
            value={CONTROL_PANEL_URL}
            label={t('settings.controlPanel.label')}
            copied={t('settings.returnAddress.copied')}
            blocked={t('settings.returnAddress.copyBlocked')}
            toast={app.api.toast}
          />
        </div>
      )}
      <span className="ebs-muted ebs-small">{t('settings.vaultHint')}</span>
    </div>
  );
}

export function SettingsView({ app }: { app: BankSync }) {
  const { t } = useI18n();

  return (
    <>
      <div className="ebs-row ebs-between">
        <div className="ebs-col" style={{ gap: '0.25rem' }}>
          <h1>{t('settings.title')}</h1>
          <span className="ebs-muted">{t('settings.subtitle')}</span>
        </div>
        <button className="ebs-btn" onClick={() => app.setView('overview')}>
          {t('common.backToOverview')}
        </button>
      </div>

      {/* Starts again from the saved id whenever it changes, such as once the mount load gives it. The prefix keeps
          its key apart from the return address card's, which is empty too before anything is saved. */}
      <CredentialsCard key={`app-id:${app.savedAppId ?? ''}`} app={app} />

      {/* Starts again from the saved address whenever it changes, such as once the mount load gives it. */}
      <ReturnAddressCard key={app.redirectUrl} app={app} />

      <RewriteRulesCard rules={app.settings.rewrites} onSave={(rewrites) => app.updateSettings({ rewrites })} />
    </>
  );
}
