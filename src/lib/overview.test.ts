import { describe, expect, it } from 'vitest';
import { MAX_ENTRIES, type LogEntry } from './log';
import { formatEnglish, msg } from './message';
import {
  HISTORY_SHORT,
  bandState,
  bankMeta,
  consentFailed,
  consentGauge,
  countryName,
  emptyState,
  historyView,
  lastSuccess,
  lineLeftOut,
  lineFailure,
  newImports,
  scheduleState,
  type Schedule,
} from './overview';
import type { FailureCause } from './api-problem';
import { calendarDate, relativeTime, shortSpan, span, spanAhead } from './formatting';
import type { Connection, LinkedAccount, StoredFailure } from './state';

const NOW = Date.parse('2099-06-15T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const iso = (at: number) => new Date(at).toISOString();

const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: `Account ${uid}`,
  currency: 'EUR',
  accountId: `wf-${uid}`,
  ...more,
});

const bank = (sessionId: string, validFor: number, accounts: LinkedAccount[], more: Partial<Connection> = {}) => ({
  sessionId,
  aspsp: { name: `Bank ${sessionId}`, country: 'FR' },
  validUntil: iso(NOW + validFor),
  accounts,
  ...more,
});

describe('bandState', () => {
  it('says nothing is connected, and that there is nothing to sync', () => {
    const band = bandState([], NOW, false);
    expect(band).toMatchObject({ kind: 'none', points: 0, expired: false, canSync: false });
    expect(formatEnglish(band.title)).toBe('No bank connected');
    expect(formatEnglish(band.sentence)).toBe('Nothing to sync.');
  });

  describe('with no bank', () => {
    const blocked = { approved: false, readAt: NOW };

    it('tells api.enablebanking.com is not approved, with the way to approve it, whatever else is missing', () => {
      for (const context of [{}, { configured: false }, { aside: true }, { configured: false, aside: true }]) {
        const band = bandState([], NOW, false, { ...context, apiHost: blocked });
        expect(band).toMatchObject({
          kind: 'fail',
          failure: { cause: 'hostNotApproved', action: { kind: 'addons' }, details: [] },
          canSync: false,
        });
        expect(band.title).toEqual(msg('overview.failure.hostNotApproved.title'));
        expect(band.sentence).toEqual(msg('overview.failure.hostNotApproved.noBank'));
      }
    });

    it('tells the credentials are missing, with the way to Settings', () => {
      const band = bandState([], NOW, false, { configured: false });
      expect(band).toMatchObject({ kind: 'fail', failure: { cause: 'noCredentials', action: { kind: 'settings' } } });
      expect(band.sentence).toEqual(msg('overview.failure.noCredentials.noBank'));
    });

    it('only names the missing credentials beside the card that leads to them', () => {
      const band = bandState([], NOW, false, { configured: false, aside: true });
      expect(band).toMatchObject({ kind: 'none', blocked: true, canSync: false });
      expect(band.failure).toBeUndefined();
      expect(band.title).toEqual(msg('overview.band.noBank'));
      expect(band.sentence).toEqual(msg('addBank.missingCredentials'));
    });

    it('says nothing of what is not known yet', () => {
      expect(bandState([], NOW, false, { configured: undefined, aside: true })).toMatchObject({ kind: 'none' });
      expect(bandState([], NOW, false, { configured: undefined }).blocked).toBeUndefined();
    });
  });

  describe('with accounts linked that never synced', () => {
    const linked = (...accounts: LinkedAccount[]) => [bank('a', 60 * DAY, accounts)];

    it('says no sync took place, never that all is up to date', () => {
      const band = bandState(linked(account('1'), account('2')), NOW, false);
      expect(band).toMatchObject({ kind: 'unsynced', points: 0, canSync: true });
      expect(formatEnglish(band.title)).toBe('No sync yet');
      expect(formatEnglish(band.sentence)).toBe('The accounts are linked, nothing is imported yet.');
      expect(formatEnglish(bandState(linked(account('1')), NOW, false).sentence)).toBe(
        'The account is linked, nothing is imported yet.',
      );
    });

    it('does not say nothing is imported beside transactions an earlier link imported', () => {
      const band = bandState(linked(account('1')), NOW, false, { imported: true });
      expect(band.kind).toBe('unsynced');
      expect(band.sentence).toEqual(msg('guide.import.next', { count: 1 }));
    });

    it('leaves the place to a sync, a failure and what needs attention', () => {
      expect(bandState(linked(account('1')), NOW, true).kind).toBe('busy');
      expect(bandState(linked(account('1'), account('2', { accountId: undefined })), NOW, false).kind).toBe('warn');
      expect(bandState(linked(account('1')), NOW, false, { configured: false }).kind).toBe('fail');
    });

    it('tells what a sign-in just brought in place of its sentence', () => {
      const arrival = msg('overview.band.nothingToSync');
      const band = bandState(linked(account('1')), NOW, false, { arrival });
      expect(band).toMatchObject({ kind: 'unsynced', sentence: arrival });
    });

    it('is over once one linked account synced, and does not start without a linked one', () => {
      expect(bandState(linked(account('1'), account('2', { lastSyncedAt: NOW - HOUR })), NOW, false).kind).toBe('ok');
      const left = account('1', { accountId: undefined, ignored: true });
      expect(bandState(linked(left), NOW, false).kind).toBe('ok');
    });
  });

  it('says all is up to date, and when the last sync was', () => {
    const band = bandState([bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])], NOW, false);
    expect(band).toMatchObject({ kind: 'ok', points: 0, expired: false, canSync: true });
    expect(band.title).toEqual(msg('overview.band.upToDate'));
    expect(band.sentence).toEqual(msg('overview.band.syncedAgo', { when: span(-HOUR) }));
  });

  it('counts a consent ending within 14 days, one expired, and each bank account not linked', () => {
    const band = bandState(
      [
        bank('soon', 14 * DAY, [account('1'), account('2', { accountId: undefined })]),
        bank('later', 15 * DAY, [account('3', { accountId: undefined })]),
        bank('gone', -3 * DAY, [account('4')]),
      ],
      NOW,
      false,
    );
    expect(band).toMatchObject({ kind: 'warn', points: 4, expired: true, canSync: true });
    expect(band.title).toEqual(msg('overview.band.points', { count: 4 }));
    expect(formatEnglish(band.title)).toBe('4 items need attention');
  });

  it('does not count an account left out of imports, though it is not linked', () => {
    const left = account('2', { accountId: undefined, ignored: true });
    const band = bandState(
      [bank('a', 60 * DAY, [account('1'), left, account('3', { accountId: undefined })])],
      NOW,
      false,
    );
    expect(band).toMatchObject({ kind: 'warn', points: 1 });
    const synced = account('1', { lastSyncedAt: NOW - HOUR });
    expect(bandState([bank('a', 60 * DAY, [synced, left])], NOW, false)).toMatchObject({ kind: 'ok', points: 0 });
  });

  it('counts each account of a list an older version wrote, without the field, as one to link', () => {
    const band = bandState([bank('a', 60 * DAY, [{ uid: '1', name: 'A', currency: 'EUR' }])], NOW, false);
    expect(band).toMatchObject({ kind: 'warn', points: 1 });
  });

  it('does not count an account in pause, nor a consent ending in more than 14 days', () => {
    const band = bandState(
      [bank('a', 14 * DAY + HOUR, [account('1', { syncEnabled: false, lastSyncedAt: 1 })])],
      NOW,
      false,
    );
    expect(band).toMatchObject({ kind: 'ok', points: 0, canSync: false });
  });

  it('can sync only a bank whose consent runs, with an account linked and not paused', () => {
    const expiredOnly = [bank('a', -DAY, [account('1')])];
    const unlinkedOnly = [bank('b', 60 * DAY, [account('2', { accountId: undefined })])];
    const pausedOnly = [bank('c', 60 * DAY, [account('3', { syncEnabled: false })])];
    for (const list of [expiredOnly, unlinkedOnly, pausedOnly]) expect(bandState(list, NOW, false).canSync).toBe(false);
    expect(bandState([...expiredOnly, bank('d', 60 * DAY, [account('4')])], NOW, false).canSync).toBe(true);
  });

  it('gives the filled Renew to the first expired consent only', () => {
    const list = [
      bank('ok', 60 * DAY, [account('1')]),
      bank('first', -DAY, [account('2')]),
      bank('second', -3 * DAY, [account('3')]),
    ];
    expect(bandState(list, NOW, false).renew).toBe('first');
    expect(bandState(list, NOW, true).renew).toBe('first');
    expect(bandState([list[0]], NOW, false).renew).toBeUndefined();
  });

  it('syncs a consent until its very end, and counts it expired from then', () => {
    expect(bandState([bank('a', 12 * HOUR, [account('1')])], NOW, false)).toMatchObject({
      points: 1,
      expired: false,
      canSync: true,
    });
    expect(bandState([bank('a', 0, [account('1')])], NOW, false)).toMatchObject({
      points: 1,
      expired: true,
      canSync: false,
    });
  });

  it('says a sync runs, and when the previous one was', () => {
    const band = bandState([bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])], NOW, true);
    expect(band.kind).toBe('busy');
    expect(formatEnglish(band.title)).toBe('Syncing');
    expect(band.sentence).toEqual(msg('overview.band.previousAgo', { when: span(-HOUR) }));
  });

  it('counts the accounts done in place of the previous sync, once the sync has several', () => {
    const list = [bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])];
    const at = (progress: { done: number; total: number }, busy = true) => bandState(list, NOW, busy, { progress });
    expect(at({ done: 1, total: 3 })).toMatchObject({
      kind: 'busy',
      sentence: msg('overview.band.progress', { count: 1, total: 3 }),
      counting: msg('overview.band.progress', { count: 3, total: 3 }),
    });
    const previous = msg('overview.band.previousAgo', { when: span(-HOUR) });
    expect(at({ done: 0, total: 1 })).toMatchObject({ sentence: previous });
    expect(at({ done: 0, total: 1 })).not.toHaveProperty('counting');
    expect(at({ done: 0, total: 0 })).toMatchObject({ sentence: previous });
    expect(at({ done: 1, total: 3 }, false)).toMatchObject({ kind: 'ok' });
    expect(at({ done: 1, total: 3 }, false)).not.toHaveProperty('counting');
  });

  it('words the last sync from the newest account, just now, on a day kept by an older version, or never', () => {
    const at = (accounts: LinkedAccount[], busy = false) => bandState([bank('a', 60 * DAY, accounts)], NOW, busy);
    const recent = [account('1', { lastSyncedAt: NOW - 3 * HOUR }), account('2', { lastSyncedAt: NOW - 20_000 })];
    expect(at(recent).sentence).toEqual(msg('overview.band.syncedJustNow'));
    expect(at(recent, true).sentence).toEqual(msg('overview.band.previousJustNow'));
    const older = [account('1', { lastSyncedOn: '2099-06-01' })];
    expect(formatEnglish(at(older).sentence)).toBe('Synced on 2099-06-01');
    expect(formatEnglish(at(older, true).sentence)).toBe('Previous sync on 2099-06-01');
    expect(formatEnglish(at([account('1', { accountId: undefined })]).sentence)).toBe('Not synced yet');
    expect(formatEnglish(at([account('1')], true).sentence)).toBe('Not synced yet');
  });

  it('tells what a sign-in just brought in place of the last sync, with the title unchanged', () => {
    const arrival = msg('arrival.connectedToLink', { bank: 'Bank a', count: 1 });
    const list = [bank('a', 60 * DAY, [account('1', { accountId: undefined })])];
    const band = bandState(list, NOW, false, { arrival });
    expect(band).toMatchObject({ kind: 'warn', points: 1, sentence: arrival });
    expect(band.title).toEqual(msg('overview.band.points', { count: 1 }));
    const ok = bandState([bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])], NOW, false, { arrival });
    expect(ok).toMatchObject({ kind: 'ok', sentence: arrival });
  });

  it('words the end of the setup guide otherwise beside something left to see to', () => {
    const arrival = msg('guide.end.none');
    const arrivalBesidePoints = msg('guide.end.noneYet');
    const context = { arrival, arrivalBesidePoints };
    expect(bandState([bank('a', 60 * DAY, [account('1')])], NOW, false, context).sentence).toEqual(arrival);
    const toLink = [bank('a', 60 * DAY, [account('1', { accountId: undefined })])];
    expect(bandState(toLink, NOW, false, context).sentence).toEqual(arrivalBesidePoints);
  });

  it('keeps the last sync during a sync, and the failure after one, over what a sign-in brought', () => {
    const arrival = msg('arrival.renewed', { bank: 'Bank a' });
    const list = [bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])];
    expect(bandState(list, NOW, true, { arrival }).sentence).toEqual(
      msg('overview.band.previousAgo', { when: span(-HOUR) }),
    );
    const down = [
      bank('a', 60 * DAY, [account('1', { lastResult: { at: NOW, accountId: 'wf-1', failure: { cause: 'bank' } } })]),
    ];
    expect(bandState(down, NOW, false, { arrival }).sentence).not.toEqual(arrival);
  });
});

