import { describe, expect, it } from 'vitest';
import {
  coversEvery,
  historyLimited,
  importedTotal,
  importFailure,
  importLines,
  importOver,
  leftToImport,
  lineReason,
  nothingImported,
  reopenedImport,
  resumeLeft,
  spendingRows,
  importedStarts,
  NO_STARTS,
  startImported,
  startsEarlier,
  type ImportedStarts,
  type ImportLine,
  type ImportProgress,
} from './first-import';
import { renewConnection } from './bank';
import { formatEnglish } from './message';
import type { Connection, LinkedAccount } from './state';

const BANK = { name: 'Demo Bank', country: 'FR' };
const OTHER = { name: 'Example Savings', country: 'FR' };
const JANE: LinkedAccount = { uid: 'u1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1' };
const CARD: LinkedAccount = { uid: 'u2', name: 'JANE DOE CARD', currency: 'EUR', accountId: 'wf-2' };
const bank = (accounts: LinkedAccount[], more: Partial<Connection> = {}): Connection => ({
  sessionId: 's1',
  aspsp: BANK,
  validUntil: '2027-03-01T00:00:00Z',
  accounts,
  ...more,
});
const done = (imported: number, duplicates = 0): ImportProgress => ({ state: 'done', imported, duplicates });
const failed = (failure: Extract<ImportProgress, { state: 'failed' }>['failure']): ImportProgress => ({
  state: 'failed',
  failure,
});
const with_ = (connections: Connection[], ...progress: ImportProgress[]): ImportLine[] =>
  importLines(connections).map((line, i) => ({ ...line, progress: progress[i] }));
const names = new Map([
  ['wf-1', 'Checking'],
  ['wf-2', 'Card'],
]);

describe('importLines', () => {
  it('has a line for each account the import tries: linked and not paused, bank by bank', () => {
    const lines = importLines([
      bank([JANE, { ...CARD, syncEnabled: false }, { uid: 'u3', name: 'LEFT', currency: 'EUR', ignored: true }]),
      bank([{ ...CARD, uid: 'u4', importFrom: '2026-12-01' }], { sessionId: 's2', aspsp: OTHER }),
    ]);
    expect(lines.map((l) => [l.sessionId, l.uid, l.accountId, l.bank, formatEnglish(l.account), l.importFrom])).toEqual(
      [
        ['s1', 'u1', 'wf-1', 'Demo Bank', 'JANE DOE · EUR', undefined],
        ['s2', 'u4', 'wf-2', 'Example Savings', 'JANE DOE CARD · EUR', '2026-12-01'],
      ],
    );
    expect(lines.every((l) => l.progress.state === 'waiting')).toBe(true);
  });

  it('keeps what an earlier try imported, and waits again for what failed', () => {
    const before = with_([bank([JANE, CARD])], failed({ cause: 'bank' }), done(49));
    expect(importLines([bank([JANE, CARD])], before).map((l) => l.progress)).toEqual([{ state: 'waiting' }, done(49)]);
  });

  it('tries an account again once it feeds another Wealthfolio account, or from an earlier day', () => {
    const from = (importFrom?: string) => bank([JANE, { ...CARD, importFrom }]);
    const before = with_([from('2026-12-01')], done(79), done(49));
    const elsewhere = bank([{ ...JANE, accountId: 'wf-9' }]);
    expect(importLines([elsewhere], before)[0].progress).toEqual({ state: 'waiting' });
    expect(importLines([from('2026-11-01')], before)[1].progress).toEqual({ state: 'waiting' });
    expect(importLines([from()], before)[1].progress).toEqual({ state: 'waiting' });
  });

  it.each([undefined, '2026-11-01'])('keeps what an account brought from %s once it starts later', (start) => {
    const from = (importFrom?: string) => [bank([{ ...JANE, importFrom, lastSyncedAt: 9 }])];
    const before = with_(from(start), done(79));
    for (const reopened of [false, true]) {
      const later = importLines(from('2026-12-01'), before, { reopened });
      expect(later).toMatchObject([{ progress: done(79) }]);
      expect(later[0].importFrom).toBe(start);
      expect(importLines(from(start), later, { reopened })[0].progress).toEqual(done(79));
    }
  });
});

