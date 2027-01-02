import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { accountTitle, accountWithCurrency } from './accounts';
import { bankInitials, connectionColor, renewalMatches, sameBank } from './bank';
import { bankText, bookedOn, moneyOf, type BankTransaction, type ReadAnswer } from './bank-transaction';
import { possibleDoubles } from './doubles';
import { toEntryRows, type EntryRow, type EntryStatus } from './entries';
import { dayAt, daysReader, timeAt } from './formatting';
import type { HostStatus } from './host-approval';
import { msg, wordingOf, type Message, type Wording } from './message';
import {
  apiAnswer,
  CAUSE_ORDER,
  CAUSE_SENTENCES,
  everyBank,
  everyBankFailure,
  namedByBank,
  sentences,
  type BandCause,
  type FailureAction,
} from './overview';
import { CORRECTED_DAYS, daysApart, type StoredActivity } from './record-id';
import { searching } from './search';
import { lastSyncDay } from './setup';
import { accountState, type Connection, type LinkedAccount, type StoredFailure } from './state';
import { storedFailure, unexplained } from './sync';
import { MissingCredentialsError } from './token';

/*
 * The list of Transactions: what each bank account gave when it was last asked, kept in memory alone, and what is
 * shown of it. An account that fails keeps what it gave before.
 */

const DAY_MS = 86_400_000;
export const isoDate = (at: number) => new Date(at).toISOString().slice(0, 10);
export const PERIODS = [30, 90, 365] as const;
export type Period = (typeof PERIODS)[number];
/** How many lines show, then how many more at each click. */
export const PAGE = 25;
/** Past this age, coming back to the page asks the banks again: they allow few reads a day. */
export const STALE_MS = 3_600_000;

/** Why an account could not be read. In memory alone, so an unexpected error keeps its own text. */
export interface LoadFailure extends Omit<StoredFailure, 'cause'> {
  cause: BandCause;
  problem?: Wording;
}

interface Fetched {
  transactions: readonly BankTransaction[];
  /** The day of each one that has no line, as the addon cannot read it: undefined when it has none. */
  unreadable: ReadAnswer['unreadable'];
  /** The period held whole; 0 when none is known to be, or for a renewed account still to ask again. */
  days: number;
  /** The first day held with none missing after it: of the period asked, else of the first transaction given. */
  since: string;
  at: number;
  /** When it was asked for: what was booked since may be missing. */
  sentAt: number;
  /** The days an earlier answer alone tells, up to `until`, and when the first of these was asked for. */
  older?: { until: string; sentAt: number };
  /** The place of its request among all: an answer never replaces a later request's. */
  run: number;
  /** The shortest period the bank refused: it gave its default one, all there is for that one and longer ones. */
  limited?: number;
}
export interface AccountLoad {
  fetched?: Fetched;
  /** The last try, only when it failed. */
  failed?: Failed;
  /** Why Wealthfolio never said what it holds of it: only as told (`withUnread`). */
  unread?: Failed;
}
interface Failed {
  days: Period;
  at: number;
  run: number;
  failure: LoadFailure;
}
/** By uid. */
export type Loads = ReadonlyMap<string, AccountLoad>;
/** By id of the Wealthfolio account: absent until read. */
export type Activities = ReadonlyMap<string, readonly ActivityDetails[]>;

interface Outcome {
  uid: string;
  days: Period;
  at: number;
  run: number;
}
interface Answered extends Outcome, ReadAnswer {
  sentAt: number;
  /** The bank refused that period: it gave its default one. */
  limited?: true;
}
export type LoadOutcome = Answered | (Outcome & { failure: LoadFailure });

/** Why the activities of a Wealthfolio account could not be read the last time, by its id. */
export type Unreads = ReadonlyMap<string, { at: number; failure: LoadFailure }>;

export function loadFailure(error: unknown): LoadFailure {
  if (error instanceof MissingCredentialsError) return { cause: 'noCredentials' };
  const failure = storedFailure(error);
  return unexplained(failure) ? { ...failure, problem: wordingOf(error) } : failure;
}

/** The first day of a period that ends now, as the bank is asked for it. */
export const periodStart = (days: Period, now: number) => isoDate(now - days * DAY_MS);

