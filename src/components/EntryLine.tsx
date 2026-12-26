import { Icons, useAmountFormatting } from '@wealthfolio/ui';
import { useId, useRef, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { SOURCE_PREFIX } from '../lib/addon-id';
import { activityTypeLabel, wouldBeLabel } from '../lib/entries';
import type { EntryItem, EntryReason } from '../lib/entry-list';
import { calendarDate, signedAmount } from '../lib/formatting';
import { msg, type Message } from '../lib/message';
import { CopyButton } from './CopyField';
import { BankMark } from './ui';

const REASONS: Record<EntryReason, Message> = {
  new: msg('entries.notImportedYet'),
  notLinked: msg('entries.notLinked'),
  beforeStart: msg('entries.beforeStartTag'),
};

/** A transaction: the whole line opens its detail, and one not imported says why. */
export function EntryLine({
  app,
  item,
  open,
  onToggle,
}: {
  app: BankSync;
  item: EntryItem;
  open: boolean;
  onToggle: () => void;
}) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const id = useId();
  const { reason, counterparty, remittance, reference } = item;
  // The start date is the user's own choice: nothing to do about it.
  const todo = reason !== undefined && reason !== 'beforeStart';
  const words = [counterparty, remittance === counterparty ? '' : remittance].filter(Boolean);
  const account = text(item.account);

  return (
    <li className={`ebs-tx-item${todo ? ' todo' : ''}`}>
      <button className="ebs-tx-row" aria-expanded={open} aria-controls={open ? id : undefined} onClick={onToggle}>
        <span className="ebs-tx-meta">
          <span className="ebs-tx-date">{text(calendarDate(item.date))}</span>
          <span className="ebs-tx-account" title={t('entries.accountOption', { account, bank: item.bank })}>
            <BankMark initials={item.initials} color={item.color} />
            <span className="ebs-sr">{item.bank}</span>
            <span className={`ebs-ellipsis${item.linked ? '' : ' unlinked'}`}>{account}</span>
            {!item.linked && (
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
          {reason && (
            <span className={`ebs-badge ebs-tx-why ${todo ? 'warn' : 'plain'}`}>
              {todo && <Icons.AlertTriangle aria-hidden="true" />}
              {text(REASONS[reason])}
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
      {open && <EntryDetail id={id} app={app} item={item} />}
    </li>
  );
}

function EntryDetail({ id, app, item }: { id: string; app: BankSync; item: EntryItem }) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const raw = useRef<HTMLPreElement>(null);
  const [importing, setImporting] = useState(false);
  const { api } = app;
  const { activity } = item;
  const json = JSON.stringify(item.raw, null, 2);

  // As the Spending tracker button does: a refusal to open the page only goes to the log.
  const openActivities = async () => {
    try {
      await api.navigation.navigate('/activities');
    } catch (e) {
      api.logger.warn(`Could not open the activities: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const importIt = async () => {
    setImporting(true);
    try {
      await app.importEntry(item);
    } finally {
      setImporting(false);
    }
  };

  const fields: Array<[string, string]> = activity
    ? [
        [t('entries.field.activityType'), text(activityTypeLabel(activity.activityType, item.accountType))],
        [t('entries.field.amount'), formatAmount(activity.amount, activity.currency)],
        [t('entries.field.date'), text(calendarDate(new Date(activity.date)))],
        [t('entries.field.account'), activity.accountName],
        [t('entries.field.sourceRecordId'), activity.sourceRecordId ?? ''],
        [t('entries.field.activityId'), activity.id],
        [t('entries.field.importRun'), activity.importRunId ?? '—'],
      ]
    : [
        [t('entries.field.status'), t('entries.notImportedYet')],
        [t('entries.field.wouldBe'), text(wouldBeLabel(item) ?? '—')],
        // A reference the bank repeats is numbered by a sync: the id it will store is not known here.
        [t('entries.field.sourceRecordId'), item.repeated ? '—' : `${SOURCE_PREFIX}${item.ref}`],
      ];

  return (
    <div id={id} className="ebs-tx-detail">
      <div className="ebs-col">
        <span className="ebs-label">{t('entries.raw')}</span>
        <pre ref={raw} className="ebs-pre" tabIndex={0} dir="ltr">
          {json}
        </pre>
      </div>
      <div className="ebs-col">
        <span className="ebs-label">{t('entries.inWealthfolio')}</span>
        <dl className="ebs-pre ebs-tx-fields">
          {fields.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="ebs-row">
          <CopyButton
            value={json}
            label={t('entries.copyRaw')}
            onBlocked={() => {
              if (raw.current) getSelection()?.selectAllChildren(raw.current);
              api.toast.info(t('entries.copyBlocked'));
            }}
          />
          {activity ? (
            <button className="ebs-btn ebs-btn-primary" onClick={() => void openActivities()}>
              {t('entries.openActivities')}
            </button>
          ) : (
            <button className="ebs-btn ebs-btn-primary" disabled={importing} onClick={() => void importIt()}>
              {t('entries.importEntry')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
