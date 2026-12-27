import { describe, expect, it } from 'vitest';
import type { FailureCause } from './api-problem';
import { formatEnglish, isKnown } from './message';
import { summarizeRun as summarize, type Run } from './run-summary';
import type { Connection, LeftOut, LinkedAccount } from './state';
import type { AccountOutcome } from './sync';

const totals = { imported: 3, duplicates: 40, limited: false };
const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: `JANE DOE ${uid}`,
  currency: 'EUR',
  accountId: `wf-${uid}`,
  ...more,
});
const example: Connection = {
  sessionId: 'example',
  aspsp: { name: 'Example Bank', country: 'FR' },
  validUntil: '2099-01-01T00:00:00Z',
  accounts: [account('1'), account('2'), account('3')],
};
const demo: Connection = {
  sessionId: 'demo',
  aspsp: { name: 'Demo Credit Union', country: 'DE' },
  validUntil: '2099-01-01T00:00:00Z',
  accounts: [account('4'), account('5')],
};
const names = new Map([
  ['wf-1', 'Checking'],
  ['wf-2', 'Joint'],
  ['wf-3', 'Card'],
  ['wf-4', 'Savings'],
]);
const done = (connection: Connection, uid: string, imported: number): AccountOutcome => ({
  sessionId: connection.sessionId,
  uid,
  result: { at: 1, accountId: `wf-${uid}`, imported },
  lastSyncedOn: '2099-06-15',
});
const failed = (connection: Connection, uid: string, cause: FailureCause = 'bank'): AccountOutcome => ({
  sessionId: connection.sessionId,
  uid,
  result: { at: 1, accountId: `wf-${uid}`, failure: { cause } },
});

/** The summary in English, as the log stores it for older versions. */
function summarizeRun(run: Partial<Run> & Pick<Run, 'kind'>) {
  const { ok, title, detail } = summarize({ totals, connections: [example, demo], outcomes: [], names, ...run });
  return { ok, title: formatEnglish(title), detail: formatEnglish(detail) };
}