interface Scoped {
  connection: Connection;
  account: LinkedAccount;
  /** The place of its bank in the list, which gives it a color by default. */
  index: number;
}

/** The accounts whose answers are kept: never one left out of imports. */
export const listed = (connections: readonly Connection[]): Scoped[] =>
  connections.flatMap((connection, index) =>
    connection.accounts.filter((a) => accountState(a) !== 'ignored').map((account) => ({ connection, account, index })),
  );

/** Linked to a Wealthfolio account archived, or not found: Wealthfolio says nothing of what it holds. */
const isHidden = ({ account: { accountId, absent } }: Scoped) => accountId !== undefined && absent !== undefined;

/** The accounts the page reads and shows, which a hidden one joins again once its Wealthfolio account is restored. */
export const inScope = (connections: readonly Connection[]): Scoped[] =>
  listed(connections).filter((scoped) => !isHidden(scoped));

/** The Wealthfolio accounts whose activities cannot be read: an archived one answers as if it had none. */
export const hiddenIds = (connections: readonly Connection[]): ReadonlySet<string> =>
  new Set(listed(connections).flatMap((scoped) => (isHidden(scoped) ? scoped.account.accountId! : [])));

/** Whether what an account gave is all it has for a period, held whole or refused: no call can add to it. */
export const covers = (load: AccountLoad | undefined, days: Period) => {
  const { days: held = 0, limited = Infinity } = load?.fetched ?? {};
  return days <= held || days >= limited;
};

/** The day of a transaction, without the time some banks give with it. */
const dayOf = (tx: BankTransaction) => bookedOn(tx).slice(0, 10);

/** What tells a transaction from another: its reference, else the bank's words, on its day. */
function identity(tx: BankTransaction): string {
  const { counterparty, remittance } = bankText(tx);
  const words = tx.entry_reference ? [tx.entry_reference] : ['', counterparty, remittance];
  return JSON.stringify([bookedOn(tx), moneyOf(tx), ...words]);
}

/** The transactions whose reference the bank gives once in a list, by that reference. */
function givenOnce(transactions: readonly BankTransaction[]) {
  const once = new Map<string, BankTransaction | undefined>();
  for (const tx of transactions) {
    const { entry_reference: reference } = tx;
    if (reference) once.set(reference, once.has(reference) ? undefined : tx);
  }
  return once;
}

/** What an account gave before for the days ahead of `start`, a day or a moment of it, but what the answer gives again. */
function olderThan(start: string, held: Fetched, answer: readonly BankTransaction[]) {
  const again = new Map<string, number>();
  for (const tx of answer) again.set(identity(tx), (again.get(identity(tx)) ?? 0) + 1);
  const [before, now] = [givenOnce(held.transactions), givenOnce(answer)];
  /** The same transaction, whose day the bank corrected: not a later one, which that list could not hold yet. */
  const corrected = (tx: BankTransaction) => {
    const reference = tx.entry_reference;
    const found = reference && before.get(reference) ? now.get(reference) : undefined;
    return (
      found !== undefined &&
      moneyOf(found) === moneyOf(tx) &&
      dayOf(found) <= isoDate(held.at) &&
      (daysApart(bookedOn(found), bookedOn(tx)) ?? Infinity) <= CORRECTED_DAYS
    );
  };
  return held.transactions.filter((tx) => {
    if (bookedOn(tx) >= start) return false;
    const left = again.get(identity(tx)) ?? 0;
    if (left) again.set(identity(tx), left - 1);
    return !left && !corrected(tx);
  });
}

/**
 * The days of the transactions that had no line before, ahead of `start`, but those the answer gives again. One
 * without a day comes from the last answer alone, which gives it again if the bank still does.
 */
function unreadBefore(start: string, held: Fetched['unreadable'], answer: Fetched['unreadable']) {
  const again = [...answer];
  return held.filter((day) => {
    if (day === undefined || day >= start) return false;
    const at = again.indexOf(day);
    if (at >= 0) again.splice(at, 1);
    return at < 0;
  });
}