describe('importLines, once an account imported is linked elsewhere in a guide reopened', () => {
  const before = with_([bank([JANE, CARD])], done(79), failed({ cause: 'bank' }));
  const uids = (jane: Partial<LinkedAccount>) =>
    importLines([bank([{ ...JANE, accountId: 'wf-9', ...jane }, CARD])], before, { reopened: true }).map((l) => l.uid);

  it('asks for it while the new link never synced, and no longer once it did', () => {
    expect(uids({})).toEqual(['u1', 'u2']);
    expect(uids({ lastSyncedAt: 9 })).toEqual(['u2']);
  });
});

describe('importLines, once a consent is renewed', () => {
  const IBAN = 'FR7630006000011234567890189';
  const before = with_([bank([{ ...JANE, iban: IBAN }, CARD])], done(79), failed({ cause: 'consent' }));
  const renewed = (accounts: LinkedAccount[], more: Partial<Connection> = {}) =>
    importLines([bank(accounts, { sessionId: 's9', ...more })], before).map((l) => l.progress);
  const NEXT = { ...JANE, uid: 'n1', iban: IBAN };

  it('keeps what the account had brought, by its IBAN, and asks again only for the one that failed', () => {
    expect(renewed([{ ...CARD, uid: 'n2' }, NEXT])).toEqual([{ state: 'waiting' }, done(79)]);
  });

  it('keeps it by the name where the bank sends no IBAN', () => {
    const lines = with_([bank([JANE])], done(79));
    expect(importLines([bank([{ ...JANE, uid: 'n1' }], { sessionId: 's9' })], lines)[0].progress).toEqual(done(79));
  });

  it.each([false, true])('tells the pockets of one IBAN apart by their currency (guide reopened: %s)', (reopened) => {
    const pocket = (uid: string, currency: string, accountId: string) => ({
      ...JANE,
      uid,
      currency,
      iban: IBAN,
      accountId,
    });
    const tried = with_(
      [bank([pocket('e1', 'EUR', 'wf-1'), pocket('d1', 'USD', 'wf-2')])],
      done(79),
      failed({ cause: 'consent' }),
    );
    const next = [{ ...pocket('e2', 'EUR', 'wf-1'), lastSyncedAt: 9 }, pocket('d2', 'USD', 'wf-2')];
    const lines = importLines([bank(next, { sessionId: 's9' })], tried, { reopened });
    expect(lines.map((l) => [l.uid, l.progress])).toEqual([
      ['e2', done(79)],
      ['d2', { state: 'waiting' }],
    ]);
  });

  it.each([false, true])('finds accounts without a name again by their hash (guide reopened: %s)', (reopened) => {
    const unnamed = (uid: string, accountId: string, identificationHash: string) => ({
      ...JANE,
      uid,
      name: '',
      accountId,
      identificationHash,
    });
    const old = bank([unnamed('a1', 'wf-1', 'h1'), unnamed('b1', 'wf-2', 'h2')]);
    const tried = with_([old], done(79), failed({ cause: 'consent' }));
    const next = bank([unnamed('b2', 'wf-2', 'h2'), { ...unnamed('a2', 'wf-1', 'h1'), lastSyncedAt: 9 }], {
      sessionId: 's9',
    });
    expect(importLines([next], tried, { reopened }).map((l) => [l.uid, l.progress])).toEqual([
      ['b2', { state: 'waiting' }],
      ['a2', done(79)],
    ]);
    const starts = importedStarts(new Map([['s1:a1', '2026-12-01']]), [old], [next]);
    expect(starts.get('s9:a2')).toBe('2026-12-01');
  });

  it('tells two accounts of one name and currency apart by their link, once linked again', () => {
    const twin = (uid: string, accountId: string) => ({ ...JANE, uid, accountId });
    const tried = with_([bank([twin('a1', 'wf-1'), twin('b1', 'wf-2')])], done(79), failed({ cause: 'consent' }));
    const next = bank([twin('b2', 'wf-2'), twin('a2', 'wf-1')], { sessionId: 's9' });
    expect(importLines([next], tried).map((l) => l.progress)).toEqual([{ state: 'waiting' }, done(79)]);
  });

  it('asks again for an account that is not surely the same, feeds another one or starts earlier', () => {
    const waiting = [{ state: 'waiting' }];
    const since = with_([bank([{ ...JANE, iban: IBAN, importFrom: '2026-12-01' }])], done(79));
    const earlier = [bank([{ ...NEXT, importFrom: '2026-11-01' }], { sessionId: 's9' })];
    expect(importLines(earlier, since).map((l) => l.progress)).toEqual(waiting);
    expect(renewed([{ ...NEXT, accountId: 'wf-9' }])).toEqual(waiting);
    expect(renewed([{ ...NEXT, iban: 'FR7630006000019876543210123', name: 'OTHER' }])).toEqual(waiting);
    expect(renewed([NEXT, { ...NEXT, uid: 'n3' }])).toEqual([...waiting, ...waiting]);
    expect(renewed([NEXT], { aspsp: OTHER })).toEqual(waiting);
  });
});