/** An account whose last sync failed, an hour ago unless said otherwise. */
const failed = (uid: string, failure: StoredFailure, more: Partial<LinkedAccount> = {}, at = NOW - HOUR) =>
  account(uid, { lastResult: { at, accountId: `wf-${uid}`, failure }, ...more });
const BANK_DOWN: StoredFailure = { cause: 'bank', status: 400, apiMessage: 'Error interacting with ASPSP' };
const failing = (cause: FailureCause): StoredFailure => ({ cause });
const answer = (status: number, text?: string) =>
  text ? msg('overview.failure.apiAnswer', { status, text }) : msg('overview.failure.apiStatus', { status });
const ON: Schedule = { kind: 'on', hours: 6, nextMinutes: 300 };
const names = new Map([
  ['wf-1', 'Checking'],
  ['wf-2', 'Joint'],
  ['wf-3', 'Card'],
]);

describe('bandState after a failed sync', () => {
  const english = (band: { title: unknown; sentence: unknown }) => ({
    title: formatEnglish(band.title as never),
    sentence: formatEnglish(band.sentence as never),
  });

  it('names the bank and each failed account as its line does, and tells the cause with its action', () => {
    const list = [
      bank('a', 60 * DAY, [failed('1', BANK_DOWN), failed('2', BANK_DOWN), account('3', { lastSyncedAt: NOW - HOUR })]),
    ];
    const band = bandState(list, NOW, false, { names });
    expect(band).toMatchObject({
      kind: 'fail',
      failure: { cause: 'bank', action: { kind: 'retry' }, details: [answer(400, 'Error interacting with ASPSP')] },
    });
    expect(english(band)).toEqual({
      title: 'Could not sync 2 accounts: Bank a (Checking and Joint).',
      sentence: 'The bank did not answer, or refused the request.',
    });
  });

  it('counts the failed accounts one by one, bank by bank, and names an account without a name by its rank', () => {
    const unnamed = [failed('1', BANK_DOWN, { name: '' }), failed('2', BANK_DOWN, { name: '' })];
    const list = [bank('a', 60 * DAY, unnamed), bank('b', 60 * DAY, [failed('3', BANK_DOWN)])];
    expect(english(bandState(list, NOW, false, { names: new Map([['wf-3', 'Card']]) })).title).toBe(
      'Could not sync 3 accounts: Bank a (Unnamed account 1 and Unnamed account 2) and Bank b (Card).',
    );
    expect(english(bandState([list[1]], NOW, false)).title).toBe('Could not sync 1 account: Bank b (Account 3).');
  });

  it('says when the auto sync tries again, only while it runs, and never for a consent', () => {
    const list = [bank('a', 60 * DAY, [failed('1', BANK_DOWN)])];
    const sentence = (schedule: Schedule) => english(bandState(list, NOW, false, { schedule })).sentence;
    expect(sentence(ON)).toBe('The bank did not answer, or refused the request. Automatic retry in 5 hours.');
    expect(sentence({ kind: 'on', hours: 6, nextMinutes: 359 })).toBe(
      'The bank did not answer, or refused the request. Automatic retry in 6 hours.',
    );
    expect(sentence({ kind: 'on', hours: 6, nextMinutes: 329 })).toBe(
      'The bank did not answer, or refused the request. Automatic retry in 5 hours.',
    );
    expect(sentence({ kind: 'on', hours: 6, nextMinutes: 12 })).toBe(
      'The bank did not answer, or refused the request. Automatic retry in 12 minutes.',
    );
    expect(sentence({ kind: 'on', hours: 1, nextMinutes: 1 })).toBe(
      'The bank did not answer, or refused the request. Automatic retry in 1 minute.',
    );
    expect(sentence({ kind: 'on', hours: 6 })).toBe(
      'The bank did not answer, or refused the request. Automatic retry shortly.',
    );
    expect(sentence({ kind: 'off' })).toBe('The bank did not answer, or refused the request.');
    const revoked = [bank('a', 60 * DAY, [failed('1', failing('consent'))])];
    expect(english(bandState(revoked, NOW, false, { schedule: ON })).sentence).toBe(
      'The consent has expired, or was revoked at the bank.',
    );
  });

  it.each<[FailureCause, string, string | undefined]>([
    ['bank', 'The bank did not answer, or refused the request.', 'retry'],
    ['consent', 'The consent has expired, or was revoked at the bank.', 'renew'],
    ['rateLimit', 'The bank received too many requests. Try again later.', undefined],
    ['unavailable', 'Enable Banking is unavailable for now.', 'retry'],
    ['period', 'The bank refuses the history period asked for, even its default one.', 'retry'],
    ['rejected', 'Wealthfolio refused at least one transaction, so it imported none.', 'retry'],
    ['other', 'An unexpected error stopped the sync.', 'retry'],
  ])('tells %s in one sentence, with its one action', (cause, sentence, action) => {
    const band = bandState([bank('a', 60 * DAY, [failed('1', failing(cause))])], NOW, false);
    expect(english(band).sentence).toBe(sentence);
    expect(band.failure?.action?.kind).toBe(action);
  });

  it('renews the first bank whose consent failed, and leaves the filled button to a consent that has ended', () => {
    const revoked = [
      bank('ok', 60 * DAY, [account('1')]),
      bank('first', 60 * DAY, [failed('2', failing('consent'))]),
      bank('second', 30 * DAY, [failed('3', failing('consent'))]),
    ];
    const band = bandState(revoked, NOW, false);
    expect(band).toMatchObject({
      kind: 'fail',
      expired: false,
      failure: { action: { kind: 'renew', sessionId: 'first' } },
    });
    expect(band.renew).toBeUndefined();
    expect(bandState([...revoked, bank('ended', -DAY, [account('4')])], NOW, false)).toMatchObject({
      expired: true,
      renew: 'ended',
      failure: { action: { kind: 'renew', sessionId: 'first' } },
    });
  });

  it('tells credentials Enable Banking refused without naming any account, and opens the settings', () => {
    const refused: StoredFailure = { cause: 'credentials', status: 401, apiMessage: 'Unauthorized' };
    const band = bandState([bank('a', 60 * DAY, [failed('1', refused), failed('2', refused)])], NOW, false, {
      schedule: ON,
    });
    expect(band.failure).toEqual({
      cause: 'credentials',
      action: { kind: 'settings' },
      details: [answer(401, 'Unauthorized')],
    });
    expect(english(band)).toEqual({
      title: 'Enable Banking refuses your credentials',
      sentence: 'The application id or the private key is no longer accepted. No bank can be synced.',
    });
  });

  it('forgets credentials refused before Enable Banking accepted the saved ones, and tells a refusal after', () => {
    const refused: StoredFailure = { cause: 'credentials', status: 401, apiMessage: 'Unauthorized' };
    const list = [bank('a', 60 * DAY, [failed('1', refused), failed('2', BANK_DOWN)])];

    const checkedSince = bandState(list, NOW, false, { credentialsCheckedAt: NOW - HOUR / 2 });
    expect(checkedSince.failure?.cause).toBe('bank');
    expect(english(checkedSince).title).toBe('Could not sync 1 account: Bank a (Account 2).');

    const checkedBefore = bandState(list, NOW, false, { credentialsCheckedAt: NOW - 2 * HOUR });
    expect(checkedBefore.failure?.cause).toBe('credentials');

    const onlyRefused = [bank('a', 60 * DAY, [failed('1', refused, { lastSyncedAt: NOW - DAY })])];
    expect(bandState(onlyRefused, NOW, false, { credentialsCheckedAt: NOW - HOUR / 2 })).toMatchObject({
      kind: 'ok',
    });
  });

  it('forgets credentials refused by a request sent before Enable Banking accepted the saved ones', () => {
    const refused: StoredFailure = { cause: 'credentials', status: 401 };
    const late = account('1', {
      lastResult: { at: NOW - HOUR / 4, sentAt: NOW - HOUR, accountId: 'wf-1', failure: refused },
    });
    expect(
      bandState([bank('a', 60 * DAY, [late])], NOW, false, { credentialsCheckedAt: NOW - HOUR / 2 }),
    ).toMatchObject({
      kind: 'unsynced',
    });
  });

  it('tells Enable Banking unreached, without details since nothing answered, and opens the add-ons', () => {
    const band = bandState([bank('a', 60 * DAY, [failed('1', failing('unreachable'))])], NOW, false, { schedule: ON });
    expect(band.failure).toEqual({ cause: 'unreachable', action: { kind: 'addons' }, details: [] });
    expect(english(band)).toEqual({
      title: 'Could not reach Enable Banking, or Wealthfolio refused the request.',
      sentence:
        'Check your connection, and that api.enablebanking.com is ticked: in Add-ons, choose Enable Banking Connect, then View permissions.',
    });
  });

  it('tells a host left unapproved, naming no account, and opens the add-ons', () => {
    const band = bandState([bank('a', 60 * DAY, [failed('1', failing('hostNotApproved'))])], NOW, false, {
      schedule: ON,
    });
    expect(band).toMatchObject({
      kind: 'fail',
      failure: { cause: 'hostNotApproved', action: { kind: 'addons' }, details: [] },
    });
    expect(english(band)).toEqual({
      title: 'Wealthfolio blocks the requests to Enable Banking',
      sentence:
        'Tick api.enablebanking.com: in Add-ons, choose Enable Banking Connect, then View permissions. No bank can be synced.',
    });
  });

  it('forgets a host refused before the approvals said it is approved, and tells a refusal after', () => {
    const list = [bank('a', 60 * DAY, [failed('1', failing('hostNotApproved')), failed('2', BANK_DOWN)])];
    const approvedSince = { approved: true, readAt: NOW - HOUR / 2 };
    expect(bandState(list, NOW, false, { apiHost: approvedSince }).failure?.cause).toBe('bank');
    const approvedBefore = { approved: true, readAt: NOW - 2 * HOUR };
    expect(bandState(list, NOW, false, { apiHost: approvedBefore }).failure?.cause).toBe('hostNotApproved');
    // Unknown approvals, as on an older Wealthfolio: the refusal stays until a sync succeeds.
    expect(bandState(list, NOW, false, {}).failure?.cause).toBe('hostNotApproved');

    const onlyRefused = [bank('a', 60 * DAY, [failed('1', failing('hostNotApproved'), { lastSyncedAt: NOW - DAY })])];
    expect(bandState(onlyRefused, NOW, false, { apiHost: approvedSince })).toMatchObject({ kind: 'ok' });
  });

  it('keeps a network failure recorded before the host was approved: only a sync tells it is over', () => {
    const list = [bank('a', 60 * DAY, [failed('1', failing('unreachable'))])];
    const band = bandState(list, NOW, false, { apiHost: { approved: true, readAt: NOW }, schedule: ON });
    expect(band.failure).toEqual({ cause: 'unreachable', action: { kind: 'retry' }, details: [] });
    expect(english(band)).toEqual({
      title: 'Could not reach Enable Banking',
      sentence: 'Check your connection. Automatic retry in 5 hours.',
    });
    // Approvals unknown or the host refused: the host may be why, so the band still sends to the add-ons.
    for (const apiHost of [undefined, { approved: false, readAt: NOW }]) {
      expect(bandState(list, NOW, false, { apiHost }).failure?.action).toEqual({ kind: 'addons' });
    }
  });

  it('tells a host known to be unapproved before any sync, ahead of missing credentials', () => {
    const list = [bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])];
    const blocked = { approved: false, readAt: NOW };
    const band = bandState(list, NOW, false, { apiHost: blocked, configured: false });
    expect(band).toMatchObject({
      kind: 'fail',
      failure: { cause: 'hostNotApproved', action: { kind: 'addons' }, details: [] },
    });
    expect(english(band).title).toBe('Wealthfolio blocks the requests to Enable Banking');
    expect(bandState(list, NOW, false, { apiHost: { approved: true, readAt: NOW } }).kind).toBe('ok');
  });

  it('tells credentials missing before any account, once they are known to be', () => {
    const list = [bank('a', 60 * DAY, [account('1', { lastSyncedAt: NOW - HOUR })])];
    const band = bandState(list, NOW, false, { configured: false, schedule: ON });
    expect(band).toMatchObject({
      kind: 'fail',
      failure: { cause: 'noCredentials', action: { kind: 'settings' }, details: [] },
    });
    expect(english(band)).toEqual({
      title: 'Enable Banking credentials missing',
      sentence: 'Save the application id and the private key in Settings. No bank can be synced.',
    });
    expect(bandState(list, NOW, false, {}).kind).toBe('ok');
    expect(bandState(list, NOW, false, { configured: true }).kind).toBe('ok');
  });

  it('tells the cause that stops the most, and counts the accounts another cause stopped', () => {
    const order: FailureCause[] = [
      'credentials',
      'hostNotApproved',
      'unreachable',
      'unavailable',
      'consent',
      'bank',
      'period',
      'rejected',
      'rateLimit',
      'other',
    ];
    for (const [i, cause] of order.entries()) {
      const accounts = order.slice(i).map((c, j) => failed(String(j + 1), failing(c)));
      expect(bandState([bank('a', 60 * DAY, accounts)], NOW, false).failure?.cause).toBe(cause);
    }
    expect(bandState([bank('a', 60 * DAY, [account('1')])], NOW, false, { configured: false }).failure?.cause).toBe(
      'noCredentials',
    );
  });

  it('says how many other accounts failed, whose lines say why', () => {
    const list = [
      bank('a', 60 * DAY, [failed('1', failing('unavailable')), failed('2', failing('rateLimit'))]),
      bank('b', 60 * DAY, [failed('3', failing('bank'))]),
    ];
    expect(english(bandState(list, NOW, false)).sentence).toBe(
      'Enable Banking is unavailable for now. 2 other accounts could not be synced: their lines say why.',
    );
    expect(english(bandState([list[0]], NOW, false, { schedule: ON })).sentence).toBe(
      'Enable Banking is unavailable for now. Automatic retry in 5 hours. 1 other account could not be synced: its line says why.',
    );
    // Credentials missing: every failure the lines show is another one.
    expect(english(bandState([list[1]], NOW, false, { configured: false })).sentence).toBe(
      'Save the application id and the private key in Settings. No bank can be synced. 1 other account could not be synced: its line says why.',
    );
  });

  it('gives each different answer of its cause once, the newest first, and none without an answer', () => {
    const list = [
      bank('a', 60 * DAY, [
        failed('1', BANK_DOWN, {}, NOW - 2 * HOUR),
        failed('2', { cause: 'bank', status: 504 }, {}, NOW - HOUR),
        failed('3', BANK_DOWN, {}, NOW - 3 * HOUR),
        failed('4', failing('bank')),
      ]),
    ];
    expect(bandState(list, NOW, false).failure?.details).toEqual([
      answer(504),
      answer(400, 'Error interacting with ASPSP'),
    ]);
    expect(formatEnglish(answer(400, 'Error interacting with ASPSP'))).toBe('error 400, Error interacting with ASPSP');
    expect(formatEnglish(answer(504))).toBe('error 504');
  });

  it('leaves out a failure no sync would retry, or that a newer success or another link replaced', () => {
    const list = [
      bank('a', 60 * DAY, [
        failed('1', BANK_DOWN, { syncEnabled: false }),
        failed('2', BANK_DOWN, { lastSyncedAt: NOW }),
        account('3', { lastResult: { at: NOW, accountId: 'wf-other', failure: BANK_DOWN } }),
        account('4', { lastSyncedAt: NOW - HOUR }),
      ]),
      // A consent that has ended says so on its own line, and its accounts no longer sync.
      bank('ended', -DAY, [failed('5', failing('consent'))]),
    ];
    expect(bandState(list, NOW, false)).toMatchObject({ kind: 'warn', points: 1 });
    expect(bandState(list, NOW, false).failure).toBeUndefined();
  });

  it('says a sync runs whatever failed before, and tells no cause meanwhile, so each line keeps its Details', () => {
    const band = bandState([bank('a', 60 * DAY, [failed('1', BANK_DOWN)])], NOW, true);
    expect(band.kind).toBe('busy');
    expect(band.failure).toBeUndefined();
  });

  it('tells a failure before the points to see to, and still counts them', () => {
    const band = bandState(
      [bank('a', 5 * DAY, [failed('1', BANK_DOWN), account('2', { accountId: undefined })])],
      NOW,
      false,
    );
    expect(band).toMatchObject({ kind: 'fail', points: 2 });
  });
});

