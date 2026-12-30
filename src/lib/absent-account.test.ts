import { describe, expect, it } from 'vitest';
import { allPaused, removalSummary, resumeAll } from './bank';
import { importLines, outNote, reopenedImport, resumeLeft, spendingRows } from './first-import';
import { withAbsent } from './host-accounts';
import { formatEnglish } from './message';
import { absenceHint, absenceNote, bandState, lastSuccess, lineFailure, lineLeftOut } from './overview';
import { hasSynced, setupProgress } from './setup';
import { guideNext, linkedBanks } from './setup-guide';
import type { Absence, Connection, LinkedAccount } from './state';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const account = (uid: string, over: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: uid.toUpperCase(),
  currency: 'EUR',
  accountId: `wf-${uid}`,
  ...over,
});
const synced = { lastSyncedOn: '2026-12-27', lastSyncedAt: NOW - 86_400_000 };
const bank = (...accounts: LinkedAccount[]): Connection => ({
  sessionId: 's',
  aspsp: { name: 'Demo Bank', country: 'FR' },
  validUntil: '2027-05-01T00:00:00Z',
  consentStart: '2026-12-01T00:00:00Z',
  accounts,
});
/** The list as the screens read it, `savings` gone from Wealthfolio in this way. */
const seen = (absent: Absence, ...accounts: LinkedAccount[]) =>
  withAbsent([bank(...accounts)], new Map([['wf-savings', absent]]));
const english = (message: Parameters<typeof formatEnglish>[0] | undefined) => message && formatEnglish(message);

describe('an account whose Wealthfolio account is gone, on the overview', () => {
  it.each(['archived', 'unknown', 'deleted'] as const)('is one point to see to when %s', (why) => {
    const list = seen(why, account('main', synced), account('savings', synced));
    expect(bandState(list, NOW, false)).toMatchObject({ kind: 'warn', points: 1, canSync: true });
  });

  it('counts once, whatever its last sync left out or came to', () => {
    const lastResult = { at: NOW - 1, accountId: 'wf-savings', imported: 0, refused: 2 };
    const [connection] = seen('archived', account('savings', { ...synced, lastResult }));
    const gone = connection.accounts[0];
    expect(bandState([connection], NOW, false)).toMatchObject({ points: 1, canSync: false });
    expect(lineLeftOut(connection, gone, NOW)).toBeUndefined();
    expect(lastSuccess(connection, gone, NOW)).toBeUndefined();
    expect(lastSuccess(connection, { ...gone, syncEnabled: false }, NOW)).toBeUndefined();
    const failed = { ...gone, lastResult: { at: NOW, accountId: 'wf-savings', failure: { cause: 'bank' as const } } };
    expect(lineFailure({ ...connection, accounts: [failed] }, failed, NOW, undefined)).toBeUndefined();
    expect(bandState([{ ...connection, accounts: [failed] }], NOW, false).kind).toBe('warn');
  });

  it('says why nothing is imported, in words of its own for each case', () => {
    const note = (why: Absence) => english(absenceNote(seen(why, account('savings'))[0].accounts[0]));
    expect(note('archived')).toBe('Not synced: account archived in Wealthfolio');
    expect(note('unknown')).toBe('Not synced: account not found in Wealthfolio');
    expect(note('deleted')).toBe('Its Wealthfolio account was deleted · its transactions are not imported');
    expect(absenceNote(account('savings'))).toBeUndefined();
  });

  it('counts no transaction as kept while one hides what it holds, rather than too few', () => {
    const stats = { main: { imported: 12, recent: 1 } };
    const accounts = [account('main'), account('savings')];
    expect(removalSummary(bank(...accounts), stats)).toEqual({ kept: 12, syncing: 2 });
    expect(removalSummary(seen('archived', ...accounts)[0], stats)).toEqual({ kept: 0, syncing: 2 });
    expect(removalSummary(seen('deleted', ...accounts)[0], stats)).toEqual({ kept: 12, syncing: 1 });
  });
});

