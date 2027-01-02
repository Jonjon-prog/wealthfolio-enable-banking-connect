import { describe, expect, it } from 'vitest';
import { LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import type { BankTransaction } from './bank-transaction';
import { identify, legacyRefs } from './record-id';
import type { Connection, LinkedAccount } from './state';
import { recordSyncs, syncConnection } from './sync';
import { foreign as foreignIn, former as formerIn, wealthfolio, type Held } from '../test-utils/wealthfolio';

const tx = (ref: string | null, amount: string, day: string, more: Partial<BankTransaction> = {}): BankTransaction => ({
  entry_reference: ref,
  transaction_amount: { amount, currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: day,
  remittance_information: [`TEXT ${amount} ${day}`],
  ...more,
});

function start(accounts: Array<Partial<LinkedAccount>> = [{}]) {
  const host = wealthfolio();
  let connection: Connection = {
    sessionId: 's1',
    aspsp: { name: 'Example Bank', country: 'FR' },
    validUntil: '2027-06-01T00:00:00Z',
    accounts: accounts.map((more, i) => ({
      uid: `u${i + 1}`,
      name: `Account ${i + 1}`,
      currency: 'EUR',
      accountId: 'wf-1',
      ...more,
    })),
  };
  let today = '2026-12-15';
  /** A sync of the accounts that have an answer, on the day of `on`: the counts it reports. */
  const sync = async (...answers: Array<BankTransaction[] | undefined>) => {
    const asked = connection.accounts.map((a, i) => ({ ...a, syncEnabled: answers[i] !== undefined }));
    const { reports, outcomes } = await syncConnection(
      { ...connection, accounts: asked },
      {
        getTransactions: async (uid) => answers[Number(uid.slice(1)) - 1] ?? [],
        getActivities: host.getActivities,
        checkImport: async (rows) => rows,
        importActivities: host.importActivities,
        today: () => today,
        now: () => Date.parse(`${today}T12:00:00Z`),
      },
    );
    connection = recordSyncs([connection], outcomes)[0]!;
    const failure = reports.find((r) => r.failure)?.failure;
    if (failure) throw new Error(JSON.stringify(failure));
    return reports.map((r) => [r.imported, r.duplicates]);
  };
  const kept = (h: Held) =>
    (h.metadata?.addons as Record<string, { raw: BankTransaction }> | undefined)?.['enable-banking-connect']?.raw;
  /** What Wealthfolio holds, by the text of the bank: each id, so a transaction held twice shows twice. */
  const holds = () =>
    host.held.map((h) => [h.sourceRecordId.replace(SOURCE_PREFIX, ''), kept(h)?.transaction_amount.amount ?? h.amount]);
  /** The day of the next syncs. */
  const on = (day: string) => {
    today = day;
    return { sync };
  };
  /** The words of the bank each activity kept. */
  const texts = () => host.held.flatMap((h) => kept(h)?.remittance_information ?? []);
  /** The day of each activity, as Wealthfolio stores it. */
  const daysHeld = () => host.held.map(({ date }) => date.slice(0, 10)).sort();
  return { ...host, sync, on, holds, texts, daysHeld };
}

const A = tx('R', '10.00', '2026-12-01');
const B = tx('R', '20.00', '2026-12-05');
const C = tx('R', '30.00', '2026-12-08');
const D = tx('R', '40.00', '2026-12-09');

describe('a reference the bank repeats, from one sync to the next', () => {
  it('imports the new transaction the bank sends first, and not the former one again', async () => {
    const { sync, holds } = start();
    expect(await sync([A])).toEqual([[1, 0]]);
    expect(await sync([B, A])).toEqual([[1, 1]]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R#1', '20.00'],
    ]);
    expect(await sync([B, A])).toEqual([[0, 2]]);
  });

  it('imports the new transaction the bank sends alone', async () => {
    const { sync, holds } = start();
    await sync([A]);
    expect(await sync([B])).toEqual([[1, 0]]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R#1', '20.00'],
    ]);
  });

  it.each([
    ['the oldest first', [A], [A, B], [A, B, C, D]],
    ['the newest first', [A], [B, A], [D, C, B, A]],
    ['in an order that changes', [A, B], [B, C, A], [C, A, D, B]],
    ['in part', [A, B], [C, B], [D]],
  ])('holds each one once when the bank sends them %s', async (_order, ...answers) => {
    const { sync, holds } = start();
    for (const answer of answers) await sync(answer);
    expect(
      holds()
        .map(([, amount]) => amount)
        .sort(),
    ).toEqual(['10.00', '20.00', '30.00', '40.00']);
    expect(new Set(holds().map(([id]) => id)).size).toBe(4);
    for (const answer of answers) expect(await sync(answer)).toEqual([[0, answer.length]]);
  });

  it('gives a first sync the ids it always had', async () => {
    const { sync, holds } = start();
    const bare = tx(null, '5.00', '2026-12-02');
    await sync([C, bare, A, { ...bare }, B, tx('S', '6.00', '2026-12-03')]);
    expect(holds()).toEqual([
      ['R', '30.00'],
      ['h:2026-12-02|DBIT|5.00|EUR||TEXT 5.00 2026-12-02#0', '5.00'],
      ['R#1', '10.00'],
      ['h:2026-12-02|DBIT|5.00|EUR||TEXT 5.00 2026-12-02#1', '5.00'],
      ['R#2', '20.00'],
      ['S', '6.00'],
    ]);
  });

  it('applies the start date once each one has its id', async () => {
    const { sync, holds } = start([{ importFrom: '2026-12-04' }]);
    expect(await sync([A, B])).toEqual([[1, 0]]);
    expect(holds()).toEqual([['R#1', '20.00']]);
    expect(await sync([C, B, A])).toEqual([[1, 1]]);
    expect(holds()).toHaveLength(2);
  });

  it('adds nothing more where an earlier version imported one twice, and brings back the one it lost', async () => {
    const { sync, holds, held } = start();
    await sync([A]);
    // As versions up to 2.0 left it: A again under the second number, B taken for A.
    held.push({ ...held[0], id: 'act-twice', sourceRecordId: `${SOURCE_PREFIX}R#1` });
    expect(await sync([A])).toEqual([[0, 1]]);
    expect(await sync([B, A])).toEqual([[1, 1]]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R#1', '10.00'],
      ['R#2', '20.00'],
    ]);
    expect(await sync([B, A])).toEqual([[0, 2]]);
  });

  it('gives the new ones the numbers left free, in the order of the bank', async () => {
    const { sync, holds, held } = start();
    await sync([A]);
    held.push({ ...held[0]!, id: 'act-3', sourceRecordId: `${SOURCE_PREFIX}R#2` });
    await sync([D, C, B, A]);
    expect(holds().slice(2)).toEqual([
      ['R#1', '40.00'],
      ['R#3', '30.00'],
      ['R#4', '20.00'],
    ]);
  });
});