const SYNCED: LinkedAccount = {
  ...JANE,
  lastSyncedAt: 9,
  lastResult: { at: 9, accountId: 'wf-1', imported: 4 },
};
const NEVER: LinkedAccount = { ...CARD, uid: 'u4', accountId: 'wf-4' };
const PAUSED: LinkedAccount = { ...CARD, uid: 'u5', accountId: 'wf-5', syncEnabled: false };
const TO_LINK: LinkedAccount = { uid: 'u6', name: 'NEW', currency: 'EUR' };
const LEFT_OUT: LinkedAccount = { uid: 'u7', name: 'LEFT', currency: 'EUR', ignored: true };

describe('importLines, once the guide is reopened', () => {
  const uids = (connections: Connection[], before?: ImportLine[]) =>
    importLines(connections, before, { reopened: true }).map((l) => [l.uid, l.progress.state]);

  it('asks only for the linked accounts never synced', () => {
    expect(uids([bank([SYNCED, NEVER, PAUSED, TO_LINK, LEFT_OUT])])).toEqual([['u4', 'waiting']]);
    expect(uids([bank([SYNCED])])).toEqual([]);
  });

  it('asks for an account linked to another Wealthfolio account since it synced', () => {
    expect(uids([bank([{ ...SYNCED, accountId: 'wf-9' }])])).toEqual([['u1', 'waiting']]);
  });

  it('keeps what this visit imported, so the total adds up after a new try', () => {
    const before = with_([bank([NEVER, CARD])], done(12), failed({ cause: 'bank' }));
    const now = [bank([SYNCED, { ...NEVER, lastSyncedAt: 10 }, CARD])];
    expect(uids(now, before)).toEqual([
      ['u4', 'done'],
      ['u2', 'waiting'],
    ]);
    expect(importedTotal(importLines(now, before, { reopened: true }))).toBe(12);
  });

  it('no longer asks for an account that failed, once an auto sync brought it', () => {
    const before = with_([bank([NEVER])], failed({ cause: 'bank' }));
    expect(uids([bank([{ ...NEVER, lastSyncedAt: 10 }])], before)).toEqual([]);
  });
});