describe('emptyState', () => {
  const state = (over: Partial<Parameters<typeof emptyState>[0]> = {}) =>
    emptyState({ told: false, aside: false, synced: false, addressMissing: false, credentialsUnread: false, ...over });
  const FIRST = msg('overview.empty.first');
  const ADDRESS = msg('addBank.missingReturnAddress');

  it('asks for a first bank, or for a bank again once a sync took place', () => {
    expect(state()).toEqual({ text: FIRST, action: 'add' });
    expect(state({ synced: true })).toEqual({ text: msg('overview.empty.again'), action: 'add' });
    expect(state({ aside: true })).toEqual({ text: FIRST, action: 'add' });
  });

  it('neither repeats nor fixes what the band tells', () => {
    expect(state({ told: true })).toEqual({ text: FIRST });
    expect(state({ told: true, addressMissing: true })).toEqual({ text: FIRST });
  });

  it('tells the missing address, and leaves the way to it to the card of the setup', () => {
    expect(state({ addressMissing: true })).toEqual({ text: ADDRESS, action: 'settings' });
    expect(state({ addressMissing: true, aside: true })).toEqual({ text: ADDRESS });
  });

  it('sends to Settings, which reads them again, when the credentials could not be read', () => {
    expect(state({ credentialsUnread: true })).toEqual({ text: msg('settings.unread'), action: 'settings' });
  });
});

