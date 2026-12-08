import { useRef, useState } from 'react';
import type { AuthStatus, BankSync } from '../hooks/useBankSync';
import { Note } from './ui';

const STATUS: Record<AuthStatus, string> = {
  waiting: 'Waiting for your bank… Once you authorise there, Wealthfolio brings you back here.',
  opened: 'Your bank opened in your browser. Authorise access there.',
  manual: 'Open this link in your browser and authorise access at your bank.',
};

/**
 * The host may bring the bank's answer back on its own, or only open the page, or neither,
 * so copying the link and pasting the return address always stay available.
 */
export function AuthHandoff({ app }: { app: BankSync }) {
  const [returned, setReturned] = useState('');
  const [busy, setBusy] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);
  if (!app.authUrl) return null;
  const authUrl = app.authUrl;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(authUrl);
      app.api.toast.success('Link copied');
    } catch {
      linkRef.current?.select();
      app.api.toast.info('Copy is blocked here: the link is selected, press Cmd+C or Ctrl+C');
    }
  };

  const finish = async () => {
    setBusy(true);
    if (await app.submitReturnUrl(returned)) setReturned('');
    setBusy(false);
  };

  return (
    <Note tone="info">
      <div className="ebs-col" style={{ gap: 10, width: '100%' }}>
        <span>
          1. {STATUS[app.authStatus ?? 'manual']}{' '}
          <button className="ebs-btn" onClick={app.reopenAuth}>
            Open my bank again
          </button>
        </span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
          <input
            ref={linkRef}
            className="ebs-input"
            aria-label="Bank authorisation link"
            readOnly
            value={authUrl}
            onFocus={(e) => e.target.select()}
          />
          <button className="ebs-btn" onClick={copy}>
            Copy
          </button>
        </div>
        {app.authNote && <strong role="status">{app.authNote}</strong>}
        <span>
          2. If you are not brought back here, your bank sent you to your redirect page. Paste the full address shown
          there.
        </span>
        <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: 8 }}>
          <input
            className="ebs-input"
            aria-label="Address the bank returned to"
            placeholder="https://…?code=…&state=…"
            value={returned}
            onChange={(e) => setReturned(e.target.value)}
            spellCheck={false}
          />
          <button className="ebs-btn ebs-btn-primary" disabled={!returned.trim() || busy} onClick={finish}>
            {busy ? 'Connecting…' : 'Finish'}
          </button>
        </div>
      </div>
    </Note>
  );
}
