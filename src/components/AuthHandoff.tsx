import { useRef, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { Note } from './ui';

/** Works without a return address: the user opens the bank link in a browser, then pastes where the bank sent them. */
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
          1. Open this link in your browser and authorise access at your bank.{' '}
          <a href={authUrl} target="_blank" rel="noreferrer">
            Continue at your bank →
          </a>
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
        <span>2. Your bank sends you back to your redirect page. Paste the full address shown there.</span>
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
