import { Icons, useAmountFormatting } from '@wealthfolio/ui';
import { useId, type RefObject } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import type { OpenEntry } from '../hooks/useOpenEntry';
import { useI18n } from '../i18n';
import { changedSince, REASONS } from '../lib/entry-detail';
import { maybeTwice, type EntryItem } from '../lib/entry-list';
import { calendarDate, signedAmount } from '../lib/formatting';
import { EntryDetail } from './EntryDetail';
import { BankMark } from './ui';

/** A transaction: the whole line opens its detail, and one not imported says why. */
export function EntryLine({
  app,
  item,
  just,
  open,
  heading,
  onToggle,
}: {
  app: BankSync;
  item: EntryItem;
  /** Imported from here since the list was last filtered. */
  just: boolean;
  /** What its detail shows, once open. */
  open?: OpenEntry;
  heading: RefObject<HTMLHeadingElement | null>;
  onToggle: () => void;
}) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const id = useId();
  const { counterparty, remittance, reference } = item;
  const reason = just ? undefined : item.reason;
  // The start date is the user's own choice: nothing to do about it.
  const todo = reason !== undefined && reason !== 'beforeStart';
  const differs = !reason && !open?.restore.done && changedSince(item).includes('amount');
  const twice = maybeTwice(item);
  const words = [counterparty, remittance === counterparty ? '' : remittance].filter(Boolean);
  const account = text(item.account);

  return (
    <li className={`ebs-tx-item${todo ? ' todo' : ''}`}>
      <button className="ebs-tx-row" aria-expanded={!!open} aria-controls={open ? id : undefined} onClick={onToggle}>
        <span className="ebs-tx-meta">
          <span className="ebs-tx-date">{text(calendarDate(item.date))}</span>
          <span className="ebs-tx-account" title={t('entries.accountOption', { account, bank: item.bank })}>
            <BankMark initials={item.initials} color={item.color} />
            <span className="ebs-sr">{item.bank}</span>
            <span className={`ebs-ellipsis${item.accountId ? '' : ' unlinked'}`}>{account}</span>
            {!item.accountId && (
              <span className="ebs-tx-none" aria-hidden="true">
                —
              </span>
            )}
          </span>
          <span className="ebs-tx-bank ebs-ellipsis" title={text(item.bankAccount)}>
            {text(item.bankAccount)}
          </span>
          <span className="ebs-tx-ref ebs-mono ebs-ellipsis" title={reference}>
            {reference ?? '—'}
          </span>
          {(reason || differs || twice || just) && (
            <span className="ebs-tx-tags">
              {reason && (
                <span className={`ebs-badge ebs-tx-why ${todo ? 'warn' : 'plain'}`}>
                  {todo && <Icons.AlertTriangle aria-hidden="true" />}
                  {text(REASONS[reason])}
                </span>
              )}
              {differs && <span className="ebs-badge ebs-tx-why warn">{t('entries.amountDiffers')}</span>}
              {twice && <span className="ebs-badge ebs-tx-why warn">{t('entries.maybeTwice')}</span>}
              {just && !differs && (
                <span className="ebs-tx-why ebs-tx-done">
                  <Icons.Check aria-hidden="true" />
                  {t('entries.detail.justImported')}
                </span>
              )}
            </span>
          )}
        </span>
        <span className="ebs-tx-words" title={words.join(' · ')}>
          {/* The bank's words keep their own direction, so they are cut at their end in Arabic too. */}
          <span dir="auto">
            {words.length ? (
              words.map((word, i) => (
                <span key={i} className={i ? 'ebs-muted' : undefined}>
                  {word}{' '}
                </span>
              ))
            ) : (
              <span className="ebs-muted">—</span>
            )}
          </span>
        </span>
        <span className="ebs-tx-amount">{signedAmount(item.amount, item.currency, formatAmount)}</span>
        <Icons.ChevronRight className="ebs-caret ebs-tx-caret" aria-hidden="true" />
      </button>
      {open && <EntryDetail id={id} app={app} item={item} just={just} open={open} heading={heading} />}
    </li>
  );
}