describe('what a reopened guide has left to import', () => {
  it('counts the linked accounts never synced, the paused ones apart', () => {
    expect(leftToImport([bank([SYNCED, NEVER, PAUSED, TO_LINK, LEFT_OUT])])).toEqual({
      ready: 1,
      paused: 1,
      banks: ['Demo Bank'],
    });
    expect(leftToImport([bank([SYNCED, { ...SYNCED, uid: 'u8', syncEnabled: false }])])).toEqual({
      ready: 0,
      paused: 0,
      banks: [],
    });
  });

  it('names only the banks the import asks', () => {
    const paused = bank([PAUSED], { sessionId: 's2', aspsp: OTHER });
    expect(leftToImport([bank([NEVER]), paused])).toEqual({ ready: 1, paused: 1, banks: ['Demo Bank'] });
  });

  const said = (accounts: LinkedAccount[]) => {
    const { kind, title, intro } = reopenedImport([bank(accounts)]);
    return [kind, formatEnglish(title), formatEnglish(intro)];
  };

  it('says that everything is imported, with nothing to ask of the bank', () => {
    expect(said([SYNCED, { ...SYNCED, uid: 'u8' }, TO_LINK])).toEqual([
      'none',
      'Everything is already imported',
      'Your 2 linked accounts have already synced: the guide has nothing to import.',
    ]);
    expect(said([SYNCED])[2]).toBe('Your linked account has already synced: the guide has nothing to import.');
  });

  it('never says so beside a paused account that never synced', () => {
    expect(said([SYNCED, PAUSED])).toEqual([
      'paused',
      'Nothing to import for now',
      '1 linked account has never synced, as it is paused.',
    ]);
  });

  it('tells what the import will bring, and what stays paused', () => {
    expect(said([SYNCED, NEVER])).toEqual(['ready', 'Import', '1 linked account left to import at Demo Bank.']);
    expect(said([NEVER, { ...NEVER, uid: 'u9' }, PAUSED])[2]).toBe(
      '2 linked accounts left to import at Demo Bank. 1 linked account has never synced, as it is paused.',
    );
  });
});

