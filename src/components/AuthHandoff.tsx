import { useState } from 'react';
import type { AuthStatus, BankSync } from '../hooks/useBankSync';
import { useI18n, type Translate } from '../i18n';
import type { AuthNote } from '../lib/auth-refusal';
import { pasteAllowed } from '../lib/navigation';
import { CopyField } from './CopyField';
import { Note } from './ui';

const statusText = (t: Translate, status: AuthStatus) =>
  status === 'waiting' ? t('auth.waiting') : status === 'opened' ? t('auth.opened') : t('auth.manual');

/** Our sentence, then what the bank or the host sent, folded away: it is in their words, often English. */
function StopNote({ note }: { note: AuthNote }) {
  const { t, text } = useI18n();
  return (
    <div className="ebs-col" style={{ gap: 4, alignItems: 'flex-start' }}>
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

/** What the user typed and whether it is being sent, which `AuthHandoff` holds or takes from its parent. */
export function useHandoffEntry() {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  return { draft, setDraft, busy, setBusy };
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
  const { draft: returned, setDraft: edit, busy, setBusy } = entry ?? ownEntry;
  if (!app.authUrl) return null;
  const status = app.authStatus ?? 'manual';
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
        <Note tone="info">
          <div className="ebs-col" style={{ gap: 10, width: '100%', alignItems: 'flex-start' }}>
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
        <div className="ebs-col" style={{ gap: 10, width: '100%' }}>
          <span>
            {statusText(t, status)}{' '}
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
    setBusy(true);
    if (await app.submitReturnUrl(returned)) edit('');
    setBusy(false);
  };

  return (
    <Note tone="info">
      <div className="ebs-col" style={{ gap: 10, width: '100%' }}>
        <span>
          1. {statusText(t, status)}{' '}
          <button className="ebs-btn" onClick={app.reopenAuth}>
            {t('auth.openAgain')}
          </button>
        </span>
        {link}
        {app.authNote && <StopNote note={app.authNote} />}
        <span>2. {t('auth.pasteHint')}</span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
          <input
            className="ebs-input"
            aria-label={t('auth.returnedLabel')}
            dir="ltr"
            placeholder="https://…?code=…&state=…"
            value={returned}
            onChange={(e) => edit(e.target.value)}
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
