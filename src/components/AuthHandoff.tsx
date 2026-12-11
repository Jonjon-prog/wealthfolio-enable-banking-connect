import { useRef, useState } from 'react';
import type { AuthStatus, BankSync } from '../hooks/useBankSync';
import { useI18n, type Translate } from '../i18n';
import { Note } from './ui';

const statusText = (t: Translate, status: AuthStatus) =>
  status === 'waiting' ? t('auth.waiting') : status === 'opened' ? t('auth.opened') : t('auth.manual');

/** What the user typed and whether it is being sent, which `AuthHandoff` holds or takes from its parent. */
export function useHandoffEntry() {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  return { draft, setDraft, busy, setBusy };
}

export type HandoffEntry = ReturnType<typeof useHandoffEntry>;

/**
 * The host may bring the bank's answer back on its own, or only open the page, or neither,
 * so copying the link and pasting the return address always stay available.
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
  const { t, text } = useI18n();
  const ownEntry = useHandoffEntry();
  const { draft: returned, setDraft: edit, busy, setBusy } = entry ?? ownEntry;
  const linkRef = useRef<HTMLInputElement>(null);
  if (!app.authUrl) return null;
  const authUrl = app.authUrl;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(authUrl);
      app.api.toast.success(t('auth.linkCopied'));
    } catch {
      linkRef.current?.select();
      app.api.toast.info(t('auth.copyBlocked'));
    }
  };

  const finish = async () => {
    setBusy(true);
    if (await app.submitReturnUrl(returned)) edit('');
    setBusy(false);
  };

  return (
    <Note tone="info">
      <div className="ebs-col" style={{ gap: 10, width: '100%' }}>
        <span>
          1. {statusText(t, app.authStatus ?? 'manual')}{' '}
          <button className="ebs-btn" onClick={app.reopenAuth}>
            {t('auth.openAgain')}
          </button>
        </span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
          <input
            ref={linkRef}
            className="ebs-input"
            aria-label={t('auth.linkLabel')}
            readOnly
            value={authUrl}
            onFocus={(e) => e.target.select()}
          />
          <button className="ebs-btn" onClick={copy}>
            {t('auth.copy')}
          </button>
        </div>
        {app.authNote && <strong role="status">{text(app.authNote)}</strong>}
        <span>2. {t('auth.pasteHint')}</span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
          <input
            className="ebs-input"
            aria-label={t('auth.returnedLabel')}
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