describe('absenceHint', () => {
  const [archived, unknown, deleted] = (['archived', 'unknown', 'deleted'] as const).map(
    (why) => seen(why, account('savings'))[0].accounts[0],
  );

  it('speaks of the account saved, while the menu shows it', () => {
    expect(english(absenceHint(archived, 'wf-savings'))).toMatch(/^This account is archived in Wealthfolio/);
    expect(english(absenceHint(unknown, 'wf-savings'))).toMatch(/^This account cannot be found in Wealthfolio/);
    expect(english(absenceHint(deleted, ''))).toBe(
      'The Wealthfolio account linked to it was deleted. Choose another one.',
    );
  });

  it('says nothing once another one is chosen, nor of an account that is there', () => {
    expect(absenceHint(archived, 'wf-main')).toBeUndefined();
    expect(absenceHint(deleted, 'wf-main')).toBeUndefined();
    expect(absenceHint(account('savings'), 'wf-savings')).toBeUndefined();
  });
});

describe('an account whose Wealthfolio account is gone, in the setup guide', () => {
  it('does not open the guide again once it synced, archived or deleted', () => {
    for (const why of ['archived', 'unknown', 'deleted'] as const) {
      expect(hasSynced(seen(why, account('savings', synced)))).toBe(true);
      expect(hasSynced(seen(why, account('savings')))).toBe(false);
    }
  });

  it('leads back to the bank when the only account linked was deleted, not when it is archived', () => {
    const progress = (why: Absence) =>
      setupProgress({
        redirectUrl: '',
        configured: true,
        application: undefined,
        connections: seen(why, account('savings')),
      } as Parameters<typeof setupProgress>[0]).steps[3].status;
    expect(guideNext(3, seen('deleted', account('savings')))).toBe(3);
    expect(guideNext(3, seen('archived', account('savings')))).toBe(4);
    expect(linkedBanks(seen('deleted', account('savings')))).toEqual([]);
    expect(progress('archived')).toBe('done');
    expect(progress('deleted')).not.toBe('done');
  });

  it('is left out of the import, and told apart', () => {
    const list = seen('archived', account('main'), account('savings'));
    expect(importLines(list).map((l) => l.uid)).toEqual(['main']);
    expect(english(outNote(list))).toBe(
      '1 linked account is not imported: its Wealthfolio account is archived or not found. Restore it, or link another one.',
    );
    expect(outNote([bank(account('main'))])).toBeUndefined();
    expect(outNote(seen('deleted', account('main'), account('savings')))).toBeUndefined();
  });

  it('never makes the guide reopened say that all is imported', () => {
    expect(reopenedImport(seen('archived', account('savings')))).toMatchObject({
      kind: 'none',
      title: { key: 'guide.import.nothingNow' },
      intro: { key: 'guide.import.out' },
    });
    const beside = reopenedImport(seen('archived', account('main', synced), account('savings')));
    expect(beside).toMatchObject({ kind: 'none', title: { key: 'guide.import.allDone' } });
    expect(english(beside.intro)).toContain('1 linked account is not imported');
  });

  it('holds back neither the pause of the others nor their resuming', () => {
    const paused = { syncEnabled: false };
    const list = seen('archived', account('main', paused), account('savings'));
    expect(allPaused(list)).toBe(true);
    expect(resumeAll(list)[0].accounts[0].syncEnabled).toBe(true);
    const both = seen('archived', account('main', paused), account('savings', paused));
    expect(resumeLeft(both)[0].accounts.map((a) => a.syncEnabled)).toEqual([true, false]);
    expect(allPaused(seen('archived', account('savings', paused)))).toBe(false);
  });

  it('has no line in what Spending tracks, and no card without any line', () => {
    const context = { enabled: true, accountIds: [] } as unknown as Parameters<typeof spendingRows>[0];
    const list = seen('archived', account('main'), account('savings'));
    expect(spendingRows(context, list, new Map(), [])!.rows.map((r) => r.accountId)).toEqual(['wf-main']);
    expect(spendingRows(context, seen('archived', account('savings')), new Map(), [])).toBeUndefined();
  });
});
