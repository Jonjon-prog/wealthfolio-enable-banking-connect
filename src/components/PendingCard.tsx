import { Icons } from '@wealthfolio/ui';
import { useId, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { pendingBanks, pendingNote } from '../lib/bank-flow';
import { pasteAllowed, returnMode } from '../lib/navigation';
import { Sentences } from './ui';

/**
 * The sign-ins left waiting for their bank's answer, started in a tab closed or reloaded since: the address the bank
 * returned to can still finish one, as it names its sign-in, a new sign-in can replace it, or the user gives them
 * up. The web host's own return page leaves nothing to paste, so there only a new sign-in can follow.
 */
export function PendingCard({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const id = useId();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  if (!app.waiting.length) return null;
  const paste = pasteAllowed(returnMode(app.hostRedirectUri, app.redirectUrl));

  const finish = async () => {
    const sent = typed;
    setBusy(true);
    try {
      // The field may have changed meanwhile: only the address sent is cleared.
      if (await app.submitReturnUrl(sent)) setTyped((now) => (now === sent ? '' : now));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ebs-card ebs-pending" aria-labelledby={`${id}-note`}>
      <div className="ebs-pending-note">
        <Icons.Clock className="ebs-pending-icon" aria-hidden="true" />
        <p id={`${id}-note`}>
          <Sentences wording={pendingNote(app.waiting)} />
        </p>
      </div>
      {paste && (
        <div className="ebs-col" style={{ gap: '0.375rem' }}>
          <label className="ebs-label" htmlFor={`${id}-paste`}>
            {t('addBank.wait.paste')}
          </label>
          <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.5rem' }}>
            <input
              id={`${id}-paste`}
              className="ebs-input"
              dir="ltr"
              placeholder="https://…"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              spellCheck={false}
            />
            <button className="ebs-btn" disabled={!typed.trim() || busy} onClick={() => void finish()}>
              {busy ? t('auth.connecting') : t('addBank.wait.confirm')}
            </button>
          </div>
        </div>
      )}
      <div className="ebs-pending-actions">
        {pendingBanks(app.waiting).map((bank) => (
          <button
            key={`${bank.country}:${bank.name}`}
            className="ebs-btn"
            disabled={!app.redirectUrl}
            onClick={() => void app.reopenPending(bank)}
          >
            {t('addBank.reopen', { bank: bank.name })}
          </button>
        ))}
        <button className="ebs-btn ebs-btn-ghost" onClick={() => void app.abandonPending()}>
          {t('pending.abandon')}
        </button>
      </div>
    </section>
  );
}
