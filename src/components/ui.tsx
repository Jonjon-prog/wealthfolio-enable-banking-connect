import { Dialog, DialogContent } from '@wealthfolio/ui';
import { useState, type CSSProperties, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { bankTint } from '../lib/bank';
import type { Message } from '../lib/message';

/** A bank's tinted badge; the stylesheet picks the light or dark tint from the custom properties. */
export function BankMark({ initials, color, style }: { initials: string; color: string; style?: CSSProperties }) {
  const tint = bankTint(color);
  const vars = {
    '--bank-ink': tint.ink,
    '--bank-fill': tint.fill,
    '--bank-ink-dark': tint.inkDark,
    '--bank-fill-dark': tint.fillDark,
  } as CSSProperties;
  return (
    <svg className="ebs-mark" viewBox="0 0 28 28" style={{ ...vars, ...style }} aria-hidden="true">
      <circle className="disc" cx="14" cy="14" r="14" />
      <text className="ini" x="14" y="18" textAnchor="middle" fontSize="11" fontWeight="700">
        {initials}
      </text>
    </svg>
  );
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className="ebs-switch" onClick={() => onChange(!on)} />
  );
}

/**
 * Wealthfolio's dialog, which keeps focus inside and gives it back to the opener on close.
 * A click outside never closes it, so an edit is not lost by a stray click, and Escape does
 * not either while `keep` is set. Its Cancel, Save or Close buttons and the close cross still
 * close it.
 */
export function HostDialog({ keep, onClose, children }: { keep: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open, details) => {
        if (open || (keep && details.reason === 'escape-key')) return;
        onClose();
      }}
    >
      <DialogContent className="ebs-dialog">{children}</DialogContent>
    </Dialog>
  );
}

export const Note = ({ tone, children }: { tone: 'ok' | 'warn' | 'info' | 'bad'; children: ReactNode }) => (
  <div className={`ebs-note ebs-${tone}`}>{children}</div>
);

/** Which Wealthfolio account a bank account feeds, each case a whole sentence. */
export function FeedsLabel({ app, accountId }: { app: Pick<BankSync, 'wfAccountName'>; accountId?: string }) {
  const { t } = useI18n();
  if (!accountId) return <>{t('common.notLinkedInline')}</>;
  const account = app.wfAccountName(accountId);
  return <>{account ? t('common.feeds', { account }) : t('common.feedsUnnamed')}</>;
}

/** A failure's details: what Enable Banking answered, folded under a button. */
export function Details({ details }: { details: Message[] }) {
  const { t, text } = useI18n();
  const [open, setOpen] = useState(false);
  if (!details.length) return null;
  return (
    <span className="ebs-det">
      <button className="ebs-link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('overview.failure.details')}
      </button>
      {open &&
        details.map((detail) => (
          <code key={JSON.stringify(detail)} className="ebs-api">
            {text(detail)}
          </code>
        ))}
    </span>
  );
}
