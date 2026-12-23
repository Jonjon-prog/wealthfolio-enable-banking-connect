import { Icons } from '@wealthfolio/ui';
import { useId, useState, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { waitOf } from '../lib/bank-flow';
import { CopyField } from './CopyField';
import { StepTitle } from './StepHead';
import { Note, Sentences } from './ui';

/**
 * What the user typed, for the sign-in link it answers, and whether it is being sent. A new sign-in, or none, shows an
 * empty field.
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

/** A wait, centered in its card: the wheel turns while an answer may still come (`busy`). */
export function WaitCard({ busy, labelledBy, children }: { busy: boolean; labelledBy?: string; children: ReactNode }) {
  return (
    <section className="ebs-card ebs-af-card ebs-wait" aria-labelledby={labelledBy} aria-busy={busy}>
      {busy && (
        <span className="ebs-wait-wheel">
          <Icons.Spinner className="ebs-spin" aria-hidden="true" />
        </span>
      )}
      {children}
    </section>
  );
}

/**
 * Waiting for the bank: the sign-in opened in the browser, or is starting. The way back, when the host cannot bring
 * it, is folded under a question: the link to open by hand and, where the answer can be pasted, the field for the
 * address the bank returned to. The web host's own return page leaves nothing to paste, so after a stop only a new
 * sign-in can follow. `entry`: the address pasted, kept by the page, which stays while the answer is tried, so a
 * failure that can be tried again finds it still there.
 */
export function BankWait({ app, entry }: { app: BankSync; entry: HandoffEntry }) {
  const { t } = useI18n();
  const id = useId();
  const { draft, edit, clear, busy, setBusy } = entry;
  // Unfolded at once once the host stopped waiting, whatever the user chose while it waited: pasting is then the
  // way on. The choice holds for the phase of the sign-in it was made in.
  const [fold, setFold] = useState<{ link?: string; manual: boolean; open: boolean }>();
  const bank = app.authBank;
  if (!bank) return null;
  // A sign-in still starting shows only the wheel: the link and status still are those of a sign-in to another bank.
  const { own, link, status, paste, waiting, stopped } = waitOf({
    bank,
    shown: app.authShown,
    status: app.authStatus,
    link: app.authUrl,
    mode: app.authMode,
  });
  const note = own ? app.authNote : undefined;
  const manual = status === 'manual';
  const open = fold && fold.link === link && fold.manual === manual ? fold.open : manual;
  const returned = draft(link);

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
    <>
      <WaitCard busy={waiting} labelledBy={`${id}-title`}>
        <div className="ebs-wait-text">
          <StepTitle app={app} id={`${id}-title`}>
            {t('addBank.wait.title', { bank: bank.name })}
          </StepTitle>
          <p className="ebs-muted">
            {app.authMode === 'web-host' ? t('addBank.wait.hintWeb') : t('addBank.wait.hint')}
          </p>
        </div>
        {note ? (
          <Note tone={note.tone === 'alert' ? 'warn' : 'info'}>
            <span className="ebs-col" style={{ gap: '0.25rem', alignItems: 'flex-start' }}>
              <span role="status">
                <Sentences wording={note.message} />
              </span>
              {note.detail && (
                <details className="ebs-small">
                  <summary>{t('auth.details')}</summary>
                  <span dir="auto">{note.detail}</span>
                </details>
              )}
            </span>
          </Note>
        ) : (
          stopped && <Note tone="info">{t('auth.restartHint')}</Note>
        )}
        <div className="ebs-wait-actions">
          {link && (
            <button className={stopped ? 'ebs-btn ebs-btn-primary' : 'ebs-btn'} onClick={() => void app.reopenAuth()}>
              {t('addBank.wait.reopen')}
              <Icons.ExternalLink aria-hidden="true" />
            </button>
          )}
          <button className="ebs-btn ebs-btn-ghost" onClick={() => void app.cancelSignIn()}>
            {t('addBank.wait.cancel')}
          </button>
        </div>
      </WaitCard>
      {link && (
        <div className="ebs-col" style={{ alignItems: 'flex-start' }}>
          <button
            className="ebs-link"
            aria-expanded={open}
            aria-controls={open ? `${id}-fold` : undefined}
            onClick={() => setFold({ link, manual, open: !open })}
          >
            {t('addBank.wait.notBack')}
          </button>
          {open && (
            <div id={`${id}-fold`} className="ebs-col ebs-af-fold">
              <span>{t('auth.manual')}</span>
              <CopyField
                value={link}
                label={t('auth.linkLabel')}
                blocked={t('auth.copyBlocked')}
                toast={app.api.toast}
              />
              {paste && (
                <>
                  <label className="ebs-label" htmlFor={`${id}-paste`}>
                    {t('addBank.wait.paste')}
                  </label>
                  <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.5rem' }}>
                    <input
                      id={`${id}-paste`}
                      className="ebs-input"
                      dir="ltr"
                      placeholder="https://…"
                      value={returned}
                      onChange={(e) => edit(link, e.target.value)}
                      spellCheck={false}
                    />
                    <button className="ebs-btn" disabled={!returned.trim() || busy} onClick={() => void finish()}>
                      {busy ? t('auth.connecting') : t('addBank.wait.confirm')}
                    </button>
                  </div>
                  <span className="ebs-small ebs-muted">{t('addBank.wait.older')}</span>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