/**
 * What an account holds after an answer. A shorter period, or the default one a bank gives in place of one it refuses,
 * may start after what the account gave before, which then stays beside it. The longer period is no longer held whole
 * when it was asked for before the first day of the answer, unless less than a day ago: days are missing between the two.
 */
function holding(held: Fetched | undefined, answer: Answered): Fetched {
  const { transactions, unreadable, days, at, sentAt, run } = answer;
  // Nothing tells where a default period starts, but its first transaction.
  const first = answer.limited
    ? transactions.reduce((first, tx) => (bookedOn(tx) < first ? bookedOn(tx) : first), '9999')
    : periodStart(days, at);
  // With its time, when the bank gives one: that day may have earlier transactions.
  const older = held ? olderThan(first, held, transactions) : [];
  const start = first.slice(0, 10);
  const joined = held !== undefined && (isoDate(held.at) >= start || at - held.at < DAY_MS);
  const longer = joined && held.since < start;
  const refused = joined && held.limited !== undefined && held.limited > days ? held.limited : undefined;
  const limited = answer.limited ? Math.min(days, held?.limited ?? days) : refused;
  return {
    transactions: older.length ? [...transactions, ...older] : transactions,
    unreadable: [...unreadable, ...unreadBefore(start, held?.unreadable ?? [], unreadable)],
    days: Math.max(answer.limited ? 0 : days, joined ? held.days : 0),
    since: longer ? held.since : start,
    at,
    sentAt,
    ...(longer && { older: { until: start, sentAt: held.older?.sentAt ?? held.sentAt } }),
    run,
    ...(limited !== undefined && { limited }),
  };
}

/**
 * Each account's last answer: a failure keeps what the account gave before. Requests may end in any order: an answer
 * replaces nothing a later request brought, but one that came at last still shows beside a later failure.
 */
export function recordLoads(loads: Loads, outcomes: readonly LoadOutcome[]): Loads {
  const next = new Map(loads);
  for (const outcome of outcomes) {
    const { uid, days, at, run } = outcome;
    const { fetched, failed } = next.get(uid) ?? {};
    if (fetched && fetched.run > run) continue;
    if ('failure' in outcome) {
      if (!failed || failed.run < run) next.set(uid, { fetched, failed: { days, at, run, failure: outcome.failure } });
    } else {
      next.set(uid, {
        fetched: holding(fetched, outcome),
        ...(failed && failed.run > run && { failed }),
      });
    }
  }
  return next;
}

/**
 * What is kept once the bank list changed: nothing of an account removed or left out of imports, and all of one whose
 * Wealthfolio account is archived, so that a restored one asks its bank for nothing. An account renewed
 * takes over what its former consent gave, when the renewal knows it for the same one; its failure was of that consent.
 * After a failure, or with a request still under way (`asking`), it is asked again: that answer was the former one's.
 * So is a period the bank refused: many give the whole history again for an hour after a sign-in.
 */
export function followLoads(
  loads: Loads,
  before: readonly Connection[],
  after: readonly Connection[],
  asking: ReadonlySet<string> = new Set(),
): Loads {
  const next = new Map<string, AccountLoad>();
  for (const { connection, account } of listed(after)) {
    const held = loads.get(account.uid);
    if (held) {
      next.set(account.uid, held);
      continue;
    }
    if (before.some((c) => c.sessionId === connection.sessionId)) continue;
    const former = before.find(
      (c) => sameBank(c.aspsp, connection.aspsp) && !after.some((a) => a.sessionId === c.sessionId),
    );
    const from = former && renewalMatches(former.accounts, connection.accounts).get(account);
    const load = from && loads.get(from.uid);
    if (load?.fetched) {
      const again = load.failed !== undefined || asking.has(from!.uid);
      const { limited: _, ...fetched } = load.fetched;
      next.set(account.uid, { fetched: { ...fetched, days: again ? 0 : fetched.days } });
    }
  }
  return next;
}

/** The accounts whose answer for a period is still to come, unless the last try for it failed. */
export const awaits = (load: AccountLoad | undefined, days: Period) => {
  const failed = load?.failed;
  // A bank may refuse a longer period and give this one, but nothing can be read without credentials, for one.
  const tried = failed && (failed.days === days || (failed.days > days && everyBank(failed.failure.cause)));
  return !covers(load, days) && !tried;
};

