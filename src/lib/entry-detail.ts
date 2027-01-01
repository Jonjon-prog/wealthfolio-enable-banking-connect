import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { CREDIT_CARD } from './activity-type';
import { consentEnded, lastResultOf, lastSync } from './bank';
import { bookedOn, readAmount, type BankTransaction } from './bank-transaction';
import { DOUBLE_DAYS, isFormerCopy } from './doubles';
import type { EntryCheck, ImportOutcome } from './entry-import';
import { isoDate, maybeTwice, periodStart, type EntryItem, type EntryReason } from './entry-list';
import { calendarDate, dayAt, isFormatted } from './formatting';
import type { HostStatus } from './host-approval';
import { msg, type Message, type Wording } from './message';
import { consentFailed, sentences } from './overview';
import { recentStart } from './recent-period';
import { daysApart } from './record-id';
import { isSynced } from './setup';
import type { Connection, LinkedAccount } from './state';

/*
 * The detail of a transaction, on the page of Transactions: why it is not in Wealthfolio and what can be done about it,
 * what an import would create, and what the bank and Wealthfolio each say of it.
 */

/** What came of an import from the detail. */
export type AloneOutcome = ImportOutcome | { state: 'failed'; problem: Wording };

export const REASONS: Record<EntryReason, Message> = {
  new: msg('entries.notImportedYet'),
  notLinked: msg('entries.notLinked'),
  beforeStart: msg('entries.beforeStartTag'),
};

/** Why nothing goes into a Wealthfolio account, as its dialog says it. */
export const ABSENT = { archived: msg('editAccount.archived'), unknown: msg('editAccount.notFound') };

export interface NoteContext {
  item: EntryItem;
  /** Its bank, as listed now. */
  connection: Connection;
  now: number;
  /** Undefined until the credentials are read. */
  configured?: boolean;
  /** Undefined while the approvals are unknown. */
  apiHost?: HostStatus;
  /** A sync the user asked for covers its account. */
  syncing?: boolean;
  /** Undefined until Wealthfolio answered, or when it could not. */
  check?: EntryCheck;
  /** What the last import from this detail came to. */
  outcome?: AloneOutcome;
}

export interface EntryNote {
  title: Message;
  tone: 'warn' | 'calm';
  sentence: Message;
  /** Wealthfolio's own words for a refusal. */
  errors: readonly string[];
  action?: 'import' | 'link';
  /** The action is off until the sync under way ends. */
  waits: boolean;
  /** An import that did not go through, which says nothing of the transaction. */
  failed?: { title: Message; text?: Wording };
  /** An activity already there may be it. */
  twice?: Message;
}

/** What is known of the last sync of its account; nothing when none succeeded, which another sentence tells. */
function lastSyncNote(account: LinkedAccount): Message | undefined {
  const result = lastResultOf(account);
  const failed = result !== undefined && 'failure' in result;
  const last = isSynced(account) ? lastSync([account]) : null;
  if (!last) return failed ? undefined : msg('entries.detail.neverSynced');
  const date = 'at' in last ? dayAt(last.at) : calendarDate(last.on);
  return failed ? msg('entries.detail.lastSuccess', { date }) : msg('entries.detail.lastSync', { date });
}

/** How long a bank surely gives a transaction again. */
const GIVEN_DAYS = 90;

/**
 * What is sure of the sync that will see a transaction again: the next one, for as long as the bank gives it, unless
 * the auto sync asks for a later period (`recentStart`). A manual sync then does, as it asks for the whole history.
 */
function seenAgain(item: EntryItem, account: LinkedAccount, now: number): Message | undefined {
  const start = recentStart(account, isoDate(now));
  if (start && item.date < start) return msg('entries.detail.manualSync');
  return item.date >= periodStart(GIVEN_DAYS, now) ? undefined : msg('entries.detail.ifStillGiven');
}

/** Why no sync will import it as things are, if so. */
function stopped(context: NoteContext, account: LinkedAccount): Message | undefined {
  const { item, connection, now, configured, apiHost, check } = context;
  if (account.syncEnabled === false) return msg('entries.detail.paused');
  if (apiHost?.approved === false) return msg('entries.detail.hostNotApproved');
  if (configured === false) return msg('entries.detail.noCredentials');
  if (consentEnded(connection, now) || consentFailed(connection, now)) {
    return msg('entries.detail.consentEnded', { bank: connection.aspsp.name });
  }
  const result = lastResultOf(account);
  if (!result || !('failure' in result)) return undefined;
  const failed = msg('entries.detail.lastFailed');
  if (check?.state !== 'ready') return failed;
  return sentences(failed, seenAgain(item, account, now) ?? msg('entries.detail.nextSuccess'));
}

