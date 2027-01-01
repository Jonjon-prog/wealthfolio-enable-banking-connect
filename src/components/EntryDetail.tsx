import { Icons, useAmountFormatting } from '@wealthfolio/ui';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import type { OpenEntry } from '../hooks/useOpenEntry';
import type { Restore } from '../hooks/useRestore';
import { useI18n } from '../i18n';
import { activityTypeLabel } from '../lib/entries';
import { erasesSplit } from '../lib/entry-correct';
import { bankDates, changedSince, entryWords, twiceNote, willCreate } from '../lib/entry-detail';
import type { EntryItem } from '../lib/entry-list';
import { calendarDate, dayAt, signedAmount, timeAt } from '../lib/formatting';
import { msg, type Message } from '../lib/message';
import { sentences } from '../lib/overview';
import { AlertBox } from './AlertBox';
import { CopyButton } from './CopyField';
import { Details, Sentences } from './ui';

type Field = [name: string, value: ReactNode];

const Fields = ({ fields, mono }: { fields: Field[]; mono?: boolean }) => (
  <dl className="ebs-tx-fields">
    {fields.map(([name, value]) => (
      <div key={name}>
        <dt>{name}</dt>
        <dd className={mono ? 'ebs-mono' : undefined}>{value}</dd>
      </div>
    ))}
  </dl>
);

/** The bank's words keep their own direction, in a right-to-left language too. */
const Own = ({ children }: { children: string }) => <bdi>{children}</bdi>;