describe('a start moved back in a reopened guide', () => {
  const at = (importFrom?: string, more: Partial<LinkedAccount> = {}) => bank([{ ...SYNCED, importFrom, ...more }]);
  /** What the guide holds, opened on the first list, then as each one replaces the one before. */
  const through = (...lists: Connection[]) =>
    lists.reduce((held, list, i) => importedStarts(held, lists.slice(i - 1, i), [list]), NO_STARTS);
  const left = (list: Connection, starts: ImportedStarts) => [
    leftToImport([list], starts).ready,
    importLines([list], [], { reopened: true, starts }).length,
  ];
  const [JUNE, JANUARY] = ['2026-06-01', '2025-01-01'];

  it('leaves the account synced to import, as does a start dropped', () => {
    for (const start of [JANUARY, undefined]) {
      expect(left(at(start), through(at(JUNE), at(start)))).toEqual([1, 1]);
    }
  });

  it('leaves none for a later start, a first one, or one put back, whichever way it moved', () => {
    for (const lists of [
      [at(JUNE)],
      [at(JUNE), at('2026-07-01')],
      [at(), at('2026-07-01')],
      [at(JUNE), at(JANUARY), at(JUNE)],
      [at(JANUARY), at(JUNE), at(JANUARY)],
      [at(), at(JUNE), at()],
    ]) {
      expect(left(lists.at(-1)!, through(...lists))).toEqual([0, 0]);
    }
  });

  it('measures each move from the start last imported from', () => {
    const lists = [at(JUNE), at(JANUARY), at('2025-03-01')];
    expect(left(lists[2], through(...lists))).toEqual([1, 1]);
  });

  it('stays to import after a sync that may have started before the move', () => {
    const synced = at(JANUARY, { lastSyncedAt: 99 });
    expect(left(synced, through(at(JUNE), at(JANUARY), synced))).toEqual([1, 1]);
  });

  it('counts from the latest start an account had before it first synced, as that sync may have used it', () => {
    const never = (start?: string) => at(start, { lastSyncedAt: undefined, lastSyncedOn: undefined });
    for (const start of [JANUARY, undefined]) {
      expect(left(at(start), through(never(start), never(JUNE), at(JUNE), at(start)))).toEqual([1, 1]);
    }
    expect(left(at(JUNE), through(never(JANUARY), never(JUNE), at(JUNE)))).toEqual([0, 0]);
  });

  it("is over once the guide's import used the new start", () => {
    const list = at(JANUARY);
    const starts = through(at(JUNE), list);
    const [line] = importLines([list], [], { reopened: true, starts });
    expect(left(list, startImported(starts, line))).toEqual([0, 0]);
  });

  it('starts afresh once the account feeds another one', () => {
    const list = at(JANUARY, { accountId: 'wf-9' });
    expect(startsEarlier(through(at(JUNE), list), list, list.accounts[0])).toBe(false);
  });

  it('follows the account on the session of a renewal, as its link does', () => {
    const pockets = (start: string, uids: string[]) =>
      ['EUR', 'USD'].map((currency, i) => ({
        ...SYNCED,
        uid: uids[i],
        iban: 'FR7630006000011234567890189',
        currency,
        importFrom: i ? JUNE : start,
      }));
    const moved = bank(pockets(JANUARY, ['a', 'b']));
    const fresh = bank(
      pockets(JANUARY, ['c', 'd']).map(({ uid, name, iban, currency }) => ({ uid, name, iban, currency })),
      { sessionId: 's9' },
    );
    const [renewed] = renewConnection([moved], fresh);
    const starts = through(bank(pockets(JUNE, ['a', 'b'])), moved, renewed);
    expect(importLines([renewed], [], { reopened: true, starts }).map((l) => l.uid)).toEqual(['c']);
  });

  it('leaves a paused account alone, and out of the ones never synced', () => {
    const paused = { syncEnabled: false };
    const list = at(JANUARY, paused);
    expect(leftToImport([list], through(at(JUNE, paused), list))).toEqual({ ready: 0, paused: 0, banks: [] });
  });
});

describe('resumeLeft', () => {
  it('lifts the pause of the accounts never synced, and of no other', () => {
    const [{ accounts }] = resumeLeft([bank([{ ...SYNCED, syncEnabled: false }, PAUSED, TO_LINK])]);
    expect(accounts.map((a) => a.syncEnabled)).toEqual([false, true, undefined]);
  });

  it('changes nothing while one is ready to import, as another tab may have resumed the one to import', () => {
    const list = [bank([NEVER, PAUSED])];
    expect(resumeLeft(list)).toBe(list);
    const synced = [bank([{ ...SYNCED, syncEnabled: false }])];
    expect(resumeLeft(synced)).toBe(synced);
  });
});

describe('coversEvery', () => {
  it('holds once the import asked for every account a sync would', () => {
    const list = [bank([JANE, CARD, PAUSED, TO_LINK, LEFT_OUT])];
    expect(coversEvery(importLines(list), list)).toBe(true);
    const reopened = [bank([SYNCED, NEVER])];
    expect(coversEvery(importLines(reopened, [], { reopened: true }), reopened)).toBe(false);
  });
});

describe('historyLimited', () => {
  it('says so once an account brought less than its whole history', () => {
    const limited: ImportProgress = { state: 'done', imported: 3, duplicates: 0, limited: true };
    expect(historyLimited(with_([bank([JANE, CARD])], done(1), limited))).toBe(true);
    expect(historyLimited(with_([bank([JANE, CARD])], done(1), done(0)))).toBe(false);
    expect(historyLimited(with_([bank([JANE])], failed({ cause: 'bank' })))).toBe(false);
  });
});

