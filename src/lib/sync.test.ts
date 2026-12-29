import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import type { BankTransaction } from './bank-transaction';
import { ApiError, HostNotApprovedError, UnreachableError } from './client';
import { credentialsRefusedAt } from './credentials';
import { ENGLISH_FORMAT } from './formatting';
import { AddonError, andList, formatEnglish, msg, render } from './message';
import { bandState, consentFailed, lineFailure } from './overview';
import { recentStart } from './recent-period';
import { summarizeRun } from './run-summary';
import { isSynced } from './setup';
import {
  ExpiredConsentError,
  failureCause,
  failureLine,
  failureMessages,
  leftOutLine,
  recordSyncs,
  refusedBank,
  storedFailure,
  syncConnection,
  unexplained,
  type AccountOutcome,
  type SyncDeps,
} from './sync';
import type { AccountResult, Connection } from './state';

const connection: Connection = {
  sessionId: 's1',
  aspsp: { name: 'Bank', country: 'FR' },
  validUntil: '2027-06-01T00:00:00Z',
  accounts: [
    { uid: 'u1', name: 'Checking', currency: 'EUR', accountId: 'wf-1', lastSyncedOn: '2026-11-20' },
    { uid: 'u2', name: 'Savings', currency: 'EUR' },
  ],
};

