import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import { wealthfolio } from '../test-utils/wealthfolio';
import { inAccountTurn } from './account-turn';
import { LEGACY_SOURCE_PREFIX } from './addon-id';
import type { FailureCause } from './api-problem';
import type { BankTransaction } from './bank-transaction';
import {
  ApiError,
  HostNotApprovedError,
  TransactionsPeriodError,
  UnreachableError,
  type TransactionsOptions,
} from './client';
import { msg } from './message';
import type { Connection, LinkedAccount } from './state';
import { recordSyncs, syncConnection, type SyncDeps } from './sync';

const LONGEST = { strategy: 'longest' };
const since = (dateFrom: string) => ({ strategy: 'default', dateFrom });

let made = 0;
const tx = (day: string, more: Partial<BankTransaction> = {}): BankTransaction => ({
  entry_reference: `R${made++}`,
  transaction_amount: { amount: '10.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: day,
  remittance_information: ['SHOP'],
  ...more,
});
const amount = (value: string) => ({ transaction_amount: { amount: value, currency: 'EUR' } });
/** So old that the history always goes back past the recent period. */
const OLD = tx('2026-01-05', amount('99.00'));

const refusedPeriod = () =>
  new TransactionsPeriodError({ status: 422, method: 'GET', path: '/x', apiMessage: 'Wrong transactions period' });

/** One bank account and the Wealthfolio account it feeds, synced day after day, each sync recorded as the addon does. */
function world(list: unknown[], account: Partial<LinkedAccount> = {}) {
  const host = wealthfolio();
  const asked: TransactionsOptions[] = [];
  const bank = {
    list,
    /** What the bank does before it answers a request. */
    before: (_options: TransactionsOptions): void | Promise<void> => {},
    gives: (one: unknown, from: string) => ((one as BankTransaction).booking_date ?? from) >= from,
  };
  let connections: Connection[] = [
    {
      sessionId: 's',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01T00:00:00Z',
      accounts: [{ uid: 'u', name: 'A', currency: 'EUR', accountId: 'wf', ...account }],
    },
  ];
  const deps: SyncDeps = {
    getTransactions: async (_uid, options) => {
      asked.push(options);
      await bank.before(options);
      return bank.list.filter((one) => !options.dateFrom || bank.gives(one, options.dateFrom));
    },
    getActivities: host.getActivities,
    checkImport: async (rows) => rows,
    importActivities: host.importActivities,
    today: () => '',
  };

  const sync = async (day: string, recent: boolean) => {
    const moment = Date.parse(`${day}T08:00:00Z`);
    const run = { ...deps, today: () => day, now: () => moment };
    const { outcomes, reports } = await syncConnection(connections[0], run, undefined, recent);
    connections = recordSyncs(connections, outcomes);
    return { ...reports[0], asked: asked.splice(0) };
  };
  return {
    host,
    bank,
    deps,
    account: () => connections[0].accounts[0],
    change: (patch: Partial<LinkedAccount>) => {
      connections = [{ ...connections[0], accounts: [{ ...connections[0].accounts[0], ...patch }] }];
    },
    auto: (day: string) => sync(day, true),
    manual: (day: string) => sync(day, false),
    /** The day and the amount of each activity. */
    holds: () => host.held.map((h) => `${h.date.slice(0, 10)} ${h.amount}`).sort(),
  };
}

describe('a sync that may ask for the recent transactions alone', () => {
  it('reads the whole history first, then sixty days before the last sync, and imports what is new', async () => {
    const w = world([OLD, tx('2026-11-20')]);
    expect(await w.auto('2026-11-26')).toMatchObject({ asked: [LONGEST], imported: 2 });

    w.bank.list.push(tx('2026-11-27'));
    const second = await w.auto('2026-11-27');
    expect(second).toMatchObject({ asked: [since('2026-09-27')], fetched: 2, imported: 1, duplicates: 1 });
    expect(second).not.toHaveProperty('limited');
    expect((await w.auto('2026-11-28')).asked).toEqual([since('2026-09-28')]);
  });

  it('reads the whole history whenever it is not told that it may not, as for a manual sync', async () => {
    const w = world([OLD]);
    await w.manual('2026-11-26');
    expect((await w.manual('2026-11-27')).asked).toEqual([LONGEST]);
    expect((await w.auto('2026-11-28')).asked).toEqual([since('2026-09-28')]);
  });

  it('brings back within a week a transaction the bank gave long after its day', async () => {
    const w = world([OLD]);
    await w.auto('2026-11-20');
    w.bank.list.push(tx('2026-08-01', amount('42.00')));
    for (const day of ['2026-11-21', '2026-11-24', '2026-11-26']) expect((await w.auto(day)).imported).toBe(0);
    expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], imported: 1 });
    expect(w.holds()).toEqual(['2026-01-05 99', '2026-08-01 42']);
  });

  it('reads the whole history after a long time without a sync, as after a pause', async () => {
    const w = world([OLD]);
    await w.auto('2026-08-01');
    w.bank.list.push(tx('2026-08-20'));
    expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], imported: 1 });
  });

  it('keeps the day the sync started, whatever the time it takes', async () => {
    const w = world([OLD]);
    const days = ['2026-11-26', '2026-11-27', '2026-11-27'];
    const { outcomes } = await syncConnection(
      { sessionId: 's', aspsp: { name: 'Bank', country: 'FR' }, validUntil: '2027-06-01', accounts: [w.account()] },
      { ...w.deps, now: () => 1, today: () => days.shift()! },
      undefined,
      true,
    );
    const [connection] = recordSyncs(
      [{ sessionId: 's', aspsp: { name: 'Bank', country: 'FR' }, validUntil: '2027-06-01', accounts: [w.account()] }],
      outcomes,
    );
    expect(connection.accounts[0]).toMatchObject({ lastSyncedOn: '2026-11-26', wholeRead: { on: '2026-11-26' } });
  });

  describe('a shorter request in vain', () => {
    const answer = (status: number, apiMessage: string, apiCode?: string) =>
      new ApiError({ status, method: 'GET', path: '/x', apiMessage, apiCode });
    /** The bank answers `error` to a request with a first day. */
    const refusesDays = (error: Error) => (options: TransactionsOptions) => {
      if (options.dateFrom) throw error;
    };

    it.each([
      ['refuses the period', refusedPeriod()],
      ['answers an error', answer(400, 'Error interacting with ASPSP', 'ASPSP_ERROR')],
      ['answers an error nothing explains', answer(422, 'Wrong request parameters')],
      ['is down for it', answer(502, 'Bad gateway')],
      ['never answers it', new UnreachableError(msg('errors.unreachable'))],
    ])('gives the whole history in the same sync when the bank %s, then waits a week', async (_what, error) => {
      const w = world([OLD]);
      await w.auto('2026-11-18');
      w.bank.before = refusesDays(error);
      w.bank.list.push(tx('2026-08-01'));
      const done = await w.auto('2026-11-19');
      expect(done).toMatchObject({ asked: [since('2026-09-19'), LONGEST], imported: 1 });
      expect(done).not.toHaveProperty('failure');
      expect(done).not.toHaveProperty('limited');

      for (const day of ['2026-11-20', '2026-11-23', '2026-11-25']) {
        expect((await w.auto(day)).asked).toEqual([LONGEST]);
      }
      expect((await w.auto('2026-11-26')).asked).toEqual([since('2026-09-26'), LONGEST]);
    });

    it('is a limited history only when the bank refuses the longest one too', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-26');
      w.bank.before = ({ strategy }) => {
        if (strategy) throw refusedPeriod();
      };
      expect(await w.auto('2026-11-27')).toMatchObject({
        asked: [since('2026-09-27'), LONGEST, {}],
        limited: true,
      });
    });

    it('is not tried again when the bank refuses any call, nor when it was not asked', async () => {
      const errors = [
        answer(429, 'Too many requests'),
        answer(401, 'Session is closed'),
        new HostNotApprovedError('api.enablebanking.com'),
      ];
      for (const error of errors) {
        const w = world([OLD]);
        await w.auto('2026-11-26');
        w.bank.before = refusesDays(error);
        const done = await w.auto('2026-11-27');
        expect(done.asked).toEqual([since('2026-09-27')]);
        expect(done.failure).toBeDefined();
        expect(w.account()).toMatchObject({ lastSyncedOn: '2026-11-26', wholeRead: { on: '2026-11-26' } });
        w.bank.before = () => {};
        expect((await w.auto('2026-11-28')).asked).toEqual([since('2026-09-27')]);
      }
    });

    it('is not sent again when the bank then refuses the whole history, for its limit of reads', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-25');
      w.bank.before = ({ dateFrom }) => {
        throw dateFrom ? answer(400, 'Error interacting with ASPSP', 'ASPSP_ERROR') : answer(429, 'Too many requests');
      };
      expect(await w.auto('2026-11-26')).toMatchObject({ asked: [since('2026-09-26'), LONGEST], failure: {} });
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], failure: {} });
      w.bank.before = () => {};
      expect((await w.auto('2026-11-28')).asked).toEqual([LONGEST]);
    });

    it('is not sent again while the bank is down for every request', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-25');
      w.bank.before = () => {
        throw answer(400, 'Error interacting with ASPSP', 'ASPSP_ERROR');
      };
      expect(await w.auto('2026-11-26')).toMatchObject({ asked: [since('2026-09-26'), LONGEST], failure: {} });
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], failure: {} });
      w.bank.before = () => {};
      expect((await w.auto('2026-11-28')).asked).toEqual([LONGEST]);
      expect((await w.auto('2026-11-29')).asked).toEqual([since('2026-09-29')]);
    });
  });

  describe('transactions left out', () => {
    it('are read again with the whole history until none is', async () => {
      const broken = { ...tx('2026-03-01'), transaction_amount: null };
      const w = world([OLD, broken]);
      await w.auto('2026-11-25');
      expect((await w.auto('2026-11-26')).asked).toEqual([LONGEST]);

      w.bank.list = [OLD, { ...broken, ...amount('12.00') }];
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], imported: 1 });
      expect((await w.auto('2026-11-28')).asked).toEqual([since('2026-09-28')]);
    });

    it('make the next sync read everything when a short one met them', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-25');
      w.bank.list.push({ ...tx('2026-11-26'), transaction_amount: null });
      expect((await w.auto('2026-11-26')).asked).toEqual([since('2026-09-26')]);
      expect((await w.auto('2026-11-27')).asked).toEqual([LONGEST]);
    });

    it('count as well when Wealthfolio refused them', async () => {
      const w = world([OLD]);
      w.deps.importActivities = async (rows: ActivityImport[]) => ({
        summary: { imported: rows.length, duplicates: 0, skipped: 1, success: true },
      });
      await w.auto('2026-11-26');
      w.deps.importActivities = w.host.importActivities;
      expect((await w.auto('2026-11-27')).asked).toEqual([LONGEST]);
      expect((await w.auto('2026-11-28')).asked).toEqual([since('2026-09-28')]);
    });

    it('are not forgotten when another failure follows a whole import Wealthfolio refused', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-24');
      w.bank.list.push(tx('2026-08-20', amount('42.00')));
      w.deps.importActivities = async () => ({
        summary: { imported: 0, duplicates: 0, skipped: 0, success: false },
      });
      expect((await w.manual('2026-11-25')).failure).toBeDefined();
      w.deps.importActivities = w.host.importActivities;
      w.bank.before = () => {
        throw new ApiError({ status: 429, method: 'GET', path: '/x', apiMessage: 'Too many requests' });
      };
      expect((await w.auto('2026-11-26')).failure).toBeDefined();
      w.bank.before = () => {};
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], imported: 1 });
    });
  });

  describe('the start date', () => {
    it('brings back what it left out once it moves back, however old', async () => {
      const w = world([OLD, tx('2026-03-01'), tx('2026-11-20')], { importFrom: '2026-11-01' });
      expect((await w.auto('2026-11-25')).imported).toBe(1);
      expect((await w.auto('2026-11-26')).asked).toEqual([since('2026-09-26')]);
      w.change({ importFrom: '2026-02-01' });
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [LONGEST], imported: 1 });
      w.change({ importFrom: undefined });
      expect(await w.auto('2026-11-28')).toMatchObject({ asked: [LONGEST], imported: 1 });
      expect((await w.auto('2026-11-29')).asked).toEqual([since('2026-09-29')]);
    });

    it('brings back what came while it was later, once a short sync had used it', async () => {
      const w = world([OLD]);
      await w.auto('2026-11-24');
      w.change({ importFrom: '2026-11-25' });
      w.bank.list.push(tx('2026-08-10'));
      expect((await w.auto('2026-11-25')).asked).toEqual([since('2026-09-25')]);
      w.change({ importFrom: undefined });
      expect(await w.auto('2026-11-26')).toMatchObject({ asked: [LONGEST], imported: 1 });
    });
  });

  describe('a doubt only the whole history lifts', () => {
    // The bank gives the reference P to several transactions.
    const P = (day: string, value: string) => tx(day, { entry_reference: 'P', ...amount(value) });

    it('imports nothing twice when the bank moved the day of the only recent transaction', async () => {
      const w = world([OLD, P('2026-02-01', '5.00'), P('2026-11-20', '10.00')]);
      await w.auto('2026-11-26');
      w.bank.list = [OLD, P('2026-02-01', '5.00'), P('2026-11-27', '10.00')];
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27'), LONGEST], imported: 0 });
      expect(w.holds()).toHaveLength(3);
    });

    it('takes no new transaction for the one just before the period, which the bank was not asked for', async () => {
      const w = world([OLD, P('2026-09-20', '10.00')]);
      await w.auto('2026-11-26');
      w.bank.list.push(P('2026-09-28', '10.00'));
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27'), LONGEST], imported: 1 });
      expect(w.holds()).toHaveLength(3);
    });

    it('asks nothing more for a day the bank corrected within the period', async () => {
      const w = world([OLD, P('2026-02-01', '5.00'), P('2026-10-20', '10.00'), P('2026-10-01', '7.00')]);
      await w.auto('2026-11-26');
      w.bank.list = [OLD, P('2026-02-01', '5.00'), P('2026-10-24', '10.00'), P('2026-10-01', '7.00')];
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27')], imported: 0 });
    });

    it('asks nothing more for a transaction the start date leaves out', async () => {
      const w = world([OLD, P('2026-02-01', '5.00'), P('2026-11-20', '10.00')]);
      await w.auto('2026-11-26');
      w.change({ importFrom: '2026-12-01' });
      w.bank.list = [OLD, P('2026-02-01', '5.00'), P('2026-11-27', '10.00')];
      for (const day of ['2026-11-27', '2026-11-28']) expect((await w.auto(day)).asked).toHaveLength(1);
    });

    /** An activity of the reference P that a former version imported, which kept nothing of the bank. */
    const former = (day: string, value: string) => ({
      id: 'former',
      accountId: 'wf',
      sourceRecordId: `${LEGACY_SOURCE_PREFIX}P`,
      date: `${day}T12:00:00+00:00`,
      amount: value,
      activityType: 'WITHDRAWAL',
    });

    it.each([
      ['5.00', '2026-11-27', 'another day'],
      ['30.00', '2026-11-27', 'another day and amount'],
    ])('loses no transaction of %s to an activity that kept nothing of the bank, on %s, %s', async (value, day) => {
      const w = world([OLD, P('2026-02-01', '5.00')]);
      w.host.held.push(former('2026-02-01', '5'));
      expect((await w.auto('2026-11-26')).imported).toBe(1);
      w.bank.list.push(P(day, value));
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27'), LONGEST], imported: 1 });
      expect(w.holds()).toHaveLength(3);
      expect((await w.auto('2026-11-28')).asked).toEqual([LONGEST]);
      expect((await w.auto('2026-12-04')).asked).toEqual([since('2026-09-29')]);
    });

    it('asks the bank twice once a week alone for such an activity the user changed', async () => {
      const w = world([OLD, P('2026-11-10', '5.00')]);
      w.host.held.push(former('2026-11-10', '12'));
      await w.auto('2026-11-19');
      const asked = [];
      for (let day = 20; day < 30; day++) asked.push((await w.auto(`2026-11-${day}`)).asked.length);
      expect(asked).toEqual([2, 1, 1, 1, 1, 1, 1, 2, 1, 1]);
    });

    it('loses none to such an activity of the same day either, whose transaction the bank leaves out', async () => {
      const first = P('2026-09-27', '5.00');
      const w = world([OLD, first]);
      w.host.held.push(former('2026-09-27', '5'));
      await w.auto('2026-11-26');
      w.bank.gives = (one, from) => one !== first && ((one as BankTransaction).booking_date ?? '') >= from;
      w.bank.list.push(P('2026-09-27', '30.00'));
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27'), LONGEST], imported: 1 });
    });

    it('asks nothing more for such an activity while it is still like its transaction', async () => {
      const w = world([OLD, P('2026-11-20', '5.00')]);
      w.host.held.push(former('2026-11-20', '5'));
      await w.auto('2026-11-26');
      expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27')], imported: 0 });
    });

    it('asks the bank out of the turn of its account, and reads the activities again after', async () => {
      const w = world([OLD, P('2026-02-01', '5.00'), P('2026-11-20', '10.00')]);
      await w.auto('2026-11-26');
      const late = tx('2026-11-27', amount('77.00'));
      w.bank.list = [OLD, P('2026-02-01', '5.00'), P('2026-11-27', '10.00'), late];
      w.bank.before = async ({ strategy }) => {
        if (strategy !== 'longest') return;
        // Another import into the same account, which waits for good if the sync holds its turn.
        await inAccountTurn('wf', () =>
          w.host.importActivities([
            { accountId: 'wf', sourceRecordId: late.entry_reference, date: '2026-11-27', amount: 77 } as never,
          ]),
        );
      };
      expect(await w.auto('2026-11-27')).toMatchObject({ imported: 0 });
      expect(w.holds()).toHaveLength(4);
    }, 2000);
  });

  it('imports nothing twice without references, though the bank filters on another date than the one shown', async () => {
    const bare = { entry_reference: undefined };
    const [first, second] = [tx('2026-09-27', bare), tx('2026-09-27', bare)];
    const w = world([OLD, first, second, tx('2026-11-20', bare)]);
    expect((await w.auto('2026-11-26')).imported).toBe(4);
    w.bank.gives = (one, from) => one !== first && ((one as BankTransaction).booking_date ?? '') >= from;
    expect(await w.auto('2026-11-27')).toMatchObject({ asked: [since('2026-09-27')], fetched: 2, imported: 0 });
    expect(w.holds()).toHaveLength(4);
  });

  it('brings an activity the user deleted back as before, at once when recent and within a week when old', async () => {
    const w = world([OLD, tx('2026-11-20')]);
    await w.auto('2026-11-24');
    w.host.held.length = 0;
    expect((await w.auto('2026-11-25')).imported).toBe(1);
    expect((await w.auto('2026-12-01')).imported).toBe(1);
  });
});