function newNote(context: NoteContext, account: LinkedAccount): Omit<EntryNote, 'title' | 'tone'> {
  const { item, now, check, outcome } = context;
  const last = lastSyncNote(account);
  const say = (...told: Array<Message | undefined>) => {
    const [first, ...rest] = [last, ...told].filter((one) => one !== undefined);
    return sentences(first, ...rest);
  };
  const known = outcome?.state === 'refused' || outcome?.state === 'held' ? outcome : check;
  if (known?.state === 'refused') {
    // The import itself brings no words: those of the check that came before it still tell why.
    const errors = known.errors.length || check?.state !== 'refused' ? known.errors : check.errors;
    return { sentence: say(msg('entries.detail.refused')), errors, waits: false };
  }
  if (known?.state === 'held') return { sentence: say(msg('entries.detail.held')), errors: [], waits: false };

  const failed: EntryNote['failed'] =
    outcome?.state === 'failed'
      ? { title: msg('entries.detail.failed'), text: outcome.problem }
      : outcome?.state === 'changed'
        ? { title: msg('entries.detail.linkChanged') }
        : outcome?.state === 'absent'
          ? { title: msg('entries.detail.failed'), text: ABSENT[outcome.absent] }
          : undefined;
  const count = item.doubles?.length;
  const twice = count
    ? sentences(
        looksSame(item)
          ? msg('entries.detail.double.already', { count })
          : msg('entries.detail.double.alreadyLike', { count }),
        msg('entries.detail.double.importing'),
      )
    : undefined;
  const base = { errors: [], ...(failed && { failed }), ...(twice && { twice }) };
  const waits = !!context.syncing && account.syncEnabled !== false;
  const why = waits ? msg('entries.detail.syncing') : stopped(context, account);
  if (item.doubt || outcome?.state === 'doubt') {
    return { ...base, sentence: say(msg('entries.detail.doubt'), why), waits: false };
  }
  const action = 'import' as const;
  if (waits) return { ...base, sentence: say(why), action, waits };
  const offer = msg('entries.detail.importNow');
  if (why) return { ...base, sentence: say(why, offer), action, waits };
  if (check?.state !== 'ready') return { ...base, sentence: say(offer), action, waits };
  const unsure = seenAgain(item, account, now);
  return { ...base, sentence: unsure ? say(unsure, offer) : say(msg('entries.detail.nextSync')), action, waits };
}

/** Why a transaction is not in Wealthfolio, when that will change, and what the user can do. */
export function entryNote(context: NoteContext): EntryNote {
  const { item, connection } = context;
  const account = connection.accounts.find((a) => a.uid === item.accountUid);
  const reason = item.reason ?? 'new';
  const title = REASONS[reason];
  if (reason === 'notLinked' || !account) {
    return {
      title,
      tone: 'warn',
      sentence: msg('entries.detail.notLinked'),
      errors: [],
      action: 'link',
      waits: false,
    };
  }
  if (reason === 'beforeStart') {
    return {
      title,
      tone: 'calm',
      sentence: msg('entries.beforeStart', { date: calendarDate(account.importFrom ?? item.date) }),
      errors: [],
      waits: false,
    };
  }
  return { title, tone: 'warn', ...newNote(context, account) };
}

/** The activity an import would create, given its amount as shown. */
export function willCreate(item: EntryItem, amount: string, check?: EntryCheck): Message {
  const date = calendarDate(item.date);
  // Wealthfolio told neither its name nor its type, as when its accounts could not be read.
  if (item.accountType === undefined) return msg('entries.detail.will.activity', { amount, date });
  const type = check?.state === 'ready' ? check.activityType : item.activityType;
  const params = { amount, account: item.account, date };
  if (item.accountType === CREDIT_CARD || type === 'TRANSFER_IN') {
    return type === 'WITHDRAWAL'
      ? msg('entries.detail.will.purchase', params)
      : msg('entries.detail.will.payment', params);
  }
  return type === 'WITHDRAWAL'
    ? msg('entries.detail.will.withdrawal', params)
    : msg('entries.detail.will.deposit', params);
}