/** The two sides of a transaction: what the bank gives, and what Wealthfolio holds of it, else why it does not. */
export function EntryDetail({
  id,
  app,
  item,
  just,
  open,
  heading,
}: {
  id: string;
  app: BankSync;
  item: EntryItem;
  /** Imported from here since the list was last filtered. */
  just: boolean;
  open: OpenEntry;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const { activity, counterparty, remittance, reference } = item;
  const { note, restore } = open;
  const { offer } = restore;
  const words = entryWords(item);
  const date = text(calendarDate(item.date));

  // As the Spending tracker button does: a refusal to open the page only goes to the log.
  const openActivities = async () => {
    try {
      await app.api.navigation.navigate('/activities');
    } catch (e) {
      app.api.logger.warn(`Could not open the activities: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const bank: Field[] = [
    ...(remittance || !counterparty
      ? [[t('entries.description'), remittance ? <Own>{remittance}</Own> : '—'] satisfies Field]
      : []),
    ...(counterparty ? [[t('entries.detail.otherParty'), <Own>{counterparty}</Own>] satisfies Field] : []),
    [t('entries.field.amount'), signedAmount(item.amount, item.currency, formatAmount)],
    ...bankDates(item.raw).map(({ name, value }): Field => [text(name), text(value)]),
    [t('entries.field.account'), t('entries.accountOption', { account: text(item.bankAccount), bank: item.bank })],
    [t('entries.reference'), reference ? <bdi className="ebs-mono">{reference}</bdi> : '—'],
  ];

  return (
    <div
      id={id}
      className="ebs-tx-detail"
      role="region"
      aria-label={words ? t('entries.detail.label', { words, date }) : t('entries.detail.labelBare', { date })}
    >
      <div className="ebs-tx-cols">
        <section className="ebs-tx-side ebs-tx-box">
          <h2>
            <Icons.Landmark aria-hidden="true" />
            {t('entries.detail.atBank')}
          </h2>
          <Fields fields={bank} />
        </section>
        <section className={`ebs-tx-side ebs-tx-box${just ? ' just' : ''}`}>
          <h2 ref={heading} tabIndex={-1} className="ebs-focus">
            <Icons.Wallet aria-hidden="true" />
            {t('entries.inWealthfolio')}
          </h2>
          {just && (
            <p className="ebs-tx-done" role="status">
              <Icons.Check aria-hidden="true" />
              {t('entries.detail.justImported')}
            </p>
          )}
          {restore.done && (
            <p className="ebs-tx-done" role="status">
              <Icons.Check aria-hidden="true" />
              {t('entries.detail.restore.done')}
            </p>
          )}
          {activity && <Activity item={item} activity={activity} restore={restore} spending={app.spending} />}
          {restore.failure !== undefined && (
            <AlertBox tone="bad" boxed title={t('entries.detail.restore.failed')} text={restore.failure} />
          )}
          <MaybeTwice item={item} />
          {(activity || just) && (
            <div className="ebs-tx-acts">
              {offer && offer.state !== 'unclear' && (
                <button
                  className="ebs-btn ebs-btn-sm"
                  disabled={offer.state === 'unread' || restore.busy}
                  onClick={restore.start}
                >
                  {restore.busy && <Icons.Spinner className="ebs-spin" aria-hidden="true" />}
                  {restore.busy ? t('entries.detail.restore.busy') : t('entries.detail.restore.action')}
                </button>
              )}
              <button className="ebs-btn ebs-btn-sm" onClick={() => void openActivities()}>
                {t('entries.openActivities')}
                <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />
              </button>
            </div>
          )}
          {note && <Missing item={item} open={open} note={note} />}
        </section>
      </div>
      <Raw app={app} item={item} />
    </div>
  );
}

/** A value of the activity that is no longer the bank's, with the bank's beside it. */
function Changed({ children, bank }: { children: string; bank: string }) {
  const { t } = useI18n();
  return (
    <span className="ebs-tx-was">
      <span className="ebs-tx-changed">{children}</span>{' '}
      <span className="ebs-muted">{t('entries.detail.given', { value: bank })}</span>
    </span>
  );
}

/** What the correction of the amount does besides, or why it cannot be made. */
function restoreNote({ offer }: Restore, item: EntryItem, spending: BankSync['spending']): Message | undefined {
  if (offer?.state === 'unread') return msg('entries.detail.restore.unread');
  if (offer?.state === 'unclear') return msg('entries.detail.restore.unclear');
  // Wealthfolio splits no linked transfer.
  if (offer?.state !== 'ready' || offer.other || spending?.enabled === false || !erasesSplit(item)) return undefined;
  return msg('entries.detail.restore.split');
}

function Activity({
  item,
  activity,
  restore,
  spending,
}: {
  item: EntryItem;
  activity: NonNullable<EntryItem['activity']>;
  restore: Restore;
  spending: BankSync['spending'];
}) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const given = formatAmount(Math.abs(item.amount), item.currency);
  // Just restored, it is the bank's, even when Wealthfolio could not be read again.
  const changed = changedSince(item).filter((what) => what !== 'amount' || !restore.done);
  const amount = restore.done
    ? given
    : activity.amount === null
      ? '—'
      : formatAmount(activity.amount, activity.currency);
  const note = restoreNote(restore, item, spending);
  const differs = msg('entries.detail.differs');
  const date = text(calendarDate(activity.date));
  return (
    <>
      <Fields
        fields={[
          [t('entries.field.activityType'), text(activityTypeLabel(activity.activityType, item.accountType))],
          ...textOf(t, activity),
          [t('entries.field.amount'), changed.includes('amount') ? <Changed bank={given}>{amount}</Changed> : amount],
          [
            t('entries.field.date'),
            changed.includes('day') ? <Changed bank={text(calendarDate(item.date))}>{date}</Changed> : date,
          ],
          [t('entries.field.account'), activity.accountName],
        ]}
      />
      {changed.length > 0 && (
        <p className="ebs-muted ebs-tx-will">
          <Sentences wording={note ? sentences(differs, note) : differs} />
        </p>
      )}
    </>
  );
}

/** The text of an activity, or the note older versions wrote in its place. */
function textOf(
  t: ReturnType<typeof useI18n>['t'],
  { description, comment }: Pick<NonNullable<EntryItem['activity']>, 'description' | 'comment'>,
): Field[] {
  if (description) return [[t('entries.detail.activityText'), <Own>{description}</Own>]];
  return comment ? [[t('entries.detail.note'), <Own>{comment}</Own>]] : [];
}

/** The other activities that may be this transaction, each with its time, as 1.x and 2.0.0 made two that only differ by it. */
function MaybeTwice({ item }: { item: EntryItem }) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const note = twiceNote(item);
  if (!note) return null;
  return (
    <AlertBox tone="warn" boxed role="status" title={t('entries.maybeTwice')} text={note}>
      {item.doubles!.map((other) => {
        const at = Date.parse(other.date);
        return (
          <section key={other.id} className="ebs-tx-other">
            <h3>{t('entries.detail.double.activity')}</h3>
            <Fields
              fields={[
                [t('entries.field.activityType'), text(activityTypeLabel(other.activityType, item.accountType))],
                ...textOf(t, other),
                [t('entries.field.amount'), other.amount === null ? '—' : formatAmount(other.amount, other.currency)],
                [t('entries.field.date'), text(msg('entries.detail.double.at', { date: dayAt(at), time: timeAt(at) }))],
              ]}
            />
          </section>
        );
      })}
    </AlertBox>
  );
}

function Missing({ item, open, note }: { item: EntryItem; open: OpenEntry; note: NonNullable<OpenEntry['note']> }) {
  const { t, text } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const { action, failed } = note;
  const importing = open.importing.has(item.key);
  return (
    <>
      <AlertBox tone={note.tone} boxed role="status" title={text(note.title)} text={note.sentence}>
        <Details details={note.errors} />
      </AlertBox>
      {action === 'import' && (
        <p className="ebs-muted ebs-tx-will">
          {text(willCreate(item, formatAmount(Math.abs(item.amount), item.currency), open.check))}
        </p>
      )}
      {note.twice && (
        <p className="ebs-muted ebs-tx-will">
          <Sentences wording={note.twice} />
        </p>
      )}
      {failed && <AlertBox tone="bad" boxed title={text(failed.title)} text={failed.text} />}
      {action && (
        <div className="ebs-tx-acts">
          {action === 'link' ? (
            <button className="ebs-btn ebs-btn-primary ebs-btn-sm" onClick={() => open.link(item)}>
              {t('entries.detail.link')}
            </button>
          ) : (
            <button
              className="ebs-btn ebs-btn-primary ebs-btn-sm"
              disabled={note.waits || importing}
              onClick={() => void open.importIt(item)}
            >
              {importing && <Icons.Spinner className="ebs-spin" aria-hidden="true" />}
              {importing ? t('entries.detail.importing') : t('entries.importEntry')}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** The bank's answer as it came, folded, with what identifies the activity made of it. */
function Raw({ app, item }: { app: BankSync; item: EntryItem }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLPreElement>(null);
  const { activity } = item;
  const json = open ? JSON.stringify(item.raw, null, 2) : '';
  return (
    <div className="ebs-tx-raw">
      <button
        className="ebs-tx-fold"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icons.ChevronRight className="ebs-caret" aria-hidden="true" />
        {t('entries.detail.fold')}
      </button>
      {open && (
        <div id={id} className="ebs-tx-cols">
          <div className="ebs-tx-side">
            <pre
              ref={box}
              className="ebs-pre"
              tabIndex={0}
              dir="ltr"
              role="group"
              aria-label={t('entries.detail.rawLabel')}
            >
              {json}
            </pre>
            <CopyButton
              value={json}
              label={t('entries.copyRaw')}
              className="ebs-btn ebs-btn-sm"
              onBlocked={() => {
                if (box.current) getSelection()?.selectAllChildren(box.current);
                app.api.toast.info(t('entries.copyBlocked'));
              }}
            />
          </div>
          {activity && (
            <Fields
              mono
              fields={[
                [t('entries.field.sourceRecordId'), activity.sourceRecordId ?? '—'],
                [t('entries.field.activityId'), activity.id],
                [t('entries.field.importRun'), activity.importRunId ?? '—'],
              ]}
            />
          )}
        </div>
      )}
    </div>
  );
}