/**
 * The accounts to ask for a period: those never asked for it, whatever came of it. `entering`: the user comes to the
 * page, or back to it, where a list too old is asked again, and so is what a cause the user may have fixed stopped.
 */
export function toAsk(
  connections: readonly Connection[],
  loads: Loads,
  days: Period,
  { now, entering }: { now: number; entering: boolean },
): string[] {
  return inScope(connections)
    .map(({ account }) => account.uid)
    .filter((uid) => {
      const load = loads.get(uid);
      if (awaits(load, days)) return true;
      if (!entering) return false;
      if (load!.failed) return everyBank(load!.failed.failure.cause) || now - load!.failed.at >= STALE_MS;
      return now - load!.fetched!.at >= STALE_MS;
    });
}

/** Why a transaction is not in Wealthfolio. */
export type EntryReason = 'new' | 'notLinked' | 'beforeStart';

export interface EntryItem extends EntryRow<ActivityDetails> {
  /** The same as long as the account gives the transaction: its `ref` may change once it, or another one, is imported. */
  key: string;
  /** All its account gave, which its id depends on. */
  given: readonly BankTransaction[];
  sessionId: string;
  bank: string;
  /** The badge of its bank. */
  initials: string;
  color: string;
  /** The Wealthfolio account it feeds, else the bank account. */
  account: Wording;
  /** The bank account, with its currency. */
  bankAccount: Wording;
  /** The Wealthfolio account linked. */
  accountId?: string;
  /** The type of the Wealthfolio account linked, when known. */
  accountType?: string;
  /** Absent once imported. */
  reason?: EntryReason;
  /** What Wealthfolio holds of its account is not known: it could not be read again, or its accounts could not. */
  outdated?: true;
  /**
   * The other activities of its Wealthfolio account that may be this same transaction, once imported, or that may be it
   * already, before it is.
   */
  doubles?: readonly ActivityDetails[];
}

/** Whether a transaction may be twice in Wealthfolio: one not imported yet is there once at most. */
export const maybeTwice = ({ activity, doubles }: EntryItem): boolean => activity !== undefined && !!doubles;

function reasonOf(account: LinkedAccount, row: EntryRow): EntryReason {
  if (accountState(account) !== 'linked') return 'notLinked';
  return account.importFrom && row.date < account.importFrom ? 'beforeStart' : 'new';
}

export interface ListSources {
  connections: readonly Connection[];
  loads: Loads;
  activities: Activities;
  names: ReadonlyMap<string, string>;
  /** The types of the Wealthfolio accounts by id. */
  types: ReadonlyMap<string, string>;
  /** The Wealthfolio accounts whose activities the last read could not give. */
  unread: ReadonlyMap<string, unknown>;
  /** The time zone of Wealthfolio's settings, and the one of the device: the device's own when undefined. */
  timeZone?: string;
  deviceZone?: string;
}

/**
 * The first day a list surely tells: a bank may give less than asked without a word, and what it left out of one bank
 * account would pass for a double in another. Never, for an empty one.
 */
const surelyFrom = ({ since, transactions }: NonNullable<AccountLoad['fetched']>) => {
  const first = transactions.map((tx) => bookedOn(tx).slice(0, 10)).reduce((a, b) => (a < b ? a : b), '9999');
  return first > since ? first : since;
};

/**
 * The possible doubles of each transaction, over all the accounts gave. Nothing is told of a Wealthfolio account that
 * could not be read again, nor while the list of one of the bank accounts that feed it is missing: an activity nothing
 * claims may then be a transaction of that one.
 */