describe('two purchases in the same shop on the same day', () => {
  const shop = (ref: string | null, amount = '3.80') =>
    tx(ref, amount, '2026-12-05', { remittance_information: ['CB BOULANGERIE'], creditor: { name: 'Boulangerie' } });

  it.each([
    ['under two references', shop('111'), shop('222')],
    ['without a reference', shop(null), shop(null)],
    ['without a reference, of two amounts', shop(null), shop(null, '4.20')],
    ['under one reference', shop('111'), shop('111')],
  ])('are both imported, once, %s', async (_name, one, two) => {
    const together = start();
    expect(await together.sync([one, two])).toEqual([[2, 0]]);
    expect(await together.sync([two, one])).toEqual([[0, 2]]);

    for (const both of [
      [one, two],
      [two, one],
    ]) {
      const { sync, holds } = start();
      await sync([one]);
      expect(await sync(both)).toEqual([[1, 1]]);
      expect(await sync(both)).toEqual([[0, 2]]);
      expect(holds()).toHaveLength(2);
    }
  });
});

describe('two transactions of one reference, on one day and of one amount', () => {
  const ticket = tx('R', '2.10', '2026-12-05', { remittance_information: ['CARD PAYMENT CITY TRANSIT'] });
  const coffee = tx('R', '2.10', '2026-12-05', { remittance_information: ['CARD PAYMENT COFFEE CORNER'] });

  it.each([
    ['the newest first', [coffee, ticket]],
    ['the oldest first', [ticket, coffee]],
  ])('are told apart by the words of the bank when it sends %s', async (_name, both) => {
    const { sync, texts } = start();
    await sync([ticket]);
    expect(await sync(both)).toEqual([[1, 1]]);
    expect(await sync(both)).toEqual([[0, 2]]);
    expect(texts()).toEqual(['CARD PAYMENT CITY TRANSIT', 'CARD PAYMENT COFFEE CORNER']);
  });

  it('are still the same ones when the bank words them otherwise later', async () => {
    const { sync, holds } = start();
    await sync([ticket, coffee]);
    const reworded = [ticket, coffee].map((t) => ({ ...t, remittance_information: ['CARD PAYMENT'] }));
    expect(await sync(reworded)).toEqual([[0, 2]]);
    expect(holds()).toHaveLength(2);
  });

  it('have their words read once each, however many activities hold their reference', () => {
    let reads = 0;
    const counted = Array.from({ length: 30 }, (_, i): BankTransaction => {
      const own = tx('R', '2.10', '2026-12-05');
      return Object.defineProperty(own, 'remittance_information', {
        enumerable: true,
        get: () => {
          reads++;
          return [`CARD PAYMENT ${i}`];
        },
      });
    });
    const readsFor = (held: number) => {
      const activities = Array.from({ length: held }, (_, i) => ({
        id: `a${i}`,
        sourceRecordId: `${SOURCE_PREFIX}R#${i}`,
        metadata: {
          addons: {
            'enable-banking-connect': {
              raw: tx('R', '2.10', '2026-12-05', { remittance_information: [`OTHER ${i}`] }),
            },
          },
        },
      }));
      reads = 0;
      identify(counted, activities);
      return reads;
    };
    expect(readsFor(1)).toBe(30);
    expect(readsFor(30)).toBe(30);
  });
});

describe('what the user did in Wealthfolio since', () => {
  it('imports a deleted activity again, once and under its own id', async () => {
    for (const answer of [
      [A, B],
      [B, A],
    ]) {
      const { sync, holds, held } = start();
      await sync([A, B]);
      held.splice(0, 1);
      expect(await sync(answer)).toEqual([[1, 1]]);
      expect(holds()).toEqual([
        ['R#1', '20.00'],
        ['R', '10.00'],
      ]);
      expect(await sync(answer)).toEqual([[0, 2]]);
    }
  });

  it('imports nothing again that a version up to 2.0 dated at noon', async () => {
    const { sync, held } = start();
    const all = [A, B, tx('S', '6.00', '2026-12-03'), tx(null, '5.00', '2026-12-02')];
    await sync(all);
    for (const h of held) h.date = `${h.date.slice(0, 10)}T12:00:00+00:00`;
    expect(await sync(all)).toEqual([[0, 4]]);
    expect(await sync([...all].reverse())).toEqual([[0, 4]]);
  });

  it('knows an activity whose amount, date and type were changed', async () => {
    const { sync, held } = start();
    await sync([A, B]);
    Object.assign(held[0], { amount: '99', date: '2026-01-01T12:00:00+00:00', activityType: 'FEE' });
    expect(await sync([C, B, A])).toEqual([[1, 2]]);
    expect(held).toHaveLength(3);
  });

  it('imports nothing more for a bank that never repeats a reference, whatever was changed', async () => {
    const { sync, held } = start();
    const all = [tx('1', '10.00', '2026-12-01'), tx('2', '10.00', '2026-12-01'), tx('3', '7.00', '2026-12-04')];
    await sync(all);
    Object.assign(held[0], { amount: '7', date: '2026-12-04T12:00:00+00:00' });
    expect(await sync(all)).toEqual([[0, 3]]);
    expect(await sync([...all].reverse())).toEqual([[0, 3]]);
    expect(await sync([all[1]])).toEqual([[0, 1]]);
  });
});

