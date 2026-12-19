import { useState } from 'react';
import type { AuthStatus, BankSync } from '../hooks/useBankSync';
import { useI18n, type Translate } from '../i18n';
import type { AuthNote } from '../lib/auth-refusal';
import { pasteAllowed, type ReturnMode } from '../lib/navigation';
import { CopyField } from './CopyField';
import { Note } from './ui';

// On the web the bank opens in a new tab: the host's return page there sends the user back to this one,
// and with the addon route saved the wait only lasts until the browser opens.
const waitingText = (t: Translate, mode: ReturnMode | undefined) =>
  mode === 'web-host' ? t('auth.waitingWeb') : mode === 'web-elsewhere' ? t('auth.opening') : t('auth.waiting');

const statusText = (t: Translate, status: AuthStatus, mode: ReturnMode | undefined) =>
  status === 'waiting' ? waitingText(t, mode) : status === 'opened' ? t('auth.opened') : t('auth.manual');

/** Our sentence, then what the bank or the host sent, folded away: it is in their words, often English. */
function StopNote({ note }: { note: AuthNote }) {
  const { t, text } = useI18n();
  return (
    <div className="ebs-col" style={{ gap: '0.25rem', alignItems: 'flex-start' }}>
      <strong role="status">{text(note.message)}</strong>
      {note.detail && (
        <details className="ebs-small">
          <summary>{t('auth.details')}</summary>
          <span dir="auto">{note.detail}</span>
        </details>
      )}
    </div>
  );
}

/**
 * What the user typed, for the sign-in link it answers, and whether it is being sent, which `AuthHandoff` holds
 * or takes from its parent. A new sign-in, or none, shows an empty field.
 */
export function useHandoffEntry() {
  const [typed, setTyped] = useState<{ link?: string; text: string }>({ text: '' });
  const [busy, setBusy] = useState(false);
  return {
    draft: (link: string | undefined) => (link !== undefined && typed.link === link ? typed.text : ''),
    edit: (link: string | undefined, text: string) => setTyped({ link, text }),
    /** The field may have changed while the address was sent: only the address sent is cleared. */
    clear: (sent: string) => setTyped((now) => (now.text === sent ? { text: '' } : now)),
    busy,
    setBusy,
  };
}

export type HandoffEntry = ReturnType<typeof useHandoffEntry>;

/**
 * The host may bring the bank's answer back on its own, or only open the page, or neither,
 * so copying the link and pasting the return address stay available, except where the web
 * host keeps the return: its page hands the answer to this tab only while it waits, and
 * leaves nothing to paste, so after a stop the user starts again.
 */
export function AuthHandoff({
  app,
  entry,
}: {
  app: BankSync;
  /**
   * The entry, when the parent keeps it: inside a host dialog this component remounts when
   * the window crosses the mobile width, which would drop the address and unlock Finish
   * while it is being sent.
   */
  entry?: HandoffEntry;
}) {
  const { t } = useI18n();
  const ownEntry = useHandoffEntry();
  const { draft, edit, clear, busy, setBusy } = entry ?? ownEntry;
  const returned = draft(app.authUrl);
  const status = app.authStatus ?? 'manual';
  // A failure or a refusal turns the whole area to a warning; the user's own choice keeps it neutral.
  const tone = app.authNote?.tone === 'alert' ? 'warn' : 'info';

  // The bank refused: nothing left to wait for or paste, only a new sign-in to start.
  if (status === 'refused') {
    return (
      <Note tone={tone}>
        <div className="ebs-col" style={{ gap: '0.625rem', width: '100%', alignItems: 'flex-start' }}>
          {app.authNote && <StopNote note={app.authNote} />}
          {app.canReopen && (
            <button className="ebs-btn ebs-btn-primary" onClick={app.reopenAuth}>
              {t('auth.openAgain')}
            </button>
          )}
        </div>
      </Note>
    );
  }
  if (!app.authUrl) return null;
  const paste = pasteAllowed(app.authMode);

  const link = (
    <CopyField
      value={app.authUrl}
      label={t('auth.linkLabel')}
      copied={t('auth.linkCopied')}
      blocked={t('auth.copyBlocked')}
      toast={app.api.toast}
    />
  );

  if (!paste) {
    // The flow stopped: the link is tied to a state no tab waits for anymore.
    if (status !== 'waiting') {
      return (
        <Note tone={tone}>
          <div className="ebs-col" style={{ gap: '0.625rem', width: '100%', alignItems: 'flex-start' }}>
            {app.authNote ? <StopNote note={app.authNote} /> : <strong role="status">{t('auth.restartHint')}</strong>}
            <button className="ebs-btn ebs-btn-primary" onClick={app.reopenAuth}>
              {t('auth.openAgain')}
            </button>
          </div>
        </Note>
      );
    }
    return (
      <Note tone="info">
        <div className="ebs-col" style={{ gap: '0.625rem', width: '100%' }}>
          <span>
            {statusText(t, status, app.authMode)}{' '}
            <button className="ebs-btn" onClick={app.reopenAuth}>
              {t('auth.openAgain')}
            </button>
          </span>
          {link}
          <span>{t('auth.keepTabHint')}</span>
        </div>
      </Note>
    );
  }

  const finish = async () => {
    const sent = returned;
    setBusy(true);
    try {
      if (await app.submitReturnUrl(sent)) clear(sent);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Note tone={tone}>
      <div className="ebs-col" style={{ gap: '0.625rem', width: '100%' }}>
        <span>
          1. {statusText(t, status, app.authMode)}{' '}
          <button className="ebs-btn" onClick={app.reopenAuth}>
            {t('auth.openAgain')}
          </button>
        </span>
        {link}
        {app.authNote && <StopNote note={app.authNote} />}
        <span>2. {t('auth.pasteHint')}</span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.5rem' }}>
          <input
            className="ebs-input"
            aria-label={t('auth.returnedLabel')}
            dir="ltr"
            placeholder="https://…?code=…&state=…"
            value={returned}
            onChange={(e) => edit(app.authUrl, e.target.value)}
            spellCheck={false}
          />
          <button className="ebs-btn ebs-btn-primary" disabled={!returned.trim() || busy} onClick={finish}>
            {busy ? t('auth.connecting') : t('auth.finish')}
          </button>
        </div>
      </div>
    </Note>
  );
}