describe('importedTotal and importOver', () => {
  it('adds up what every try brought, and is over once each account is imported', () => {
    const lines = with_([bank([JANE, CARD])], done(79), done(49));
    expect(importedTotal(lines)).toBe(128);
    expect(importOver(lines)).toBe(true);
    const partial = with_([bank([JANE, CARD])], done(79), failed({ cause: 'bank' }));
    expect(importedTotal(partial)).toBe(79);
    expect(importOver(partial)).toBe(false);
  });
});

describe('nothingImported', () => {
  const said = (lines: ImportLine[]) => formatEnglish(nothingImported(lines));
  const NEXT = 'Your accounts are linked: the next transactions will arrive at the next sync.';

  it('says the bank had nothing, since the days chosen when there is one', () => {
    expect(said(with_([bank([JANE, CARD])], done(0), done(0)))).toBe(`No transaction to import at Demo Bank. ${NEXT}`);
    expect(said(with_([bank([JANE, { ...CARD, importFrom: '2026-12-01' }])], done(0), done(0)))).toBe(
      `No transaction to import at Demo Bank since the dates chosen. ${NEXT}`,
    );
  });

  it('never says so of transactions Wealthfolio already had', () => {
    expect(said(with_([bank([JANE, CARD])], done(0, 12), done(0)))).toBe(
      `Everything was already in Wealthfolio. ${NEXT}`,
    );
  });

  it('tells what Wealthfolio refused, never that it already had everything', () => {
    const refused: ImportProgress = { state: 'done', imported: 0, duplicates: 12, refused: 2 };
    expect(said(with_([bank([JANE, CARD])], refused, done(0)))).toBe(`Wealthfolio refused 2 transactions. ${NEXT}`);
  });

  it('tells what the addon could not read, never that the bank had nothing', () => {
    const unread: ImportProgress = { state: 'done', imported: 0, duplicates: 0, unreadable: 1 };
    expect(said(with_([bank([JANE, CARD])], unread, unread))).toBe(
      `2 unreadable transactions were not imported. ${NEXT}`,
    );
  });

  it('names each bank once, and one account as one', () => {
    const two = [bank([JANE]), bank([{ ...CARD, uid: 'u4' }], { sessionId: 's2', aspsp: OTHER })];
    expect(said(with_(two, done(0), done(0)))).toContain('at Demo Bank and Example Savings.');
    expect(said(with_([bank([JANE])], done(0)))).toContain('Your account is linked:');
  });
});

