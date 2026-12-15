import { Dialog, DialogContent } from '@wealthfolio/ui';
import type { CSSProperties, ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { bankTint } from '../lib/bank';

const stroke = { fill: 'none', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const SyncIcon = () => (
  <svg className="ebs-icon" viewBox="0 0 20 20" aria-hidden="true">
    <path
      d="M3 10a7 7 0 0 1 12-4.9L17 7M17 3v4h-4M17 10a7 7 0 0 1-12 4.9L3 13M3 17v-4h4"
      stroke="currentColor"
      {...stroke}
    />
  </svg>
);

const PENCIL = 'M2.5 13.5l.7-3L10.6 3.1a1.4 1.4 0 0 1 2 0l.3.3a1.4 1.4 0 0 1 0 2L5.5 12.8l-3 .7Z';

export const PencilIcon = () => (
  <svg className="ebs-icon" viewBox="0 0 16 16" style={{ width: '1.125rem', height: '1.125rem' }} aria-hidden="true">
    <path d={PENCIL} stroke="currentColor" {...stroke} strokeWidth={1.5} />
  </svg>
);

export function IconButton({
  label,
  onClick,
  variant = 'default',
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  variant?: 'default' | 'primary' | 'outline';
  disabled?: boolean;
  children: ReactNode;
}) {
  const cls = variant === 'primary' ? 'ebs-btn-primary' : variant === 'outline' ? 'ebs-btn-outline' : '';
  return (
    <button
      className={`ebs-btn ebs-btn-icon ebs-tip ${cls}`}
      data-tip={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A bank's tinted badge; the stylesheet picks the light or dark tint from the custom properties. */
export function BankMark({
  initials,
  color,
  style,
  children,
}: {
  initials: string;
  color: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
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
      {children}
    </svg>
  );
}

export function Avatar({
  initials,
  color,
  label,
  onClick,
}: {
  initials: string;
  color: string;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button className="ebs-avatar ebs-tip" data-tip={label} aria-label={label} onClick={onClick}>
      <BankMark initials={initials} color={color}>
        <path
          className="pen"
          transform="translate(7 7) scale(0.875)"
          d={PENCIL}
          fill="none"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      </BankMark>
    </button>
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