describe('lineFailure', () => {
  const line = (failure: StoredFailure, told?: Parameters<typeof lineFailure>[3], more: Partial<Connection> = {}) => {
    const connection = bank('a', 60 * DAY, [failed('1', failure)], more);
    return lineFailure(connection, connection.accounts[0], NOW, told);
  };

  it.each<[FailureCause, string]>([
    ['bank', 'Not synced: the bank did not answer'],
    ['consent', 'Not synced: consent expired or revoked'],
    ['rateLimit', 'Not synced: too many requests'],
    ['unavailable', 'Not synced: Enable Banking unavailable'],
    ['period', 'Not synced: history period refused by the bank'],
    ['rejected', 'Not synced: transactions refused by Wealthfolio'],
    ['other', 'Not synced: unexpected error'],
  ])('gives the reason of %s under the name', (cause, reason) => {
    expect(formatEnglish(line(failing(cause), cause)!.reason)).toBe(reason);
  });

  it('leaves the band alone to tell credentials refused and Enable Banking unreached', () => {
    expect(line(failing('credentials'))).toBeUndefined();
    expect(line(failing('unreachable'))).toBeUndefined();
    expect(line(failing('hostNotApproved'))).toBeUndefined();
  });

  it('gives the answer of Enable Banking only for a cause the band does not tell', () => {
    expect(line(BANK_DOWN, 'bank')).not.toHaveProperty('details');
    expect(line(BANK_DOWN, 'rateLimit')?.details).toEqual(answer(400, 'Error interacting with ASPSP'));
    expect(line({ cause: 'bank', status: 400 }, 'noCredentials')?.details).toEqual(answer(400));
    expect(line(failing('other'), 'bank')).not.toHaveProperty('details');
  });

  it('shows nothing on a consent that has ended, nor on an account that succeeded or does not sync', () => {
    expect(line(BANK_DOWN, 'bank', { validUntil: iso(NOW - DAY) })).toBeUndefined();
    const connection = bank('a', 60 * DAY, [account('1'), failed('2', BANK_DOWN, { syncEnabled: false })]);
    expect(connection.accounts.map((a) => lineFailure(connection, a, NOW, 'bank'))).toEqual([undefined, undefined]);
  });
});