describe('what a sync leaves of the whole history it read', () => {
  const list = (account: Partial<LinkedAccount>): Connection[] => [
    {
      sessionId: 's',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2027-06-01',
      accounts: [{ uid: 'u', name: 'A', currency: 'EUR', accountId: 'wf', ...account }],
    },
  ];
  const read = { on: '2026-11-25', at: 5, since: '2026-01-05' };
  const synced = { lastSyncedOn: '2026-11-26', lastSyncedAt: 5, lastResult: { at: 5, accountId: 'wf', imported: 0 } };
  const short = (at: number, importFrom?: string) => ({
    sessionId: 's',
    uid: 'u',
    lastSyncedOn: '2026-11-27',
    result: { at, accountId: 'wf', imported: 0 },
    read: { on: '2026-11-27', whole: false, ...(importFrom && { importFrom }) },
  });
  const failure = (cause: FailureCause) => ({ at: 9, accountId: 'wf', failure: { cause } });
  const after = (account: Partial<LinkedAccount>, outcome: Parameters<typeof recordSyncs>[1][number]) =>
    recordSyncs(list(account), [outcome])[0].accounts[0].wholeRead;

  it('holds through a short sync, with the latest start date used', () => {
    expect(after({ ...synced, wholeRead: read }, short(9))).toEqual({ ...read, at: 9 });
    const started = after({ ...synced, wholeRead: read }, short(9, '2026-11-01'));
    expect(started).toEqual({ ...read, at: 9, from: '2026-11-01' });
    const former = { ...read, from: '2026-11-01' };
    expect(after({ ...synced, wholeRead: former }, short(9, '2026-10-01'))).toEqual({ ...former, at: 9 });
  });

  it('is not made up by a short sync that ends after it was forgotten, or after an older version synced', () => {
    expect(after(synced, short(9))).toBeUndefined();
    expect(after({ ...synced, lastSyncedAt: 7, wholeRead: read }, short(9))).toBeUndefined();
  });

  it('is forgotten with the last sync of an account linked before', () => {
    const moved = { ...synced, lastResult: { at: 5, accountId: 'former', imported: 0 }, wholeRead: read };
    expect(after(moved, { sessionId: 's', uid: 'u', result: failure('rateLimit') })).toBeUndefined();
  });

  it('holds through the failures that say nothing of the period, and through no other', () => {
    const failed = (cause: FailureCause) =>
      after({ ...synced, wholeRead: read }, { sessionId: 's', uid: 'u', result: failure(cause) });
    for (const cause of ['credentials', 'consent', 'rateLimit', 'hostNotApproved'] as const) {
      expect(failed(cause)).toEqual(read);
    }
    for (const cause of ['bank', 'unavailable', 'unreachable', 'period', 'rejected', 'other'] as const) {
      expect(failed(cause)).toBeUndefined();
    }
  });

  it('holds no longer once a sync left transactions out', () => {
    expect(after({ ...synced, wholeRead: read }, { ...short(9), read: undefined })).toBeUndefined();
  });
});