function doublesOf(
  items: readonly EntryItem[],
  { connections, loads, activities, timeZone, deviceZone }: ListSources,
): ReadonlyMap<EntryItem, readonly ActivityDetails[]> {
  const daysOf = daysReader(timeZone, deviceZone);
  const feeding = new Map<string, Array<AccountLoad['fetched']>>();
  for (const { account } of inScope(connections)) {
    if (!account.accountId) continue;
    const lists = feeding.get(account.accountId) ?? [];
    feeding.set(account.accountId, [...lists, loads.get(account.uid)?.fetched]);
  }
  const found = new Map<EntryItem, readonly ActivityDetails[]>();
  for (const [accountId, lists] of feeding) {
    const rows = items.filter((item) => item.accountId === accountId);
    if (!rows.length || rows[0].outdated) continue;
    const held = lists.filter((list) => list !== undefined);
    if (held.length < lists.length) continue;
    const askedAt = (day: string) =>
      Math.min(...held.map(({ older, sentAt }) => (older && day <= older.until ? older.sentAt : sentAt)));
    const window = {
      after: held.map((list) => (held.length > 1 ? surelyFrom(list) : list.since)).reduce((a, b) => (a > b ? a : b)),
      until: daysOf(new Date(Math.min(...held.map((list) => list.sentAt))).toISOString())
        .sort()
        .at(-1)!,
      askedAt,
    };
    for (const [item, others] of possibleDoubles(rows, activities.get(accountId) ?? [], window, daysOf)) {
      // Left out by the user, as what came before the start date often came from a file.
      if (item.reason !== 'beforeStart') found.set(item, others);
    }
  }
  return found;
}

/**
 * The transactions of a period, the newest first; those of one day stay as the bank gave them. The ids come from all
 * the account gave, before the period cuts it. An account linked whose activities are still to read has no line yet:
 * nothing says which ones Wealthfolio holds.
 */