/** Each date the bank gives, by its name: the first is the one an import takes. */
export function bankDates(raw: BankTransaction): Array<{ name: Message; value: Wording }> {
  const dates: Array<[Message, unknown]> = [
    [msg('entries.detail.bookingDate'), raw.booking_date],
    [msg('entries.detail.valueDate'), raw.value_date],
    [msg('entries.detail.transactionDate'), raw.transaction_date],
  ];
  return dates.flatMap(([name, date]) => {
    // Only the first was checked (`isReadable`): another may hold anything, which no format could show.
    if (typeof date !== 'string' || !date) return [];
    const day = calendarDate(date);
    return [{ name, value: isFormatted(day) ? day : date }];
  });
}

/** The words that name a transaction in a sentence; empty when the bank gives none. */
export const entryWords = ({ remittance, counterparty }: Pick<EntryItem, 'remittance' | 'counterparty'>) =>
  remittance.trim() || counterparty.trim();

/** What to say of an import once its detail is no longer on screen; nothing when Wealthfolio has the transaction. */
export function importProblem(item: EntryItem, outcome: AloneOutcome): Message | undefined {
  const words = entryWords(item);
  const date = calendarDate(item.date);
  const failed = words ? msg('entries.detail.failedOne', { words, date }) : msg('entries.detail.failedBare', { date });
  switch (outcome.state) {
    case 'failed':
      return msg('common.twoSentences', { first: failed, next: outcome.problem });
    case 'refused':
      return sentences(failed, msg('entries.detail.refused'));
    case 'doubt':
      return sentences(failed, msg('entries.detail.doubt'));
    case 'changed':
      return sentences(failed, msg('entries.detail.linkChanged'));
    case 'absent':
      return sentences(failed, ABSENT[outcome.absent]);
    default:
      return undefined;
  }
}

/**
 * Whether each of the other activities shows the amount of the transaction on a day close to it: one the user changed
 * since may not, nor one of the day of the purchase when the bank booked it much later.
 */
const looksSame = ({ amount, currency, date, doubles = [] }: EntryItem): boolean =>
  doubles.every(
    (other) =>
      Math.abs(readAmount(other.amount) ?? NaN) === Math.abs(amount) &&
      other.currency === currency &&
      (daysApart(other.date.slice(0, 10), date.slice(0, 10)) ?? Infinity) <= DOUBLE_DAYS,
  );

/**
 * What to say of a transaction that may be twice in Wealthfolio. Nothing proves it, so no sentence does as if: which one
 * to delete is only said of the pair 2.0.0 made, as the guide does.
 */
export function twiceNote(item: EntryItem): Message | undefined {
  const { doubles = [] } = item;
  if (!maybeTwice(item)) return undefined;
  const count = doubles.length;
  const start = [
    looksSame(item) ? msg('entries.detail.double.other', { count }) : msg('entries.detail.double.like', { count }),
    msg('entries.detail.double.same', { count }),
  ] as const;
  return count === 1 && isFormerCopy(item, doubles[0])
    ? sentences(
        ...start,
        msg('entries.detail.double.former'),
        msg('entries.detail.double.formerDelete'),
        msg('entries.detail.double.formerEdited'),
      )
    : sentences(...start, msg('entries.detail.double.compare', { count }));
}

/** Whether the activity is on the day of the bank, or at its moment: one given with its time may be on another in UTC. */
const sameDay = ({ date }: Pick<ActivityDetails, 'date'>, raw: BankTransaction) => {
  const given = bookedOn(raw);
  return date.slice(0, 10) === given.slice(0, 10) || Date.parse(date) === Date.parse(given);
};

/** What of an activity can stop being what the bank gives: its currency goes with its amount. */
export type Changed = 'amount' | 'day';

/**
 * What the activity no longer says as the bank does, changed in Wealthfolio, or by the bank since. Never its type, which
 * the user corrects on purpose.
 */
export function changedSince({ activity, raw, amount, currency }: EntryItem): Changed[] {
  if (!activity) return [];
  const sameAmount =
    activity.amount !== null &&
    Math.abs(Number(activity.amount)) === Math.abs(amount) &&
    activity.currency === currency;
  return [...(sameAmount ? [] : ['amount' as const]), ...(sameDay(activity, raw) ? [] : ['day' as const])];
}