describe('lineLeftOut', () => {
  const result = { at: NOW - HOUR, accountId: 'wf-1', imported: 4 };
  const read = (more: Partial<LinkedAccount>, validFor = 30 * DAY) => {
    const linked = account('1', { accountId: 'wf-1', lastResult: { ...result, refused: 2 }, ...more });
    return lineLeftOut(bank('s', validFor, [linked]), linked, NOW);
  };

  it('counts the transactions the last sync could not get in', () => {
    expect(read({})).toEqual(msg('sync.refused', { count: 2 }));
    expect(read({ lastResult: result })).toBeUndefined();
    expect(read({ lastResult: { ...result, unreadable: 1 } })).toEqual(msg('sync.unreadable', { count: 1 }));
    expect(formatEnglish(read({ lastResult: { ...result, refused: 2, unreadable: 3 } })!)).toBe(
      'Wealthfolio refused 2 transactions. 3 unreadable transactions were not imported.',
    );
  });

  it('makes its account one more thing to see to on the band, whatever their number', () => {
    const linked = (uid: string, refused?: number) =>
      account(uid, {
        accountId: `wf-${uid}`,
        lastSyncedAt: NOW - HOUR,
        lastResult: { at: NOW - HOUR, accountId: `wf-${uid}`, imported: 1, refused },
      });
    const band = (...accounts: LinkedAccount[]) => bandState([bank('s', 30 * DAY, accounts)], NOW, false);
    expect(band(linked('1'), linked('2'))).toMatchObject({ kind: 'ok', points: 0 });
    expect(band(linked('1', 40), linked('2'))).toMatchObject({
      kind: 'warn',
      points: 1,
      title: msg('overview.band.points', { count: 1 }),
    });
    expect(band(linked('1', 40), { ...linked('2', 3), syncEnabled: false })).toMatchObject({ points: 1 });
    const unreadable = linked('3');
    unreadable.lastResult = { at: NOW - HOUR, accountId: 'wf-3', imported: 1, unreadable: 5 };
    expect(band(linked('1', 40), linked('2'), unreadable)).toMatchObject({ kind: 'warn', points: 2 });
  });

  it('says nothing where no sync runs any more, as for a failure', () => {
    expect(read({ syncEnabled: false })).toBeUndefined();
    expect(read({}, -DAY)).toBeUndefined();
    expect(read({ accountId: 'wf-9' })).toBeUndefined();
  });
});