export function entryItems(sources: ListSources, from: string): EntryItem[] {
  const { connections, loads, activities, names, types, unread } = sources;
  const all = inScope(connections).flatMap(({ connection, account, index }) => {
    const fetched = loads.get(account.uid)?.fetched;
    const { accountId } = account;
    const stored = accountId ? activities.get(accountId) : [];
    if (!fetched || !stored) return [];
    const accountType = accountId ? types.get(accountId) : undefined;
    const given = fetched.transactions;
    const bankAccount = accountWithCurrency(account, connection.accounts);
    const title = accountId ? accountTitle(account, connection.accounts, names) : bankAccount;
    const rows = toEntryRows<ActivityDetails & StoredActivity>(
      account.uid,
      given,
      stored,
      accountType,
      lastSyncDay(account),
    );
    const alike = new Map<string, number>();
    const keyOf = (tx: BankTransaction) => {
      // With its words: the bank may give one that differs by them alone before it next time.
      const own = JSON.stringify([identity(tx), bankText(tx)]);
      const rank = alike.get(own) ?? 0;
      alike.set(own, rank + 1);
      return `${account.uid}:${rank}:${own}`;
    };
    return rows
      .map((row) => ({ ...row, key: keyOf(row.raw) }))
      .map<EntryItem>((row) => ({
        ...row,
        given,
        sessionId: connection.sessionId,
        bank: connection.aspsp.name,
        initials: bankInitials(connection.aspsp.name),
        color: connectionColor(connection, index),
        account: title,
        bankAccount,
        ...(accountId && { accountId }),
        accountType,
        ...(row.status === 'not-imported' && { reason: reasonOf(account, row) }),
        // An account that Wealthfolio did not name may be archived: it then gives none of its activities.
        ...(accountId && (unread.has(accountId) || !names.has(accountId)) && { outdated: true }),
      }));
  });
  const doubles = doublesOf(all, sources);
  return all
    .filter((item) => item.date >= from)
    .map((item) => (doubles.has(item) ? { ...item, doubles: doubles.get(item) } : item))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

/** A transaction imported since the last filter: its line then, the account it went into, and its id there. */
export interface Done {
  uid: string;
  accountId?: string;
  key: string;
  id: string;
}

/**
 * The lines just imported: each is the one that holds the activity, which may be another one alike in everything, else,
 * while Wealthfolio could not be read again, the one it was imported from.
 */
export function justImported(items: readonly EntryItem[], done: readonly Done[]): ReadonlySet<EntryItem> {
  return new Set(
    done.flatMap(({ uid, accountId, key, id }) => {
      // The bank account may feed another one since.
      const there = items.filter((i) => i.accountUid === uid && i.accountId === accountId);
      return (
        there.find((i) => i.activity && i.ref === id) ??
        there.find((i) => i.key === key && !i.activity && i.outdated) ??
        []
      );
    }),
  );
}

export interface EntryFilter {
  /** `doubles`: those that may be twice in Wealthfolio, which are imported too. */
  status: 'all' | EntryStatus | 'doubles';
  /** The uid of one bank account; every one without. */
  account?: string;
  query: string;
  /** Lines just imported: they count as such, and stay among those not imported until the next filter. */
  just?: ReadonlySet<EntryItem>;
}

const NONE: ReadonlySet<EntryItem> = new Set();

/** What the filters leave, and the number of each tab: over the whole period, whatever shows of it. */
export function filterEntries(items: readonly EntryItem[], { status, account, query, just = NONE }: EntryFilter) {
  const matches = searching(query);
  const scoped = items.filter(
    (i) =>
      (account === undefined || i.accountUid === account) &&
      matches(`${i.counterparty} ${i.remittance} ${i.reference ?? ''}`),
  );
  const statusOf = (i: EntryItem) => (just.has(i) ? 'imported' : i.status);
  const counts: Record<EntryFilter['status'], number> = {
    all: scoped.length,
    imported: 0,
    'not-imported': 0,
    doubles: scoped.filter(maybeTwice).length,
  };
  for (const item of scoped) counts[statusOf(item)]++;
  return {
    counts,
    /** Transactions something can be done about: not those before the start of their account. */
    todo: scoped.filter((i) => statusOf(i) !== 'imported' && i.reason !== 'beforeStart').length,
    matching:
      status === 'all'
        ? scoped
        : status === 'doubles'
          ? scoped.filter(maybeTwice)
          : scoped.filter((i) => statusOf(i) === status || (status === 'not-imported' && just.has(i))),
  };
}

export interface AccountOption {
  uid: string;
  label: Message;
}

/** The accounts of the filter. Two that would read the same also say which bank account they are. */
export function accountOptions(
  connections: readonly Connection[],
  names: ReadonlyMap<string, string>,
): AccountOption[] {
  const options = inScope(connections).map(({ connection, account }) => {
    const bank = connection.aspsp.name;
    const bankAccount = accountWithCurrency(account, connection.accounts);
    const linked = accountState(account) === 'linked';
    const name = linked ? accountTitle(account, connection.accounts, names) : bankAccount;
    const where = linked ? bank : msg('common.toLink');
    return { uid: account.uid, name, where, more: linked ? bankAccount : bank };
  });
  const read = (o: (typeof options)[number]) => JSON.stringify([o.name, o.where]);
  return options.map((option) => {
    const { uid, name, where, more } = option;
    const alike = options.filter((o) => read(o) === read(option)).length > 1;
    const account = alike ? msg('entries.accountOption', { account: name, bank: more }) : name;
    return { uid, label: msg('entries.accountOption', { account, bank: where }) };
  });
}

/** A failure of the last reload: one per cause, and one per bank to renew, as each has its own button. */
export interface ReloadAlert {
  key: string;
  title: Message;
  sentence: Message;
  /** `reread`: Wealthfolio alone is read again, no bank. */
  action?: FailureAction | { kind: 'reread' };
  /** Each different answer Enable Banking gave. */
  details: Message[];
  /** The accounts it stopped, for its Retry. */
  uids: string[];
}

/** Within half a day, a time alone cannot be taken for another day's. */
const recent = (at: number, now: number) => now - at < DAY_MS / 2;
/** The accounts of one reload answer one after the other: one time tells them all. */
const ONE_RELOAD_MS = 120_000;

/**
 * What the list still shows of the accounts that failed. `named`: the title names them; a cause that stops every bank
 * names none, and says nothing of a list never loaded.
 */
function keptNote(failed: readonly AccountLoad[], days: Period, now: number, named: boolean): Message | undefined {
  const count = failed.length;
  const fetched = failed.flatMap((load) => load.fetched ?? []);
  if (!fetched.length) return named ? msg('entries.failure.nothingKept', { count }) : undefined;
  const at = Math.max(...fetched.map((f) => f.at));
  const whole =
    fetched.length === count && fetched.every((f) => at - f.at < ONE_RELOAD_MS) && failed.every((l) => covers(l, days));
  if (!whole || !recent(at, now)) {
    return named ? msg('entries.failure.kept', { count }) : msg('entries.failure.allKept');
  }
  const time = timeAt(at);
  return named ? msg('entries.failure.keptAt', { count, time }) : msg('entries.failure.allKeptAt', { time });
}

/**
 * The loads as the page tells them: an account linked whose activities could never be read has nothing to show, as no
 * line could say whether Wealthfolio holds it, so it reads as one that failed, beside a failure of its bank. `unread`:
 * why, by Wealthfolio account.
 */
export function withUnread(
  { connections, loads, activities }: Pick<ListSources, 'connections' | 'loads' | 'activities'>,
  unread: Unreads,
  days: Period,
): Loads {
  const next = new Map(loads);
  for (const { account } of inScope(connections)) {
    const why = account.accountId !== undefined && unread.get(account.accountId);
    if (!why || activities.has(account.accountId!)) continue;
    const failed = loads.get(account.uid)?.failed;
    next.set(account.uid, { ...(failed && { failed }), unread: { days, run: 0, ...why } });
  }
  return next;
}

const ORDER: readonly BandCause[] = ['hostNotApproved', 'noCredentials', ...CAUSE_ORDER];

/**
 * What the last reload could not read, told as the overview tells a sync: the cause, its accounts by name, its one
 * action, and that the list keeps what those accounts gave before. Nothing of a longer period for one already held
 * whole, or still to be asked for.
 */
export function reloadAlerts(
  { connections, loads, names }: Pick<ListSources, 'connections' | 'loads' | 'names'>,
  days: Period,
  now: number,
  apiHost?: HostStatus,
): ReloadAlert[] {
  const failed = inScope(connections).flatMap(({ connection, account }) => {
    const load = loads.get(account.uid);
    const one = { connection, account, load: load ?? {} };
    const longer = !!load?.failed && load.failed.days > days && (covers(load, days) || awaits(load, days));
    return [
      ...(load?.failed && !longer ? [{ ...one, failure: load.failed.failure, reread: false }] : []),
      ...(load?.unread ? [{ ...one, failure: load.unread.failure, reread: true }] : []),
    ];
  });
  const groups = new Map<string, typeof failed>();
  for (const one of failed) {
    const { cause, problem } = one.failure;
    const apart = cause === 'consent' ? one.connection.sessionId : problem ? JSON.stringify(problem) : '';
    const key = `${one.reread ? 'reread' : cause}:${apart}`;
    groups.set(key, [...(groups.get(key) ?? []), one]);
  }
  const rank = ([, [one]]: [string, typeof failed]) => ORDER.indexOf(one.failure.cause);
  return [...groups]
    .sort((a, b) => rank(a) - rank(b))
    .map(([key, group]) => {
      const { failure, reread } = group[0];
      const { cause, problem } = failure;
      const kept = keptNote(
        group.map((g) => g.load),
        days,
        now,
        !everyBank(cause),
      );
      const answers = group.flatMap((g) => apiAnswer(g.failure) ?? []);
      const base = {
        key,
        details: [...new Map(answers.map((m) => [JSON.stringify(m), m])).values()],
        uids: group.map((g) => g.account.uid),
      };
      if (everyBank(cause)) {
        const { action, title, sentence } = everyBankFailure(cause, apiHost);
        return { ...base, title, sentence: sentences(sentence, kept), action };
      }
      const action: ReloadAlert['action'] = reread
        ? { kind: 'reread' }
        : cause === 'consent'
          ? { kind: 'renew', sessionId: group[0].connection.sessionId }
          : cause === 'rateLimit'
            ? undefined
            : { kind: 'retry' };
      const why = problem
        ? msg('entries.failure.problem', { problem })
        : cause === 'other'
          ? msg('entries.failure.other')
          : CAUSE_SENTENCES[cause];
      // A text of the host goes last, as it may end without a period.
      const sentence = problem && kept ? sentences(kept, why) : sentences(why, kept);
      return {
        ...base,
        title: msg('entries.failure.title', { count: group.length, accounts: namedByBank(group, names) }),
        sentence,
        ...(action && { action }),
      };
    });
}

/**
 * Wealthfolio could be read before, and not since: the lines stay, but what they say of an import may be old. Its
 * Retry asks no bank.
 */
export function statusAlert(
  { connections, loads, activities, names }: Pick<ListSources, 'connections' | 'loads' | 'activities' | 'names'>,
  unread: Unreads,
): ReloadAlert | undefined {
  const old = inScope(connections).filter(
    ({ account: { uid, accountId } }) =>
      accountId !== undefined && unread.has(accountId) && activities.has(accountId) && loads.get(uid)?.fetched,
  );
  if (!old.length) return undefined;
  const { problem } = unread.get(old[0].account.accountId!)!.failure;
  return {
    key: 'status',
    title: msg('entries.failure.statusTitle', { accounts: namedByBank(old, names) }),
    sentence: sentences(
      msg('entries.failure.statusOld'),
      problem ? msg('entries.failure.problem', { problem }) : undefined,
    ),
    action: { kind: 'reread' },
    details: [],
    uids: old.map(({ account }) => account.uid),
  };
}

/** The accounts whose bank refused the period, when what they hold does not reach its start, or misses days after it. */
export function limitedNote(
  { connections, loads, names }: Pick<ListSources, 'connections' | 'loads' | 'names'>,
  days: Period,
  from: string,
): Message | undefined {
  const short = inScope(connections).filter(({ account }) => {
    const { limited = Infinity, since = '' } = loads.get(account.uid)?.fetched ?? {};
    return days >= limited && since > from;
  });
  return short.length ? msg('entries.limited', { accounts: namedByBank(short, names) }) : undefined;
}

/** The transactions of the period that have no line, as the addon cannot read them, and their accounts. */
export function unreadableNote(
  { connections, loads, names }: Pick<ListSources, 'connections' | 'loads' | 'names'>,
  from: string,
): Message | undefined {
  const found = inScope(connections).flatMap((scoped) => {
    const { unreadable = [] } = loads.get(scoped.account.uid)?.fetched ?? {};
    const count = unreadable.filter((day) => day === undefined || day >= from).length;
    return count ? [{ ...scoped, count }] : [];
  });
  const count = found.reduce((sum, one) => sum + one.count, 0);
  return count ? msg('entries.unreadable', { count, accounts: namedByBank(found, names) }) : undefined;
}

/** The accounts whose transactions do not show, as Wealthfolio says nothing of an archived account. */
export function absentNote({ connections, names }: Pick<ListSources, 'connections' | 'names'>): Message | undefined {
  const hidden = listed(connections).filter(isHidden);
  const archived = hidden.filter(({ account }) => account.absent === 'archived');
  const lost = hidden.filter(({ account }) => account.absent !== 'archived');
  const about = (group: Scoped[]) => ({ count: group.length, accounts: namedByBank(group, names) });
  const [first, ...rest] = [
    ...(archived.length ? [msg('entries.archived', about(archived))] : []),
    ...(lost.length ? [msg('entries.notFound', about(lost))] : []),
  ];
  return first && sentences(first, ...rest);
}

/** When the list was last loaded, in whole or in part, given the loads as told (`withUnread`); worded otherwise when a later reload brought nothing. */
export function loadedNote(connections: readonly Connection[], loads: Loads, now: number): Message | undefined {
  const all = inScope(connections).flatMap(({ account }) => loads.get(account.uid) ?? []);
  const at = Math.max(...all.flatMap((l) => l.fetched?.at ?? []));
  if (!Number.isFinite(at)) return undefined;
  // By reload, not by time: the accounts of one answer in any order.
  const run = Math.max(...all.flatMap((l) => l.fetched?.run ?? []));
  const failed = all.some((l) => l.failed && l.failed.run > run);
  if (recent(at, now)) {
    return failed ? msg('entries.listAt', { time: timeAt(at) }) : msg('entries.reloadedAt', { time: timeAt(at) });
  }
  const when = { date: dayAt(at), time: timeAt(at) };
  return failed ? msg('entries.listOn', when) : msg('entries.reloadedOn', when);
}
