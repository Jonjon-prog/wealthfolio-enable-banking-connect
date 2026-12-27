import { Dialog, DialogContent } from '@wealthfolio/ui';
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { bankTint } from '../lib/bank';
import { hostWarnings } from '../lib/host-approval';
import type { Wording } from '../lib/message';

/** A bank's tinted badge; the stylesheet picks the light or dark tint from the custom properties. */
const bankVariables = (color: string) => {
  const tint = bankTint(color);
  return {
    '--bank-ink': tint.ink,
    '--bank-fill': tint.fill,
    '--bank-ink-dark': tint.inkDark,
    '--bank-fill-dark': tint.fillDark,
    '--bank-text': tint.text,
    '--bank-text-dark': tint.textDark,
  } as CSSProperties;
};

export function BankMark({ initials, color, style }: { initials: string; color: string; style?: CSSProperties }) {
  return (
    <svg className="ebs-mark" viewBox="0 0 28 28" style={{ ...bankVariables(color), ...style }} aria-hidden="true">
      <circle className="disc" cx="14" cy="14" r="14" />
      <text className="ini" x="14" y="18" textAnchor="middle" fontSize="11" fontWeight="700">
        {initials}
      </text>
    </svg>
  );
}

/** A label in the color of its bank, as its badge. */
export const BankLabel = ({ color, children }: { color: string; children: ReactNode }) => (
  <span className="ebs-badge bank" style={bankVariables(color)}>
    {children}
  </span>
);

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className="ebs-switch" onClick={() => onChange(!on)} />
  );
}

/** Past the longest closing animation of Wealthfolio, 300 ms for the bottom sheet. */
const CLOSING_MS = 500;

/**
 * Wealthfolio's dialog, which keeps focus inside and gives it back to the opener on close.
 * A click outside never closes it, so an edit is not lost by a stray click, and Escape does
 * not either while `keep` is set. Its Cancel, Save or Close buttons and the close cross still
 * close it. Keep it rendered with `closing` rather than drop it, so Wealthfolio's closing animation plays; it is out
 * of reach meanwhile, and a timer ends it, as Wealthfolio may hide the page and hold the end of an animation back.
 */
export function HostDialog({
  closing = false,
  keep,
  wide,
  onClose,
  children,
}: {
  closing?: boolean;
  keep: boolean;
  /** 40rem instead of 32rem once the dialog is centered; the bottom sheet under 768 px keeps its width. */
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [over, setOver] = useState(closing);
  if (over && !closing) setOver(false);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setOver(true), CLOSING_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  if (closing && over) return null;
  return (
    <Dialog
      open={!closing}
      disablePointerDismissal
      onOpenChange={(open, details) => {
        if (open || (keep && details.reason === 'escape-key')) return;
        onClose();
      }}
    >
      <DialogContent className={wide ? 'ebs-dialog ebs-dialog-wide' : 'ebs-dialog'} inert={closing}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export const Note = ({ tone, children }: { tone: 'ok' | 'warn' | 'info' | 'bad'; children: ReactNode }) => (
  <div className={`ebs-note ebs-${tone}`}>{children}</div>
);

/** Which Wealthfolio account a bank account feeds, each case a whole sentence. */
export function FeedsLabel({ app, accountId }: { app: Pick<BankSync, 'wfAccountName'>; accountId: string }) {
  const { t } = useI18n();
  const account = app.wfAccountName(accountId);
  return <>{account ? t('common.feeds', { account }) : t('common.feedsUnnamed')}</>;
}

/** A failure's details, folded under a button: what Enable Banking or Wealthfolio answered. */
export function Details({ details }: { details: readonly Wording[] }) {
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

/**
 * Each host the page needs that the user is known not to have approved, before anything is asked, with Wealthfolio's
 * add-ons page one click away. `signIn`: the page opens the bank's sign-in page too. `apiTold`: the page tells
 * api.enablebanking.com itself, where its answer would show.
 */
export function HostWarnings({
  app,
  signIn = false,
  apiTold = false,
}: {
  app: Pick<BankSync, 'approvals' | 'application' | 'openAddons'>;
  signIn?: boolean;
  apiTold?: boolean;
}) {
  const { t, text } = useI18n();
  const warnings = hostWarnings(app.approvals, app.application?.environment, signIn, { apiTold });
  if (!warnings.length) return null;
  return (
    <Note tone="warn">
      <span className="ebs-col" style={{ gap: '0.5rem', alignItems: 'flex-start' }}>
        {warnings.map((warning) => (
          <span key={JSON.stringify(warning)}>{text(warning)}</span>
        ))}
        <button className="ebs-btn" onClick={() => void app.openAddons()}>
          {t('overview.failure.openAddons')}
        </button>
      </span>
    </Note>
  );
}

/**
 * A text of several sentences, each set as a block: a sentence that does not fit whole on the rest of the line
 * starts on the next one, and breaks inside only when longer than a line. A text of one sentence stays as it is.
 */
export function Sentences({ wording }: { wording: Wording }) {
  const { sentences } = useI18n();
  const blocks = sentences(wording);
  if (blocks.length < 2) return <>{blocks.map((b) => b.text + b.after).join('')}</>;
  return (
    <>
      {blocks.map((b, i) => (
        <Fragment key={i}>
          <span className="ebs-sentence">{b.text}</span>
          {b.after}
        </Fragment>
      ))}
    </>
  );
}
