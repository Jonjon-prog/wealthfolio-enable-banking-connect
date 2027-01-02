import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import { ADDON_ID, LEGACY_ADDON_ID, LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import type { BankTransaction } from './bank-transaction';
import { isFormerCopy } from './doubles';
import {
  entryItems,
  filterEntries,
  maybeTwice,
  recordLoads,
  type AccountLoad,
  type EntryItem,
  type ListSources,
} from './entry-list';
import { identify } from './record-id';
import type { Connection, LinkedAccount } from './state';

const NOW = Date.parse('2026-12-15T11:40:00Z');
const PARIS = 'Europe/Paris';

const tx = (date: string, more: Partial<BankTransaction> & { amount?: string; text?: string } = {}) => {
  const { amount = '5.00', text = 'CORNER SHOP', ...rest } = more;
  return {
    transaction_amount: { amount, currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    booking_date: date,
    remittance_information: [text],
    ...rest,
  } as BankTransaction;
};

let made = 0;
type Made = Partial<Omit<ActivityDetails, 'status'>> & { status?: string };
/** One that did not come through this addon: typed by hand, unless told otherwise. */
const other = (date: string, more: Made = {}) =>
  ({
    id: `other-${++made}`,
    accountId: 'wf-1',
    activityType: 'WITHDRAWAL',
    date,
    amount: '5',
    currency: 'EUR',
    assetId: '',
    createdAt: '2026-12-01T08:00:00+00:00',
    ...more,
  }) as ActivityDetails;
/** A moment of a day in Paris, in winter. */
const typed = (day: string, more: Made = {}) => other(`${day}T17:20:00+00:00`, more);

/** The activity this addon made of a transaction, under the id it would have in that list. */
const imported = (raw: BankTransaction, more: Made = {}, list: BankTransaction[] = [raw]) =>
  other(`${raw.booking_date}T10:00:00+00:00`, {
    id: `own-${++made}`,
    amount: raw.transaction_amount.amount,
    activityType: raw.credit_debit_indicator === 'CRDT' ? 'DEPOSIT' : 'WITHDRAWAL',
    sourceRecordId: `${SOURCE_PREFIX}${identify(list)[list.indexOf(raw)].id}`,
    metadata: { addons: { [ADDON_ID]: { raw } } },
    ...more,
  });
/** The one 1.x made of it, under the `transaction_id` of then. */
const former = (raw: BankTransaction, more: Made = {}) =>
  other(`${raw.booking_date}T00:00:00+00:00`, {
    id: `former-${++made}`,
    amount: raw.transaction_amount.amount,
    sourceRecordId: `${LEGACY_SOURCE_PREFIX}${raw.transaction_id}`,
    metadata: { addons: { [LEGACY_ADDON_ID]: { raw } } },
    ...more,
  });

interface Fed {
  transactions?: BankTransaction[];
  link?: Partial<LinkedAccount>;
  load?: Partial<NonNullable<AccountLoad['fetched']>>;
}

/** The list over bank accounts that feed `wf-1`, the first one being `a`. */
function items(
  banks: Fed[],
  activities: ActivityDetails[],
  more: Partial<ListSources> & { from?: string } = {},
): EntryItem[] {
  const uids = ['a', 'b'];
  const connections: Connection[] = [
    {
      sessionId: 's1',
      aspsp: { name: 'Bank A', country: 'FR' },
      validUntil: '2027-03-01T00:00:00Z',
      accounts: banks.map(({ link }, i) => ({
        uid: uids[i],
        name: uids[i],
        currency: 'EUR',
        accountId: 'wf-1',
        ...link,
      })),
    },
  ];
  const loads = new Map(
    banks.flatMap(({ transactions, load }, i): Array<[string, AccountLoad]> =>
      transactions
        ? [
            [
              uids[i],
              {
                fetched: {
                  transactions,
                  unreadable: [],
                  days: 30,
                  since: '2026-11-15',
                  at: NOW,
                  sentAt: NOW,
                  run: 1,
                  ...load,
                },
              },
            ],
          ]
        : [],
    ),
  );
  const { from = '2026-11-15', ...rest } = more;
  return entryItems(
    {
      connections,
      loads,
      activities: new Map([['wf-1', activities]]),
      names: new Map([['wf-1', 'Main']]),
      types: new Map([['wf-1', 'CASH']]),
      unread: new Map(),
      timeZone: PARIS,
      deviceZone: PARIS,
      ...rest,
    },
    from,
  );
}

/** What is told of each line that has something: its day, its words, and the other activities. */
const told = (list: readonly EntryItem[]) =>
  list.flatMap(({ date, remittance, doubles }) => (doubles ? [[date, remittance, doubles.map((d) => d.id)]] : []));
const one = (raw: BankTransaction, ...others: ActivityDetails[]) =>
  told(items([{ transactions: [raw] }], [imported(raw), ...others])).length;

describe('the possible doubles of a transaction', () => {
  const shop = tx('2026-12-05');

  it('tells one typed by hand the same day, and nothing of the activity of the transaction itself', () => {
    const hand = typed('2026-12-05');
    expect(told(items([{ transactions: [shop] }], [imported(shop)]))).toEqual([]);
    expect(told(items([{ transactions: [shop] }], [imported(shop), hand]))).toEqual([
      ['2026-12-05', 'CORNER SHOP', [hand.id]],
    ]);
  });

  it('asks for the same direction, amount and currency', () => {
    expect(one(shop, typed('2026-12-05', { activityType: 'DEPOSIT' }))).toBe(0);
    expect(one(shop, typed('2026-12-05', { amount: '5.01' }))).toBe(0);
    expect(one(shop, typed('2026-12-05', { amount: null }))).toBe(0);
    expect(one(shop, typed('2026-12-05', { currency: 'USD' }))).toBe(0);
    expect(one(shop, typed('2026-12-05', { amount: '-5.0' }))).toBe(1);
  });

  it('reads the direction from each type that moves money alone, on a credit card too', () => {
    const credit = tx('2026-12-05', { credit_debit_indicator: 'CRDT' });
    const types = (raw: BankTransaction) =>
      ['DEPOSIT', 'TRANSFER_IN', 'CREDIT', 'INTEREST', 'WITHDRAWAL', 'TRANSFER_OUT', 'FEE', 'TAX'].filter(
        (activityType) =>
          one(raw, typed('2026-12-05', { activityType: activityType as ActivityDetails['activityType'] })),
      );
    expect(types(credit)).toEqual(['DEPOSIT', 'TRANSFER_IN', 'CREDIT', 'INTEREST']);
    expect(types(shop)).toEqual(['WITHDRAWAL', 'TRANSFER_OUT', 'FEE', 'TAX']);
    // The type of its own activity, corrected by the user or that of a card, changes nothing.
    const own = imported(credit, { activityType: 'TRANSFER_IN', isUserModified: true });
    const types2 = new Map([['wf-1', 'CREDIT_CARD']]);
    const hand = typed('2026-12-05', { activityType: 'TRANSFER_IN' });
    expect(told(items([{ transactions: [credit] }], [own], { types: types2 }))).toEqual([]);
    expect(told(items([{ transactions: [credit] }], [own, hand], { types: types2 }))).toHaveLength(1);
  });

  it('leaves out purchases, sales, dividends, what moves an asset, and an activity made void', () => {
    for (const activityType of ['BUY', 'SELL', 'DIVIDEND', 'SPLIT', 'ADJUSTMENT'] as const) {
      expect(one(shop, typed('2026-12-05', { activityType }))).toBe(0);
    }
    expect(one(shop, typed('2026-12-05', { activityType: 'TRANSFER_OUT', assetId: 'asset-1' }))).toBe(0);
    expect(one(shop, typed('2026-12-05', { activityType: 'TRANSFER_OUT', assetId: '$CASH-EUR' }))).toBe(1);
    expect(one(shop, typed('2026-12-05', { status: 'VOID' }))).toBe(0);
  });

  it('counts an activity made void for none, whether it is the other one or the one of the transaction', () => {
    const own = tx('2026-12-05', { transaction_id: 'T1' });
    const list = (mine: Made, left: ActivityDetails, all = [own]) =>
      told(
        items(
          [{ transactions: all }],
          [imported(own, mine, all), left, ...all.slice(1).map((t) => imported(t, {}, all))],
        ),
      );
    expect(list({}, former(own))).toHaveLength(1);
    expect(list({}, former(own, { status: 'VOID' }))).toEqual([]);
    expect(list({ status: 'VOID' }, former(own))).toEqual([]);
    expect(list({ status: 'VOID' }, typed('2026-12-05'))).toEqual([]);
    // The one typed is then the only one of that transaction, never a second one of its neighbor.
    expect(
      list({ id: 'z', status: 'VOID' }, typed('2026-12-05'), [own, tx('2026-12-05', { transaction_id: 'T2' })]),
    ).toEqual([]);
  });

  it('tells a transfer typed by hand on both sides, linked or not', () => {
    const transfer = typed('2026-12-05', { activityType: 'TRANSFER_OUT' });
    expect(one(shop, { ...transfer, sourceGroupId: 'wf-transfer-1' } as ActivityDetails)).toBe(1);
    // The one of the bank, linked since, is still the activity of its transaction.
    const linked = { ...imported(shop, { activityType: 'TRANSFER_OUT' }), sourceGroupId: 'wf-transfer-1' };
    expect(told(items([{ transactions: [shop] }], [linked]))).toEqual([]);
  });

  it('goes two days away at most, on either side', () => {
    const days = ['02', '03', '04', '05', '06', '07', '08'];
    const others = tx('2026-12-01', { amount: '9.00' });
    const reach = days.filter((day) => {
      const list = [shop, others];
      const own = list.map((raw) => imported(raw));
      return told(items([{ transactions: list }], [...own, typed(`2026-12-${day}`)])).length;
    });
    expect(reach).toEqual(['03', '04', '05', '06', '07']);
  });

  it('counts the day of the purchase the bank gives beside the one it booked', () => {
    const friday = tx('2026-12-08', { transaction_date: '2026-12-04' });
    const before = tx('2026-12-01', { amount: '9.00' });
    const tells = (raw: BankTransaction, day: string) =>
      told(items([{ transactions: [raw, before] }], [imported(raw), imported(before), typed(day)])).length;
    expect(tells(friday, '2026-12-04')).toBe(1);
    expect(tells({ ...friday, transaction_date: null }, '2026-12-04')).toBe(0);
    // Nothing checked that date.
    expect(tells({ ...friday, transaction_date: 20261204 as unknown as string }, '2026-12-04')).toBe(0);
    expect(tells({ ...friday, transaction_date: 'soon' }, '2026-12-04')).toBe(0);
  });
});

describe('which transaction an activity nothing claims goes to', () => {
  /** Each order the bank and Wealthfolio may give them in tells the same. */
  function always(transactions: BankTransaction[], activities: ActivityDetails[], link: Partial<LinkedAccount> = {}) {
    const read = (txs: BankTransaction[], acts: ActivityDetails[]) =>
      told(items([{ transactions: txs, link }], acts)).sort((a, b) =>
        JSON.stringify(a).localeCompare(JSON.stringify(b)),
      );
    const first = read(transactions, activities);
    for (const txs of [transactions, [...transactions].reverse()]) {
      for (const acts of [activities, [...activities].reverse()]) expect(read(txs, acts)).toEqual(first);
    }
    return first;
  }

  it('goes by the same day before a line not imported yet', () => {
    const [fifth, seventh] = [tx('2026-12-05'), tx('2026-12-07')];
    const hand = typed('2026-12-05');
    expect(always([seventh, fifth], [imported(fifth), hand])).toEqual([['2026-12-05', 'CORNER SHOP', [hand.id]]]);
  });

  it('goes by the same words on the same day, then to a line not imported yet', () => {
    const [bakery, kiosk] = [tx('2026-12-05', { text: 'BAKERY' }), tx('2026-12-05', { text: 'KIOSK' })];
    const named = typed('2026-12-05', { description: '  bakery ' });
    const noted = typed('2026-12-05', { comment: 'Bakery' });
    const bare = typed('2026-12-05');
    const own = imported(bakery);
    const where = (hand: ActivityDetails) => always([kiosk, bakery], [own, hand]).map(([, words]) => words);
    expect(where(named)).toEqual(['BAKERY']);
    expect(where(noted)).toEqual(['BAKERY']);
    expect(where(bare)).toEqual(['KIOSK']);
  });

  it('goes by the same words a day away, then to the nearest day', () => {
    const [bakery, kiosk] = [tx('2026-12-03', { text: 'BAKERY' }), tx('2026-12-06', { text: 'KIOSK' })];
    const own = [imported(bakery), imported(kiosk)];
    const where = (hand: ActivityDetails) => always([kiosk, bakery], [...own, hand]).map(([, words]) => words);
    expect(where(typed('2026-12-05', { description: 'Bakery' }))).toEqual(['BAKERY']);
    expect(where(typed('2026-12-05'))).toEqual(['KIOSK']);
  });

  it('goes to a line not imported yet before a nearer one, when neither is of its day', () => {
    const [near, far] = [tx('2026-12-05'), tx('2026-12-08')];
    const tells = (activities: ActivityDetails[]) =>
      told(items([{ transactions: [near, far] }], [...activities, typed('2026-12-06')])).map(([day]) => day);
    expect(tells([imported(near), imported(far)])).toEqual(['2026-12-05']);
    expect(tells([imported(near)])).toEqual(['2026-12-08']);
  });

  it('goes by the day of the purchase before a day close to it', () => {
    const [bought, near] = [tx('2026-12-08', { transaction_date: '2026-12-04' }), tx('2026-12-06')];
    const before = tx('2026-12-01', { amount: '9.00' });
    const hand = typed('2026-12-04');
    expect(always([near, bought, before], [imported(bought), imported(before), hand])).toEqual([
      ['2026-12-08', 'CORNER SHOP', [hand.id]],
    ]);
  });

  it('says nothing of a file that ends the day before the start, with the same small purchase each day', () => {
    const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const given = (more: (day: string, i: number) => Partial<BankTransaction> = () => ({})) =>
      days.map((day, i) => tx(day, more(day, i)));
    const midnight = (day: string) =>
      other(`${new Date(Date.parse(`${day}T00:00:00+01:00`)).toISOString()}`, { description: 'Corner shop' });
    const start = { importFrom: '2026-12-08' };
    for (const transactions of [
      given(),
      // Booked the day after the purchase, or given under a reference.
      given((_day, i) => (i ? { transaction_date: days[i - 1] } : {})),
      given((_day, i) => ({ entry_reference: `R${i}` })),
    ]) {
      const own = transactions.filter((t) => t.booking_date! >= start.importFrom).map((t) => imported(t));
      const file = days.filter((day) => day < start.importFrom).map(midnight);
      expect(always(transactions, [...own, ...file], start)).toEqual([]);
      // One more day in the file, and that day alone is told.
      expect(always(transactions, [...own, ...file, midnight('2026-12-08')], start).map(([day]) => day)).toEqual([
        '2026-12-08',
      ]);
    }
  });

  it('tells nothing of two purchases alike that the bank gives both', () => {
    const list = [shopTwin(), shopTwin()];
    const own = list.map((raw) => imported(raw, {}, list));
    expect(always(list, own)).toEqual([]);
    // A third activity: one line alone.
    const hand = typed('2026-12-05');
    expect(always(list, [...own, hand])).toEqual([['2026-12-05', 'CORNER SHOP', [hand.id]]]);
  });
  const shopTwin = () => tx('2026-12-05');

  it('tells each of the others of a transaction there three times', () => {
    const [raw, first, second] = [tx('2026-12-05'), typed('2026-12-05'), typed('2026-12-06')];
    expect(always([raw], [imported(raw), second, first])).toEqual([
      ['2026-12-05', 'CORNER SHOP', [first.id, second.id]],
    ]);
  });

  it('gives one to each line before a second one to any', () => {
    const list = [tx('2026-12-05', { text: 'BAKERY' }), tx('2026-12-05', { text: 'KIOSK' })];
    const hands = [typed('2026-12-05'), typed('2026-12-05')];
    expect(always(list, [...list.map((raw) => imported(raw)), ...hands]).map(([, words]) => words)).toEqual([
      'BAKERY',
      'KIOSK',
    ]);
  });

  it('gives one to each line even when both have the words of the first', () => {
    const [first, second] = [tx('2026-12-05', { text: 'KIOSK' }), tx('2026-12-05', { text: 'BAKERY' })];
    const typedTwice = ['x', 'y'].map((id) => typed('2026-12-05', { id, description: 'Kiosk' }));
    const list = items([{ transactions: [first, second] }], [imported(first), imported(second), ...typedTwice]);
    expect(told(list)).toEqual([
      ['2026-12-05', 'KIOSK', ['x']],
      ['2026-12-05', 'BAKERY', ['y']],
    ]);
  });
});

describe('a copy this addon left itself', () => {
  const raw = tx('2026-12-05', { transaction_id: 'T1' });

  it('tells the one of 1.x beside the one of 2.0.0, edited or not', () => {
    const [copy, left] = [imported(raw), former(raw)];
    const [item] = items([{ transactions: [raw] }], [left, copy]);
    expect([item.activity?.id, item.doubles?.map((d) => d.id)]).toEqual([copy.id, [left.id]]);
    expect(isFormerCopy(item, item.doubles![0])).toBe(true);
    const edited = former(raw, { amount: '7.00', date: '2026-12-09T00:00:00+00:00' });
    expect(told(items([{ transactions: [raw] }], [edited, imported(raw)]))).toHaveLength(1);
  });

  it('never calls a file or the other addon the activity of 1.x', () => {
    const [left, hand] = [former(raw), typed('2026-12-05')];
    // 1.x alone imported it: the other one is the one that came later.
    const [item] = items([{ transactions: [raw] }], [left, hand]);
    expect([item.activity?.id, item.doubles?.map((d) => d.id)]).toEqual([left.id, [hand.id]]);
    expect(isFormerCopy(item, hand)).toBe(false);
    expect(isFormerCopy({ raw, activity: left }, left)).toBe(false);
    const foreign = other('2026-12-05T00:00:00+00:00', { sourceRecordId: `${LEGACY_SOURCE_PREFIX}ref:R|2026-12-05|5` });
    expect(isFormerCopy({ raw, activity: imported(raw) }, foreign)).toBe(false);
  });

  it('tells the one of a transaction whose reference the bank changed', () => {
    const [before, now] = [tx('2026-12-05', { entry_reference: 'R1' }), tx('2026-12-05', { entry_reference: 'R2' })];
    const left = imported(before);
    expect(told(items([{ transactions: [now] }], [left, imported(now)]))).toEqual([
      ['2026-12-05', 'CORNER SHOP', [left.id]],
    ]);
  });

  it('tells the one the bank has worded otherwise since, by its reference or its transaction_id', () => {
    const now = { ...raw, remittance_information: ['CORNER SHOP 05/12'] };
    expect(told(items([{ transactions: [now] }], [former(raw), imported(now)]))).toHaveLength(1);
    const [then, since] = [tx('2026-12-05', { entry_reference: 'R1' }), { ...now, entry_reference: 'R1' }];
    const copy = imported(since, { sourceRecordId: `${SOURCE_PREFIX}R1#1` });
    const left = imported(then);
    expect(told(items([{ transactions: [since] }], [left, copy]))).toEqual([
      ['2026-12-05', 'CORNER SHOP 05/12', [left.id]],
    ]);
  });

  it('tells nothing once the bank changed its amount, nor of the activity that followed its day', () => {
    const now = tx('2026-12-05', { entry_reference: 'R1', amount: '6.00' });
    const before = tx('2026-12-05', { entry_reference: 'R1' });
    expect(told(items([{ transactions: [now] }], [imported(before), imported(now)]))).toEqual([]);
    const moved = tx('2026-12-07', { entry_reference: 'R1' });
    expect(told(items([{ transactions: [moved] }], [imported(before)]))).toEqual([]);
  });

  it('tells nothing of the activity of the transaction, whatever the user changed', () => {
    for (const more of [{ amount: '8.00' }, { date: '2026-12-09T10:00:00+00:00' }, { activityType: 'FEE' as const }]) {
      expect(told(items([{ transactions: [raw] }], [imported(raw, { ...more, isUserModified: true })]))).toEqual([]);
    }
  });

  it('does not take one the user brought to the same amount for it', () => {
    const elsewhere = imported(tx('2026-11-20', { amount: '90.00', text: 'RENT' }), {
      amount: '5.00',
      date: '2026-12-05T10:00:00+00:00',
    });
    expect(told(items([{ transactions: [raw] }], [imported(raw), elsewhere]))).toEqual([]);
  });

  it('does not tell one of a bank account that no longer feeds it, worded otherwise', () => {
    const removed = imported(tx('2026-12-05', { text: 'KIOSK', entry_reference: 'X9' }));
    expect(told(items([{ transactions: [raw] }], [imported(raw), removed]))).toEqual([]);
  });

  it('knows one of the other addon by the reference of the bank, and doubts any other', () => {
    const given = tx('2026-12-05', { entry_reference: 'R1' });
    const foreign = (reference: string) =>
      other('2026-12-05T00:00:00+00:00', { sourceRecordId: `${LEGACY_SOURCE_PREFIX}ref:${reference}|2026-12-05|5` });
    const bare = other('2026-12-05T00:00:00+00:00', { sourceRecordId: `${LEGACY_SOURCE_PREFIX}T77` });
    expect(one(given, foreign('R1'))).toBe(1);
    expect(one(given, foreign('R2'))).toBe(0);
    const piped = tx('2026-12-05', { entry_reference: 'R1|X' });
    expect(one(piped, foreign('R1|X'))).toBe(1);
    expect(one(piped, foreign('R1'))).toBe(0);
    expect(one(given, bare)).toBe(0);
  });

  it('goes to the transaction with its id before one with the same words alone', () => {
    const [worded, same] = [
      tx('2026-12-05', { transaction_id: 'T1', text: 'ZSHOP' }),
      tx('2026-12-05', { transaction_id: 'T2', text: 'SHOP' }),
    ];
    const before = { ...worded, remittance_information: ['SHOP'] };
    for (const [first, second] of [
      ['f1', 'f2'],
      ['f2', 'f1'],
    ]) {
      const all = [worded, same];
      const copies = [former(before, { id: first }), former(same, { id: second })];
      const list = items([{ transactions: all }], [...all.map((t) => imported(t, {}, all)), ...copies]);
      expect(told(list).map(([, text, ids]) => [text, ids])).toEqual([
        ['ZSHOP', [first]],
        ['SHOP', [second]],
      ]);
    }
  });

  it('goes by the id, then by the reference with the same words, when the bank repeats a reference', () => {
    const shop = (text: string, id?: string) =>
      tx('2026-12-05', { entry_reference: 'R', text, ...(id && { transaction_id: id }) });
    const goesTo = (all: BankTransaction[], kept: BankTransaction) => {
      const copy = former(kept, { sourceRecordId: `${LEGACY_SOURCE_PREFIX}old` });
      return told(items([{ transactions: all }], [...all.map((t) => imported(t, {}, all)), copy])).map(
        ([, text]) => text,
      );
    };
    const [a, z] = [shop('A SHOP', 'T1'), shop('Z SHOP', 'T2')];
    expect(goesTo([a, z], z)).toEqual(['Z SHOP']);
    expect(goesTo([z, a], z)).toEqual(['Z SHOP']);
    // Worded otherwise since, its id still tells it.
    expect(goesTo([a, z], { ...z, remittance_information: ['A SHOP'] })).toEqual(['Z SHOP']);
    expect(goesTo([shop('A SHOP'), shop('Z SHOP')], shop('Z SHOP'))).toEqual(['Z SHOP']);
    // The reference alone comes before the words alone.
    const other = tx('2026-12-05', { entry_reference: 'S', text: 'A SHOP' });
    expect(goesTo([other, shop('Z SHOP')], shop('A SHOP'))).toEqual(['Z SHOP']);
  });

  it('stays with the transaction it is surest of, even when another copy is there', () => {
    const all = ['1', '2'].map((n) => tx('2026-12-05', { entry_reference: `R${n}`, transaction_id: `T${n}` }));
    const copies = ['c1', 'c2'].map((id) => former(all[0], { id, sourceRecordId: `${LEGACY_SOURCE_PREFIX}${id}` }));
    const list = items([{ transactions: all }], [...all.map((t) => imported(t, {}, all)), ...copies]);
    expect(list.map(({ reference, doubles }) => [reference, doubles?.length])).toEqual([
      ['R1', 2],
      ['R2', undefined],
    ]);
  });

  it('is none of a bank account whose number the bank tells otherwise', () => {
    const held = (iban: unknown, more: Partial<BankTransaction> = {}) =>
      tx('2026-12-05', { debtor_account: { iban } as BankTransaction['debtor_account'], ...more });
    const tells = (mine: BankTransaction, theirs: BankTransaction) =>
      told(items([{ transactions: [mine] }], [imported(mine), former(theirs)])).length;
    expect(tells(held('FR76 1111'), held('FR762222'))).toBe(0);
    expect(tells(held('FR76 1111', { transaction_id: 'T' }), held('FR762222', { transaction_id: 'T' }))).toBe(0);
    expect(tells(held('FR76 1111'), held('fr761111'))).toBe(1);
    for (const unknown of [undefined, null, '', 7]) expect(tells(held('FR76 1111'), held(unknown))).toBe(1);
    // The other party's number says nothing of the account.
    const paid = (iban: string) => tx('2026-12-05', { creditor_account: { iban } });
    expect(tells(paid('FR761111'), paid('FR762222'))).toBe(1);
    const got = (iban: string) => ({ ...paid(iban), credit_debit_indicator: 'CRDT' as const });
    expect(tells(got('FR761111'), got('FR762222'))).toBe(0);
  });

  it('is not said to be the one to delete when only its words are the same, under another reference', () => {
    const say = (mine: Partial<BankTransaction>, theirs: Partial<BankTransaction>) => {
      const given = tx('2026-12-05', mine);
      const left = former(tx('2026-12-05', theirs), { sourceRecordId: `${LEGACY_SOURCE_PREFIX}RB` });
      const [item] = items([{ transactions: [given] }], [imported(given), left]);
      return [item.doubles?.length, isFormerCopy(item, left)];
    };
    expect(say({ entry_reference: 'RA' }, { entry_reference: 'RB' })).toEqual([1, false]);
    expect(say({ entry_reference: 'RA', transaction_id: 'T' }, { entry_reference: 'RB', transaction_id: 'T' })).toEqual(
      [1, true],
    );
    expect(say({ entry_reference: 'RA' }, {})).toEqual([1, true]);
  });

  it('takes the place of no other activity', () => {
    const later = tx('2026-12-07');
    const [left, hand] = [former(raw), typed('2026-12-05')];
    // Without the one of 1.x, the one typed is told on the 5th: it still is.
    const list = items([{ transactions: [raw, later] }], [imported(raw), left, hand]);
    expect(told(list)).toEqual([['2026-12-05', 'CORNER SHOP', [left.id, hand.id]]]);
  });
});

describe('what the lists of the bank do not tell', () => {
  const raw = tx('2026-12-05');
  const theirs = tx('2026-12-05', { text: 'CORNER SHOP' });

  it('says nothing while another bank account of the same Wealthfolio account is missing', () => {
    const activities = [imported(raw), imported(theirs, { id: 'theirs', sourceRecordId: `${SOURCE_PREFIX}X` })];
    const withOther = (fed: Fed) => told(items([{ transactions: [raw] }, fed], [...activities, typed('2026-12-05')]));
    // Never loaded, or failed.
    expect(withOther({})).toEqual([]);
    // A period that starts after that day.
    expect(withOther({ transactions: [], load: { since: '2026-12-10' } })).toEqual([]);
    expect(withOther({ transactions: [], load: { since: '2026-12-05' } })).toEqual([]);
    // Read before that day.
    expect(withOther({ transactions: [], load: { at: Date.parse('2026-12-04T09:00:00Z') } })).toEqual([]);
    // Left out of imports, or feeding another account: it has no say.
    expect(withOther({ link: { accountId: undefined, ignored: true } })).toHaveLength(1);
    expect(withOther({ link: { accountId: 'wf-2' } })).toHaveLength(1);
  });

  it('says nothing before the first day each bank account really gave, as a bank may give less without a word', () => {
    const since = { since: '2026-01-01' };
    const fee = tx('2026-07-01', { text: 'MONTHLY FEE', transaction_id: 'A1' });
    const early = tx('2026-02-01', { amount: '7.00' });
    // The fee of the other account, imported then, that its bank no longer gives.
    const gone = imported({ ...fee, transaction_id: 'B1' }, { id: 'gone', sourceRecordId: `${SOURCE_PREFIX}B1` });
    const withOther = (left: ActivityDetails, ...given: BankTransaction[]) =>
      told(
        items(
          [
            { transactions: [fee, early], load: since },
            { transactions: given, load: since },
          ],
          [imported(fee), imported(early), left, ...given.map((t) => imported(t))],
          { from: '2026-01-01' },
        ),
      ).length;
    const later = tx('2026-09-15', { amount: '9.00' });
    const older = tx('2026-06-15', { amount: '9.00' });
    for (const left of [gone, other('2026-07-01T17:20:00+00:00')]) {
      expect(withOther(left, later)).toBe(0);
      // That first day itself may be cut.
      expect(withOther(left, later, tx('2026-07-01', { amount: '9.00' }))).toBe(0);
      // Nothing tells how far an empty answer goes back.
      expect(withOther(left)).toBe(0);
      expect(withOther(left, later, older)).toBe(1);
    }
  });

  it('takes the activity of the other bank account for no double once its list tells it', () => {
    const given = { ...theirs, entry_reference: 'X' };
    const activities = [imported(raw), imported(given)];
    expect(told(items([{ transactions: [raw] }, { transactions: [given] }], activities))).toEqual([]);
    // Typed by hand, it is the one of the other account, not imported yet.
    const list = items([{ transactions: [raw] }, { transactions: [given] }], [imported(raw), typed('2026-12-05')]);
    expect(list.filter(maybeTwice)).toEqual([]);
  });

  it('says nothing at the edge of the period, nor before the first day the account gave', () => {
    const edge = tx('2026-11-16');
    const older = tx('2026-11-01', { amount: '9.00' });
    const tells = (day: string, list = [edge, older]) =>
      told(items([{ transactions: list }], [...list.map((t) => imported(t)), typed(day)])).length;
    expect(tells('2026-11-15')).toBe(0);
    expect(tells('2026-11-16')).toBe(1);
    // A bank that gives less than asked, without a word.
    const only = tx('2026-12-05');
    expect(tells('2026-12-04', [only])).toBe(0);
    expect(tells('2026-12-06', [only])).toBe(1);
  });

  it('depends on no order of the bank accounts, when two give the same transaction', () => {
    const given = { transactions: [tx('2026-11-20', { amount: '9.00' }), raw] };
    const tells = (first: string, second: string) =>
      items(
        [
          { ...given, link: { uid: first } },
          { ...given, link: { uid: second } },
        ],
        [typed('2026-12-05')],
        {
          loads: new Map(
            [first, second].map((uid) => [
              uid,
              { fetched: { ...given, unreadable: [], days: 30, since: '2026-11-15', at: NOW, sentAt: NOW, run: 1 } },
            ]),
          ),
        },
      )
        .filter((item) => item.doubles)
        .map((item) => item.accountUid);
    expect(tells('x', 'y')).toHaveLength(1);
    expect(tells('y', 'x')).toEqual(tells('x', 'y'));
  });

  it('waits as well for one imported while the bank was answering', () => {
    const twin = imported(raw, {
      createdAt: new Date(NOW - 30_000).toISOString(),
      sourceRecordId: `${SOURCE_PREFIX}Z`,
    });
    const tells = (sentAt: number) =>
      told(items([{ transactions: [raw], load: { sentAt } }], [imported(raw), twin])).length;
    expect(tells(NOW - 60_000)).toBe(0);
    expect(tells(NOW - 10_000)).toBe(1);
  });

  it('still tells the new ones after days of lists asked again', () => {
    const day = 24 * 60 * 60_000;
    const kept = [tx('2026-11-10', { amount: '9.00' }), tx('2026-11-20', { amount: '8.00' })];
    const copyOf = (one: BankTransaction, createdAt: number) =>
      imported(one, { createdAt: new Date(createdAt).toISOString(), sourceRecordId: `${SOURCE_PREFIX}Z` });
    const tells = (held: BankTransaction[], left: (asked: number) => ActivityDetails) => {
      const first = NOW - 5 * day;
      const loads = [0, 1, 2, 3, 4, 5].reduce<ListSources['loads']>((all, n) => {
        const at = first + n * day;
        const from = new Date(at - 30 * day).toISOString().slice(0, 10);
        const transactions = [...held, ...(n ? [tx('2026-12-14')] : [])].filter((t) => t.booking_date! >= from);
        return recordLoads(all, [{ uid: 'a', days: 30, at, sentAt: at, run: n + 1, unreadable: [], transactions }]);
      }, new Map());
      return told(
        items([{}], [...held, tx('2026-12-14')].map((t) => imported(t)).concat(left(first)), {
          loads,
          from: '2026-11-01',
        }),
      ).length;
    };
    for (const held of [kept, kept.slice(1)]) {
      expect(tells(held, () => typed('2026-12-14'))).toBe(1);
      expect(tells(held, (first) => copyOf(tx('2026-12-14'), first + 4.5 * day))).toBe(1);
    }
    // Of a day only the first list tells, which may not hold one imported after it.
    const gone = tx('2026-11-12', { amount: '7.00' });
    const early = [kept[0], gone, kept[1]];
    expect(tells(early, (first) => copyOf(gone, first - day))).toBe(1);
    expect(tells(early, (first) => copyOf(gone, first + day))).toBe(0);
  });

  it('waits for the next list before it tells one this addon imported since', () => {
    const twin = imported(raw, {
      createdAt: new Date(NOW + 60_000).toISOString(),
      sourceRecordId: `${SOURCE_PREFIX}Z`,
    });
    const before = { ...twin, createdAt: new Date(NOW - 60_000).toISOString() };
    expect(one(raw, twin)).toBe(0);
    expect(one(raw, before)).toBe(1);
  });

  it('says nothing of an account Wealthfolio could not give again, nor of one archived, lost or deleted', () => {
    const activities = [imported(raw), typed('2026-12-05')];
    const fed = [{ transactions: [raw] }];
    expect(told(items(fed, activities))).toHaveLength(1);
    expect(told(items(fed, activities, { unread: new Map([['wf-1', true]]) }))).toEqual([]);
    expect(told(items(fed, activities, { names: new Map() }))).toEqual([]);
    expect(told(items(fed, activities, { activities: new Map() }))).toEqual([]);
    for (const absent of ['archived', 'unknown'] as const) {
      expect(items([{ transactions: [raw], link: { absent } }], activities)).toEqual([]);
    }
    // Shown without its link (`withAbsent`).
    const unlinked = { absent: 'deleted' as const, accountId: undefined };
    expect(told(items([{ transactions: [raw], link: unlinked }], activities))).toEqual([]);
  });

  it('shows a period shorter than the list, whose other transactions still count', () => {
    const [early, late] = [tx('2026-12-01'), tx('2026-12-02')];
    const activities = [imported(late), typed('2026-12-01')];
    expect(told(items([{ transactions: [early, late] }], activities, { from: '2026-12-02' }))).toEqual([]);
  });
});

describe('a transaction not imported yet', () => {
  const raw = tx('2026-12-05');

  it('tells the activity already there, which its tab and the tag leave out', () => {
    const list = items([{ transactions: [raw] }], [typed('2026-12-05')]);
    expect(told(list)).toHaveLength(1);
    expect(list.map(maybeTwice)).toEqual([false]);
    expect(filterEntries(list, { status: 'doubles', query: '' })).toMatchObject({
      matching: [],
      counts: { doubles: 0 },
    });
  });

  it('says nothing of one before the start date', () => {
    const link = { importFrom: '2026-12-10' };
    expect(told(items([{ transactions: [raw], link }], [typed('2026-12-05')]))).toEqual([]);
  });
});

describe('the day of an activity, in each time zone', () => {
  const raw = tx('2026-12-05');
  const before = tx('2026-12-01', { amount: '9.00' });
  const near = tx('2026-12-07');
  /** The day whose line is told, between the 5th, imported, and the 7th, not yet. */
  const day = (date: string, zone: string, settings = zone) =>
    told(
      items([{ transactions: [raw, near, before] }], [imported(raw), imported(before), other(date)], {
        timeZone: settings,
        deviceZone: zone,
      }),
    ).map(([on]) => on);

  it('reads a file, stored at the midnight of the device', () => {
    expect(day('2026-12-04T23:00:00+00:00', PARIS)).toEqual(['2026-12-05']);
    expect(day('2026-12-05T05:00:00+00:00', 'America/New_York')).toEqual(['2026-12-05']);
    expect(day('2026-12-04T11:00:00+00:00', 'Pacific/Auckland')).toEqual(['2026-12-05']);
  });

  it('reads one typed by hand, stored at the moment the device showed', () => {
    // 00:30 and 23:30 on the 5th, there.
    expect(day('2026-12-04T23:30:00+00:00', PARIS)).toEqual(['2026-12-05']);
    expect(day('2026-12-05T22:30:00+00:00', PARIS)).toEqual(['2026-12-05']);
    expect(day('2026-12-05T05:30:00+00:00', 'America/New_York')).toEqual(['2026-12-05']);
    expect(day('2026-12-06T04:30:00+00:00', 'America/New_York')).toEqual(['2026-12-05']);
    expect(day('2026-12-04T11:30:00+00:00', 'Pacific/Auckland')).toEqual(['2026-12-05']);
    expect(day('2026-12-05T10:30:00+00:00', 'Pacific/Auckland')).toEqual(['2026-12-05']);
  });

  it('reads a day given without a time, at midnight UTC, and the day Wealthfolio shows in its own zone', () => {
    expect(day('2026-12-05T00:00:00+00:00', 'America/New_York')).toEqual(['2026-12-05']);
    expect(day('2026-12-05T00:00:00+00:00', 'Pacific/Auckland')).toEqual(['2026-12-05']);
    expect(day('2026-12-05', 'America/New_York')).toEqual(['2026-12-05']);
    expect(day('2026-12-05T20:00:00+00:00', 'Pacific/Auckland', PARIS)).toEqual(['2026-12-05']);
  });

  it('goes by the day given without a time before the one it falls on west of UTC', () => {
    const zone = { timeZone: 'America/New_York', deviceZone: 'America/New_York' };
    const days = (date: string, all: BankTransaction[], known = all) =>
      told(items([{ transactions: all }], [...known.map((t) => imported(t, {}, all)), other(date)], zone)).map(
        ([day]) => day,
      );
    const [before, own] = [tx('2026-12-04'), tx('2026-12-05')];
    expect(days('2026-12-05T00:00:00+00:00', [before, own])).toEqual(['2026-12-05']);
    // Even when the one of the day before is not imported yet.
    expect(days('2026-12-05T00:00:00+00:00', [before, own], [own])).toEqual(['2026-12-05']);
    // Typed there in the evening, it is of the day the device showed.
    expect(days('2026-12-05T00:30:00+00:00', [before, own])).toEqual(['2026-12-04']);
    // Alone, the other day still counts.
    expect(days('2026-12-05T00:00:00+00:00', [tx('2026-12-01', { amount: '9.00' }), before])).toEqual(['2026-12-04']);
  });
});