const tx = (ref: string) => ({
  entry_reference: ref,
  transaction_amount: { amount: '1.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT' as const,
  booking_date: '2026-11-25',
});

function deps(overrides: Partial<SyncDeps> = {}): SyncDeps {
  return {
    getTransactions: vi.fn(async () => [tx('a'), tx('b')]),
    getActivities: vi.fn(async () => []),
    checkImport: vi.fn(async (rows) => rows),
    importActivities: vi.fn(async (rows) => ({ summary: { imported: rows.length, duplicates: 0, skipped: 0 } })),
    today: () => '2026-11-27',
    now: () => 1_800_000_000_000,
    ...overrides,
  };
}

describe('syncConnection', () => {
  describe('an import Wealthfolio answers without success', () => {
    const answered = (summary: Awaited<ReturnType<SyncDeps['importActivities']>>['summary']) =>
      vi.fn(async () => ({ summary }));

    it('is a failure of the account, never a sync that brought nothing', async () => {
      const importActivities = answered({ imported: 0, duplicates: 0, skipped: 1, success: false });
      const { reports, outcomes } = await syncConnection(connection, deps({ importActivities }));
      expect(outcomes).toEqual([
        {
          sessionId: 's1',
          uid: 'u1',
          result: { at: 1_800_000_000_000, accountId: 'wf-1', failure: { cause: 'rejected' } },
        },
      ]);
      expect(formatEnglish(reports[0].failure!.error)).toBe(
        'Wealthfolio refused at least one transaction of this account, so it imported none.',
      );
      expect(reports[0]).not.toHaveProperty('imported');
      expect(unexplained({ cause: 'rejected' })).toBe(false);
    });

    it('is a success when no transaction was sent, as Wealthfolio says the same of an empty list', async () => {
      const importActivities = answered({ imported: 0, duplicates: 0, skipped: 0, success: false });
      const { outcomes } = await syncConnection(
        connection,
        deps({ importActivities, getTransactions: vi.fn(async () => []) }),
      );
      expect(outcomes[0]).toMatchObject({ result: { imported: 0 }, lastSyncedOn: '2026-11-27' });
    });

    it('is a success on a Wealthfolio that does not say', async () => {
      const { outcomes } = await syncConnection(connection, deps());
      expect(outcomes[0].result).toMatchObject({ imported: 2 });
    });
  });

  describe('transactions Wealthfolio refuses one by one', () => {
    const answered = (imported: number, duplicates: number, skipped: number) =>
      deps({ importActivities: vi.fn(async () => ({ summary: { imported, duplicates, skipped, success: true } })) });

    it('are counted beside what it imported, apart from the duplicates', async () => {
      const { outcomes } = await syncConnection(connection, answered(1, 3, 5));
      expect(outcomes[0]).toMatchObject({ result: { imported: 1, refused: 2 }, lastSyncedOn: '2026-11-27' });
      expect(leftOutLine('Sync', outcomes)).toBe('Sync: Wealthfolio refused 2 transactions.');
    });

    it('are still told when nothing was new, as each sync meets them again', async () => {
      const { outcomes } = await syncConnection(connection, answered(0, 3, 5));
      expect(outcomes[0].result).toMatchObject({ imported: 0, refused: 2 });
    });

    it('fail the account when it refused them all: nothing was imported, and nothing was there already', async () => {
      const { outcomes } = await syncConnection(connection, answered(0, 0, 2));
      expect(outcomes[0].result).toMatchObject({ failure: { cause: 'rejected' } });
      expect(outcomes[0]).not.toHaveProperty('lastSyncedOn');
      expect(leftOutLine('Sync', outcomes)).toBeUndefined();
    });

    it('do not fail an account whose transactions came under the former addon id', async () => {
      const d = answered(0, 0, 1);
      d.getActivities = vi.fn(async () => [{ sourceRecordId: 'addon:enable-banking-sync:a' }]);
      const { outcomes } = await syncConnection(connection, d);
      expect(outcomes[0].result).toMatchObject({ imported: 0, refused: 1 });
    });

    it('leave no trace when only duplicates were skipped', async () => {
      const { outcomes } = await syncConnection(connection, answered(1, 1, 1));
      expect(outcomes[0].result).not.toHaveProperty('refused');
    });
  });

  describe('transactions the addon cannot read', () => {
    const run = async (answer: unknown[], more: Partial<SyncDeps> = {}, importFrom?: string) => {
      const d = deps({ getTransactions: vi.fn(async () => answer as BankTransaction[]), ...more });
      const accounts = [{ ...connection.accounts[0], importFrom }];
      const { outcomes } = await syncConnection({ ...connection, accounts }, d);
      const sent = vi.mocked(d.importActivities).mock.calls[0]?.[0];
      return { outcomes, result: outcomes[0].result, sent: sent?.map((row) => row.sourceRecordId) };
    };

    it.each([
      ['nothing at all', null],
      ['no amount', { ...tx('bad'), transaction_amount: undefined }],
      ['no currency', { ...tx('bad'), transaction_amount: { amount: '1.00' } }],
      ['no direction', { ...tx('bad'), credit_debit_indicator: undefined }],
      ['no day', { ...tx('bad'), booking_date: null }],
      ['a day that is none', { ...tx('bad'), booking_date: '25/11/2026' }],
      ['a text that is no list', { ...tx('bad'), remittance_information: 'TEXT' }],
      ['a name that is no text', { ...tx('bad'), creditor: { name: {} } }],
    ])('stop none of the others, and are counted: %s', async (_what, bad) => {
      const { outcomes, result, sent } = await run([tx('a'), bad, tx('b')]);
      expect(sent).toEqual(['a', 'b']);
      expect(result).toMatchObject({ imported: 2, unreadable: 1 });
      expect(outcomes[0].lastSyncedOn).toBe('2026-11-27');
    });

    it.each(['five', '', ' ', '1,50'])(
      'send no amount Wealthfolio would hold as none or as zero: %j',
      async (amount) => {
        const bad = { ...tx('bad'), transaction_amount: { amount, currency: 'EUR' } };
        const importActivities = vi.fn(async (rows: ActivityImport[]) => ({
          summary: { imported: rows.length, duplicates: 0, skipped: 0 },
        }));
        const { result, sent } = await run([bad, tx('a')], { importActivities });
        expect(sent).toEqual(['a']);
        expect(importActivities.mock.calls[0][0].map((row) => row.amount)).toEqual([1]);
        expect(result).toMatchObject({ imported: 1, unreadable: 1 });
      },
    );

    it('are told alone when the bank gave nothing else, never as an account up to date', async () => {
      const { result } = await run([null, null]);
      expect(result).toMatchObject({ imported: 0, unreadable: 2 });
    });

    it('count neither before the start date of the account, nor while the bank does not call them booked', async () => {
      const bad = { ...tx('bad'), transaction_amount: undefined };
      const old = { ...bad, booking_date: '2026-11-01' };
      const pending = { ...tx('later'), booking_date: null, status: 'PDNG' };
      expect((await run([old, pending, tx('a')], {}, '2026-11-20')).result).not.toHaveProperty('unreadable');
      expect((await run([old, bad, { ...bad, booking_date: '' }], {}, '2026-11-20')).result).toMatchObject({
        unreadable: 2,
      });
    });

    it('change no id of the others, and none is given to them', async () => {
      const twice = [tx('a'), { ...tx('a'), transaction_amount: undefined }, tx('a')];
      expect((await run(twice)).sent).toEqual(['a', 'a#1']);
    });

    it('reach the log of Wealthfolio as a number alone, after what it refused', async () => {
      const importActivities = vi.fn(async () => ({
        summary: { imported: 1, duplicates: 0, skipped: 1, success: true },
      }));
      const { outcomes } = await run([tx('a'), tx('b'), null], { importActivities });
      expect(leftOutLine('Sync', outcomes)).toBe(
        'Sync: Wealthfolio refused 1 transaction. 1 unreadable transaction was not imported.',
      );
      expect(leftOutLine('Sync', (await run([null, null])).outcomes)).toBe(
        'Sync: 2 unreadable transactions were not imported.',
      );
      expect(leftOutLine('Sync', (await run([tx('a')])).outcomes)).toBeUndefined();
    });
  });

  describe('a credit card account', () => {
    /** Wealthfolio as it stores activities: one per source id, and on a card only the types it accepts there. */
    function wealthfolio(accountType: string) {
      const stored: ActivityImport[] = [];
      const accepted = ['WITHDRAWAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'CREDIT', 'FEE', 'INTEREST'];
      const importActivities: SyncDeps['importActivities'] = async (rows) => {
        const summary = { imported: 0, duplicates: 0, skipped: 0, success: rows.length > 0 };
        for (const row of rows) {
          if (accountType === 'CREDIT_CARD' && !accepted.includes(row.activityType)) summary.skipped++;
          else if (stored.some((s) => s.sourceRecordId === row.sourceRecordId)) {
            summary.duplicates++;
            summary.skipped++;
          } else {
            stored.push(row);
            summary.imported++;
          }
        }
        return { summary };
      };
      return { stored, importActivities };
    }
    const credit = (ref: string, day: string) => ({
      ...tx(ref),
      credit_debit_indicator: 'CRDT' as const,
      booking_date: day,
    });
    const getTransactions = vi.fn(async () => [
      tx('purchase'),
      credit('payment', '2026-11-20'),
      credit('old', '2026-10-01'),
    ]);
    const known = { accountTypes: new Map([['wf-1', 'CREDIT_CARD']]) };

    it('gets back at the next sync a credit refused before, once, and none booked before its start date', async () => {
      const host = wealthfolio('CREDIT_CARD');
      const card = { ...connection, accounts: [{ ...connection.accounts[0], importFrom: '2026-11-01' }] };
      const sync = async (more: Partial<SyncDeps>) =>
        (await syncConnection(card, deps({ getTransactions, importActivities: host.importActivities, ...more })))
          .outcomes[0].result;

      // Without the type of the account, as every version up to this one.
      expect(await sync({})).toMatchObject({ imported: 1, refused: 1 });
      expect(host.stored.map((r) => r.sourceRecordId)).toEqual(['purchase']);

      const caughtUp = await sync(known);
      expect(caughtUp).toMatchObject({ imported: 1 });
      expect(caughtUp).not.toHaveProperty('refused');
      expect(host.stored.map((r) => [r.sourceRecordId, r.activityType])).toEqual([
        ['purchase', 'WITHDRAWAL'],
        ['payment', 'TRANSFER_IN'],
      ]);

      expect(await sync(known)).toMatchObject({ imported: 0 });
      expect(host.stored).toHaveLength(2);
    });

    it('takes the word of Wealthfolio for a card whose type cannot be read, such as an archived one', async () => {
      const host = wealthfolio('CREDIT_CARD');
      // As its check answers a deposit on a card: the refused row, with an error on its type.
      const checkImport = vi.fn(async (rows: ActivityImport[]) =>
        rows.map((r) =>
          r.activityType === 'DEPOSIT' ? { ...r, isValid: false, errors: { activityType: ['No'] } } : r,
        ),
      );
      for (const accountTypes of [undefined, new Map([['wf-1', 'CASH']])]) {
        const run = deps({ getTransactions, importActivities: host.importActivities, checkImport, accountTypes });
        const { outcomes } = await syncConnection(connection, run);
        expect(outcomes[0].result).toMatchObject({ imported: accountTypes ? 0 : 3 });
        expect(outcomes[0].result).not.toHaveProperty('refused');
      }
      expect(host.stored.map((r) => r.activityType)).toEqual(['WITHDRAWAL', 'TRANSFER_IN', 'TRANSFER_IN']);
      expect(host.stored.every((r) => r.isValid && !r.errors)).toBe(true);
    });

    it('checks the transactions once when Wealthfolio accepts their types, and keeps them after another error', async () => {
      const checkImport = vi.fn(async (rows: ActivityImport[]) =>
        rows.map((r) => ({ ...r, errors: { activityDate: ['No'] } })),
      );
      const importActivities = vi.fn(wealthfolio('CASH').importActivities);
      await syncConnection(connection, deps({ getTransactions, checkImport, importActivities }));
      expect(checkImport).toHaveBeenCalledTimes(1);
      expect(importActivities.mock.calls[0][0].map((r) => r.activityType)).toEqual([
        'WITHDRAWAL',
        'DEPOSIT',
        'DEPOSIT',
      ]);
    });

    it('imports nothing twice once the type of the account changed in Wealthfolio', async () => {
      const host = wealthfolio('CASH');
      const run = deps({ getTransactions, importActivities: host.importActivities });
      await syncConnection(connection, run);
      const { outcomes } = await syncConnection(connection, { ...run, ...known });
      expect(outcomes[0].result).toMatchObject({ imported: 0 });
      expect(host.stored).toHaveLength(3);
    });
  });

  it('does not import entries booked before the account start date', async () => {
    const checkImport = vi.fn(async (rows: ActivityImport[]) => rows);
    const d = deps({
      checkImport,
      getTransactions: vi.fn(async () => [
        { ...tx('old'), booking_date: '2026-11-30' },
        { ...tx('new'), booking_date: '2026-12-01' },
      ]),
    });
    const fromDecember = { ...connection, accounts: [{ ...connection.accounts[0], importFrom: '2026-12-01' }] };

    const { reports } = await syncConnection(fromDecember, d);

    expect(checkImport.mock.calls[0][0].map((r) => r.sourceRecordId)).toEqual(['new']);
    expect(reports[0]).toMatchObject({ fetched: 2 });
  });

  describe('told as it goes', () => {
    const two = {
      ...connection,
      accounts: [connection.accounts[0], { ...connection.accounts[1], accountId: 'wf-2' }],
    };
    const watched = () => {
      const steps: Array<[string, string, unknown?]> = [];
      return {
        steps,
        watcher: {
          started: (uid: string) => void steps.push(['started', uid]),
          ended: (uid: string, outcome?: AccountOutcome) => void steps.push(['ended', uid, outcome?.result]),
        },
      };
    };

    it('tells each account as it starts, then what came of it, before the next one', async () => {
      const { steps, watcher } = watched();
      const getTransactions = vi.fn(async (uid: string) => {
        if (uid === 'u1') throw new UnreachableError(msg('errors.unreachable'));
        return [tx('a')];
      });

      const { outcomes } = await syncConnection(two, deps({ getTransactions }), undefined, false, watcher);

      expect(steps).toEqual([
        ['started', 'u1'],
        ['ended', 'u1', expect.objectContaining({ failure: { cause: 'unreachable' } })],
        ['started', 'u2'],
        ['ended', 'u2', expect.objectContaining({ imported: 1 })],
      ]);
      expect(outcomes.map((o) => o.result)).toEqual([steps[1][2], steps[3][2]]);
    });

    it('tells an account archived meanwhile as ended without a result, never the one of the account before', async () => {
      const { steps, watcher } = watched();
      const absenceOf = vi.fn(async (id: string) => (id === 'wf-2' ? ('archived' as const) : undefined));

      await syncConnection(two, deps({ absenceOf }), undefined, false, watcher);

      expect(steps[3]).toEqual(['ended', 'u2', undefined]);
    });
  });

  it('skips entries the addon already imported under its former id, and counts them as known', async () => {
    const checkImport = vi.fn(async (rows: ActivityImport[]) => rows);
    const getActivities = vi.fn(async () => [
      { sourceRecordId: 'addon:enable-banking-sync:a' },
      { sourceRecordId: 'addon:enable-banking-sync:other' },
    ]);
    const d = deps({ checkImport, getActivities });

    const { reports } = await syncConnection(connection, d);

    expect(getActivities).toHaveBeenCalledWith('wf-1');
    expect(checkImport.mock.calls[0][0].map((r) => r.sourceRecordId)).toEqual(['b']);
    expect(reports[0]).toMatchObject({ fetched: 2, imported: 1, duplicates: 1 });
  });

  it('imports only linked accounts', async () => {
    const d = deps();
    await syncConnection(connection, d);

    expect(d.getTransactions).toHaveBeenCalledTimes(1);
    expect(d.getTransactions).toHaveBeenCalledWith('u1', expect.anything());
  });

  it('asks the bank for its longest history, on the first sync and on every later one the user asks for', async () => {
    const d = deps();
    const fresh = { ...connection, accounts: [{ ...connection.accounts[0], lastSyncedOn: undefined }] };
    await syncConnection(fresh, d);
    await syncConnection(connection, d);

    expect(d.getTransactions).toHaveBeenNthCalledWith(1, 'u1', { strategy: 'longest' });
    expect(d.getTransactions).toHaveBeenNthCalledWith(2, 'u1', { strategy: 'longest' });
  });

  it('sends the payee apart from the description, rewritten with the rules of the deps, to the check and to the import', async () => {
    const withText = { ...tx('a'), creditor: { name: 'Shop X1' }, remittance_information: ['PAIEMENT X1234'] };
    const checkImport = vi.fn(async (rows: ActivityImport[]) => rows);
    const d = {
      ...deps({ checkImport, getTransactions: vi.fn(async () => [withText, { ...withText, entry_reference: 'b' }]) }),
      rewrites: [{ pattern: 'PAIEMENT X\\d+', replacement: 'renamed' }],
    };
    await syncConnection(connection, d);

    const texts = (rows: ActivityImport[]) => rows.map((r) => [r.payee, r.description, r.comment]);
    const sent = ['Shop X1', 'renamed', undefined];
    expect(texts(checkImport.mock.calls[0][0])).toEqual([sent, sent]);
    expect(texts(vi.mocked(d.importActivities).mock.calls[0][0])).toEqual([sent, sent]);
  });

  it('keeps when the request of each account went out, before its import', async () => {
    let clock = 1_000;
    const d = { ...deps(), now: () => (clock += 10) };
    const { outcomes } = await syncConnection(connection, d);
    expect(outcomes[0].result).toMatchObject({ sentAt: 1_010, at: 1_020 });
  });

  it('validates rows before importing and reports counts', async () => {
    const d = deps();
    const result = await syncConnection(connection, d);

    expect(d.checkImport).toHaveBeenCalledOnce();
    expect(d.importActivities).toHaveBeenCalledOnce();
    expect(result.outcomes).toEqual([
      {
        sessionId: 's1',
        uid: 'u1',
        lastSyncedOn: '2026-11-27',
        result: { at: 1_800_000_000_000, accountId: 'wf-1', imported: 2 },
        read: { on: '2026-11-27', whole: true, since: '2026-11-25' },
      },
    ]);
    expect(result.reports).toEqual([{ uid: 'u1', fetched: 2, imported: 2, duplicates: 0 }]);
  });

  it('does not advance lastSyncedOn when the import fails and keeps syncing other accounts', async () => {
    const twoLinked = { ...connection, accounts: connection.accounts.map((a) => ({ ...a, accountId: `wf-${a.uid}` })) };
    const d = deps({
      getTransactions: vi.fn(async (uid) => {
        if (uid === 'u1') throw new Error('boom');
        return [tx('x')];
      }),
    });

    const result = await syncConnection(twoLinked, d);

    expect(result.outcomes).toEqual([
      {
        sessionId: 's1',
        uid: 'u1',
        result: { at: 1_800_000_000_000, accountId: 'wf-u1', failure: { cause: 'other' } },
      },
      expect.objectContaining({
        uid: 'u2',
        lastSyncedOn: '2026-11-27',
        result: expect.objectContaining({ imported: 1 }),
      }),
    ]);
    expect(result.reports[0]).toEqual({ uid: 'u1', failure: { bank: 'Bank', account: 'Checking', error: 'boom' } });
  });

  it('gives an account that imported nothing new a result of 0', async () => {
    const { outcomes } = await syncConnection(connection, deps({ getTransactions: vi.fn(async () => []) }));
    expect(outcomes[0].result).toEqual({ at: 1_800_000_000_000, accountId: 'wf-1', imported: 0 });
  });

  it('keeps the cause of a failed account, with the status and the text Enable Banking answered', async () => {
    const d = deps({
      getTransactions: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/u1/transactions?transaction_status=BOOK&continuation_key=cursor-secret',
          apiMessage: 'Error interacting with ASPSP',
          apiCode: 'ASPSP_ERROR',
        });
      }),
    });

    const { outcomes } = await syncConnection(connection, d);

    expect(outcomes).toEqual([
      {
        sessionId: 's1',
        uid: 'u1',
        result: {
          at: 1_800_000_000_000,
          accountId: 'wf-1',
          failure: { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' },
        },
      },
    ]);
    expect(JSON.stringify(outcomes[0].result)).not.toMatch(/u1|cursor-secret|\/accounts|GET|s1/);
  });

  it('names the bank and the account of a failure, explains it and keeps the call for a log', async () => {
    const d = deps({
      getTransactions: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/u1/transactions?transaction_status=BOOK&continuation_key=cursor-secret',
          apiMessage: 'Error interacting with ASPSP',
        });
      }),
    });

    const { reports } = await syncConnection(connection, d);

    expect(reports[0].failure).toEqual({
      bank: 'Bank',
      account: 'Checking',
      error: msg('errors.apiExplained', {
        explanation: msg('errors.apiProblem.bankAccount'),
        status: 400,
        detail: 'Error interacting with ASPSP',
      }),
      call: 'GET /accounts/{id}/transactions (400)',
    });
    expect(JSON.stringify(reports)).not.toMatch(/u1\/|cursor-secret/);
  });

  it('names an account without a name as such in a failure, never by the id an older version stored as its name', async () => {
    const legacy: Connection = {
      ...connection,
      accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR', accountId: 'wf-1' }],
    };
    const d = deps({
      getTransactions: vi.fn(async () => {
        throw new ApiError({ status: 500, method: 'GET', path: '/accounts/acc-7f3e/transactions', apiMessage: '' });
      }),
    });

    const { reports } = await syncConnection(legacy, d);
    const failure = reports[0].failure!;

    expect(failure.account).toEqual(msg('common.unnamedAccount'));
    const shown = failureMessages([failure]).map(formatEnglish).join(' ');
    expect(shown).toContain('Bank (Unnamed account)');
    expect(shown).not.toContain('acc-7f3e');
    expect(failureLine('Sync', failure)).toMatch(/^Sync failed for Bank, Unnamed account: /);
    expect(failureLine('Sync', failure)).not.toContain('acc-7f3e');
  });

  it('numbers an account without a name among those of its bank, even when it is synced alone', async () => {
    const unnamed: Connection = {
      ...connection,
      accounts: [
        { uid: 'u1', name: '', currency: 'EUR', accountId: 'wf-1' },
        { uid: 'u2', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-2' },
        { uid: 'u3', name: '', currency: 'EUR', accountId: 'wf-3' },
      ],
    };
    const getTransactions = vi.fn(async () => {
      throw new ApiError({ status: 500, method: 'GET', path: '/accounts/u3/transactions', apiMessage: '' });
    });

    const { reports, outcomes } = await syncConnection(unnamed, deps({ getTransactions }), 'u3');

    expect(getTransactions).toHaveBeenCalledTimes(1);
    expect(getTransactions).toHaveBeenCalledWith('u3', expect.anything());
    expect(outcomes.map((o) => o.uid)).toEqual(['u3']);
    expect(reports[0].failure!.account).toEqual(msg('common.unnamedAccountNumbered', { number: 2 }));
    expect(failureMessages([reports[0].failure!]).map(formatEnglish).join(' ')).toContain('Bank (Unnamed account 2)');
  });

  it('syncs nothing when the account asked for is not linked', async () => {
    const getTransactions = vi.fn(async () => [tx('a')]);
    const { reports } = await syncConnection(connection, deps({ getTransactions }), 'u2');
    expect(reports).toEqual([]);
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('refuses to sync an expired consent', async () => {
    const expired = { ...connection, validUntil: '2026-11-01T00:00:00Z' };
    const error = await syncConnection(expired, deps()).catch((e) => e);
    expect(error).toBeInstanceOf(ExpiredConsentError);
    expect(error.message).toBe(`Bank consent for ${connection.aspsp.name} expired on 2026-11-01; reconnect it`);
    expect(failureCause(error)).toBe('consent');
  });
});

describe('storedFailure', () => {
  const answer = (status: number, apiMessage: string, apiCode?: string) =>
    new ApiError({ status, method: 'GET', path: '/accounts/acc-secret/transactions', apiMessage, apiCode });

  it('keeps the cause, the status and the text of an answer of Enable Banking', () => {
    expect(storedFailure(answer(429, 'Too Many Requests'))).toEqual({
      cause: 'rateLimit',
      status: 429,
      apiMessage: 'Too Many Requests',
    });
    expect(storedFailure(answer(418, "I'm a teapot"))).toEqual({
      cause: 'other',
      status: 418,
      apiMessage: "I'm a teapot",
    });
  });

  it.each(['', '  \n'])('keeps the status alone of an answer with no text (%j)', (text) => {
    expect(storedFailure(answer(503, text))).toEqual({ cause: 'unavailable', status: 503 });
  });

  it('cuts a long text to 200 characters, without splitting one', () => {
    const long = '€'.repeat(150) + '😀'.repeat(100);
    const { apiMessage } = storedFailure(answer(502, long));
    expect(Array.from(apiMessage!)).toHaveLength(200);
    expect(apiMessage!.endsWith('…')).toBe(true);
    expect(apiMessage!.startsWith('€'.repeat(150) + '😀')).toBe(true);
    expect(storedFailure(answer(502, 'x'.repeat(200))).apiMessage).toBe('x'.repeat(200));
  });

  it('keeps only the cause when Enable Banking did not answer', () => {
    expect(storedFailure(new UnreachableError(msg('errors.unreachable')))).toEqual({ cause: 'unreachable' });
    expect(storedFailure(new HostNotApprovedError('api.enablebanking.com'))).toEqual({ cause: 'hostNotApproved' });
    expect(storedFailure(new Error('Import rejected'))).toEqual({ cause: 'other' });
    expect(storedFailure(new AddonError(msg('errors.tooManyPages', { pages: 50 })))).toEqual({ cause: 'other' });
  });
});

describe('unexplained', () => {
  it('is an unexpected error without an answer of Enable Banking, whose text nothing keeps', () => {
    expect(unexplained({ cause: 'other' })).toBe(true);
    expect(unexplained({ cause: 'other', status: 418 })).toBe(false);
    expect(unexplained({ cause: 'other', status: 418, apiMessage: 'Teapot' })).toBe(false);
    expect(unexplained({ cause: 'bank' })).toBe(false);
    expect(unexplained({ cause: 'unreachable' })).toBe(false);
  });
});

describe('syncConnection with an account left out of imports', () => {
  const bank: Connection = {
    ...connection,
    accounts: [
      { uid: 'u1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' },
      { uid: 'u2', name: 'Savings', currency: 'EUR', ignored: true, importFrom: '2026-01-01' },
    ],
  };

  it('reads nothing of it, in a sync of the bank', async () => {
    const d = deps();
    const result = await syncConnection(bank, d);
    expect(d.getTransactions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(d.getTransactions).mock.calls.map((c) => c[0])).toEqual(['u1']);
    expect(result.outcomes.map((o) => o.uid)).toEqual(['u1']);
  });

  it('reads nothing of it, in a sync of that account alone', async () => {
    const d = deps();
    const result = await syncConnection(bank, d, 'u2');
    expect(d.getTransactions).not.toHaveBeenCalled();
    expect(d.getActivities).not.toHaveBeenCalled();
    expect(result.outcomes).toEqual([]);
  });

  it('fails it not when the bank is refused before its accounts', () => {
    expect(refusedBank(bank, new Error('boom'), 42).map((o) => o.uid)).toEqual(['u1']);
    expect(refusedBank(bank, new Error('boom'), 42, 'u2')).toEqual([]);
  });
});

describe('refusedBank', () => {
  const bank: Connection = {
    ...connection,
    accounts: [
      { uid: 'u1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' },
      { uid: 'u2', name: 'Savings', currency: 'EUR' },
      { uid: 'u3', name: 'Joint', currency: 'EUR', accountId: 'wf-3', syncEnabled: false },
      { uid: 'u4', name: 'Card', currency: 'EUR', accountId: 'wf-4', syncEnabled: true },
    ],
  };

  it('keeps when the sync of the bank started, if before its result', () => {
    const [first] = refusedBank(bank, new Error('down'), 42, undefined, 40);
    expect(first.result).toMatchObject({ at: 42, sentAt: 40 });
    expect(refusedBank(bank, new Error('down'), 42, undefined, 42)[0].result).not.toHaveProperty('sentAt');
  });

  it('fails every linked and enabled account of a bank refused before its accounts', async () => {
    const error = await syncConnection({ ...bank, validUntil: '2026-11-01T00:00:00Z' }, deps()).catch((e) => e);

    expect(refusedBank(bank, error, 42)).toEqual([
      { sessionId: 's1', uid: 'u1', result: { at: 42, accountId: 'wf-1', failure: { cause: 'consent' } } },
      { sessionId: 's1', uid: 'u4', result: { at: 42, accountId: 'wf-4', failure: { cause: 'consent' } } },
    ]);
  });

  it('fails only the account asked for, when the sync was for it alone', () => {
    expect(refusedBank(bank, new Error('boom'), 42, 'u4')).toEqual([
      { sessionId: 's1', uid: 'u4', result: { at: 42, accountId: 'wf-4', failure: { cause: 'other' } } },
    ]);
    expect(refusedBank(bank, new Error('boom'), 42, 'u3')).toEqual([]);
  });

  it('keeps the cause of any other error that stopped the bank', () => {
    expect(refusedBank(bank, new Error('boom'), 42).map((o) => o.result)).toEqual([
      { at: 42, accountId: 'wf-1', failure: { cause: 'other' } },
      { at: 42, accountId: 'wf-4', failure: { cause: 'other' } },
    ]);
  });
});

describe('failureMessages', () => {
  const problem = msg('errors.apiProblem.rateLimit');

  it('words one failure with its bank and its account', () => {
    expect(failureMessages([{ bank: 'Bank', account: 'Checking', error: problem }])).toEqual([
      msg('errors.syncFailed', {
        count: 1,
        accounts: andList([msg('errors.bankAccounts', { bank: 'Bank', accounts: andList(['Checking']) })]),
        problem,
      }),
    ]);
  });

  it('tells one cause once, with every account it stopped, bank by bank', () => {
    const [message, ...rest] = failureMessages([
      { bank: 'Bank A', account: 'Checking', error: problem },
      { bank: 'Bank A', account: 'Savings', error: problem },
      { bank: 'Bank C', account: 'Card', error: problem },
    ]);

    expect(rest).toEqual([]);
    expect(message).toEqual(
      msg('errors.syncFailed', {
        count: 3,
        accounts: andList([
          msg('errors.bankAccounts', { bank: 'Bank A', accounts: andList(['Checking', 'Savings']) }),
          msg('errors.bankAccounts', { bank: 'Bank C', accounts: andList(['Card']) }),
        ]),
        problem,
      }),
    );
    expect(formatEnglish(message)).toBe(
      'Could not sync 3 accounts: Bank A (Checking and Savings) and Bank C (Card). Too many requests were sent to Enable Banking or to the bank. Try again later.',
    );
  });

  describe('for several causes', () => {
    const failures = [
      { bank: 'Bank A', account: 'Checking', error: 'Database is locked' },
      { bank: 'Bank B', account: 'Main', error: 'Disk is full!' },
      { bank: 'Bank A', account: 'Savings', error: 'Database is locked' },
      { bank: 'Bank C', account: 'Card', error: problem },
    ];
    /** As the toast of a sync shows them. */
    const shown = (language: string) =>
      render(
        msg('sync.errors', { errors: failureMessages(failures) }),
        (key, options) => translate(resources, language, key, options),
        { ...ENGLISH_FORMAT, uiLocale: language },
      );

    it('follows one with the next, each ending its own sentence', () => {
      expect(shown('en')).toBe(
        'Could not sync 2 accounts: Bank A (Checking and Savings). Database is locked. ' +
          'Could not sync 1 account: Bank B (Main). Disk is full! ' +
          'Could not sync 1 account: Bank C (Card). Too many requests were sent to Enable Banking or to the bank. Try again later.',
      );
    });

    it('leaves no semicolon between them, in any language', () => {
      for (const language of Object.keys(resources)) expect(shown(language)).not.toMatch(/[;؛；]/);
      expect(shown('ja')).toContain('Database is locked。');
    });
  });

  it('says nothing without a failure', () => {
    expect(failureMessages([])).toEqual([]);
  });
});

describe('recordSyncs', () => {
  const bank = (sessionId: string, accounts: Connection['accounts']): Connection => ({
    sessionId,
    aspsp: { name: sessionId, country: 'FR' },
    validUntil: '2027-06-01T00:00:00Z',
    accounts,
  });
  const done = (sessionId: string, uid: string, accountId: string, imported = 3): AccountOutcome => ({
    sessionId,
    uid,
    lastSyncedOn: '2026-11-27',
    result: { at: 1_700_000_000_000, accountId, imported },
  });
  const failed = (sessionId: string, uid: string, accountId: string): AccountOutcome => ({
    sessionId,
    uid,
    result: { at: 1_700_000_000_000, accountId, failure: { cause: 'consent', status: 401, apiMessage: 'x' } },
  });

  it('records a sync on the accounts it synced, and on no other', () => {
    const list = [
      bank('s1', [
        { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1', lastSyncedOn: '2026-11-20' },
        { uid: 'u2', name: 'B', currency: 'EUR', accountId: 'wf-2', lastSyncedOn: '2026-11-20' },
      ]),
    ];

    const [recorded] = recordSyncs(list, [done('s1', 'u1', 'wf-1')]);

    expect(recorded.accounts[0]).toMatchObject({ lastSyncedOn: '2026-11-27', lastSyncedAt: 1_700_000_000_000 });
    expect(recorded.accounts[1]).toEqual(list[0].accounts[1]);
  });

  it('records nothing on an account left out of imports while the sync ran', () => {
    const left = { uid: 'u1', name: 'A', currency: 'EUR', ignored: true, importFrom: '2026-10-01' };
    const list = [bank('s1', [left])];
    const [recorded] = recordSyncs(list, [done('s1', 'u1', 'wf-1'), failed('s1', 'u1', 'wf-1')]);
    expect(recorded.accounts[0]).toEqual(left);
  });

  it('keeps no date of the account linked before when the first sync into the new one fails', () => {
    const dates = { lastSyncedOn: '2026-11-20', lastSyncedAt: 5 };
    const account = { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-2', ...dates };
    const after = (accountId: string) =>
      recordSyncs(
        [bank('s1', [{ ...account, lastResult: { at: 5, accountId, imported: 3 } }])],
        [failed('s1', 'u1', 'wf-2')],
      )[0].accounts[0];

    expect(isSynced(after('wf-1'))).toBe(false);
    expect(after('wf-1')).not.toHaveProperty('lastSyncedOn');
    expect(after('wf-1')).not.toHaveProperty('lastSyncedAt');
    expect(after('wf-1').lastResult).toMatchObject({ accountId: 'wf-2', failure: { cause: 'consent' } });
    expect(after('wf-2')).toMatchObject(dates);
    expect(isSynced(after('wf-2'))).toBe(true);
  });

  it('records the result of each account, a success and a failure', () => {
    const earlier: AccountResult = { at: 1, accountId: 'wf-2', imported: 5 };
    const list = [
      bank('s1', [
        { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1' },
        {
          uid: 'u2',
          name: 'B',
          currency: 'EUR',
          accountId: 'wf-2',
          lastSyncedOn: '2026-11-20',
          lastSyncedAt: 1,
          lastResult: earlier,
        },
      ]),
    ];

    const [recorded] = recordSyncs(list, [done('s1', 'u1', 'wf-1', 0), failed('s1', 'u2', 'wf-2')]);

    expect(recorded.accounts[0].lastResult).toEqual({ at: 1_700_000_000_000, accountId: 'wf-1', imported: 0 });
    expect(recorded.accounts[1]).toEqual({
      ...list[0].accounts[1],
      lastResult: {
        at: 1_700_000_000_000,
        accountId: 'wf-2',
        failure: { cause: 'consent', status: 401, apiMessage: 'x' },
      },
      // Enable Banking named the session: it read the credentials first.
      credentialsVerdict: { accepted: { sentAt: 1_700_000_000_000, at: 1 } },
    });
  });

  it('keeps a newer result than the one a slower sync brings back', () => {
    // An auto sync recorded a success at 20 while a manual sync, which failed this account at 10, was still running.
    const newer: AccountResult = { at: 20, accountId: 'wf-1', imported: 2 };
    const list = [
      bank('s1', [{ uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: 20, lastResult: newer }]),
    ];
    const late: AccountOutcome = {
      sessionId: 's1',
      uid: 'u1',
      result: { at: 10, accountId: 'wf-1', failure: { cause: 'bank' } },
    };

    expect(recordSyncs(list, [late])).toEqual(list);
  });

  describe('a sync recorded after a later one', () => {
    const NOW = 1_000;
    const success = (at: number, sentAt: number, lastSyncedOn: string): AccountOutcome => ({
      sessionId: 's1',
      uid: 'u1',
      lastSyncedOn,
      result: { at, sentAt, accountId: 'wf-1', imported: 1 },
      read: { on: lastSyncedOn, whole: true, since: '2026-01-01' },
    });
    const later = success(400, 300, '2026-12-15');
    const earlier = success(200, 100, '2026-12-14');
    const account = { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1' };
    const record = (list: Connection[], ...outcomes: AccountOutcome[]) =>
      outcomes.reduce((l, o) => recordSyncs(l, [o], NOW), list)[0].accounts[0];

    it('never moves the last sync back', () => {
      expect(record([bank('s1', [account])], later, earlier)).toMatchObject({
        lastSyncedAt: 400,
        lastSyncedOn: '2026-12-15',
        lastResult: later.result,
      });
    });

    it('moves it forward when it is the one that ended last', () => {
      expect(record([bank('s1', [account])], earlier, later)).toMatchObject({
        lastSyncedAt: 400,
        lastSyncedOn: '2026-12-15',
      });
    });

    it('leaves the whole history to read again, as it may have met less than the later one', () => {
      const recorded = record([bank('s1', [account])], later, earlier);
      expect(recorded.wholeRead).toBeUndefined();
      expect(recentStart(recorded, '2026-12-15')).toBeUndefined();
    });

    it('proves nothing of the period after a version that moves the last sync alone', () => {
      const moved = { ...account, lastSyncedAt: 400, lastSyncedOn: '2026-12-15' };
      const recorded = record([bank('s1', [moved])], earlier);
      expect(recorded).toMatchObject({ lastSyncedAt: 400, lastSyncedOn: '2026-12-15' });
      expect(recorded.wholeRead).toBeUndefined();
    });

    it('hides no refusal of the credentials that came between the two', () => {
      const refused: AccountOutcome = {
        sessionId: 's1',
        uid: 'u1',
        result: { at: 450, sentAt: 350, accountId: 'wf-1', failure: { cause: 'credentials', status: 401 } },
      };
      const recorded = record([bank('s1', [account])], later, refused, earlier);
      expect(recorded.credentialsVerdict).toEqual({ accepted: { sentAt: 300, at: 400 }, refusedAt: 350 });
      const connections = [bank('s1', [recorded])];
      expect(credentialsRefusedAt({ application: undefined, connections })).toBe(350);
    });

    it('still counts as an acceptance the last sync a version without verdicts moved', () => {
      const moved = {
        ...account,
        lastSyncedAt: 400,
        lastSyncedOn: '2026-12-15',
        credentialsVerdict: { accepted: { sentAt: 40, at: 50 }, refusedAt: 350 },
      };
      const connections = [bank('s1', [record([bank('s1', [moved])], earlier)])];
      expect(credentialsRefusedAt({ application: undefined, connections })).toBeUndefined();
    });

    it('replaces a last sync ahead of the clock, which was wrong then', () => {
      const ahead = { ...account, lastSyncedAt: NOW + 1, lastSyncedOn: '2027-12-15' };
      expect(record([bank('s1', [ahead])], earlier)).toMatchObject({ lastSyncedAt: 200, lastSyncedOn: '2026-12-14' });
    });

    it('replaces the last sync of the account linked before, whatever its time', () => {
      const former = { at: 400, accountId: 'wf-0', imported: 1 };
      const moved = { ...account, lastSyncedAt: 400, lastSyncedOn: '2026-12-15', lastResult: former };
      expect(record([bank('s1', [moved])], earlier)).toMatchObject({ lastSyncedAt: 200, lastSyncedOn: '2026-12-14' });
    });
  });

  describe('what a sync learned of the credentials', () => {
    const at = (sentAt: number, end: number, accountId = 'wf-1') => ({ sentAt, at: end, accountId });
    const outcome = (result: AccountResult): AccountOutcome => ({
      sessionId: 's1',
      uid: 'u1',
      result,
      ...('imported' in result && { lastSyncedOn: '2026-11-27' }),
    });
    const record = (list: Connection[], ...results: AccountResult[]) =>
      results.reduce((l, r) => recordSyncs(l, [outcome(r)]), list);
    const fresh = () => [bank('s1', [{ uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1' }])];

    it('keeps a refusal sent after an acceptance whose import ended later', () => {
      // A manual sync sent at 100 imports until 400; the auto sync sent at 200 is refused at 300.
      const [recorded] = record(
        fresh(),
        { ...at(200, 300), failure: { cause: 'credentials', status: 401 } },
        { ...at(100, 400), imported: 2 },
      );
      expect(recorded.accounts[0].credentialsVerdict).toEqual({ refusedAt: 200, accepted: { sentAt: 100, at: 400 } });
      expect(recorded.accounts[0].lastSyncedAt).toBe(400);
    });

    it('keeps an acceptance when a later sync fails for another cause', () => {
      const [recorded] = record(
        fresh(),
        { ...at(190, 260), imported: 1 },
        { ...at(265, 270), failure: { cause: 'bank' } },
      );
      expect(recorded.accounts[0].credentialsVerdict).toEqual({ accepted: { sentAt: 190, at: 260 } });
    });

    it('keeps the latest request of each verdict, and the last sync its acceptance moved', () => {
      const [recorded] = record(
        fresh(),
        { ...at(300, 350), imported: 1 },
        { ...at(250, 500), imported: 1 },
        { ...at(400, 450), failure: { cause: 'credentials' } },
        { ...at(320, 480), failure: { cause: 'credentials' } },
      );
      expect(recorded.accounts[0].credentialsVerdict).toEqual({ accepted: { sentAt: 300, at: 500 }, refusedAt: 400 });
    });

    it('takes an answer of Enable Banking for another cause as an acceptance, not a failure with no answer', () => {
      const list = [bank('s1', [{ uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: 50 }])];
      const [recorded] = record(
        list,
        { ...at(100, 110), failure: { cause: 'credentials', status: 401 } },
        { ...at(200, 210), failure: { cause: 'bank', status: 400 } },
      );
      expect(recorded.accounts[0].credentialsVerdict).toEqual({ refusedAt: 100, accepted: { sentAt: 200, at: 50 } });
      const [unanswered] = record(
        fresh(),
        { ...at(300, 310), failure: { cause: 'unreachable' } },
        { ...at(320, 330), failure: { cause: 'rateLimit', status: 429 } },
        { ...at(340, 350), failure: { cause: 'other' } },
      );
      expect(unanswered.accounts[0]).not.toHaveProperty('credentialsVerdict');
    });

    it('dates a result without its request time by its end', () => {
      const [recorded] = record(fresh(), { at: 70, accountId: 'wf-1', failure: { cause: 'credentials' } });
      expect(recorded.accounts[0].credentialsVerdict).toEqual({ refusedAt: 70 });
    });
  });

  it('replaces a result kept for an earlier link, whatever its time', () => {
    const list = [
      bank('s1', [
        {
          uid: 'u1',
          name: 'A',
          currency: 'EUR',
          accountId: 'wf-1',
          lastResult: { at: 99, accountId: 'wf-0', imported: 1 },
        },
      ]),
    ];

    const [recorded] = recordSyncs(list, [failed('s1', 'u1', 'wf-1')]);

    expect(recorded.accounts[0].lastResult).toMatchObject({ at: 1_700_000_000_000, accountId: 'wf-1' });
  });

  it('drops the previous failure on a success', () => {
    const list = [
      bank('s1', [
        {
          uid: 'u1',
          name: 'A',
          currency: 'EUR',
          accountId: 'wf-1',
          lastResult: { at: 1, accountId: 'wf-1', failure: { cause: 'bank', status: 400 } },
        },
      ]),
    ];

    const [recorded] = recordSyncs(list, [done('s1', 'u1', 'wf-1')]);

    expect(recorded.accounts[0].lastResult).toEqual({ at: 1_700_000_000_000, accountId: 'wf-1', imported: 3 });
    expect(recorded.accounts[0].lastResult).not.toHaveProperty('failure');
  });

  it('applies to the list as it is when the sync ends, not as it was when it started', () => {
    // During the sync, s1 was removed, s3 connected, and u2 of s2 linked.
    const now = [
      bank('s2', [
        { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-3' },
        { uid: 'u2', name: 'B', currency: 'EUR', accountId: 'wf-4' },
      ]),
      bank('s3', [{ uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-5' }]),
    ];

    const recorded = recordSyncs(now, [done('s1', 'u1', 'wf-1'), failed('s1', 'u2', 'wf-2'), done('s2', 'u1', 'wf-3')]);

    expect(recorded.map((c) => c.sessionId)).toEqual(['s2', 's3']);
    expect(recorded[0].accounts[0].lastSyncedOn).toBe('2026-11-27');
    expect(recorded[0].accounts[0].lastResult).toEqual({ at: 1_700_000_000_000, accountId: 'wf-3', imported: 3 });
    expect(recorded[0].accounts[1]).toEqual(now[0].accounts[1]);
    expect(recorded[1]).toEqual(now[1]);
  });

  it('does not tell an account synced once it is linked to another Wealthfolio account', () => {
    // Linked to wf-1 when the sync started, then to wf-9 or to none while it ran.
    const now = [
      bank('s1', [
        { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-9', lastSyncedOn: '2026-11-20' },
        { uid: 'u2', name: 'B', currency: 'EUR' },
      ]),
    ];

    const recorded = recordSyncs(now, [done('s1', 'u1', 'wf-1'), failed('s1', 'u2', 'wf-2')]);

    expect(recorded).toEqual(now);
  });
});

describe('a session Enable Banking closed', () => {
  const closed = () =>
    new ApiError({
      status: 401,
      method: 'GET',
      path: '/accounts/u1/transactions?transaction_status=BOOK',
      apiMessage: 'Session is closed',
    });
  const other: Connection = {
    sessionId: 's2',
    aspsp: { name: 'Other bank', country: 'FR' },
    validUntil: '2027-06-01T00:00:00Z',
    accounts: [{ uid: 'v1', name: 'Card', currency: 'EUR', accountId: 'wf-9' }],
  };
  const later = 1_800_000_000_000 + 60_000;

  async function synced() {
    const first = await syncConnection(
      connection,
      deps({
        getTransactions: vi.fn(async () => {
          throw closed();
        }),
      }),
    );
    const second = await syncConnection(other, deps());
    const list = recordSyncs([connection, other], [...first.outcomes, ...second.outcomes]);
    return { list, outcomes: first.outcomes };
  }

  it('fails its bank for its consent, even in a 401, and keeps what Enable Banking answered', async () => {
    const { outcomes } = await synced();
    expect(outcomes[0].result).toMatchObject({
      failure: { cause: 'consent', status: 401, apiMessage: 'Session is closed' },
    });
  });

  it('offers to renew that bank alone, even after Enable Banking accepted the credentials again', async () => {
    const { list } = await synced();
    const band = bandState(list, later, false, { configured: true, credentialsCheckedAt: later });
    expect(band.failure).toMatchObject({ cause: 'consent', action: { kind: 'renew', sessionId: 's1' } });
    expect(consentFailed(list[0], later)).toBe(true);
    expect(consentFailed(list[1], later)).toBe(false);
    expect(lineFailure(list[0], list[0].accounts[0], later, band.failure?.cause)).toEqual({
      reason: msg('overview.failure.line.consent'),
    });
    expect(lineFailure(list[1], list[1].accounts[0], later, band.failure?.cause)).toBeUndefined();
  });

  it('tells the log which bank failed, not that the credentials were refused', async () => {
    const { outcomes } = await synced();
    const summary = summarizeRun({
      kind: 'auto',
      totals: { imported: 0, duplicates: 0, limited: false },
      connections: [connection],
      outcomes,
      names: new Map(),
    });
    expect(formatEnglish(summary.title)).toBe('Auto sync failed');
    expect(formatEnglish(summary.detail)).toBe('Bank: no account synced.');
  });
});