describe('lastSuccess', () => {
  const SYNCED = NOW - 7 * HOUR - 50 * MINUTE;
  const of = (connection: Connection, uid = '1') =>
    lastSuccess(
      connection,
      connection.accounts.find((a) => a.uid === uid)!,
      NOW,
    );
  const ago = (at: number) => ({ when: shortSpan(at - NOW) });

  it('tells a failed account when it last succeeded, in short words', () => {
    const connection = bank('a', 60 * DAY, [failed('1', BANK_DOWN, { lastSyncedAt: SYNCED })]);
    expect(of(connection)).toEqual(msg('overview.account.lastSuccessAgo', ago(SYNCED)));
    expect(formatEnglish(of(connection)!)).toBe('Last success 7 hr. ago');
  });

  it('counts every failure, the ones the band alone tells included', () => {
    for (const cause of ['credentials', 'unreachable', 'hostNotApproved', 'consent'] as const) {
      const connection = bank('a', 60 * DAY, [failed('1', failing(cause), { lastSyncedAt: SYNCED })]);
      expect(of(connection)).toEqual(msg('overview.account.lastSuccessAgo', ago(SYNCED)));
    }
  });

  it('tells a paused account when it last synced, even after a failure', () => {
    const paused = bank('a', 60 * DAY, [
      account('1', { syncEnabled: false, lastSyncedAt: NOW - 12 * DAY - 5 * HOUR }),
      failed('2', BANK_DOWN, { syncEnabled: false, lastSyncedAt: SYNCED }),
    ]);
    expect(of(paused)).toEqual(msg('overview.account.syncedAgo', ago(NOW - 12 * DAY - 5 * HOUR)));
    expect(formatEnglish(of(paused)!)).toBe('Synced 12 days ago');
    expect(of(paused, '2')).toEqual(msg('overview.account.syncedAgo', ago(SYNCED)));
  });

  it('tells an account of an ended consent when it last synced, even after a failure', () => {
    const ended = bank('a', -DAY, [
      failed('1', BANK_DOWN, { lastSyncedAt: SYNCED }),
      account('2', { lastSyncedAt: SYNCED }),
    ]);
    expect(of(ended)).toEqual(msg('overview.account.syncedAgo', ago(SYNCED)));
    expect(of(ended, '2')).toEqual(msg('overview.account.syncedAgo', ago(SYNCED)));
  });

  it('says just now within the minute, in a sentence of its own as each language words it', () => {
    const connection = bank('a', 60 * DAY, [
      account('1', { syncEnabled: false, lastSyncedAt: NOW - 30_000 }),
      failed('2', BANK_DOWN, { lastSyncedAt: NOW - 30_000 }, NOW - 10_000),
    ]);
    expect(of(connection)).toEqual(msg('overview.account.syncedJustNow'));
    expect(of(connection, '2')).toEqual(msg('overview.account.lastSuccessJustNow'));
  });

  it('gives the day an older version saved, without its time', () => {
    const paused = bank('a', 60 * DAY, [account('1', { syncEnabled: false, lastSyncedOn: '2099-06-01' })]);
    expect(of(paused)).toEqual(msg('overview.account.syncedOn', { date: calendarDate('2099-06-01') }));
    const failing = bank('a', 60 * DAY, [failed('1', BANK_DOWN, { lastSyncedOn: '2099-06-01' })]);
    expect(of(failing)).toEqual(msg('overview.account.lastSuccessOn', { date: calendarDate('2099-06-01') }));
  });

  it('shows nothing on an account up to date, never synced, to link or left out', () => {
    const connection = bank('a', 60 * DAY, [
      account('1', { lastSyncedAt: SYNCED }),
      failed('2', BANK_DOWN),
      account('3', { accountId: undefined, lastSyncedAt: SYNCED }),
      account('4', { accountId: undefined, ignored: true }),
      account('5', { syncEnabled: false }),
    ]);
    expect(['1', '2', '3', '4', '5'].map((uid) => of(connection, uid))).toEqual(Array(5).fill(undefined));
  });

  it('ignores a failure recorded for an earlier link, or followed by a success', () => {
    const connection = bank('a', 60 * DAY, [
      account('1', {
        lastSyncedAt: SYNCED,
        lastResult: { at: NOW - HOUR, accountId: 'wf-other', failure: BANK_DOWN },
      }),
      failed('2', BANK_DOWN, { lastSyncedAt: NOW - MINUTE / 2 }, NOW - HOUR),
    ]);
    expect(of(connection)).toBeUndefined();
    expect(of(connection, '2')).toBeUndefined();
  });
});

