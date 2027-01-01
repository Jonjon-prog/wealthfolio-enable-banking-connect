import type { ActivityDetails } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import type { BankTransaction } from './bank-transaction';
import { LEGACY_ADDON_ID, LEGACY_SOURCE_PREFIX, SOURCE_PREFIX } from './addon-id';
import {
  bankDates,
  changedSince,
  entryNote,
  importProblem,
  twiceNote,
  willCreate,
  type NoteContext,
} from './entry-detail';
import { entryItems, type EntryItem } from './entry-list';
import { formatEnglish, msg } from './message';
import type { AccountResult, Connection, LinkedAccount } from './state';

const NOW = Date.parse('2026-12-15T11:40:00Z');
const DAY = 86_400_000;
const SYNCED = { lastSyncedAt: Date.parse('2026-12-14T08:00:00Z'), lastSyncedOn: '2026-12-14' };

const tx = (more: Partial<BankTransaction> = {}): BankTransaction => ({
  entry_reference: 'R1',
  transaction_amount: { amount: '18.50', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-15',
  remittance_information: ['BOOKSHOP'],
  ...more,
});
const linked = (more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u1',
  name: 'Current',
  currency: 'EUR',
  accountId: 'wf',
  ...SYNCED,
  ...more,
});
const bank = (account: LinkedAccount, more: Partial<Connection> = {}): Connection => ({
  sessionId: 's1',
  aspsp: { name: 'Example Bank', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts: [account],
  ...more,
});
const result = (more: Partial<AccountResult>): AccountResult =>
  ({ at: NOW - DAY / 2, accountId: 'wf', ...more }) as AccountResult;

const itemOf = (
  connection: Connection,
  raw = tx(),
  { type = 'CASH', activities = [] }: { type?: string; activities?: ActivityDetails[] } = {},
): EntryItem =>
  entryItems(
    {
      connections: [connection],
      loads: new Map([
        [
          'u1',
          {
            fetched: {
              transactions: [raw],
              unreadable: [],
              days: 365,
              since: '2025-12-15',
              at: NOW,
              sentAt: NOW,
              run: 1,
            },
          },
        ],
      ]),
      activities: new Map([['wf', activities]]),
      names: new Map([['wf', 'Checking']]),
      types: new Map(type ? [['wf', type]] : []),
      unread: new Map(),
    },
    '2025-12-15',
  )[0];

/** The note of the one transaction of an account, its text as the log would write it. */
function note(
  account: LinkedAccount,
  {
    raw,
    item,
    ...more
  }: Omit<Partial<NoteContext>, 'item'> & { raw?: BankTransaction; item?: Partial<EntryItem> } = {},
  connection: Partial<Connection> = {},
) {
  const its = bank(account, connection);
  const { sentence, ...rest } = entryNote({
    item: { ...itemOf(its, raw), ...item },
    connection: its,
    now: NOW,
    configured: true,
    check: { state: 'ready', activityType: 'WITHDRAWAL' },
    ...more,
  });
  return { ...rest, said: formatEnglish(sentence) };
}

const LAST = 'Last sync of this account: 2026-12-14.';
const NOW_TOO = 'You can import it now.';

describe('the note of a transaction not imported', () => {
  it('says when its account last synced and that the next sync will import it', () => {
    expect(note(linked())).toEqual({
      title: msg('entries.notImportedYet'),
      tone: 'warn',
      said: `${LAST} The next sync will import it; you can also import it now.`,
      errors: [],
      action: 'import',
      waits: false,
    });
  });

  it('says that its account was never synced, as after its link', () => {
    const never = linked({ lastSyncedAt: undefined, lastSyncedOn: undefined });
    expect(note(never).said).toBe(
      'This account has not been synced yet. The next sync will import it; you can also import it now.',
    );
  });

  it('does not take the sync of another Wealthfolio account for one of this link', () => {
    const moved = linked({ lastResult: result({ accountId: 'other', imported: 3 }) });
    expect(note(moved).said).toMatch(/^This account has not been synced yet\./);
  });

  it('gives the date an older version kept when no moment was', () => {
    expect(note(linked({ lastSyncedAt: undefined, lastSyncedOn: '2026-12-10' })).said).toMatch(
      /^Last sync of this account: 2026-12-10\./,
    );
  });

  it('promises nothing until Wealthfolio has checked it', () => {
    expect(note(linked(), { check: undefined })).toMatchObject({ said: `${LAST} ${NOW_TOO}`, action: 'import' });
  });

  it('says that the bank may no longer give an old one', () => {
    const raw = tx({ booking_date: '2026-09-15' });
    expect(note(linked(), { raw }).said).toBe(
      `${LAST} The next sync will import it if the bank still gives it. ${NOW_TOO}`,
    );
    const recent = tx({ booking_date: '2026-09-17' });
    expect(note(linked(), { raw: recent }).said).toMatch(/you can also import it now\.$/);
  });

  describe('once the auto sync asks for the recent transactions alone', () => {
    const at = SYNCED.lastSyncedAt;
    const short = (more: Partial<LinkedAccount> = {}) =>
      linked({
        lastResult: { at, accountId: 'wf', imported: 0 },
        wholeRead: { on: '2026-12-14', at, since: '2025-12-15' },
        ...more,
      });
    const said = (booking_date: string, account = short()) => note(account, { raw: tx({ booking_date }) }).said;
    const MANUAL = `A manual sync will import it if the bank still gives it. ${NOW_TOO}`;

    it('promises a manual sync alone for one older than that', () => {
      expect(said('2026-10-15')).toBe(`${LAST} The next sync will import it; you can also import it now.`);
      expect(said('2026-10-14')).toBe(`${LAST} ${MANUAL}`);
      expect(said('2026-01-14')).toBe(`${LAST} ${MANUAL}`);
    });

    it('says so after a failure too, unless the next sync reads the whole history', () => {
      const failed = { lastResult: result({ failure: { cause: 'rateLimit' } }) };
      const last = 'Last successful sync of this account: 2026-12-14. The last sync of this account failed.';
      expect(said('2026-10-14', short(failed))).toBe(`${last} ${MANUAL}`);
      expect(said('2026-10-14', short({ ...failed, wholeRead: undefined }))).toBe(
        `${last} The next one that succeeds will import it. ${NOW_TOO}`,
      );
    });

    it('promises the next sync again once it reads the whole history', () => {
      const due = short({ wholeRead: { on: '2026-12-08', at, since: '2025-12-15' } });
      expect(said('2026-10-14', due)).toMatch(/The next sync will import it;/);
    });
  });

  it('tells what stops its account from syncing, and still offers the import', () => {
    const cases: Array<[string, ReturnType<typeof note>]> = [
      ['Sync is paused for this account: it will not import this transaction.', note(linked({ syncEnabled: false }))],
      [
        'No sync is possible: api.enablebanking.com is not approved.',
        note(linked(), { apiHost: { approved: false, readAt: NOW } }),
      ],
      ['No sync is possible: the Enable Banking credentials are missing.', note(linked(), { configured: false })],
      [
        'The consent for Example Bank has ended: no sync until it is renewed.',
        note(linked(), {}, { validUntil: '2026-12-01T00:00:00Z' }),
      ],
    ];
    for (const [sentence, told] of cases) {
      expect(told).toMatchObject({ said: `${LAST} ${sentence} ${NOW_TOO}`, action: 'import', waits: false });
    }
  });

  it('says nothing of credentials still being read', () => {
    expect(note(linked(), { configured: undefined }).said).toMatch(/The next sync will import it;/);
  });

  it('tells a consent a sync found revoked as one that has ended', () => {
    const failed = linked({ lastResult: result({ failure: { cause: 'consent' } }) });
    expect(note(failed).said).toBe(
      'Last successful sync of this account: 2026-12-14. The consent for Example Bank has ended: no sync until it is renewed. You can import it now.',
    );
  });

  it('tells a sync that failed, and its last success when there is one', () => {
    const failure = { lastResult: result({ failure: { cause: 'bank' } }) };
    const failed = 'The last sync of this account failed. The next one that succeeds will import it.';
    expect(note(linked(failure)).said).toBe(`Last successful sync of this account: 2026-12-14. ${failed} ${NOW_TOO}`);
    const never = linked({ ...failure, lastSyncedAt: undefined, lastSyncedOn: undefined });
    expect(note(never).said).toBe(`${failed} ${NOW_TOO}`);
  });

  it('promises no more of the next sync after a failure than it knows', () => {
    const failed = linked({ lastResult: result({ failure: { cause: 'bank' } }) });
    const last = 'Last successful sync of this account: 2026-12-14. The last sync of this account failed.';
    expect(note(failed, { raw: tx({ booking_date: '2026-09-15' }) }).said).toBe(
      `${last} The next sync will import it if the bank still gives it. ${NOW_TOO}`,
    );
    expect(note(failed, { check: undefined }).said).toBe(`${last} ${NOW_TOO}`);
  });

  it('waits for a sync of its account', () => {
    expect(note(linked(), { syncing: true })).toMatchObject({
      said: `${LAST} A sync is running.`,
      action: 'import',
      waits: true,
    });
    // Sync all leaves a paused account out.
    expect(note(linked({ syncEnabled: false }), { syncing: true })).toMatchObject({ waits: false });
  });

  it('offers no import of what Wealthfolio refuses, with its own words', () => {
    const told = note(linked(), { check: { state: 'refused', errors: ['Invalid symbol'] } });
    expect(told).toMatchObject({
      said: `${LAST} Wealthfolio refuses this transaction: a sync will not import it either.`,
      errors: ['Invalid symbol'],
    });
    expect(told.action).toBeUndefined();
  });

  it('offers no import of one Wealthfolio holds from elsewhere', () => {
    const told = note(linked(), { check: { state: 'held' } });
    expect(told.said).toBe(`${LAST} Wealthfolio already holds the same activity, from another import.`);
    expect(told.action).toBeUndefined();
  });

  it('leaves one in doubt to a sync, and says what stops that sync', () => {
    const doubt = 'The bank gives this reference to several transactions: only a sync can import this one.';
    const told = note(linked(), { item: { doubt: true } });
    expect(told.said).toBe(`${LAST} ${doubt}`);
    expect(told.action).toBeUndefined();
    expect(note(linked({ syncEnabled: false }), { item: { doubt: true } }).said).toBe(
      `${LAST} ${doubt} Sync is paused for this account: it will not import this transaction.`,
    );
    expect(note(linked(), { outcome: { state: 'doubt' } }).said).toBe(`${LAST} ${doubt}`);
  });

  it('takes what an import just learned over the check made before it', () => {
    const refused = note(linked(), { outcome: { state: 'refused', errors: [] } });
    expect(refused.said).toMatch(/Wealthfolio refuses this transaction/);
    // The import brings no words of its own: those of the check are still true.
    expect(
      note(linked(), {
        check: { state: 'refused', errors: ['Invalid symbol'] },
        outcome: { state: 'refused', errors: [] },
      }).errors,
    ).toEqual(['Invalid symbol']);
    expect(note(linked(), { outcome: { state: 'held' } }).said).toMatch(/already holds the same activity/);
  });

  it('offers a new try after an import that failed or came too late', () => {
    expect(note(linked(), { outcome: { state: 'failed', problem: 'Offline' } })).toMatchObject({
      action: 'import',
      failed: { title: msg('entries.detail.failed'), text: 'Offline' },
    });
    expect(note(linked(), { outcome: { state: 'changed' } })).toMatchObject({
      action: 'import',
      failed: { title: msg('entries.detail.linkChanged') },
    });
    expect(note(linked(), { outcome: { state: 'absent', absent: 'archived' } })).toMatchObject({
      action: 'import',
      failed: { title: msg('entries.detail.failed'), text: msg('editAccount.archived') },
    });
  });

  it('sends an account to link to its link', () => {
    const told = note(linked({ accountId: undefined, lastSyncedAt: undefined, lastSyncedOn: undefined }));
    expect(told).toEqual({
      title: msg('entries.notLinked'),
      tone: 'warn',
      said: 'This bank account is not linked to any Wealthfolio account.',
      errors: [],
      action: 'link',
      waits: false,
    });
  });

  it('gives the start date the user chose, with nothing to do', () => {
    const told = note(linked({ importFrom: '2026-12-16' }));
    expect(told).toEqual({
      title: msg('entries.beforeStartTag'),
      tone: 'calm',
      said: 'This transaction is before the start date of the account (2026-12-16), so it is not imported.',
      errors: [],
      waits: false,
    });
  });
});

describe('what an import would create', () => {
  const say = (raw: BankTransaction, type?: string, check?: NoteContext['check']) =>
    formatEnglish(willCreate(itemOf(bank(linked()), raw, { type }), '€18.50', check));
  const credit = tx({ credit_debit_indicator: 'CRDT' });

  it('says it with the words of a cash account', () => {
    expect(say(tx())).toBe('The import will create a withdrawal of €18.50 in Checking, dated 2026-12-15.');
    expect(say(credit)).toBe('The import will create a deposit of €18.50 in Checking, dated 2026-12-15.');
  });

  it('says it with the words of a credit card', () => {
    expect(say(tx(), 'CREDIT_CARD')).toBe('The import will create a purchase of €18.50 on Checking, dated 2026-12-15.');
    expect(say(credit, 'CREDIT_CARD')).toBe(
      'The import will create a payment of €18.50 on Checking, dated 2026-12-15.',
    );
  });

  it('names neither type nor account when Wealthfolio did not tell them', () => {
    expect(say(tx(), '')).toBe(
      'The import will create an activity of €18.50 in the linked Wealthfolio account, dated 2026-12-15.',
    );
  });

  it('follows the check, which knows a cash account became a card', () => {
    expect(say(credit, 'CASH', { state: 'ready', activityType: 'TRANSFER_IN' })).toBe(
      'The import will create a payment of €18.50 on Checking, dated 2026-12-15.',
    );
  });
});

describe('the dates the bank gives', () => {
  it('names each one it gave, and no other', () => {
    const raw = tx({ value_date: '2026-12-16', transaction_date: '2026-12-13T09:00:00Z' });
    expect(bankDates(raw)).toEqual([
      { name: msg('entries.detail.bookingDate'), value: { calendarDate: '2026-12-15' } },
      { name: msg('entries.detail.valueDate'), value: { calendarDate: '2026-12-16' } },
      { name: msg('entries.detail.transactionDate'), value: { calendarDate: '2026-12-13' } },
    ]);
    expect(bankDates(tx({ value_date: null, transaction_date: '' }))).toHaveLength(1);
  });

  it('shows one that is no date as the bank wrote it: only the first is checked when it is read', () => {
    const raw = tx({ value_date: 'soon', transaction_date: 20261216 as never });
    expect(bankDates(raw).slice(1)).toEqual([{ name: msg('entries.detail.valueDate'), value: 'soon' }]);
  });
});

describe('an import that did not go through, told away from its detail', () => {
  const told = (outcome: Parameters<typeof importProblem>[1], raw = tx()) => {
    const problem = importProblem(itemOf(bank(linked()), raw), outcome);
    return problem && formatEnglish(problem);
  };
  const failed = 'The transaction BOOKSHOP of 2026-12-15 could not be imported.';

  it('names its transaction, then why', () => {
    expect(told({ state: 'failed', problem: 'Offline' })).toBe(`${failed} Offline`);
    expect(told({ state: 'refused', errors: ['Invalid symbol'] })).toBe(
      `${failed} Wealthfolio refuses this transaction: a sync will not import it either.`,
    );
    expect(told({ state: 'doubt' })).toMatch(/only a sync can import this one\.$/);
    expect(told({ state: 'changed' })).toMatch(/The link of this account changed meanwhile/);
    expect(told({ state: 'absent', absent: 'archived' })).toBe(
      `${failed} This account is archived in Wealthfolio: nothing more is imported into it. Restore it, or choose another account.`,
    );
    expect(told({ state: 'absent', absent: 'unknown' })).toMatch(/This account cannot be found in Wealthfolio/);
  });

  it('names it by its other party, or by its date alone, when the bank gives no text', () => {
    const party = tx({ remittance_information: [], creditor: { name: 'Example Shop' } });
    expect(told({ state: 'failed', problem: 'Offline' }, party)).toMatch(/^The transaction Example Shop of/);
    expect(told({ state: 'failed', problem: 'Offline' }, tx({ remittance_information: [] }))).toBe(
      'The transaction of 2026-12-15 could not be imported. Offline',
    );
  });

  it('says nothing of one Wealthfolio has, imported here or already there', () => {
    expect(told({ state: 'imported', id: 'R1' })).toBeUndefined();
    expect(told({ state: 'held' })).toBeUndefined();
  });
});

describe('an activity changed in Wealthfolio', () => {
  const activity = (more: Partial<ActivityDetails> = {}): ActivityDetails =>
    ({
      id: 'a1',
      accountId: 'wf',
      activityType: 'WITHDRAWAL',
      amount: '18.5',
      currency: 'EUR',
      date: '2026-12-15T00:00:00+00:00',
      sourceSystem: 'addon:enable-banking-connect',
      sourceRecordId: 'addon:enable-banking-connect:R1',
      ...more,
    }) as ActivityDetails;
  const changed = (more: Partial<ActivityDetails>, raw = tx()) =>
    changedSince(itemOf(bank(linked()), raw, { activities: [activity(more)] }));

  it('is told by its amount, its currency or its day, each apart', () => {
    expect(changed({})).toEqual([]);
    expect(changed({ amount: '19' })).toEqual(['amount']);
    expect(changed({ amount: null })).toEqual(['amount']);
    expect(changed({ currency: 'USD' })).toEqual(['amount']);
    expect(changed({ date: '2026-12-14T00:00:00+00:00' })).toEqual(['day']);
    expect(changed({ amount: '19', date: '2026-12-14T00:00:00+00:00' })).toEqual(['amount', 'day']);
  });

  it('is not told by the hour of its day, which earlier versions stored otherwise', () => {
    for (const hour of ['00', '10', '12']) expect(changed({ date: `2026-12-15T${hour}:00:00+00:00` })).toEqual([]);
  });

  it('is not told by its type, which the user corrects on purpose', () => {
    expect(changed({ activityType: 'TRANSFER_OUT' as ActivityDetails['activityType'] })).toEqual([]);
  });

  it('is not told by a day the bank gives with its time, which Wealthfolio may keep in another zone', () => {
    const raw = tx({ booking_date: '2026-12-15T23:30:00-05:00' });
    expect(changed({ date: '2026-12-16T04:30:00+00:00' }, raw)).toEqual([]);
  });

  it('is told by a day changed in Wealthfolio, even where the bank gives its own with its time', () => {
    const late = tx({ booking_date: '2026-12-15T23:30:00-05:00' });
    expect(changed({ date: '2026-12-18T00:00:00+00:00' }, late)).toEqual(['day']);
    // The user gave it the day of the bank.
    expect(changed({ date: '2026-12-15T00:00:00+00:00' }, late)).toEqual([]);
    const early = tx({ booking_date: '2026-12-15T00:00:00+01:00' });
    expect(changed({ date: '2026-12-14T23:00:00+00:00' }, early)).toEqual([]);
    expect(changed({ date: '2026-12-14T00:00:00+00:00' }, early)).toEqual(['day']);
  });

  it('says nothing of one not imported', () => {
    expect(changedSince(itemOf(bank(linked())))).toEqual([]);
  });
});

describe('what is said of a transaction that may be twice', () => {
  const other = (more: object = {}) =>
    ({ id: 'x', date: '2026-12-15T09:00:00+00:00', amount: '18.5', currency: 'EUR', ...more }) as ActivityDetails;
  const own = other({ id: 'own', sourceRecordId: `${SOURCE_PREFIX}h:1` });
  const former = other({
    sourceRecordId: `${LEGACY_SOURCE_PREFIX}T1`,
    metadata: { addons: { [LEGACY_ADDON_ID]: { raw: tx() } } },
  });
  const say = (activity: ActivityDetails | undefined, doubles?: ActivityDetails[]) => {
    const found = twiceNote({ ...itemOf(bank(linked())), activity, doubles });
    return found && formatEnglish(found);
  };

  it('never says that it is, nor which one to delete', () => {
    expect(say(own, [other()])).toBe(
      'This Wealthfolio account holds another activity of the same amount, on the same day or close to it. If it is the same transaction, it is there twice. Compare them before you delete one: the addon deletes nothing.',
    );
    expect(say(own, [other(), other()])).toBe(
      'This Wealthfolio account holds 2 other activities of the same amount, on the same day or close to it. If it is the same transaction, it is there several times. Compare them before you delete any: the addon deletes nothing.',
    );
  });

  it('says what the guide does of the pair of 1.x and 2.0.0, and of that pair alone', () => {
    expect(say(own, [former])).toMatch(
      /twice\. The other activity comes from version 1 of the addon\. If it is indeed the same, delete that one\. If you had edited it, make the same changes on this one first\.$/,
    );
    // The one of 1.x is the transaction's own, and the other came another way.
    expect(say(former, [other()])).toMatch(/Compare them/);
    expect(say(former, [former])).toMatch(/Compare them/);
    expect(say(own, [former, other()])).toMatch(/Compare them/);
  });

  it('speaks of neither the amount nor the day once one shown has another', () => {
    const like =
      'This Wealthfolio account holds another activity that looks like this transaction. If it is the same transaction, it is there twice.';
    for (const edited of [
      { amount: '20' },
      { amount: null },
      { currency: 'USD' },
      { date: '2026-12-18T09:00:00+00:00' },
      { date: '2026-12-09T09:00:00+00:00' },
    ]) {
      expect(say(own, [other(edited)])).toContain(like);
      expect(say(own, [{ ...former, ...edited } as ActivityDetails])).toContain(
        `${like} The other activity comes from`,
      );
      const found = note(linked(), { item: { doubles: [other(edited)] } }).twice!;
      expect(formatEnglish(found)).toMatch(
        /^This Wealthfolio account already holds an activity that looks like this tr/,
      );
    }
    for (const same of [{ amount: '-18.50' }, { date: '2026-12-13T09:00:00+00:00' }]) {
      expect(say(own, [other(same)])).toContain('another activity of the same amount, on the same day or close to it.');
    }
    expect(say(own, [other(), other({ amount: '20' })])).toContain('2 other activities that look like');
  });

  it('says nothing without another activity, nor in its place before an import', () => {
    expect(say(own)).toBeUndefined();
    expect(say(undefined, [other()])).toBeUndefined();
  });

  it('warns before an import, but where Wealthfolio refuses it or already says so', () => {
    const twice = (more: Parameters<typeof note>[1] = {}) => {
      const found = note(linked(), { item: { doubles: [other()] }, ...more }).twice;
      return found && formatEnglish(found);
    };
    expect(twice()).toBe(
      'This Wealthfolio account already holds an activity of the same amount, on the same day or close to it. If it is the same transaction, importing it would duplicate it.',
    );
    expect(twice({ item: { doubles: [other(), other()] } })).toMatch(/already holds 2 activities/);
    expect(twice({ item: {} })).toBeUndefined();
    expect(twice({ check: { state: 'held' } })).toBeUndefined();
    expect(twice({ outcome: { state: 'held' } })).toBeUndefined();
    expect(twice({ check: { state: 'refused', errors: [] } })).toBeUndefined();
  });
});