describe('a transaction the bank corrected', () => {
  const later = (day: string, amount = A.transaction_amount.amount) => tx('R', amount, day);

  it('is not imported again when its day alone moved, whether its reference is repeated or not', async () => {
    const once = start();
    await once.sync([A]);
    expect(await once.sync([later('2026-12-03')])).toEqual([[0, 1]]);

    const repeated = start();
    await repeated.sync([tx('Z', '1.00', '2026-11-01'), A, B]);
    expect(await repeated.sync([B, later('2026-12-03'), tx('Z', '1.00', '2026-11-01')])).toEqual([[0, 3]]);
  });

  it('is known again once the list no longer goes back to its former day, when a former sync saw it', async () => {
    const { on } = start();
    await on('2026-12-05').sync([A, B]);
    // The oldest of the list, then with the former day out of it for good.
    expect(await on('2026-12-06').sync([B, later('2026-12-03')])).toEqual([[0, 2]]);
    expect(await on('2026-12-07').sync([tx('Z', '1.00', '2026-12-02'), later('2026-12-03'), B])).toEqual([[1, 2]]);
    // A payment that comes back is of the day of the last sync at the earliest.
    expect(await on('2026-12-08').sync([B, later('2026-12-07')])).toEqual([[1, 1]]);
  });

  it('is a new one after a long pause, whatever else was imported, as no former sync saw it', async () => {
    const back = [later('2026-12-08'), later('2026-12-15')];
    const alone = start();
    await alone.on('2026-12-01').sync([A]);
    expect(await alone.on('2026-12-20').sync(back)).toEqual([[2, 0]]);

    // A transaction dated later than its sync.
    const ahead = start();
    await ahead.on('2026-12-01').sync([A, tx('S', '3.00', '2026-12-31')]);
    expect(await ahead.on('2026-12-20').sync(back)).toEqual([[2, 0]]);

    // Another bank account that feeds the same Wealthfolio account, and went on.
    const beside = start([{}, {}]);
    await beside.on('2026-12-01').sync([A], []);
    await beside.on('2026-12-19').sync(undefined, [tx('S', '3.00', '2026-12-19')]);
    expect(await beside.on('2026-12-20').sync(back)).toEqual([[2, 0]]);
    expect(beside.daysHeld()).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-19']);
  });

  it.each([
    ['the nearest', '2026-12-03', '2026-12-09'],
    ['the one the last sync saw, even farther', '2026-11-27', '2026-12-03'],
  ])('is %s, whichever the bank sends first', async (_which, corrected, isNew) => {
    const old = tx('Z', '1.00', '2026-11-20');
    for (const list of [
      [old, later(corrected), later(isNew)],
      [later(isNew), later(corrected), old],
    ]) {
      const { on, daysHeld } = start();
      await on('2026-12-01').sync([old, A]);
      expect(await on(isNew).sync(list)).toEqual([[1, 2]]);
      expect(daysHeld()).toEqual(['2026-11-20', '2026-12-01', isNew]);
    }
  });

  it('is another one more than ten days away', async () => {
    const { sync, holds } = start();
    await sync([A]);
    expect(await sync([later('2026-12-12')])).toEqual([[1, 0]]);
    expect(holds()).toHaveLength(2);
  });

  it('is another one while the bank still gives the former one, as for a payment that comes back', async () => {
    const { sync } = start();
    await sync([A]);
    expect(await sync([later('2026-12-03'), A])).toEqual([[1, 1]]);
    expect(await sync([A, later('2026-12-03')])).toEqual([[0, 2]]);
  });

  it('is another one under a repeated reference when the list starts after the former one', async () => {
    const { on } = start();
    await on('2026-12-05').sync([A, B]);
    expect(await on('2026-12-06').sync([B, later('2026-12-06')])).toEqual([[1, 1]]);
  });

  it('is imported beside the former one when its amount changed: a double shows, a loss does not', async () => {
    const { sync, holds } = start();
    await sync([A]);
    expect(await sync([later('2026-12-01', '12.00')])).toEqual([[1, 0]]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R#1', '12.00'],
    ]);
  });

  it('is told apart by its direction and its currency too', async () => {
    const { sync } = start();
    await sync([A]);
    const dollars = { ...A, transaction_amount: { amount: '10.00', currency: 'USD' } };
    expect(await sync([{ ...A, credit_debit_indicator: 'CRDT' }, dollars, A])).toEqual([[2, 1]]);
  });

  it('is the same one however the bank writes its amount and its day', async () => {
    const { sync } = start();
    await sync([A, B]);
    const written = (t: BankTransaction, amount: string): BankTransaction => ({
      ...t,
      transaction_amount: { amount, currency: 'EUR' },
      booking_date: `${t.booking_date}T08:00:00Z`,
    });
    expect(await sync([written(B, '20'), written(A, '-10.0')])).toEqual([[0, 2]]);
  });
});

describe('an activity that kept nothing of the bank', () => {
  const former = (id: string, amount: string, day: string): Held => ({
    id: `former-${id}`,
    accountId: 'wf-1',
    sourceRecordId: `${LEGACY_SOURCE_PREFIX}${id}`,
    date: `${day}T00:00:00+00:00`,
    amount,
    activityType: 'WITHDRAWAL',
  });

  it('is known by its reference alone when the bank gives it once, changed by the user or not', async () => {
    const { sync, held } = start();
    held.push(former('R', '99', '2026-01-01'), former('ref:S|2026-12-02|-6.00', '6', '2026-12-02'));
    expect(await sync([A, tx('S', '6.00', '2026-12-02')])).toEqual([[0, 2]]);
  });

  it('is told from the new ones under a repeated reference by its own day and amount', async () => {
    for (const id of ['R', 'ref:R|2026-12-05|-20.00']) {
      const { sync, holds, held } = start();
      held.push(former(id, '20', '2026-12-05'));
      expect(await sync([C, B, A])).toEqual([[2, 1]]);
      expect(
        holds()
          .slice(1)
          .map(([, amount]) => amount),
      ).toEqual(['30.00', '10.00']);
      expect(await sync([A, B, C])).toEqual([[0, 3]]);
    }
  });

  it('is the oldest one left when the user changed it', async () => {
    const { sync, holds, held } = start();
    held.push(former('R', '99', '2026-01-01'));
    expect(await sync([B, A])).toEqual([[1, 1]]);
    expect(holds()[1]).toEqual(['R#1', '20.00']);
  });

  it('counts each activity of the other addon, which stores one id per transaction', async () => {
    const { sync, held } = start();
    held.push(former('ref:R|2026-12-01|-10.00', '10', '2026-12-01'));
    held.push(former('ref:R|2026-12-05|-20.00', '20', '2026-12-05'));
    expect(await sync([C, B, A])).toEqual([[1, 2]]);
    expect(await sync([C, B, A])).toEqual([[0, 3]]);
  });

  it('of the other addon keeps the number the bank itself ends its reference with', async () => {
    const { sync, held, holds } = start();
    // Out of the history now, and no second transaction of `R`.
    held.push(former('ref:R#1|2026-09-01|-99.00', '99', '2026-09-01'));
    expect(await sync([A, B])).toEqual([[2, 0]]);
    expect(holds().slice(1)).toEqual([
      ['R', '10.00'],
      ['R#2', '20.00'],
    ]);
    expect(await sync([B, A])).toEqual([[0, 2]]);
  });

  it('of this addon under its former id is still the second of a repeated reference', async () => {
    const { sync, held } = start();
    held.push(former('R', '10', '2026-12-01'), former('R#1', '20', '2026-12-05'));
    expect(await sync([B, A])).toEqual([[0, 2]]);
    expect(await sync([C, B, A])).toEqual([[1, 2]]);
    // The first one has left the history.
    expect(await sync([C, B])).toEqual([[0, 2]]);
  });

  it('is known by its id when what it kept cannot be read', async () => {
    const { sync, held } = start();
    await sync([A]);
    held[0].metadata = { addons: { 'enable-banking-connect': { raw: { entry_reference: 'R' } } } };
    expect(await sync([A])).toEqual([[0, 1]]);
  });
});