describe('importFailure', () => {
  const read = (lines: ImportLine[], approved?: boolean, listed = ['s1']) => {
    const apiHost = approved === undefined ? undefined : { approved, readAt: 0 };
    const failure = importFailure(lines, apiHost, listed)!;
    return {
      ...failure,
      title: formatEnglish(failure.title),
      sentence: formatEnglish(failure.sentence),
      details: failure.details.map((d) => formatEnglish(d)),
    };
  };

  it('has nothing to tell while no account failed', () => {
    expect(importFailure(with_([bank([JANE])], done(0)), undefined, ['s1'])).toBeUndefined();
  });

  it('names the account its bank failed, what the others became, and what the bank answered', () => {
    const lines = with_(
      [bank([JANE, CARD])],
      failed({ cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' }),
      done(49),
    );
    expect(read(lines)).toEqual({
      title: 'Could not sync 1 account',
      sentence:
        'Demo Bank (JANE DOE · EUR): the bank did not answer, or refused the request. The other account is imported, and all stay linked.',
      details: ['error 400, Error interacting with ASPSP'],
      retry: true,
    });
  });

  it('tells each cause with its accounts, and says every account stays linked when none was imported', () => {
    const lines = with_([bank([JANE, CARD])], failed({ cause: 'other' }), failed({ cause: 'rateLimit', status: 429 }));
    expect(read(lines)).toEqual({
      title: 'Could not sync 2 accounts',
      sentence:
        'Demo Bank (JANE DOE CARD · EUR): the bank received too many requests, try again later. Demo Bank (JANE DOE · EUR): an unexpected error stopped the sync. Your accounts stay linked.',
      details: ['error 429'],
      retry: true,
    });
  });

  it('sends refused or missing credentials to the key, and an unapproved host to the add-ons, with no retry', () => {
    const refused = read(with_([bank([JANE])], failed({ cause: 'credentials', status: 401 })));
    expect(refused).toMatchObject({
      title: 'Enable Banking refuses your credentials',
      fix: { kind: 'settings' },
      retry: false,
    });
    expect(refused.sentence).toMatch(/Your account stays linked\.$/);
    expect(read(with_([bank([JANE])], failed({ cause: 'noCredentials' })))).toMatchObject({
      title: 'Enable Banking credentials missing',
      fix: { kind: 'settings' },
      retry: false,
    });
    expect(read(with_([bank([JANE])], failed({ cause: 'hostNotApproved' })))).toMatchObject({
      fix: { kind: 'addons' },
      retry: false,
    });
  });

  it('offers to try again when Enable Banking was not reached, and the add-ons only while the host may be refused', () => {
    const lines = with_([bank([JANE])], failed({ cause: 'unreachable' }));
    expect(read(lines, true)).toMatchObject({ title: 'Could not reach Enable Banking', retry: true });
    expect(read(lines, true)).not.toHaveProperty('fix');
    expect(read(lines)).toMatchObject({ fix: { kind: 'addons' }, retry: true });
  });

  it('renews the bank whose consent ended, and still tries the others again', () => {
    const consent = with_([bank([JANE])], failed({ cause: 'consent' }));
    expect(read(consent)).toMatchObject({ fix: { kind: 'renew', sessionId: 's1' }, retry: false });
    const both = with_([bank([JANE, CARD])], failed({ cause: 'consent' }), failed({ cause: 'bank' }));
    expect(read(both)).toMatchObject({ fix: { kind: 'renew', sessionId: 's1' }, retry: true });
  });

  it('renews the bank whose consent ended even when Enable Banking was unavailable for another account', () => {
    const lines = with_([bank([JANE, CARD])], failed({ cause: 'unavailable' }), failed({ cause: 'consent' }));
    expect(read(lines)).toMatchObject({ fix: { kind: 'renew', sessionId: 's1' }, retry: true });
  });

  it('leaves the renewal for later while a cause stops every bank', () => {
    const with2 = (cause: 'credentials' | 'unreachable') =>
      read(with_([bank([JANE, CARD])], failed({ cause }), failed({ cause: 'consent' })), true);
    expect(with2('credentials')).toMatchObject({ fix: { kind: 'settings' } });
    expect(with2('unreachable')).toMatchObject({ retry: true });
    expect(with2('unreachable')).not.toHaveProperty('fix');
  });

  it('tries again a bank renewed or removed in another tab meanwhile, as its old consent cannot be renewed', () => {
    const consent = with_([bank([JANE])], failed({ cause: 'consent' }));
    expect(read(consent, undefined, ['s2'])).toMatchObject({ retry: true });
    expect(read(consent, undefined, ['s2'])).not.toHaveProperty('fix');
  });

  it('words each cause that stops one bank or one account', () => {
    const said = (cause: 'unavailable' | 'consent' | 'period' | 'rejected') =>
      read(with_([bank([JANE])], failed({ cause }))).sentence;
    expect(said('unavailable')).toMatch(/^Demo Bank \(JANE DOE · EUR\): Enable Banking is unavailable for now\./);
    expect(said('consent')).toMatch(/: the consent has expired, or was revoked at the bank\./);
    expect(said('period')).toMatch(/: the bank refuses the history period asked for, even its default one\./);
    expect(said('rejected')).toMatch(/: Wealthfolio refused at least one transaction, so it imported none\./);
  });

  it('gives each different answer once', () => {
    const answer = failed({ cause: 'bank', status: 400, apiMessage: 'Down' });
    expect(read(with_([bank([JANE, CARD])], answer, answer)).details).toEqual(['error 400, Down']);
  });
});

describe('lineReason', () => {
  it('says why an account failed, or only that it did when the title tells the cause of all', () => {
    expect(formatEnglish(lineReason({ cause: 'bank' }))).toBe('Not synced: the bank did not answer');
    expect(formatEnglish(lineReason({ cause: 'credentials' }))).toBe('Not synced');
    expect(formatEnglish(lineReason({ cause: 'noCredentials' }))).toBe('Not synced');
  });
});

describe('spendingRows', () => {
  const connections = [bank([JANE, CARD, { uid: 'u3', name: 'LEFT', currency: 'EUR', ignored: true }])];
  const typed = (first: string, second: string) => [
    { id: 'wf-1', accountType: first },
    { id: 'wf-2', accountType: second },
  ];
  const cash = typed('CASH', 'CREDIT_CARD');

  it('says which linked accounts Spending tracks, by their Wealthfolio name', () => {
    const view = spendingRows({ enabled: true, accountIds: ['wf-1'] }, connections, names, cash)!;
    expect(view.rows).toEqual([
      { accountId: 'wf-1', title: 'Checking', tracked: true },
      { accountId: 'wf-2', title: 'Card', tracked: false },
    ]);
    expect(formatEnglish(view.note!)).toBe(
      'Spending does not track new accounts, and the addon cannot turn it on for you. It checks again when you come back.',
    );
  });

  it('has nothing left to say once every account is tracked', () => {
    expect(spendingRows({ enabled: true, accountIds: ['wf-1', 'wf-2'] }, connections, names, cash)).not.toHaveProperty(
      'note',
    );
  });

  it('tracks nothing, and says why, while Spending is off', () => {
    const view = spendingRows({ enabled: false, accountIds: ['wf-1'] }, connections, names, cash)!;
    expect(view.rows.map((r) => r.tracked)).toEqual([false, false]);
    expect(formatEnglish(view.note!)).toBe('Spending is disabled in Wealthfolio.');
  });

  it('shows a Wealthfolio account fed twice once', () => {
    const shared = [bank([JANE, { ...CARD, accountId: 'wf-1' }])];
    expect(spendingRows({ enabled: true, accountIds: [] }, shared, names, cash)!.rows).toHaveLength(1);
  });

  it('says nothing while Spending could not be read', () => {
    expect(spendingRows(null, connections, names, cash)).toBeUndefined();
  });

  it.each(['SECURITIES', 'CRYPTOCURRENCY'])(
    'has no line, nor a note, for an account of type %s, which Spending cannot track',
    (type) => {
      const view = spendingRows({ enabled: true, accountIds: ['wf-1'] }, connections, names, typed('CASH', type))!;
      expect(view).toEqual({ rows: [{ accountId: 'wf-1', title: 'Checking', tracked: true }] });
    },
  );

  it.each(['CASH', 'CREDIT_CARD', 'A_TYPE_TO_COME'])('keeps the line of an account of type %s', (type) => {
    const view = spendingRows({ enabled: true, accountIds: [] }, connections, names, typed(type, type))!;
    expect(view.rows.map((r) => r.accountId)).toEqual(['wf-1', 'wf-2']);
    expect(view.note).toBeDefined();
  });

  it('keeps the line of an account whose type is unknown', () => {
    const view = spendingRows({ enabled: true, accountIds: [] }, connections, names, [])!;
    expect(view.rows.map((r) => r.accountId)).toEqual(['wf-1', 'wf-2']);
  });

  it('is absent without any account Spending can track, even while it is off', () => {
    const investments = typed('SECURITIES', 'CRYPTOCURRENCY');
    for (const enabled of [true, false]) {
      expect(spendingRows({ enabled, accountIds: [] }, connections, names, investments)).toBeUndefined();
    }
  });
});