describe('summarizeRun', () => {
  it('describes a clean sync, manual or auto', () => {
    expect(summarizeRun({ kind: 'manual', outcomes: [done(example, '1', 3)] })).toEqual({
      ok: true,
      title: 'Manual sync',
      detail: 'New: 3, already in Wealthfolio: 40',
    });
    expect(summarizeRun({ kind: 'auto' })).toMatchObject({ ok: true, title: 'Auto sync' });
  });

  it('tells the transactions Wealthfolio refused, whatever else happened', () => {
    const withRefused = (connection: Connection, uid: string, imported: number, refused: number): AccountOutcome => {
      const outcome = done(connection, uid, imported);
      return { ...outcome, result: { ...outcome.result, imported, refused } };
    };
    expect(summarizeRun({ kind: 'auto', outcomes: [withRefused(example, '1', 3, 1), done(demo, '4', 0)] })).toEqual({
      ok: true,
      title: 'Auto sync',
      detail: 'Wealthfolio refused 1 transaction. New: 3, already in Wealthfolio: 40',
    });
    const mixed = [failed(example, '1'), withRefused(example, '2', 1, 2), withRefused(demo, '4', 5, 3)];
    expect(summarizeRun({ kind: 'auto', outcomes: mixed })).toEqual({
      ok: false,
      title: 'Auto sync failed',
      detail:
        'Example Bank: Checking not synced. Joint: 1 new. Wealthfolio refused 2 transactions.\n' +
        'Demo Credit Union: 5 new. Wealthfolio refused 3 transactions.',
    });
  });

  it('tells the transactions the addon could not read, after those Wealthfolio refused', () => {
    const leaving = (outcome: AccountOutcome, leftOut: LeftOut) =>
      ({ ...outcome, result: { ...outcome.result, ...leftOut } }) as AccountOutcome;
    const both = [
      leaving(done(example, '1', 3), { refused: 1, unreadable: 2 }),
      leaving(done(demo, '4', 0), { unreadable: 1 }),
    ];
    expect(summarizeRun({ kind: 'auto', outcomes: both }).detail).toBe(
      'Wealthfolio refused 1 transaction. 3 unreadable transactions were not imported. New: 3, already in Wealthfolio: 40',
    );
    expect(summarizeRun({ kind: 'auto', outcomes: [failed(example, '1'), ...both.slice(1)] }).detail).toContain(
      'Demo Credit Union: 0 new. 1 unreadable transaction was not imported.',
    );
  });

  it('tells when the bank limited how far back it went', () => {
    expect(summarizeRun({ kind: 'manual', totals: { ...totals, limited: true } }).detail).toBe(
      'New: 3, already in Wealthfolio: 40. The bank limits how far back it goes, so the oldest transactions were not fetched.',
    );
  });

  it('writes a failed sync account by account, each named as its line on the overview names it', () => {
    const outcomes = [failed(example, '1'), failed(example, '2', 'rateLimit'), done(example, '3', 3)];
    expect(summarizeRun({ kind: 'manual', outcomes })).toEqual({
      ok: false,
      title: 'Manual sync failed',
      detail: 'Example Bank: Checking and Joint not synced. Card: 3 new.',
    });
    expect(summarizeRun({ kind: 'auto', outcomes: [failed(example, '1'), done(example, '2', 0)] })).toEqual({
      ok: false,
      title: 'Auto sync failed',
      detail: 'Example Bank: Checking not synced. Joint: 0 new.',
    });
  });

  it('says when no account of a bank synced, and what a bank without a failure brought, one bank per line', () => {
    const consent = ['1', '2', '3'].map((uid) => failed(example, uid, 'consent'));
    const outcomes = [...consent, done(demo, '4', 2), done(demo, '5', 0)];
    expect(summarizeRun({ kind: 'auto', outcomes }).detail).toBe(
      'Example Bank: no account synced.\nDemo Credit Union: 2 new.',
    );
  });

  it('says no account of a bank synced when each account it imports failed, one left out of imports aside', () => {
    const left = {
      ...example,
      accounts: [account('1'), account('2'), account('3', { accountId: undefined, ignored: true })],
    };
    const outcomes = [failed(left, '1', 'consent'), failed(left, '2', 'consent')];
    expect(summarizeRun({ kind: 'auto', connections: [left], outcomes }).detail).toBe(
      'Example Bank: no account synced.',
    );
  });

  it('numbers an account without a name among all of its bank, those left out of imports included', () => {
    const unnamed = {
      ...example,
      accounts: [
        account('7', { name: '', accountId: undefined, ignored: true }),
        account('8', { name: '' }),
        account('3'),
      ],
    };
    const outcomes = [failed(unnamed, '8'), done(unnamed, '3', 1)];
    expect(summarizeRun({ kind: 'manual', connections: [unnamed], outcomes }).detail).toBe(
      'Example Bank: Unnamed account 2 not synced. Card: 1 new.',
    );
  });

  it('names an account without a Wealthfolio name by its bank account, numbered among those without a name', () => {
    const unnamed = { ...example, accounts: [account('7', { name: '' }), account('8', { name: '' }), account('3')] };
    const outcomes = [failed(unnamed, '7'), failed(unnamed, '8'), done(unnamed, '3', 1)];
    expect(summarizeRun({ kind: 'manual', connections: [unnamed], outcomes }).detail).toBe(
      'Example Bank: Unnamed account 1 and Unnamed account 2 not synced. Card: 1 new.',
    );
  });

  it('tells credentials refused or Enable Banking unreached once, when that stopped every account', () => {
    const every = (cause: FailureCause) => [failed(example, '1', cause), failed(demo, '4', cause)];
    expect(summarizeRun({ kind: 'auto', outcomes: every('credentials') }).detail).toBe(
      'Enable Banking refused the application credentials.',
    );
    expect(summarizeRun({ kind: 'auto', outcomes: every('unreachable') }).detail).toBe(
      'Unreachable: Enable Banking could not be reached, or Wealthfolio refused the request.',
    );
    expect(summarizeRun({ kind: 'auto', outcomes: every('hostNotApproved') }).detail).toBe(
      'Wealthfolio blocked the requests: api.enablebanking.com is not approved for this addon.',
    );
    expect(summarizeRun({ kind: 'auto', outcomes: [...every('unreachable'), done(demo, '5', 1)] }).detail).toBe(
      'Example Bank: Checking not synced.\nDemo Credit Union: Savings not synced. JANE DOE 5: 1 new.',
    );
  });

  it('leaves out the banks the sync did not try, and names the one account a sync of that account tried', () => {
    expect(summarizeRun({ kind: 'manual', outcomes: [failed(demo, '4')] }).detail).toBe(
      'Demo Credit Union: Savings not synced.',
    );
    const alone = {
      ...demo,
      accounts: [account('4'), account('5', { syncEnabled: false }), account('6', { accountId: undefined })],
    };
    expect(summarizeRun({ kind: 'manual', connections: [alone], outcomes: [failed(alone, '4')] }).detail).toBe(
      'Demo Credit Union: no account synced.',
    );
  });

  it('keeps a message the log can store and translate later', () => {
    const { detail } = summarize({
      kind: 'auto',
      totals,
      connections: [example],
      outcomes: [failed(example, '1'), done(example, '2', 1)],
      names,
    });
    expect(isKnown(detail)).toBe(true);
  });
});