describe('consentFailed', () => {
  it('is true once a sync found the consent expired or revoked before its end date', () => {
    expect(consentFailed(bank('a', 60 * DAY, [account('1'), failed('2', failing('consent'))]), NOW)).toBe(true);
    expect(consentFailed(bank('a', 60 * DAY, [failed('1', BANK_DOWN)]), NOW)).toBe(false);
    expect(consentFailed(bank('a', -DAY, [failed('1', failing('consent'))]), NOW)).toBe(false);
  });
});

describe('consentGauge', () => {
  it('fills the bar with the days left of the whole consent, once its start is known', () => {
    const connection = bank('a', 89 * DAY - HOUR, [], { consentStart: iso(NOW - DAY + HOUR) });
    expect(consentGauge(connection, NOW)).toEqual({
      tone: 'ok',
      days: 89,
      until: connection.validUntil,
      bar: { fraction: 89 / 90, total: 90 },
    });
  });

  it('draws the bar of a consent that starts at this very moment', () => {
    const connection = bank('a', 90 * DAY - HOUR, [], { consentStart: iso(NOW) });
    expect(consentGauge(connection, NOW)).toEqual({
      tone: 'ok',
      days: 90,
      until: connection.validUntil,
      bar: { fraction: 1, total: 90 },
    });
  });

  it('warns within 14 days', () => {
    const connection = bank('a', 6 * DAY - HOUR, [], { consentStart: iso(NOW - 84 * DAY) });
    expect(consentGauge(connection, NOW)).toMatchObject({ tone: 'soon', days: 6, bar: { total: 90 } });
  });

  it.each([
    ['unknown', undefined],
    ['not a date', 'soon'],
    ['in the future', iso(NOW + HOUR)],
    ['after the end', iso(NOW + 61 * DAY)],
  ])('shows the days without a bar when the start is %s', (_, consentStart) => {
    const connection = bank('a', 60 * DAY - HOUR, [], { consentStart });
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'ok', days: 60, until: connection.validUntil });
  });

  it('says for how many days an expired consent has been over, from a whole day after its end', () => {
    const connection = bank('a', -3 * DAY - HOUR, [], { consentStart: iso(NOW - 93 * DAY) });
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'expired', until: connection.validUntil, daysSince: 3 });
  });

  it('leaves out the days of a consent that ended less than a day ago', () => {
    for (const validFor of [-23 * HOUR, 0]) {
      const connection = bank('a', validFor, []);
      expect(consentGauge(connection, NOW)).toEqual({ tone: 'expired', until: connection.validUntil });
    }
  });

  it('counts the last hours of a consent as one day left', () => {
    const connection = bank('a', 12 * HOUR, []);
    expect(consentGauge(connection, NOW)).toEqual({ tone: 'soon', days: 1, until: connection.validUntil });
  });
});

describe('scheduleState', () => {
  const on = { autoSync: true, intervalHours: 6 };
  const running = [bank('a', 60 * DAY, [account('1')])];

  it('is off when the user turned it off, banks or not', () => {
    expect(scheduleState({ ...on, autoSync: false }, undefined, NOW, [])).toEqual({ kind: 'off' });
    expect(scheduleState({ ...on, autoSync: false }, NOW - HOUR, NOW, running)).toEqual({ kind: 'off' });
  });

  it('pauses without a bank, or when every consent has expired', () => {
    expect(scheduleState(on, undefined, NOW, [])).toEqual({ kind: 'paused', reason: 'noBank' });
    const expired = [bank('a', -DAY, [account('1')]), bank('b', -3 * DAY, [account('2')])];
    expect(scheduleState(on, NOW - HOUR, NOW, expired)).toEqual({ kind: 'paused', reason: 'expired' });
  });

  it('pauses while the credentials are missing, once that is known, after a missing bank', () => {
    expect(scheduleState(on, NOW - HOUR, NOW, running, false)).toEqual({ kind: 'paused', reason: 'noCredentials' });
    expect(scheduleState(on, NOW - HOUR, NOW, [], false)).toEqual({ kind: 'paused', reason: 'noBank' });
    expect(scheduleState({ ...on, autoSync: false }, NOW - HOUR, NOW, running, false)).toEqual({ kind: 'off' });
    expect(scheduleState(on, NOW - HOUR, NOW, running, undefined)).toMatchObject({ kind: 'on' });
  });

  it('pauses while the host is known to be unapproved, after a missing bank and before missing credentials', () => {
    const blocked = { approved: false, readAt: NOW };
    expect(scheduleState(on, NOW - HOUR, NOW, running, false, blocked)).toEqual({
      kind: 'paused',
      reason: 'hostNotApproved',
    });
    expect(scheduleState(on, NOW - HOUR, NOW, [], true, blocked)).toEqual({ kind: 'paused', reason: 'noBank' });
    expect(scheduleState({ ...on, autoSync: false }, NOW - HOUR, NOW, running, true, blocked)).toEqual({ kind: 'off' });
    expect(scheduleState(on, NOW - HOUR, NOW, running, true, { approved: true, readAt: NOW })).toMatchObject({
      kind: 'on',
    });
  });

  it('runs while one consent runs with an account to sync', () => {
    const mixed = [bank('a', -DAY, [account('1')]), bank('b', 60 * DAY, [account('2')])];
    expect(scheduleState(on, NOW - HOUR, NOW, mixed)).toEqual({ kind: 'on', hours: 6, nextMinutes: 300 });
  });

  it.each<[string, Partial<LinkedAccount>]>([
    ['to link', { accountId: undefined }],
    ['paused', { syncEnabled: false }],
    ['archived in Wealthfolio', { absent: 'archived' }],
    ['not found in Wealthfolio', { absent: 'unknown' }],
  ])('waits with no account to sync, each %s', (_, state) => {
    const paused = { kind: 'paused', reason: 'noAccount' };
    const mixed = [bank('a', -DAY, [account('1')]), bank('b', 60 * DAY, [account('2', state)])];
    expect(scheduleState(on, NOW - HOUR, NOW, mixed)).toEqual(paused);
  });

  it('gives a next run that reads as the whole interval right after a run, even with a clock a few seconds ahead', () => {
    const next = (lastRun: number) => {
      const schedule = scheduleState(on, lastRun, NOW, running);
      return schedule.kind === 'on' ? spanAhead((schedule.nextMinutes ?? 0) * MINUTE) : undefined;
    };
    expect(next(NOW)).toEqual(relativeTime(6, 'hour'));
    expect(next(NOW + 5_000)).toEqual(relativeTime(6, 'hour'));
    expect(next(NOW - 29 * MINUTE)).toEqual(relativeTime(6, 'hour'));
    expect(next(NOW - 31 * MINUTE)).toEqual(relativeTime(5, 'hour'));
    expect(next(NOW - HOUR)).toEqual(relativeTime(5, 'hour'));
    expect(next(NOW - 6 * HOUR + 12 * MINUTE)).toEqual(relativeTime(12, 'minute'));
  });

  it('gives the next run only when one is due later', () => {
    expect(scheduleState(on, undefined, NOW, running)).toEqual({ kind: 'on', hours: 6 });
    expect(scheduleState(on, NOW - 7 * HOUR, NOW, running)).toEqual({ kind: 'on', hours: 6 });
    expect(scheduleState({ ...on, intervalHours: 24 }, NOW - HOUR, NOW, running)).toEqual({
      kind: 'on',
      hours: 24,
      nextMinutes: 23 * 60,
    });
  });
});

