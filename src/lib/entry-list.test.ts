import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import {
  absentNote,
  accountOptions,
  covers,
  entryItems,
  filterEntries,
  followLoads,
  justImported,
  limitedNote,
  loadedNote,
  loadFailure,
  periodStart,
  recordLoads,
  reloadAlerts,
  STALE_MS,
  statusAlert,
  toAsk,
  unreadableNote,
  withUnread,
  type AccountLoad,
  type LoadFailure,
  type LoadOutcome,
  type Loads,
  type Period,
} from './entry-list';
import { SOURCE_PREFIX } from './addon-id';
import { ApiError, UnreachableError } from './client';
import type { BankTransaction } from './bank-transaction';
import { AddonError, formatEnglish, msg } from './message';
import type { Connection, LinkedAccount } from './state';
import { MissingCredentialsError } from './token';

const NOW = Date.parse('2026-12-15T11:40:00Z');
const MINUTE = 60_000;
const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: uid.toUpperCase(),
  currency: 'EUR',
  ...more,
});
const bank = (name: string, sessionId: string, accounts: LinkedAccount[]): Connection => ({
  sessionId,
  aspsp: { name, country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts,
});
const tx = (ref: string, date: string, more: Partial<BankTransaction> = {}): BankTransaction => ({
  entry_reference: ref,
  transaction_amount: { amount: '5.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: date,
  remittance_information: [`TEXT ${ref}`],
  ...more,
});
const fetched = (transactions: BankTransaction[] = [], more: Partial<NonNullable<AccountLoad['fetched']>> = {}) => ({
  fetched: { transactions, unreadable: [], days: 30, since: '2026-11-15', at: NOW, sentAt: NOW, run: 1, ...more },
});
const failed = (failure: LoadFailure, more: Partial<NonNullable<AccountLoad['failed']>> = {}) => ({
  failed: { days: 30 as Period, at: NOW, run: 2, failure, ...more },
});
const loadsOf = (entries: Record<string, AccountLoad>): Loads => new Map(Object.entries(entries));
const NAMES = new Map([
  ['wf-1', 'Main'],
  ['wf-2', 'Card'],
]);
const sources = (
  connections: Connection[],
  loads: Loads,
  activities: Record<string, object[]> = {},
  unread: string[] = [],
) => ({
  connections,
  loads,
  names: NAMES,
  types: new Map<string, string>(),
  activities: new Map(Object.entries(activities)) as unknown as Map<string, ActivityDetails[]>,
  unread: new Map(unread.map((id) => [id, true])),
});

describe('recordLoads', () => {
  const answer = (run: number, more: object): LoadOutcome =>
    ({ uid: 'a', days: 30, at: run, run, ...more }) as LoadOutcome;
  const success = (run: number) => answer(run, { transactions: [tx(`r${run}`, '2026-12-01')], unreadable: [] });
  const failure = (run: number) => answer(run, { failure: { cause: 'bank' } });
  const read = (...outcomes: LoadOutcome[]) => {
    const { fetched, failed } = recordLoads(new Map(), outcomes).get('a')!;
    return [fetched?.run, failed?.run];
  };

  it('keeps what an account gave when it then fails, and drops the failure once it answers', () => {
    expect(read(success(1), failure(2))).toEqual([1, 2]);
    expect(read(success(1), failure(2), success(3))).toEqual([3, undefined]);
  });

  it('lets no answer that ends late replace one asked for after it', () => {
    expect(read(success(2), success(1))).toEqual([2, undefined]);
    expect(read(success(2), failure(1))).toEqual([2, undefined]);
    expect(read(failure(2), failure(1))).toEqual([undefined, 2]);
  });

  it('shows what came late beside a failure asked for after it', () => {
    expect(read(failure(2), success(1))).toEqual([1, 2]);
  });

  it('keeps what a longer answer gave before the one of a refused period starts', () => {
    const outcome = (run: number, days: Period, refs: string[], more: object = {}): LoadOutcome => ({
      ...{ uid: 'a', at: NOW, sentAt: NOW, run, days, unreadable: [] },
      transactions: refs.map((day) => tx(day, day)),
      ...more,
    });
    const banks = [bank('Bank A', 's1', [account('a')])];
    const shown = (loads: Loads) => loads.get('a')!.fetched!.transactions.map((t) => t.booking_date);
    const asks = (loads: Loads) =>
      ([30, 90, 365] as const).filter((days) => toAsk(banks, loads, days, { now: NOW, entering: false }).length);

    const quarter = recordLoads(new Map(), [outcome(1, 90, ['2026-12-10', '2026-12-01', '2026-10-01'])]);
    // The default period starts in the middle of a day the longer answer holds: that day comes from the new one alone.
    const cut = recordLoads(quarter, [outcome(2, 365, ['2026-12-12', '2026-12-01'], { limited: true })]);
    expect(shown(cut)).toEqual(['2026-12-12', '2026-12-01', '2026-10-01']);
    expect(asks(cut)).toEqual([]);
    // A shorter period asked again: what it does not cover stays, and is not asked for again.
    const month = recordLoads(quarter, [outcome(2, 30, ['2026-12-14', '2026-12-10'])]);
    expect(shown(month)).toEqual(['2026-12-14', '2026-12-10', '2026-10-01']);
    expect(asks(month)).toEqual([365]);
    // Refused first: nothing tells that a shorter period is held whole, so it is asked for, and joins the rest.
    const first = recordLoads(new Map(), [outcome(1, 365, ['2026-12-12', '2026-07-01'], { limited: true })]);
    expect(asks(first)).toEqual([30, 90]);
    const both = recordLoads(first, [outcome(2, 90, ['2026-12-12', '2026-10-01'])]);
    expect(shown(both)).toEqual(['2026-12-12', '2026-10-01', '2026-07-01']);
    expect(asks(both)).toEqual([]);
    expect(shown(recordLoads(quarter, [outcome(2, 365, [], { limited: true })]))).toEqual(shown(quarter));
    // Given at last: nothing is short any more.
    expect(recordLoads(cut, [outcome(3, 365, ['2026-01-10'])]).get('a')!.fetched!.limited).toBeUndefined();
    // A longer period refused later says nothing new of the shorter one.
    const twice = [outcome(1, 90, [], { limited: true }), outcome(2, 365, [], { limited: true })];
    expect(asks(recordLoads(new Map(), twice))).toEqual([30]);
  });

  describe('beside a shorter period asked again', () => {
    const answered = (days: Period, transactions: BankTransaction[], at = NOW): LoadOutcome => ({
      ...{ uid: 'a', at, sentAt: at, run: at, days, unreadable: [] },
      transactions,
    });
    const plain = (date: string) => tx('', date);

    it('keeps when the former answer was asked for, for the days it alone tells', () => {
      const day = 24 * 60 * 60_000;
      const times = (...outcomes: LoadOutcome[]) => {
        const { sentAt, older } = recordLoads(new Map(), outcomes).get('a')!.fetched!;
        return [sentAt - NOW, older && [older.until, older.sentAt - NOW]];
      };
      const held = [plain('2026-10-01')];
      expect(times(answered(90, held, NOW - 5), answered(30, []))).toEqual([0, ['2026-11-15', -5]]);
      expect(times(answered(30, [], NOW - 5), answered(90, held))).toEqual([0, undefined]);
      // Joined again each day, the days left behind were asked for at the first of them at the earliest.
      expect(times(answered(30, held, NOW - 2 * day), answered(30, [], NOW - day), answered(30, []))).toEqual([
        0,
        ['2026-11-15', -2 * day],
      ]);
      // Days are missing between the two: the older one tells nothing any more.
      expect(times(answered(90, held, NOW - 40 * day), answered(30, []))).toEqual([0, undefined]);
    });

    const after = (held: BankTransaction[], answer: BankTransaction[], heldAt = NOW - 1) =>
      recordLoads(new Map(), [answered(90, held, heldAt), answered(30, answer)]).get('a')!;
    const lines = (load: AccountLoad) =>
      load.fetched!.transactions.map((t) => `${t.entry_reference}${t.booking_date!.slice(5)}`);

    const DAY = 86_400_000;
    it('asks for the longer one again when days are missing between the two', () => {
      expect(covers(after([], [], NOW - 30 * DAY), 90)).toBe(true);
      expect(covers(after([], [], NOW - 31 * DAY), 90)).toBe(false);
      // Even one the bank refused: the default period it gave then may have covered them.
      const refusedThen = { ...answered(365, [], NOW - 31 * DAY), limited: true } as LoadOutcome;
      expect(covers(recordLoads(new Map(), [refusedThen, answered(30, [])]).get('a')!, 365)).toBe(false);
    });

    it('still holds the shorter one after a longer one refused, whose default period tells no start', () => {
      const refusedNow = { ...answered(365, []), limited: true } as LoadOutcome;
      const load = (heldAt: number) => recordLoads(new Map(), [answered(30, [], heldAt), refusedNow]).get('a')!;
      expect(covers(load(NOW - MINUTE), 30)).toBe(true);
      expect(covers(load(NOW - 2 * DAY), 30)).toBe(false);
    });

    it('joins a default period that starts on the day of the list before it, whatever the time the bank gives', () => {
      const heldAt = NOW - 5 * DAY;
      const from = (day: string) =>
        recordLoads(new Map(), [
          answered(30, [], heldAt),
          { ...answered(365, [tx('1', day)]), limited: true } as LoadOutcome,
        ]).get('a')!;
      expect(covers(from('2026-12-10T09:00:00Z'), 30)).toBe(true);
      expect(covers(from('2026-12-11T09:00:00Z'), 30)).toBe(false);
    });

    it('keeps what came earlier on the day a default period starts, for a bank that gives the time', () => {
      const [early, late] = [tx('1', '2026-12-10T08:00:00Z'), tx('2', '2026-12-10T15:00:00Z')];
      const cut = { ...answered(365, [late]), limited: true } as LoadOutcome;
      const load = recordLoads(new Map(), [answered(90, [late, early], NOW - 1), cut]).get('a')!;
      expect(load.fetched!.transactions).toEqual([late, early]);
      expect(covers(load, 90)).toBe(true);
    });

    it('drops nothing for an answer that goes further back than asked, and shows no line twice', () => {
      const held = [plain('2026-11-10'), plain('2026-11-05'), plain('2026-11-05')];
      expect(lines(after(held, [plain('2026-12-10'), plain('2026-11-05')]))).toEqual([
        '12-10',
        '11-05',
        '11-10',
        '11-05',
      ]);
    });

    it('tells two currencies apart', () => {
      const dollars = { ...plain('2026-11-05'), transaction_amount: { amount: '5.00', currency: 'USD' } };
      const load = after([dollars, plain('2026-11-05')], [plain('2026-11-05')]);
      expect(load.fetched!.transactions.map((t) => t.transaction_amount.currency)).toEqual(['EUR', 'USD']);
    });

    it('knows a transaction whose day the bank moved into the period, and no other under its reference', () => {
      expect(lines(after([tx('R', '2026-11-13')], [tx('R', '2026-11-16')]))).toEqual(['R11-16']);
      expect(lines(after([tx('R', '2026-10-16')], [tx('R', '2026-11-16')]))).toEqual(['R11-16', 'R10-16']);
      const dearer = { ...tx('R', '2026-11-16'), transaction_amount: { amount: '6.00', currency: 'EUR' } };
      expect(lines(after([tx('R', '2026-11-13')], [dearer]))).toEqual(['R11-16', 'R11-13']);
      // A payment of each week: the bank gave the reference twice, or its day comes after the last list.
      const weekly = [tx('R', '2026-11-14'), tx('R', '2026-11-07')];
      expect(lines(after(weekly, [tx('R', '2026-11-21')]))).toEqual(['R11-21', 'R11-14', 'R11-07']);
      const before = NOW - 30 * DAY;
      expect(lines(after([tx('R', '2026-11-14')], [tx('R', '2026-11-21')], before))).toEqual(['R11-21', 'R11-14']);
      // The day alone counts, for a bank that gives the time too.
      const timed = tx('R', '2026-11-16T09:00:00Z');
      expect(lines(after([tx('R', '2026-11-13T09:00:00Z')], [timed], Date.parse('2026-11-16T08:00:00Z')))).toEqual([
        'R11-16T09:00:00Z',
      ]);
      // Already held on its day: the older one is another payment.
      expect(lines(after([tx('R', '2026-11-16'), tx('R', '2026-11-13')], [tx('R', '2026-11-16')]))).toEqual([
        'R11-16',
        'R11-13',
      ]);
    });
  });

  it('leaves the other accounts as they were', () => {
    const before = loadsOf({ b: fetched() });
    const after = recordLoads(before, [success(1)]);
    expect(after.get('b')).toBe(before.get('b'));
    expect(before.has('a')).toBe(false);
  });
});

describe('followLoads', () => {
  const before = [bank('Bank A', 's1', [account('a', { identificationHash: 'h1' }), account('b')])];

  it('drops what a removed bank or an account left out of imports gave', () => {
    const loads = loadsOf({ a: fetched(), b: fetched() });
    expect([...followLoads(loads, before, []).keys()]).toEqual([]);
    const left = [bank('Bank A', 's1', [before[0].accounts[0], account('b', { ignored: true })])];
    expect([...followLoads(loads, before, left).keys()]).toEqual(['a']);
  });

  it('hands over what an account gave to the one that takes over at a renewal', () => {
    const renewed = [bank('Bank A', 's2', [account('a2', { identificationHash: 'h1' }), account('new')])];
    const loads = loadsOf({ a: fetched([tx('1', '2026-12-01')]) });
    const after = followLoads(loads, before, renewed);
    expect([...after.keys()]).toEqual(['a2']);
    expect(after.get('a2')).toEqual(loads.get('a'));
  });

  it('asks the renewed account again after a failure, or for an answer still to come', () => {
    const renewed = [bank('Bank A', 's2', [account('a2', { identificationHash: 'h1' })])];
    const stopped = loadsOf({ a: { ...fetched(), ...failed({ cause: 'consent' }) } });
    const after = followLoads(stopped, before, renewed);
    expect(after.get('a2')!.failed).toBeUndefined();
    expect(toAsk(renewed, after, 30, { now: NOW, entering: false })).toEqual(['a2']);
    // The new consent may give what the former one refused, failed since or not.
    for (const since of [failed({ cause: 'consent' }), {}]) {
      const short = loadsOf({ a: { ...fetched([], { limited: 90 }), ...since } });
      expect(toAsk(renewed, followLoads(short, before, renewed), 90, { now: NOW, entering: false })).toEqual(['a2']);
    }
    const under = followLoads(loadsOf({ a: fetched() }), before, renewed, new Set(['a']));
    expect(toAsk(renewed, under, 30, { now: NOW, entering: false })).toEqual(['a2']);
  });

  it('takes nothing over between accounts the renewal cannot tell apart', () => {
    const twins = [bank('Bank A', 's1', [account('a', { name: 'JOINT' }), account('b', { name: 'JOINT' })])];
    const renewed = [bank('Bank A', 's2', [account('c', { name: 'JOINT' }), account('d', { name: 'JOINT' })])];
    expect(followLoads(loadsOf({ a: fetched(), b: fetched() }), twins, renewed).size).toBe(0);
  });
});

describe('toAsk', () => {
  const banks = [bank('Bank A', 's1', [account('a'), account('b', { ignored: true }), account('c')])];
  const ask = (loads: Loads, entering = false, days: Period = 30, now = NOW) =>
    toAsk(banks, loads, days, { now, entering });

  it('asks for every account never asked, but one left out of imports', () => {
    expect(ask(new Map())).toEqual(['a', 'c']);
  });

  it('asks for a longer period, never for one already held', () => {
    const loads = loadsOf({ a: fetched([], { days: 90 }), c: fetched() });
    expect(ask(loads, false, 90)).toEqual(['c']);
    expect(ask(loads, false, 30)).toEqual([]);
  });

  it('asks for a shorter period after a longer one failed, unless nothing could be read at all', () => {
    const after = (failure: LoadFailure) =>
      ask(loadsOf({ a: { ...fetched(), ...failed(failure, { days: 365 }) }, c: fetched([], { days: 90 }) }), false, 90);
    expect(after({ cause: 'bank' })).toEqual(['a']);
    expect(after({ cause: 'credentials' })).toEqual([]);
  });

  it('asks again for a list over an hour old, only when the user comes to the page', () => {
    const loads = loadsOf({ a: fetched(), c: fetched([], { at: NOW + MINUTE }) });
    expect(ask(loads, true, 30, NOW + STALE_MS)).toEqual(['a']);
    expect(ask(loads, false, 30, NOW + STALE_MS)).toEqual([]);
    expect(ask(loads, true, 30, NOW + STALE_MS - 1)).toEqual([]);
  });

  it('tries again, as the user comes back, what they may have fixed elsewhere', () => {
    const loads = loadsOf({ a: failed({ cause: 'credentials' }), c: failed({ cause: 'bank' }) });
    expect(ask(loads, true)).toEqual(['a']);
    expect(ask(loads, false)).toEqual([]);
  });
});

describe('entryItems', () => {
  const linked = account('a', { accountId: 'wf-1', importFrom: '2026-12-05' });
  const banks = [bank('Bank A', 's1', [linked, account('b')]), bank('Bank C', 's2', [account('c', { ignored: true })])];

  it('puts the newest first, and keeps the order of the bank within a day', () => {
    const loads = loadsOf({
      a: fetched([tx('1', '2026-12-10'), tx('2', '2026-12-10')]),
      b: fetched([tx('3', '2026-12-12'), tx('4', '2026-12-10')]),
    });
    expect(entryItems(sources(banks, loads, { 'wf-1': [] }), '2026-11-15').map((i) => i.ref)).toEqual([
      '3',
      '1',
      '2',
      '4',
    ]);
  });

  it('says why each one is not imported, and nothing of one imported', () => {
    const loads = loadsOf({
      a: fetched([tx('1', '2026-12-10'), tx('2', '2026-12-05'), tx('3', '2026-12-04')]),
      b: fetched([tx('4', '2026-12-01')]),
    });
    const activities = { 'wf-1': [{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:1' }] };
    const items = entryItems(sources(banks, loads, activities), '2026-11-15');
    expect(items.map((i) => [i.ref, i.reason])).toEqual([
      ['1', undefined],
      ['2', 'new'],
      ['3', 'beforeStart'],
      ['4', 'notLinked'],
    ]);
  });

  it('names an account as the overview does, and the bank account beside it', () => {
    const loads = loadsOf({ a: fetched([tx('1', '2026-12-10')]), b: fetched([tx('2', '2026-12-09')]) });
    const [first, second] = entryItems(sources(banks, loads, { 'wf-1': [] }), '2026-11-15');
    expect([first.account, formatEnglish(first.bankAccount), first.accountId]).toEqual(['Main', 'A · EUR', 'wf-1']);
    expect([formatEnglish(second.account), second.accountId]).toEqual(['B · EUR', undefined]);
  });

  it('shows nothing of a linked account while its activities are unknown, nor of one left out', () => {
    const loads = loadsOf({ a: fetched([tx('1', '2026-12-10')]), c: fetched([tx('2', '2026-12-10')]) });
    expect(entryItems(sources(banks, loads), '2026-11-15')).toEqual([]);
  });

  // Two alike share an id but for their number, counted over all the account gave.
  it('cuts to the period without changing an id', () => {
    const twin = (date: string) => tx('R', date);
    const loads = loadsOf({ b: fetched([twin('2026-10-01'), twin('2026-12-10')], { days: 90 }) });
    expect(entryItems(sources(banks, loads), '2026-11-15').map((i) => i.ref)).toEqual(['R#1']);
  });

  it('knows a corrected transaction as a sync does, by the last sync of its account', () => {
    const kept = tx('R', '2026-11-10');
    const activities = {
      'wf-1': [{ id: 'act-1', sourceRecordId: `${SOURCE_PREFIX}R`, date: '2026-11-10', metadata: { raw: kept } }],
    };
    const loads = loadsOf({ a: fetched([tx('R', '2026-11-16'), tx('R', '2026-12-05')]) });
    const status = (more: Partial<LinkedAccount>) =>
      entryItems(
        sources([bank('X', 's1', [account('a', { accountId: 'wf-1', ...more })])], loads, activities),
        '2026-11-15',
      ).map((i) => i.status);
    expect(status({ lastSyncedOn: '2026-11-20' })).toEqual(['not-imported', 'imported']);
    expect(status({ lastSyncedOn: '2026-11-12' })).toEqual(['not-imported', 'not-imported']);
    // The last sync fed another Wealthfolio account.
    const elsewhere = { at: NOW, accountId: 'wf-2', imported: 1 };
    expect(status({ lastSyncedOn: '2026-11-20', lastResult: elsewhere })).toEqual(['not-imported', 'not-imported']);
  });
});

describe('a line of the list', () => {
  const banks = (accountId?: string) => [bank('Bank A', 's1', [account('a', { accountId }), account('b')])];
  const line = (more: Partial<BankTransaction> = {}) => tx('R', '2026-12-10', more);
  const keys = (
    transactions: BankTransaction[],
    activities: object[] = [],
    { accountId }: { accountId?: string } = { accountId: 'wf-1' },
  ) =>
    entryItems(
      sources(banks(accountId), loadsOf({ a: fetched(transactions) }), { 'wf-1': activities, 'wf-2': [] }),
      '2026-11-15',
    ).map((i) => i.key);

  it('keeps its key once linked, imported, or beside another imported meanwhile, when its id changes', () => {
    const [one, two] = [
      line({ transaction_amount: { amount: '1.00', currency: 'EUR' } }),
      line({ transaction_amount: { amount: '2.00', currency: 'EUR' } }),
    ];
    const kept = (raw: BankTransaction, id: string) => ({
      id,
      sourceRecordId: `${SOURCE_PREFIX}${id}`,
      metadata: { raw },
    });
    const before = keys([one, two]);
    expect(new Set(before).size).toBe(2);
    expect(keys([one, two], [kept(two, 'R')])).toEqual(before);
    expect(keys([one, two], [], { accountId: 'wf-2' })).toEqual(before);
    expect(keys([one, two], [], {})).toEqual(before);
  });

  it('keeps its key whatever the order of the bank, beside one that differs by its words alone', () => {
    const [one, two] = ['ONE', 'TWO'].map((text) => line({ remittance_information: [text] }));
    expect(keys([two, one])).toEqual(keys([one, two]).reverse());
  });

  it('has a key of its own beside one alike, whatever the period, and in another account', () => {
    const twins = [tx('R', '2026-12-10'), tx('R', '2026-12-10')];
    expect(new Set(keys(twins)).size).toBe(2);
    const loads = loadsOf({ a: fetched(twins), b: fetched(twins) });
    expect(
      new Set(entryItems(sources(banks('wf-1'), loads, { 'wf-1': [] }), '2026-11-15').map((i) => i.key)).size,
    ).toBe(4);
    // The older one is cut out of the period: the other keeps the key it had beside it.
    const words = [tx('', '2026-12-10'), tx('', '2026-12-10')];
    expect(keys([tx('', '2026-10-01'), ...words])).toEqual(keys(words));
  });

  it('carries the whole list its account gave, the days before the period included', () => {
    const list = [tx('1', '2026-12-10'), tx('2', '2026-10-01')];
    const [item] = entryItems(sources(banks('wf-1'), loadsOf({ a: fetched(list) }), { 'wf-1': [] }), '2026-11-15');
    expect(item.given).toBe(list);
    expect(item.given).toContain(item.raw);
  });
});

describe('justImported', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1' })])];
  const twins = [tx('R', '2026-12-10'), tx('R', '2026-12-10')];
  const items = (activities: object[], unread?: string[]) =>
    entryItems(sources(banks, loadsOf({ a: fetched(twins) }), { 'wf-1': activities }, unread), '2026-11-15');

  it('is the line that holds the activity now, even where another one alike was imported', () => {
    const [, second] = items([]);
    const read = items([{ id: 'x', sourceRecordId: `${SOURCE_PREFIX}R`, metadata: { raw: twins[1] } }]);
    const done = [{ uid: 'a', accountId: 'wf-1', key: second.key, id: 'R' }];
    expect([...justImported(read, done)]).toEqual([read[0]]);
  });

  it('is the line it was imported from until Wealthfolio could be read again', () => {
    const read = items([], ['wf-1']);
    const done = [{ uid: 'a', accountId: 'wf-1', key: read[1].key, id: 'R' }];
    expect([...justImported(read, done)]).toEqual([read[1]]);
    expect(justImported([], done).size).toBe(0);
    expect(justImported(read, [{ ...done[0], uid: 'b', key: 'other' }]).size).toBe(0);
  });

  it('is the line it was imported from in an archived account, whose activities Wealthfolio leaves out', () => {
    const archived = [bank('Bank A', 's1', [account('a', { accountId: 'wf-archived' })])];
    const loads = loadsOf({ a: fetched(twins) });
    const read = entryItems(sources(archived, loads, { 'wf-archived': [] }), '2026-11-15');
    expect([...justImported(read, [{ uid: 'a', accountId: 'wf-archived', key: read[0].key, id: 'R' }])]).toEqual([
      read[0],
    ]);
  });

  it('is no line once Wealthfolio, read again, holds its activity no more', () => {
    const read = items([]);
    expect(justImported(read, [{ uid: 'a', accountId: 'wf-1', key: read[1].key, id: 'R' }]).size).toBe(0);
    const elsewhere = items([], ['wf-2']);
    expect(justImported(elsewhere, [{ uid: 'a', accountId: 'wf-1', key: read[1].key, id: 'R' }]).size).toBe(0);
  });

  it('is no line of the account linked in the place of the one it went into', () => {
    const [, second] = items([]);
    const relinked = [bank('Bank A', 's1', [account('a', { accountId: 'wf-2' })])];
    const read = entryItems(sources(relinked, loadsOf({ a: fetched(twins) }), { 'wf-2': [] }, ['wf-2']), '2026-11-15');
    expect(read[1]).toMatchObject({ key: second.key, outdated: true });
    expect(justImported(read, [{ uid: 'a', accountId: 'wf-1', key: second.key, id: 'R' }]).size).toBe(0);
    const held = [{ id: 'x', sourceRecordId: `${SOURCE_PREFIX}R`, metadata: { raw: twins[1] } }];
    const other = entryItems(sources(relinked, loadsOf({ a: fetched(twins) }), { 'wf-2': held }), '2026-11-15');
    expect(justImported(other, [{ uid: 'a', accountId: 'wf-1', key: second.key, id: 'R' }]).size).toBe(0);
  });
});

describe('periodStart', () => {
  it('is the day the bank is asked from', () => {
    expect(periodStart(30, NOW)).toBe('2026-11-15');
    expect(periodStart(365, NOW)).toBe('2025-12-15');
  });
});

describe('filterEntries', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1', importFrom: '2026-12-05' }), account('b')])];
  const loads = loadsOf({
    a: fetched([
      tx('CB-1', '2026-12-10', { creditor: { name: 'Café Été' } }),
      tx('CB-2', '2026-12-09'),
      tx('CB-3', '2026-12-01'),
    ]),
    b: fetched([tx('VIR-4', '2026-12-08')]),
  });
  const activities = { 'wf-1': [{ id: 'x', sourceRecordId: 'addon:enable-banking-connect:CB-1' }] };
  const items = entryItems(sources(banks, loads, activities), '2026-11-15');
  const refs = (filter: Partial<Parameters<typeof filterEntries>[1]>) => {
    const { counts, matching, todo } = filterEntries(items, { status: 'all', query: '', ...filter });
    return { counts: Object.values(counts), refs: matching.map((i) => i.ref), todo };
  };

  it('counts every tab over the account and the search chosen, whatever the tab', () => {
    expect(refs({}).counts).toEqual([4, 1, 3, 0]);
    expect(refs({ status: 'imported' })).toEqual({ counts: [4, 1, 3, 0], refs: ['CB-1'], todo: 2 });
    expect(refs({ account: 'a' }).counts).toEqual([3, 1, 2, 0]);
    expect(refs({ query: 'vir' }).counts).toEqual([1, 0, 1, 0]);
  });

  it('searches the payee, the text and the reference, in any order, whatever the accents and the case', () => {
    expect(refs({ query: 'ete cafe' }).refs).toEqual(['CB-1']);
    expect(refs({ query: 'text cb' }).refs).toEqual(['CB-1', 'CB-2', 'CB-3']);
    expect(refs({ query: 'zzz' }).refs).toEqual([]);
  });

  it('never finds a transaction by the id computed in place of a reference', () => {
    const [plain] = entryItems(
      sources([bank('Bank A', 's1', [account('b')])], loadsOf({ b: fetched([tx('', '2026-12-08')]) })),
      '2026-11-15',
    );
    expect(plain.ref.startsWith('h:')).toBe(true);
    expect(filterEntries([plain], { status: 'all', query: 'DBIT' }).matching).toEqual([]);
  });

  it('counts what is left to import or to link, over the account and the search chosen, whatever the tab', () => {
    for (const status of ['all', 'imported', 'not-imported'] as const) expect(refs({ status }).todo).toBe(2);
    expect(refs({ account: 'a' }).todo).toBe(1);
    expect(refs({ query: 'vir' }).todo).toBe(1);
    expect(refs({ query: 'cafe' }).todo).toBe(0);
  });

  it('has nothing to do about what comes before the start of its account', () => {
    const { todo } = filterEntries(
      items.filter((i) => i.reason === 'beforeStart' || i.status === 'imported'),
      { status: 'all', query: '' },
    );
    expect(todo).toBe(0);
  });

  it('keeps a line just imported among those not imported, and counts it as imported', () => {
    const shown = (just: Iterable<string>, status: 'all' | 'imported' | 'not-imported') => {
      const chosen = new Set(items.filter((i) => [...just].includes(i.ref)));
      const { counts, matching, todo } = filterEntries(items, { status, query: '', just: chosen });
      return [Object.values(counts), matching.map((i) => i.ref), todo];
    };
    // Its activity read since, then not.
    expect(shown(['CB-1'], 'not-imported')).toEqual([[4, 1, 3, 0], ['CB-1', 'CB-2', 'VIR-4', 'CB-3'], 2]);
    expect(shown(['CB-2'], 'not-imported')).toEqual([[4, 2, 2, 0], ['CB-2', 'VIR-4', 'CB-3'], 1]);
    expect(shown(['CB-2'], 'imported')).toEqual([[4, 2, 2, 0], ['CB-1', 'CB-2'], 1]);
  });
});

describe('accountOptions', () => {
  const labels = (accounts: LinkedAccount[]) =>
    accountOptions([bank('Bank A', 's1', accounts)], NAMES).map((o) => formatEnglish(o.label));

  it('names an account linked with its bank, and tells one to link', () => {
    expect(labels([account('a', { accountId: 'wf-1' }), account('b'), account('c', { ignored: true })])).toEqual([
      'Main · Bank A',
      'B · EUR · To link',
    ]);
  });

  it('tells apart two bank accounts of one bank that feed the same account', () => {
    expect(labels([account('a', { accountId: 'wf-1' }), account('b', { accountId: 'wf-1' })])).toEqual([
      'Main · A · EUR · Bank A',
      'Main · B · EUR · Bank A',
    ]);
  });

  it('numbers the accounts without a name among all those of their bank', () => {
    expect(labels([account('a', { name: '', ignored: true }), account('b', { name: '' })])).toEqual([
      'Unnamed account 2 · EUR · To link',
    ]);
  });
});

describe('loadFailure', () => {
  const problem = (error: unknown) => {
    const { cause, problem } = loadFailure(error);
    return [cause, problem && formatEnglish(problem)];
  };

  it('knows the cause as a sync does, and the text only of an error nothing else explains', () => {
    const refused = new ApiError({ status: 401, method: 'GET', path: '/accounts/secret', apiMessage: 'Unauthorized' });
    expect(loadFailure(refused)).toEqual({ cause: 'credentials', status: 401, apiMessage: 'Unauthorized' });
    expect(problem(new MissingCredentialsError())).toEqual(['noCredentials', undefined]);
    expect(problem(new UnreachableError(msg('errors.unreachable')))).toEqual(['unreachable', undefined]);
    expect(problem(new Error('Host failed'))).toEqual(['other', 'Host failed']);
    expect(problem(new AddonError(msg('errors.tooManyPages', { pages: 50 })))[1]).toContain('50 pages');
  });
});

describe('reloadAlerts', () => {
  const banks = [
    bank('Bank A', 's1', [account('a', { accountId: 'wf-1' }), account('b', { accountId: 'wf-2' })]),
    bank('Bank C', 's2', [account('c')]),
  ];
  const alerts = (
    entries: Record<string, AccountLoad>,
    days: Period = 30,
    now = NOW,
    apiHost?: { approved: boolean; readAt: number },
  ) =>
    reloadAlerts({ connections: banks, loads: loadsOf(entries), names: NAMES }, days, now, apiHost).map((a) => ({
      title: formatEnglish(a.title),
      sentence: formatEnglish(a.sentence),
      action: a.action,
      details: a.details.map((d) => formatEnglish(d)),
      uids: a.uids,
    }));
  const mute = { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' } as const;

  it('says nothing when every account answered', () => {
    expect(alerts({ a: fetched(), b: fetched(), c: fetched() })).toEqual([]);
  });

  it('names the accounts of one cause bank by bank, says what the list keeps, and offers to try again', () => {
    const kept = { ...fetched([], { at: NOW - 30_000 }), ...failed(mute) };
    expect(alerts({ a: kept, b: { ...kept, ...fetched() }, c: fetched() })).toEqual([
      {
        title: '2 accounts could not be reloaded: Bank A (Main and Card).',
        sentence:
          'The bank did not answer, or refused the request. For these accounts, the list keeps the transactions loaded at 11:40.',
        action: { kind: 'retry' },
        details: ['error 400, Error interacting with ASPSP'],
        uids: ['a', 'b'],
      },
    ]);
  });

  it('gives no time where one would mislead: another reload, a shorter period or another day', () => {
    const sentence = (one: AccountLoad, two: AccountLoad, days: Period = 30, now = NOW) =>
      alerts({ a: { ...one, ...failed(mute, { days }) }, b: { ...two, ...failed(mute, { days }) } }, days, now)[0]
        .sentence;
    const partial = 'the list keeps the transactions already loaded and may be incomplete.';
    expect(sentence(fetched(), fetched([], { at: NOW - 10 * MINUTE }))).toContain(partial);
    expect(sentence(fetched(), {})).toContain(partial);
    expect(sentence(fetched(), fetched(), 90)).toContain(partial);
    expect(sentence(fetched(), fetched(), 30, NOW + 86_400_000)).toContain(partial);
    expect(sentence({}, {})).toContain('Nothing was loaded for these accounts yet.');
  });

  it('gives each cause its own alert, the one that stops the most first', () => {
    const found = alerts({
      a: failed({ cause: 'rateLimit', status: 429 }),
      b: failed(mute),
      c: failed({ cause: 'consent', status: 422, apiMessage: 'Session is expired' }),
    });
    expect(found.map((a) => a.action)).toEqual([{ kind: 'renew', sessionId: 's2' }, { kind: 'retry' }, undefined]);
    expect(found.map((a) => a.uids)).toEqual([['c'], ['b'], ['a']]);
  });

  it('offers one Renew per bank', () => {
    const gone = failed({ cause: 'consent' });
    expect(alerts({ a: gone, b: gone, c: gone }).map((a) => a.action)).toEqual([
      { kind: 'renew', sessionId: 's1' },
      { kind: 'renew', sessionId: 's2' },
    ]);
  });

  it('tells a cause that stops every bank once, without the accounts', () => {
    const none = failed({ cause: 'noCredentials' });
    const [alert, ...others] = alerts({ a: { ...fetched(), ...none }, b: none, c: none });
    expect(others).toEqual([]);
    expect(alert.title).not.toContain('Bank A');
    expect(alert.sentence).toContain('The list keeps the transactions already loaded and may be incomplete.');
    expect(alert.action).toEqual({ kind: 'settings' });
    expect(alerts({ a: none })[0].sentence).not.toContain('list keeps');
  });

  it('sends to the add-ons only while the host may be to blame', () => {
    const down = failed({ cause: 'unreachable' });
    expect(alerts({ a: down })[0].action).toEqual({ kind: 'addons' });
    expect(alerts({ a: down }, 30, NOW, { approved: true, readAt: 0 })[0].action).toEqual({ kind: 'retry' });
  });

  it('puts the text of an unexpected error last, as it comes', () => {
    const { sentence, details } = alerts({ a: failed({ cause: 'other', problem: 'Host failed' }) })[0];
    expect(sentence).toBe('Nothing was loaded for this account yet. Error: Host failed');
    expect(details).toEqual([]);
  });

  it('says nothing of a longer period that failed, once back on one held whole', () => {
    const one = { ...fetched(), ...failed(mute, { days: 90 }) };
    expect(alerts({ a: one }, 90)).toHaveLength(1);
    // Asked for next, and not known yet.
    expect(alerts({ a: { ...fetched(), ...failed(mute, { days: 365 }) } }, 90)).toEqual([]);
    expect(alerts({ a: one }, 30)).toEqual([]);
  });
});

describe('withUnread', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1' }), account('b')])];
  const unread = new Map([['wf-1', { at: NOW, failure: { cause: 'other', problem: 'Busy' } as LoadFailure }]]);

  it('reads an account whose activities could never be read as one that failed', () => {
    const loads = loadsOf({ a: fetched(), b: fetched() });
    const told = withUnread(sources(banks, loads), unread, 30);
    expect(told.get('a')).toEqual({
      unread: { days: 30, at: NOW, run: 0, failure: { cause: 'other', problem: 'Busy' } },
    });
    expect(told.get('b')).toBe(loads.get('b'));
  });

  it('tells the failure of the bank too, and keeps nothing for an account that shows no line', () => {
    const loads = loadsOf({ a: { ...fetched(), ...failed({ cause: 'rateLimit' }) }, b: fetched() });
    const told = withUnread(sources(banks, loads), unread, 30);
    const alerts = reloadAlerts({ connections: banks, loads: told, names: NAMES }, 30, NOW);
    expect(alerts.map((a) => [a.action, a.uids])).toEqual([
      [undefined, ['a']],
      [{ kind: 'reread' }, ['a']],
    ]);
    for (const { sentence } of alerts) {
      expect(formatEnglish(sentence)).toContain('Nothing was loaded for this account yet.');
    }
  });

  it('says nothing while an earlier read still shows', () => {
    const loads = loadsOf({ a: fetched() });
    expect(withUnread(sources(banks, loads, { 'wf-1': [] }), unread, 30).get('a')).toBe(loads.get('a'));
  });
});

describe('statusAlert', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1' }), account('b')])];
  const unread = new Map([['wf-1', { at: NOW, failure: { cause: 'other', problem: 'Busy' } as LoadFailure }]]);
  const loads = loadsOf({ a: fetched(), b: fetched() });

  it('says that what shows as imported may be old, once a later read of Wealthfolio failed', () => {
    const alert = statusAlert(sources(banks, loads, { 'wf-1': [] }), unread)!;
    expect(formatEnglish(alert.title)).toBe(
      'The status of the transactions could not be read again in Wealthfolio: Bank A (Main).',
    );
    expect(formatEnglish(alert.sentence)).toBe(
      'What shows as imported or not imported may be out of date. Error: Busy',
    );
    expect([alert.action, alert.uids]).toEqual([{ kind: 'reread' }, ['a']]);
  });

  it('says nothing after a read that worked, nor in place of the alert of a first read that failed', () => {
    expect(statusAlert(sources(banks, loads, { 'wf-1': [] }), new Map())).toBeUndefined();
    expect(statusAlert(sources(banks, loads), unread)).toBeUndefined();
  });
});

describe('unreadableNote', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1' }), account('b')])];
  const note = (loads: Loads, days: Period = 30) => {
    const found = unreadableNote(sources(banks, loads), periodStart(days, NOW));
    return found && formatEnglish(found);
  };

  it('counts the transactions that have no line, and names their accounts', () => {
    expect(note(new Map())).toBeUndefined();
    expect(note(loadsOf({ a: fetched([tx('1', '2026-12-10')]) }))).toBeUndefined();
    expect(note(loadsOf({ a: fetched([], { unreadable: ['2026-12-10'] }), b: fetched() }))).toBe(
      '1 unreadable transaction, not shown: Bank A (Main).',
    );
    const both = {
      a: fetched([], { unreadable: ['2026-12-10', undefined] }),
      b: fetched([], { unreadable: [undefined] }),
    };
    expect(note(loadsOf(both))).toBe('3 unreadable transactions, not shown: Bank A (Main and B).');
  });

  it('leaves out one before the period, never one without a day', () => {
    const loads = loadsOf({ a: fetched([], { unreadable: ['2026-11-14', '2026-11-15', undefined] }) });
    expect(note(loads)).toBe('2 unreadable transactions, not shown: Bank A (Main).');
    expect(note(loads, 90)).toBe('3 unreadable transactions, not shown: Bank A (Main).');
  });

  it('keeps those of the days before a shorter period asked again, and counts none twice', () => {
    const outcome = (days: Period, unreadable: Array<string | undefined>, run: number): LoadOutcome => ({
      ...{ uid: 'a', at: NOW, sentAt: NOW, run, days, transactions: [] },
      unreadable,
    });
    const long = outcome(90, ['2026-10-01', '2026-12-10', undefined], 1);
    const loads = recordLoads(new Map(), [long, outcome(30, ['2026-12-10', undefined], 2)]);
    expect(loads.get('a')!.fetched!.unreadable).toEqual(['2026-12-10', undefined, '2026-10-01']);
    // Read at last: nothing is said of them any more.
    expect(recordLoads(loads, [outcome(90, [], 3)]).get('a')!.fetched!.unreadable).toEqual([]);
  });

  it('counts one once, however often the list is asked again', () => {
    const again = (outcome: (run: number) => LoadOutcome) =>
      [1, 2, 3].reduce<Loads>((loads, run) => recordLoads(loads, [outcome(run)]), new Map()).get('a')!.fetched!;
    const base = (run: number) => ({ uid: 'a', at: NOW + run, sentAt: NOW + run, run });
    // Before the first transaction the bank gives in place of a period it refuses.
    const refused = again((run) => ({
      ...{ ...base(run), days: 90, limited: true },
      transactions: [tx('1', '2026-12-05')],
      unreadable: ['2026-12-01', '2026-12-01', undefined],
    }));
    expect(refused.unreadable).toEqual(['2026-12-01', '2026-12-01', undefined]);
    // From a bank that goes further back than asked.
    const further = again((run) => ({ ...base(run), days: 30, transactions: [], unreadable: ['2026-10-01'] }));
    expect(further.unreadable).toEqual(['2026-10-01']);
  });

  it('follows its account to the session of a renewal', () => {
    const renewed = [bank('Bank A', 's2', [account('a2', { name: 'A', accountId: 'wf-1' })])];
    const loads = followLoads(loadsOf({ a: fetched([], { unreadable: ['2026-12-10'] }) }), banks, renewed);
    expect(loads.get('a2')!.fetched!.unreadable).toEqual(['2026-12-10']);
  });
});

describe('limitedNote', () => {
  const banks = [bank('Bank A', 's1', [account('a', { accountId: 'wf-1' })])];
  const DAY = 86_400_000;
  const note = (loads: Loads, days: Period = 90) => {
    const found = limitedNote(sources(banks, loads), days, periodStart(days, NOW));
    return found && formatEnglish(found);
  };
  const outcome = (days: Period, dates: string[], more: object = {}): LoadOutcome => ({
    ...{ uid: 'a', days, at: NOW, sentAt: NOW, run: 2, unreadable: [] },
    transactions: dates.map((date) => tx(date, date)),
    ...more,
  });
  const refused = (days: Period, dates: string[], more: object = {}) =>
    outcome(days, dates, { limited: true, ...more });
  const read = (...outcomes: LoadOutcome[]) => recordLoads(new Map(), outcomes);
  const SHORT = 'Shorter history than the period chosen: Bank A (Main).';

  it('names the accounts whose bank refused the period, unless what it gave reaches its start', () => {
    expect(note(new Map())).toBeUndefined();
    expect(note(read(refused(90, ['2026-12-01'])))).toBe(SHORT);
    expect(note(read(refused(90, [])))).toBe(SHORT);
    expect(note(read(outcome(90, ['2026-12-01'])))).toBeUndefined();
    expect(note(read(refused(90, ['2026-08-01'])))).toBeUndefined();
    expect(note(read(refused(90, ['2026-09-16T09:00:00Z'])))).toBeUndefined();
    expect(note(read(refused(90, ['2026-10-01'])), 30)).toBeUndefined();
  });

  it('counts what the account gave before only when no day is missing between the two', () => {
    const before = (at: number) => outcome(90, ['2026-09-15', '2026-10-25'], { at, run: 1 });
    expect(note(read(before(NOW - 44 * DAY), refused(90, ['2026-12-10'])))).toBe(SHORT);
    expect(note(read(before(NOW - 44 * DAY), refused(90, ['2026-10-30'])))).toBeUndefined();
    // Days missing then are still missing after an answer that joins the last one.
    const twice = [refused(90, ['2026-12-10'], { at: NOW - DAY / 2 }), refused(90, ['2026-12-11'], { run: 3 })];
    expect(note(read(before(NOW - 44 * DAY), ...twice))).toBe(SHORT);
  });

  it('says nothing of an account held whole before, even one with no transaction that old', () => {
    const quiet = outcome(90, ['2026-10-25'], { at: NOW - MINUTE, run: 1 });
    expect(note(read(quiet, refused(90, ['2026-12-10'])))).toBeUndefined();
    expect(note(read(quiet, refused(365, ['2026-12-10'])), 365)).toBe(SHORT);
  });

  it('keeps what a renewed account held before, once its new consent refuses the period', () => {
    const renewed = [bank('Bank A', 's2', [account('a2', { name: 'A', accountId: 'wf-1' })])];
    const kept = followLoads(read(outcome(90, ['2026-10-25'], { run: 1 })), banks, renewed);
    const loads = recordLoads(kept, [refused(90, ['2026-12-10'], { uid: 'a2' })]);
    expect(limitedNote(sources(renewed, loads), 90, periodStart(90, NOW))).toBeUndefined();
  });
});

describe('loadedNote', () => {
  const banks = [bank('Bank A', 's1', [account('a'), account('b')])];
  const note = (entries: Record<string, AccountLoad>, now = NOW) => {
    const found = loadedNote(banks, loadsOf(entries), now);
    return found && formatEnglish(found);
  };

  it('says when an account last answered, and otherwise when a later reload brought nothing', () => {
    expect(note({})).toBeUndefined();
    expect(note({ a: failed({ cause: 'bank' }) })).toBeUndefined();
    expect(note({ a: fetched(), b: fetched([], { at: NOW - MINUTE }) })).toBe('Loaded at 11:40');
    expect(note({ a: { ...fetched(), ...failed({ cause: 'bank' }, { at: NOW + 1 }) } })).toBe('List from 11:40');
    // One reload, whose accounts answer in any order.
    expect(note({ a: fetched(), b: failed({ cause: 'bank' }, { at: NOW + 1, run: 1 }) })).toBe('Loaded at 11:40');
  });

  it('gives the day too once the time alone could be another day’s', () => {
    const later = NOW + 86_400_000;
    expect(note({ a: fetched() }, later)).toBe('Loaded on 2026-12-15 at 11:40');
    expect(note({ a: { ...fetched(), ...failed({ cause: 'bank' }, { at: later }) } }, later)).toBe(
      'List from 2026-12-15 at 11:40',
    );
  });
});

describe('an account whose Wealthfolio account is archived or deleted', () => {
  const list = (absent?: LinkedAccount['absent']) => [
    bank('Bank A', 's1', [
      account('a', { ...(absent !== 'deleted' && { accountId: 'wf-1' }), ...(absent && { absent }) }),
      account('b', { accountId: 'wf-2' }),
    ]),
  ];
  const loads = loadsOf({ a: { ...fetched([tx('1', '2026-12-10')]), ...failed({ cause: 'bank' }) }, b: fetched() });
  const note = (connections: Connection[], names = NAMES) => {
    const found = absentNote({ connections, names });
    return found && formatEnglish(found);
  };

  it.each(['archived', 'unknown'] as const)('has no line, option, alert nor call to its bank when %s', (absent) => {
    const connections = list(absent);
    const told = sources(connections, loads, { 'wf-1': [], 'wf-2': [] });
    expect(entryItems(told, '2026-11-15')).toEqual([]);
    expect(accountOptions(connections, NAMES).map((o) => o.uid)).toEqual(['b']);
    expect(reloadAlerts(told, 30, NOW)).toEqual([]);
    expect(toAsk(connections, new Map(), 30, { now: NOW, entering: true })).toEqual(['b']);
  });

  it('is one to link once deleted, with its lines', () => {
    const connections = list('deleted');
    const items = entryItems(sources(connections, loads, { 'wf-2': [] }), '2026-11-15');
    expect(items.map((i) => [i.ref, i.reason, i.accountId])).toEqual([['1', 'notLinked', undefined]]);
    expect(accountOptions(connections, NAMES).map((o) => o.uid)).toEqual(['a', 'b']);
    expect(toAsk(connections, new Map(), 30, { now: NOW, entering: true })).toEqual(['a', 'b']);
    expect(note(connections)).toBeUndefined();
  });

  it('keeps what its bank gave, for when the account is restored', () => {
    const away = followLoads(loads, list(), list('archived'));
    expect(followLoads(away, list('archived'), list()).get('a')).toEqual(loads.get('a'));
    const renewed = [bank('Bank A', 's2', [account('a2', { name: 'A', accountId: 'wf-1', absent: 'archived' })])];
    expect(followLoads(loads, list(), renewed).get('a2')!.fetched!.transactions).toHaveLength(1);
  });

  it('is named by the page, bank by bank, archived first, apart from one not found', () => {
    expect(note(list())).toBeUndefined();
    expect(note(list('archived'))).toBe('Transactions not shown, account archived in Wealthfolio: Bank A (Main).');
    expect(note(list('unknown'), new Map())).toBe(
      'Transactions not shown, account not found in Wealthfolio: Bank A (A).',
    );
    const both = [
      bank('Bank A', 's1', [account('a', { accountId: 'wf-1', absent: 'archived' })]),
      bank('Bank B', 's2', [
        account('b', { accountId: 'wf-2', absent: 'archived' }),
        account('c', { accountId: 'wf-3', absent: 'unknown' }),
      ]),
    ];
    expect(note(both)).toBe(
      'Transactions not shown, accounts archived in Wealthfolio: Bank A (Main) and Bank B (Card). ' +
        'Transactions not shown, account not found in Wealthfolio: Bank B (C).',
    );
  });
});