describe('an activity 1.x imported under a reference of the bank, with what the bank gave then', () => {
  const former = (raw: BankTransaction, more?: Partial<Held>) => formerIn(raw, 'wf-1', more);

  it('is not taken by a new transaction of its reference once it left the history', async () => {
    const { sync, holds, held } = start();
    held.push(former(A));
    expect(await sync([B])).toEqual([[1, 0]]);
    expect(holds()).toEqual([
      [`${LEGACY_SOURCE_PREFIX}R`, '10'],
      ['R#1', '20.00'],
    ]);
    expect(await sync([C, B])).toEqual([[1, 1]]);
    expect(await sync([B, C])).toEqual([[0, 2]]);
  });

  it('is not taken by either of two new ones', async () => {
    const { sync, holds, held } = start();
    held.push(former(A));
    expect(await sync([C, B])).toEqual([[2, 0]]);
    expect(holds().map(([id]) => id)).toEqual([`${LEGACY_SOURCE_PREFIX}R`, 'R#1', 'R#2']);
    expect(await sync([B, C])).toEqual([[0, 2]]);
  });

  it('is not taken by a new one of the same amount, for a payment that comes back', async () => {
    const { sync, held } = start();
    held.push(former(tx('R', '10.00', '2026-11-05')));
    expect(await sync([A])).toEqual([[1, 0]]);
    expect(await sync([A])).toEqual([[0, 1]]);
  });

  const onDay = (day: string): Partial<Held> => ({ date: `${day}T00:00:00+00:00` });
  const OLDER = tx('R', '20.00', '2026-11-20');
  const SAME = tx('R', '10.00', '2026-12-05');
  it.each<[string, string, Partial<Held>, BankTransaction]>([
    ['amount', 'an older one', { amount: '99' }, OLDER],
    ['amount', 'a newer one', { amount: '99' }, B],
    ['day', 'an older one', onDay('2026-06-01'), OLDER],
    ['day', 'a newer one', onDay('2026-06-01'), B],
    ['day, now the one of the other', 'a newer one of the same amount', onDay('2026-12-05'), SAME],
  ])('is still the same after the user changed its %s, beside %s', async (_what, _other, more, other) => {
    for (const answer of [
      [A, other],
      [other, A],
    ]) {
      const activity = former(A, more);
      const lines = identify(answer, [activity], '2026-12-10');
      expect(lines.find(({ raw }) => raw === A)).toMatchObject({ id: 'R', activity });
      expect(lines.find(({ raw }) => raw === other)).not.toHaveProperty('activity');

      const { sync, held } = start();
      held.push(activity);
      expect(await sync(answer)).toEqual([[1, 1]]);
      expect(await sync(answer)).toEqual([[0, 2]]);
    }
  });

  it('leaves the transaction of another bank account to import, under the same reference', async () => {
    const { sync, held } = start([{}, {}]);
    held.push(former(A));
    expect(await sync([A], [B])).toEqual([
      [0, 1],
      [1, 0],
    ]);
    expect(await sync([A], [B])).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it('is known with the spaces the bank sets around its reference, which Wealthfolio stores without', async () => {
    const { sync, held } = start();
    const spaced = tx(' R1 ', '10.00', '2026-12-01');
    held.push(former(spaced));
    expect(held[0].sourceRecordId).toBe(`${LEGACY_SOURCE_PREFIX}R1`);
    expect(await sync([spaced])).toEqual([[0, 1]]);
  });

  it('is known on a day the bank corrected, as one of 2.0 is', async () => {
    const { sync, held } = start();
    held.push(former(A));
    expect(await sync([tx('R', '10.00', '2026-12-11')])).toEqual([[0, 1]]);
  });

  it.each([
    ['its amount', tx('R', '11.00', '2026-12-01')],
    ['its day by more than ten days', tx('R', '10.00', '2026-12-12')],
  ])('comes in again beside itself once the bank changed %s: a double shows, a loss does not', async (_name, now) => {
    const { sync, held } = start();
    held.push(former(A));
    expect(await sync([now])).toEqual([[1, 0]]);
    expect(held).toHaveLength(2);
  });

  it.each([
    ['nothing', undefined],
    ['a text that is no JSON', 'not json'],
    ['a transaction without an amount', { addons: { 'enable-banking-sync': { raw: { entry_reference: 'R' } } } }],
    ['what another addon of that id keeps', { addons: { 'enable-banking-sync': { transactionId: 'T' } } }],
  ])('is known by its id when it kept %s, by what that id tells', (_name, metadata) => {
    const held = (id: string) =>
      ({ sourceRecordId: `${LEGACY_SOURCE_PREFIX}${id}`, date: '2026-01-01', amount: '99', metadata }) as never;
    const activity = held('R');
    expect(identify([B], [activity])).toMatchObject([{ id: 'R', activity }]);
    // The one of the other addon tells a day and an amount: those of A, and not of B.
    const foreign = held('ref:R|2026-12-01|-10.00');
    expect(identify([A], [foreign])).toMatchObject([{ id: 'R', activity: foreign }]);
    expect(identify([B], [foreign])).toEqual([expect.not.objectContaining({ activity: foreign })]);
  });

  it('is known under a transaction_id the bank gives today as the reference of the same transaction', async () => {
    const { sync, held, holds } = start();
    const bare = tx(null, '10.00', '2026-12-01', { transaction_id: 'T1' });
    held.push(former(bare, { amount: '99' }));
    expect(await sync([{ ...bare, entry_reference: 'T1' }])).toEqual([[0, 1]]);
    expect(holds()).toEqual([[`${LEGACY_SOURCE_PREFIX}T1`, '99']]);
  });
});

describe('an activity the other addon imported, whose id tells the day and the amount the bank gave', () => {
  const foreign = (raw: BankTransaction, more?: Partial<Held>) => foreignIn(raw, 'wf-1', more);
  const amounts = (holds: Array<Array<string | undefined>>) => holds.map(([, amount]) => amount);

  it.each([
    ['the same amount', '100.00'],
    ['another amount', '120.00'],
  ])('does not take the payment of the year after, of %s', async (_name, amount) => {
    const { sync, held, holds } = start();
    held.push(foreign(tx('R', '100.00', '2026-01-05')));
    const now = tx('R', amount, '2027-01-05');
    expect(await sync([tx('OTHER', '3.00', '2026-10-15'), now])).toEqual([[2, 0]]);
    expect(holds()[2]).toEqual(['R#1', amount]);
    expect(await sync([now])).toEqual([[0, 1]]);
  });

  it('does not take the rent of the next month, once the bank gives the last three alone', async () => {
    const { sync, held } = start();
    const rent = (month: string) => tx('RENT', '800.00', `2026-${month}-05`);
    held.push(...['05', '06', '07', '08', '09', '10', '11'].map((month) => foreign(rent(month))));
    expect(await sync([rent('12'), rent('11'), rent('10')])).toEqual([[1, 2]]);
    expect(await sync([rent('12'), rent('11')])).toEqual([[0, 2]]);
  });

  it('loses none of a bank that gives one reference to all, over a year and a half', async () => {
    const day = (n: number) => new Date(Date.parse('2025-09-05') + n * 86_400_000).toISOString().slice(0, 10);
    const all = Array.from({ length: 60 }, (_, i) => tx('ALL', `${100 + i}.00`, day(i * 10)));
    const { on, held } = start();
    held.push(...all.slice(0, 20).map((raw) => foreign(raw)));
    for (let today = 200; today <= 600; today += 5) {
      const list = all.filter((t) => t.booking_date! <= day(today) && t.booking_date! > day(today - 90));
      await on(day(today)).sync(today % 2 ? list : [...list].reverse());
    }
    expect(held).toHaveLength(60);
  });

  it.each<[string, Partial<Held>]>([
    ['its amount', { amount: '99' }],
    ['its day', { date: '2026-01-01T00:00:00+00:00' }],
    ['both', { amount: '99', date: '2026-01-01T00:00:00+00:00' }],
    ['both, now those of another one', { amount: '20', date: '2026-12-05T00:00:00+00:00' }],
  ])('is still known after the user changed %s', async (_what, more) => {
    for (const answer of [
      [A, B],
      [B, A],
    ]) {
      const { sync, held } = start();
      held.push(foreign(A, more));
      expect(await sync([A])).toEqual([[0, 1]]);
      const [line] = identify([A], held);
      expect(line).toMatchObject({ id: 'R', activity: held[0] });
      expect(await sync(answer)).toEqual([[1, 1]]);
      expect(await sync([...answer].reverse())).toEqual([[0, 2]]);
    }
  });

  it.each(['10', '10.0', '10.000', '-10.00'])('is the same when the bank now writes its amount %s', async (amount) => {
    for (const then of ['10.00', '10.0', '10']) {
      const { sync, held } = start();
      held.push(foreign(tx('R', then, '2026-12-01')));
      expect(await sync([tx('R', amount, '2026-12-01')])).toEqual([[0, 1]]);
    }
  });

  it('tells a credit from a debit', async () => {
    const { sync, held } = start();
    held.push(foreign(A));
    expect(await sync([{ ...A, credit_debit_indicator: 'CRDT' }])).toEqual([[1, 0]]);

    const other = start();
    const credit = { ...A, credit_debit_indicator: 'CRDT' as const };
    other.held.push(foreign(credit));
    expect(await other.sync([credit, A])).toEqual([[1, 1]]);
  });

  it('is known whatever the currency, which its id does not tell, and the user may have changed', async () => {
    const { sync, held } = start();
    held.push(foreign(A));
    const dollars = { ...A, transaction_amount: { amount: '10.00', currency: 'USD' } };
    expect(await sync([dollars])).toEqual([[0, 1]]);
    // One activity is one transaction all the same.
    expect(await sync([dollars, A])).toEqual([[1, 1]]);
  });

  it('is known on a day the bank corrected by up to ten days', async () => {
    const { sync, held } = start();
    held.push(foreign(A));
    expect(await sync([tx('R', '10.00', '2026-12-11')])).toEqual([[0, 1]]);
  });

  it.each([
    ['its amount', tx('R', '11.00', '2026-12-01')],
    ['its day by more than ten days', tx('R', '10.00', '2026-12-12')],
  ])('comes in again beside itself once the bank changed %s: a double shows, a loss does not', async (_name, now) => {
    const { sync, held } = start();
    held.push(foreign(A));
    expect(await sync([now])).toEqual([[1, 0]]);
    expect(held).toHaveLength(2);
  });

  it('is another one than the payment of the next week, while the bank still gives both', async () => {
    const { sync, held } = start();
    held.push(foreign(A));
    expect(await sync([tx('R', '10.00', '2026-12-08'), A])).toEqual([[1, 1]]);
  });

  it('gives place to the activity of this addon, which kept the words of the bank', async () => {
    const { sync, held } = start();
    await sync([A]);
    held.push(foreign(A));
    const [line] = identify([A], held);
    expect(line.activity).toBe(held[0]);
    expect(await sync([A, B])).toEqual([[1, 1]]);
  });

  it('tells a doubt for a transaction that may be the one it holds, its day corrected since', () => {
    // The list starts after the day of the activity, and the bank repeats the reference.
    const [line, other] = identify([tx('R', '10.00', '2026-12-07'), B], [foreign(A), foreign(C)]);
    expect(line).toMatchObject({ doubt: true });
    expect(line).not.toHaveProperty('activity');
    expect(other).not.toHaveProperty('doubt');
  });

  describe('under a reference with a | in it', () => {
    const PIPED = tx('A|B', '10.00', '2026-12-01');

    it('is known, and not under the part before it alone', async () => {
      const { sync, held } = start();
      held.push(foreign(PIPED));
      expect(await sync([PIPED])).toEqual([[0, 1]]);
      expect(legacyRefs(held)).toEqual(new Set(['A|B']));
    });

    it('hides no transaction of the reference that is that part', async () => {
      const { sync, held, holds } = start();
      held.push(foreign(PIPED));
      expect(await sync([tx('A', '10.00', '2026-12-01')])).toEqual([[1, 0]]);
      expect(holds()[1]).toEqual(['A', '10.00']);
    });
  });

  it('never leaves out a new transaction by a number the bank itself gives', async () => {
    const { sync, held, holds } = start();
    const [own, first] = [tx('R#1', '50.00', '2026-12-02'), tx('R', '60.00', '2026-09-01')];
    held.push(foreign(own), foreign(first));
    expect(await sync([A, B, own])).toEqual([[2, 1]]);
    expect(amounts(holds().slice(2))).toEqual(['10.00', '20.00']);
    expect(new Set(held.map((h) => h.sourceRecordId)).size).toBe(4);
    expect(await sync([own, B, A])).toEqual([[0, 3]]);
  });
});

describe('a reference the bank itself ends with a number', () => {
  const OWN = tx('R#1', '50.00', '2026-12-02');

  it('never shares an id with the second of a repeated one', async () => {
    for (const answer of [
      [A, B, OWN],
      [OWN, B, A],
      [A, OWN, B],
    ]) {
      const { sync, holds } = start();
      expect(await sync(answer)).toEqual([[3, 0]]);
      expect(new Set(holds().map(([id]) => id)).size).toBe(3);
      expect(await sync([...answer].reverse())).toEqual([[0, 3]]);
    }
  });

  it('is not taken for the second of a repeated one that is imported', async () => {
    const { sync } = start();
    await sync([A, B]);
    expect(await sync([OWN])).toEqual([[1, 0]]);
    expect(await sync([OWN, B, A])).toEqual([[0, 3]]);
  });
});

describe('a reference with spaces around it, which Wealthfolio stores without', () => {
  const [S1, S2, S3] = [A, B, C].map((one) => ({ ...one, entry_reference: ' R ' }));

  it('brings each transaction of a repeated one, after the first is stored', async () => {
    const { sync, holds } = start();
    expect(await sync([S1])).toEqual([[1, 0]]);
    expect(await sync([S2, S1])).toEqual([[1, 1]]);
    expect(await sync([S3, S2])).toEqual([[1, 1]]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R#1', '20.00'],
      ['R#2', '30.00'],
    ]);
    expect(await sync([S1, S2, S3])).toEqual([[0, 3]]);
  });

  it('brings both of a repeated one at the first sync', async () => {
    const { sync, holds } = start();
    expect(await sync([S1, S2])).toEqual([[2, 0]]);
    expect(holds()).toHaveLength(2);
    expect(await sync([S2, S1])).toEqual([[0, 2]]);
  });

  it('shares no id with the same one without spaces', async () => {
    const { sync, holds } = start();
    expect(await sync([S1, B])).toEqual([[2, 0]]);
    expect(new Set(holds().map(([id]) => id)).size).toBe(2);
    expect(await sync([B, S1])).toEqual([[0, 2]]);
  });

  it.each([
    ['none to some', 'R', 'R '],
    ['some to none', ' R ', 'R'],
    ['some to others', ' R', 'R  '],
  ])('is the same one when the bank goes from %s', async (_name, before, now) => {
    const given = (reference: string) => ({ ...A, entry_reference: reference });
    const { sync } = start();
    expect(await sync([given(before)])).toEqual([[1, 0]]);
    expect(await sync([given(now), B])).toEqual([[1, 1]]);

    const of1x = start();
    of1x.held.push(formerIn(given(before), 'wf-1'));
    expect(await of1x.sync([given(now)])).toEqual([[0, 1]]);
  });

  it.each([
    ['its own', `${SOURCE_PREFIX}R`, 'R'],
    ['one numbered after the spaces', `${SOURCE_PREFIX}R #1`, 'R #1'],
    ['the one of the other addon', `${LEGACY_SOURCE_PREFIX}ref: R |2026-12-01|-10.00`, ' R '],
  ])('is known by its id alone, %s, when the activity kept nothing of the bank', (_name, sourceRecordId, id) => {
    const activity = { sourceRecordId };
    expect(identify([S1], [activity])).toMatchObject([{ id, activity }]);
  });

  it('is none when it holds spaces alone, which Wealthfolio stores as no id', () => {
    const blank = { ...A, entry_reference: '  ' };
    expect(identify([blank]).map(({ id }) => id)).toEqual(identify([{ ...A, entry_reference: null }]).map((l) => l.id));
  });

  it('keeps the ids stored before, numbered after the spaces', () => {
    const stored = [S1, S2].map((raw, i) => ({
      sourceRecordId: `${SOURCE_PREFIX}${['R', 'R #1'][i]}`,
      metadata: { addons: { 'enable-banking-connect': { raw } } },
    }));
    expect(identify([S3, S2, S1], stored).map(({ id, activity }) => [id, activity])).toEqual([
      ['R#1', undefined],
      ['R #1', stored[1]],
      ['R', stored[0]],
    ]);
  });
});

describe('a reference that looks like an id computed by the addon', () => {
  it('is known again like any other', async () => {
    const { sync } = start();
    const odd = [tx('h:12', '10.00', '2026-12-01'), tx('h:12#1', '20.00', '2026-12-02')];
    expect(await sync(odd)).toEqual([[2, 0]]);
    expect(await sync(odd)).toEqual([[0, 2]]);
  });
});

describe('two bank accounts that feed one Wealthfolio account', () => {
  it('each bring their own transaction under the same reference', async () => {
    const { sync, holds } = start([{}, {}]);
    expect(await sync([A], [B])).toEqual([
      [1, 0],
      [1, 0],
    ]);
    expect(holds()).toHaveLength(2);
    expect(await sync([A], [B])).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it('keep the reference of another Wealthfolio account out of it', async () => {
    const { sync, holds } = start([{}, { accountId: 'wf-2' }]);
    await sync([A], [B]);
    expect(holds()).toEqual([
      ['R', '10.00'],
      ['R', '20.00'],
    ]);
  });
});

describe('a transaction 1.x imported under its transaction_id, as the bank gives no reference', () => {
  const bare = (id: string | null, amount = '3.80', words = 'CB BAKERY', day = '2026-12-05') =>
    tx(null, amount, day, { transaction_id: id, remittance_information: [words] });
  const former = (raw: BankTransaction, more?: Partial<Held>) => formerIn(raw, 'wf-1', more);
  const HASH = 'h:2026-12-05|DBIT|3.80|EUR||CB BAKERY';
  /** What 2.0.0 made of it once more, under the hash. */
  const doubled = (raw: BankTransaction, n: number): Held => ({
    ...former(raw),
    id: `twice-${n}`,
    sourceRecordId: `${SOURCE_PREFIX}${HASH}#${n}`,
    metadata: { addons: { 'enable-banking-connect': { source: 'enable-banking', raw } } },
  });
  const T = bare('T1');

  it.each([
    ['the same', T],
    ['another one, for the same transaction', { ...T, transaction_id: 'T1-again' }],
    ['none any more', { ...T, transaction_id: null }],
    ['the same, spaces around it', { ...T, transaction_id: ' T1 ' }],
    ['the same, for a transaction the bank words otherwise', bare('T1', '3.80', 'CARD PAYMENT BAKERY')],
    ['the same, for an amount the bank writes otherwise', bare('T1', '-3.8')],
  ])('is not imported again when the bank now gives %s', async (_name, now) => {
    const { sync, holds, held } = start();
    held.push(former(T));
    expect(await sync([now])).toEqual([[0, 1]]);
    expect(await sync([now])).toEqual([[0, 1]]);
    expect(holds()).toHaveLength(1);
  });

  it('is shown as imported, with its activity', () => {
    const activity = former(T);
    expect(identify([{ ...T, transaction_id: 'T9' }], [activity])).toMatchObject([{ id: 'T1', activity }]);
  });

  it.each([
    ['another amount', bare('T1', '4.20')],
    ['another day', bare('T1', '3.80', 'CB BAKERY', '2026-12-06')],
    ['another direction', { ...T, credit_debit_indicator: 'CRDT' as const }],
    ['another currency', { ...T, transaction_amount: { amount: '3.80', currency: 'USD' } }],
  ])('leaves a transaction of the same transaction_id but %s to import, under no such id', async (_name, now) => {
    const { sync, held } = start();
    held.push(former(T));
    expect(await sync([now])).toEqual([[1, 0]]);
    expect(held[1].sourceRecordId).toMatch(new RegExp(`^${SOURCE_PREFIX}h:`));
    expect(await sync([now])).toEqual([[0, 1]]);
  });

  it('leaves a transaction of other words and another transaction_id to import', async () => {
    const { sync, held } = start();
    held.push(former(T));
    expect(await sync([bare('T2', '3.80', 'CB COFFEE'), T])).toEqual([[1, 1]]);
  });

  it('leaves another transaction to import whose name and text only join into the same words', async () => {
    const { sync, texts, held } = start();
    held.push(former({ ...bare('T1', '3.80', 'C'), creditor: { name: 'A|B' } }));
    const other = { ...bare('T2', '3.80', 'B|C'), creditor: { name: 'A' } };
    expect(await sync([other])).toEqual([[1, 0]]);
    expect(texts()).toEqual(['B|C']);
    expect(await sync([other])).toEqual([[0, 1]]);
  });

  it('keeps what the bank said then over a transaction_id it gives to another one', async () => {
    const { sync, texts, held } = start();
    held.push(former(T));
    // Same day and amount: the words alone tell which one was imported.
    expect(await sync([bare('T1', '3.80', 'CB COFFEE'), bare('T2')])).toEqual([[1, 1]]);
    expect(texts()).toEqual(['CB COFFEE']);
  });

  describe('beside one alike of the same day', () => {
    const TWIN = bare('T2');
    const renamed = [bare('X1'), bare('X2')];

    it.each([
      ['the same ids', [T, TWIN]],
      ['the same ids, the other way round', [TWIN, T]],
      ['other ids', renamed],
    ])('is not imported again when both were, given %s', async (_name, answer) => {
      const { sync, held } = start();
      held.push(former(T), former(TWIN));
      expect(await sync(answer)).toEqual([[0, 2]]);
      expect(await sync([...answer].reverse())).toEqual([[0, 2]]);
      expect(await sync([answer[1]])).toEqual([[0, 1]]);
      expect(await sync([...answer, bare('T3')])).toEqual([[1, 2]]);
      expect(await sync([bare('T3'), ...answer])).toEqual([[0, 3]]);
      expect(held).toHaveLength(3);
    });

    it.each([
      ['the same ids', [T, TWIN]],
      ['the same ids, the other way round', [TWIN, T]],
      ['other ids', renamed],
    ])('lets the new one in when it alone was imported, given %s', async (_name, answer) => {
      const { sync, holds, held } = start();
      held.push(former(T));
      expect(await sync(answer)).toEqual([[1, 1]]);
      expect(await sync([...answer].reverse())).toEqual([[0, 2]]);
      expect(await sync(renamed)).toEqual([[0, 2]]);
      expect(holds()[1][0]).toBe(`${HASH}#1`);
    });

    it('is told from the new one by its transaction_id, for as long as the bank keeps it', async () => {
      const { sync, held } = start();
      held.push(former(T));
      await sync([TWIN, T]);
      const { raw } = (held[1].metadata!.addons as Record<string, { raw: BankTransaction }>)['enable-banking-connect'];
      expect(raw.transaction_id).toBe('T2');
    });

    it.each([
      ['the same ids', [T, TWIN]],
      ['the same ids, the other way round', [TWIN, T]],
      ['other ids', renamed],
    ])('lets the new one in where 2.0.0 imported the former one twice, given %s', async (_name, answer) => {
      const { sync, holds, held } = start();
      held.push(former(T), doubled(T, 0));
      expect(await sync([answer[0]])).toEqual([[0, 1]]);
      expect(await sync(answer)).toEqual([[1, 1]]);
      expect(await sync([...answer].reverse())).toEqual([[0, 2]]);
      expect(holds().map(([id]) => id)).toEqual([`${LEGACY_SOURCE_PREFIX}T1`, `${HASH}#0`, `${HASH}#1`]);
    });

    it.each([
      ['1.x', 0],
      ['2.0.0', 1],
    ])('is not brought back when the user deletes the activity of %s, one of the two of 2.0.0', async (_by, which) => {
      const { sync, held } = start();
      held.push(former(T), doubled(T, 0));
      held.splice(which, 1);
      expect(await sync([bare('X1')])).toEqual([[0, 1]]);
      expect(await sync([bare('X1'), bare('X2')])).toEqual([[1, 1]]);
    });

    it.each([
      ['one of them', [T]],
      ['both', [T, TWIN]],
    ])(
      'is not brought back when 1.x imported %s, 2.0.0 all again, and the user deletes those of 1.x',
      async (_which, by1x) => {
        for (const answer of [[T, TWIN], [TWIN, T], renamed]) {
          const { sync, held } = start();
          held.push(...by1x.map((raw) => former(raw)), doubled(T, 0), doubled(TWIN, 1));
          expect(await sync(answer)).toEqual([[0, 2]]);
          held.splice(0, by1x.length);
          expect(await sync(answer)).toEqual([[0, 2]]);
          expect(await sync([...answer, bare('T3')])).toEqual([[1, 2]]);
        }
      },
    );

    it('lets it in as well under the words of a former one the bank changed since', async () => {
      const reworded = [bare('T1', '3.80', 'CB COFFEE'), bare('T2', '3.80', 'CB COFFEE')];
      for (const answer of [reworded, [...reworded].reverse()]) {
        const { sync, held } = start();
        held.push(former(T));
        expect(await sync(answer)).toEqual([[1, 1]]);
        expect(await sync([...answer].reverse())).toEqual([[0, 2]]);
      }
    });
  });

  it('gives the others the ids they always had', () => {
    const others = [bare('T2', '4.20'), bare('T3', '4.20'), tx('R', '3.80', '2026-12-05')];
    const ids = (activities: Held[]) => identify([T, ...others], activities).map(({ id }) => id);
    expect(ids([former(T)]).slice(1)).toEqual(ids([]).slice(1));
    expect(ids([])).toEqual([`${HASH}#0`, ...['#0', '#1'].map((n) => HASH.replace('3.80', '4.20') + n), 'R']);
  });

  it('is known after the user changed its amount and its day in Wealthfolio', async () => {
    const { sync, held } = start();
    held.push(former(T, { amount: '99', date: '2026-01-01T12:00:00+00:00', activityType: 'FEE' }));
    expect(await sync([{ ...T, transaction_id: 'T9' }])).toEqual([[0, 1]]);
  });

  it.each([
    ['nothing', undefined],
    ['a text that is no JSON', '{'],
    ['a transaction without an amount', { addons: { 'enable-banking-sync': { raw: { transaction_id: 'T1' } } } }],
    ['the metadata of another addon', { addons: { 'enable-banking-sync': { transactionId: 'T1' } } }],
  ])('is known by its transaction_id with its own day and amount when it kept %s', async (_name, metadata) => {
    const one = former(T, { metadata: metadata as Held['metadata'] });
    const { sync, held } = start();
    held.push(one);
    expect(await sync([T])).toEqual([[0, 1]]);

    // One of these alone may be a chance: nothing would tell of a loss.
    for (const other of [bare('T1', '4.20'), bare('T1', '3.80', 'CB BAKERY', '2026-12-06'), bare('T2')]) {
      const beside = start();
      beside.held.push(one);
      expect(await beside.sync([other])).toEqual([[1, 0]]);
    }
  });

  it('reads what it kept as JSON text too', async () => {
    const one = former(T);
    const { sync, held } = start();
    held.push({ ...one, metadata: JSON.stringify(one.metadata) as unknown as Held['metadata'] });
    expect(await sync([bare('T9')])).toEqual([[0, 1]]);
  });

  it('says nothing of an activity whose id is not the transaction_id it kept', async () => {
    const { sync, held } = start();
    held.push(former(T, { sourceRecordId: `${LEGACY_SOURCE_PREFIX}fp:0a1b2c:1` }));
    expect(await sync([T])).toEqual([[1, 0]]);
  });

  it('covers one transaction alone, with or without a reference', async () => {
    const { sync, held } = start();
    held.push(former(T));
    // The bank gives the former id as a reference to one, and keeps another alike without any.
    expect(await sync([tx('T1', '3.80', '2026-12-05', { remittance_information: ['CB BAKERY'] }), T])).toEqual([
      [1, 1],
    ]);
    expect(held).toHaveLength(2);
  });
});

describe('two transactions without a reference whose name and text only join into the same words', () => {
  const paid = (name: string, words: string) =>
    tx(null, '10.99', '2026-12-05', { creditor: { name }, remittance_information: [words] });
  const FIRST = paid('PAYPAL|SPOTIFY', 'PLAN');
  const OTHER = paid('PAYPAL', 'SPOTIFY|PLAN');
  const HASH = 'h:2026-12-05|DBIT|10.99|EUR|PAYPAL|SPOTIFY|PLAN';
  const ids = (holds: Array<Array<string | undefined>>) => holds.map(([id]) => id);

  it.each([
    ['one', [FIRST, OTHER]],
    ['the other', [OTHER, FIRST]],
  ])('take the ids they always had when the bank gives %s first', async (_name, both) => {
    const { sync, holds } = start();
    expect(await sync(both)).toEqual([[2, 0]]);
    expect(ids(holds())).toEqual([`${HASH}#0`, `${HASH}#1`]);
    expect(await sync([...both].reverse())).toEqual([[0, 2]]);
  });

  it('are both imported when the bank gives the second one without the first', async () => {
    const { sync, holds, texts } = start();
    expect(await sync([FIRST])).toEqual([[1, 0]]);
    expect(await sync([OTHER])).toEqual([[1, 0]]);
    expect(ids(holds())).toEqual([`${HASH}#0`, `${HASH}#1`]);
    expect(texts()).toEqual(['PLAN', 'SPOTIFY|PLAN']);
    for (const again of [[OTHER], [FIRST], [OTHER, FIRST]]) expect(await sync(again)).toEqual([[0, again.length]]);
  });

  it('are both imported when 1.x imported the first one under its hash', async () => {
    const { sync, holds, held } = start();
    held.push(formerIn(FIRST, 'wf-1', { sourceRecordId: `${LEGACY_SOURCE_PREFIX}${HASH}#0` }));
    expect(await sync([OTHER])).toEqual([[1, 0]]);
    expect(ids(holds())).toEqual([`${LEGACY_SOURCE_PREFIX}${HASH}#0`, `${HASH}#1`]);
    expect(await sync([FIRST, OTHER])).toEqual([[0, 2]]);
  });

  it('leave their number to each other when one more comes', async () => {
    const { sync, holds } = start();
    await sync([FIRST, OTHER]);
    expect(await sync([FIRST, FIRST, OTHER])).toEqual([[1, 2]]);
    expect(ids(holds())).toEqual([`${HASH}#0`, `${HASH}#1`, `${HASH}#2`]);
    expect(await sync([OTHER, FIRST, FIRST])).toEqual([[0, 3]]);
  });

  it.each([
    ['a text', 3.8, '3.8'],
    ['a number', '3.8', 3.8],
  ])('are not two when the bank now gives the same amount as %s', async (_name, then, now) => {
    const paidIn = (amount: unknown) =>
      tx(null, amount as string, '2026-12-05', { transaction_id: null, remittance_information: ['CB BAKERY'] });
    const { sync } = start();
    expect(await sync([paidIn(then)])).toEqual([[1, 0]]);
    expect(await sync([paidIn(now)])).toEqual([[0, 1]]);
  });

  it('are known by their id when what the activity kept cannot be read', async () => {
    const { sync, held } = start();
    held.push(formerIn(FIRST, 'wf-1', { sourceRecordId: `${SOURCE_PREFIX}${HASH}#0`, metadata: {} }));
    expect(await sync([FIRST])).toEqual([[0, 1]]);
    expect(await sync([OTHER])).toEqual([[0, 1]]);
  });
});

describe('legacyRefs', () => {
  it('reads the references stored under the former id, in this addon’s format', () => {
    const refs = legacyRefs([
      { sourceRecordId: 'addon:enable-banking-sync:111' },
      { sourceRecordId: 'addon:enable-banking-sync:h:2026-11-26|DBIT|5.00|EUR||COFFEE#0' },
      { sourceRecordId: 'addon:enable-banking-connect:333' },
      { sourceRecordId: 'addon:other-addon:444' },
      {},
    ]);
    expect([...refs]).toEqual(['111', 'h:2026-11-26|DBIT|5.00|EUR||COFFEE#0']);
  });

  it('reads the bank reference out of the other Enable Banking Sync addon’s format', () => {
    const refs = legacyRefs([
      { sourceRecordId: 'addon:enable-banking-sync:ref:ABC123|2026-11-26|-5.00' },
      { sourceRecordId: 'addon:enable-banking-sync:fp:0a1b2c:1' },
    ]);
    expect([...refs]).toEqual(['ABC123', 'fp:0a1b2c:1']);
  });
});