describe('historyView', () => {
  const entries = (n: number): LogEntry[] =>
    Array.from({ length: n }, (_, i) => ({
      at: NOW - i * HOUR,
      kind: 'auto',
      ok: true,
      title: 'Auto sync',
      detail: '',
    }));

  it('shows the latest four, and offers the rest only when there is more', () => {
    expect(HISTORY_SHORT).toBe(4);
    expect(historyView(entries(4), false)).toEqual({ entries: entries(4), full: false });
    expect(historyView(entries(4), true)).toEqual({ entries: entries(4), full: false });
    expect(historyView(entries(7), false)).toEqual({ entries: entries(4), toggle: 'more', full: false });
  });

  it('unfolds in place to every entry kept, and says so once the log is full', () => {
    expect(historyView(entries(7), true)).toEqual({ entries: entries(7), toggle: 'less', full: false });
    expect(MAX_ENTRIES).toBe(20);
    expect(historyView(entries(MAX_ENTRIES), true)).toEqual({
      entries: entries(MAX_ENTRIES),
      toggle: 'less',
      full: true,
    });
    expect(historyView(entries(MAX_ENTRIES), false).full).toBe(false);
  });

  it('says nothing without an entry', () => {
    expect(historyView([], false)).toEqual({ entries: [], full: false });
  });
});

describe('newImports', () => {
  const result = (uid: string, at: number, imported: number) =>
    account(uid, { lastResult: { at, accountId: `wf-${uid}`, imported } });
  const failed = (uid: string, at: number) =>
    account(uid, { lastResult: { at, accountId: `wf-${uid}`, failure: { cause: 'bank', status: 400 } } });
  const list = (...accounts: LinkedAccount[]) => [bank('a', 60 * DAY, accounts)];

  it('shows nothing for the first list the screen gets, and waits for one with a bank', () => {
    expect(newImports(undefined, [], NOW)).toEqual({ imported: new Map(), seen: undefined });
    const first = newImports(undefined, list(result('1', NOW - 1000, 3)), NOW);
    expect(first.imported).toEqual(new Map());
    expect(first.seen).toEqual(new Set(['wf-1@' + (NOW - 1000)]));
  });

  it('shows what a sync that just ended imported, account by account, above zero only', () => {
    const { seen } = newImports(undefined, list(result('1', NOW - DAY, 4), result('2', NOW - DAY, 1)), NOW - HOUR);
    const next = newImports(seen, list(result('1', NOW - 2000, 3), result('2', NOW - 1000, 0)), NOW);
    expect(next.imported).toEqual(new Map([['1', 3]]));
    expect(next.seen!.has(`wf-2@${NOW - 1000}`)).toBe(true);
    expect(newImports(next.seen, list(result('1', NOW - 2000, 3), result('2', NOW - 1000, 0)), NOW).imported.size).toBe(
      0,
    );
  });

  it('shows every account of a long sync, whose first accounts ended minutes before the list was written', () => {
    const { seen } = newImports(undefined, list(account('1'), account('2'), account('3')), NOW - HOUR);
    const synced = list(result('1', NOW - 5 * MINUTE, 2), result('2', NOW - 2 * MINUTE, 1), failed('3', NOW - 1000));
    expect(newImports(seen, synced, NOW).imported).toEqual(
      new Map([
        ['1', 2],
        ['2', 1],
      ]),
    );
  });

  it('does not show results the screen gets long after they came, from another tab', () => {
    const { seen } = newImports(undefined, list(account('1')), NOW - DAY);
    expect(newImports(seen, list(result('1', NOW - HOUR, 5)), NOW).imported.size).toBe(0);
  });

  it('does not show a result a renewal carried over to the new account of the same link', () => {
    const { seen } = newImports(undefined, list(result('1', NOW - 1000, 3)), NOW);
    const renewed = [bank('b', 90 * DAY, [{ ...result('1', NOW - 1000, 3), uid: 'new-1' }])];
    expect(newImports(seen, renewed, NOW).imported.size).toBe(0);
  });

  it('ignores a result kept for another Wealthfolio account than the one linked now', () => {
    const { seen } = newImports(undefined, list(account('1')), NOW - HOUR);
    const relinked = list({ ...result('1', NOW - 1000, 3), accountId: 'wf-other' });
    expect(newImports(seen, relinked, NOW).imported.size).toBe(0);
  });
});

describe('bankMeta', () => {
  const left = (uid: string) => account(uid, { accountId: undefined, ignored: true });

  it('counts the accounts of a bank when each of them is imported, linked or to link', () => {
    const meta = bankMeta(
      bank('a', DAY, [account('1'), account('2', { accountId: undefined }), account('3')]),
      'France',
    );
    expect(meta).toEqual(msg('overview.bank.meta', { country: 'France', count: 3 }));
    expect(formatEnglish(meta)).toBe('France · 3 accounts');
    expect(formatEnglish(bankMeta(bank('a', DAY, [account('1')]), 'France'))).toBe('France · 1 account');
  });

  it('counts those it imports out of all of them when some are left out', () => {
    const five = [account('1'), account('2', { accountId: undefined }), left('3'), left('4'), left('5')];
    const meta = bankMeta(bank('a', DAY, five), 'France');
    expect(meta).toEqual(msg('overview.bank.metaOf', { country: 'France', count: 2, total: 5 }));
    expect(formatEnglish(meta)).toBe('France · 2 accounts of 5');
    expect(formatEnglish(bankMeta(bank('a', DAY, [account('1'), left('2')]), 'France'))).toBe(
      'France · 1 account of 2',
    );
  });

  it('counts none out of all when every account is left out', () => {
    expect(formatEnglish(bankMeta(bank('a', DAY, [left('1'), left('2')]), 'France'))).toBe('France · 0 accounts of 2');
  });
});

describe('countryName', () => {
  it('names the country in the interface language', () => {
    expect(countryName('FR', 'fr')).toBe('France');
    expect(countryName('DE', 'fr')).toBe('Allemagne');
    expect(countryName('FR', 'en')).toBe('France');
    expect(countryName('DE', 'zh-Hant')).toBe('德國');
  });

  it('keeps the code as it came when it names no country', () => {
    expect(countryName('not a code', 'fr')).toBe('not a code');
    expect(countryName('', 'fr')).toBe('');
  });
});
