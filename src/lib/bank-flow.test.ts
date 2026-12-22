import { describe, expect, it } from 'vitest';
import {
  answerLanding,
  arrivalNote,
  arrivalNow,
  arrivalOf,
  bankAccess,
  initialFlow,
  linkedArrival,
  pendingBanks,
  pendingNote,
  stopTitle,
  waitingSignIns,
  type Flow,
  type View,
} from './bank-flow';
import { formatEnglish } from './message';
import type { PendingAspsp } from './pending';
import type { Connection, LinkedAccount } from './state';

const account = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: `Account ${uid}`,
  currency: 'EUR',
  ...more,
});

const bank = (sessionId: string, accounts: LinkedAccount[], name = 'Example Bank'): Connection => ({
  sessionId,
  aspsp: { name, country: 'FR' },
  validUntil: '2099-01-01T00:00:00Z',
  accounts,
});

describe('arrivalOf', () => {
  it('tells a new bank, with its accounts still to link', () => {
    const fresh = bank('new', [account('1'), account('2'), account('3')], 'Sample Online Bank');
    const arrival = arrivalOf([], [fresh], 'new');
    expect(arrival).toMatchObject({ kind: 'connected', sessionId: 'new', bank: 'Sample Online Bank', toLink: 3 });
    expect(formatEnglish(arrivalNote(arrival!))).toBe('Sample Online Bank connected. 3 accounts to link.');
  });

  it('tells a renewal whose accounts all kept their link', () => {
    const before = bank('old', [account('a', { iban: 'FR1', accountId: 'wf-1' })]);
    const after = bank('new', [account('b', { iban: 'FR1', accountId: 'wf-1' })]);
    const arrival = arrivalOf([before], [after], 'new');
    expect(arrival).toMatchObject({ kind: 'renewed', toLink: 0, lost: [] });
    expect(formatEnglish(arrivalNote(arrival!))).toBe('Example Bank reconnected. Its accounts stay linked.');
  });

  it('counts the accounts a renewal brings to link, new or ambiguous, in the singular too', () => {
    const before = bank('old', [account('a', { iban: 'FR1', accountId: 'wf-1' })]);
    const after = bank('new', [account('b', { iban: 'FR1', accountId: 'wf-1' }), account('c', { iban: 'FR2' })]);
    expect(formatEnglish(arrivalNote(arrivalOf([before], [after], 'new')!))).toBe(
      'Example Bank reconnected. 1 account to link.',
    );
  });

  it('tells the linked accounts the bank no longer provides, and not those left out or to link', () => {
    const gone = account('a', { iban: 'FR1', accountId: 'wf-1' });
    const before = bank('old', [
      gone,
      account('k', { iban: 'FR2', accountId: 'wf-2' }),
      account('x', { iban: 'FR3', ignored: true }),
      account('y', { iban: 'FR4' }),
    ]);
    const after = bank('new', [account('b', { iban: 'FR2', accountId: 'wf-2' })]);
    const arrival = arrivalOf([before], [after], 'new');
    expect(arrival).toMatchObject({ kind: 'renewed', toLink: 0, lost: [gone] });
    expect(formatEnglish(arrivalNote(arrival!))).toBe(
      'Example Bank reconnected. 1 linked account is no longer provided by the bank.',
    );
  });

  it('does not count as gone a linked account that one to link may be', () => {
    const before = bank('old', [account('a', { name: 'Checking', accountId: 'wf-1' })]);
    const after = bank('new', [account('b', { name: '' })]);
    const arrival = arrivalOf([before], [after], 'new');
    expect(arrival).toMatchObject({ kind: 'renewed', toLink: 1, lost: [] });
  });

  it('tells both what is to link and what is gone', () => {
    const before = bank('old', [account('a', { iban: 'FR1', accountId: 'wf-1' })]);
    const after = bank('new', [account('b', { iban: 'FR9' }), account('c', { iban: 'FR8' })]);
    expect(formatEnglish(arrivalNote(arrivalOf([before], [after], 'new')!))).toBe(
      'Example Bank reconnected. 2 accounts to link. 1 linked account is no longer provided by the bank.',
    );
  });

  it('knows nothing of a session the list does not hold', () => {
    expect(arrivalOf([], [], 'new')).toBeUndefined();
  });

  it('tells a renewal it was told of when the list read before already held the new session', () => {
    const fresh = bank('new', [account('b', { iban: 'FR1', accountId: 'wf-1' }), account('c')]);
    expect(arrivalOf([fresh], [fresh], 'new')).toMatchObject({ kind: 'connected' });
    const arrival = arrivalOf([fresh], [fresh], 'new', true);
    expect(arrival).toEqual({
      kind: 'renewed',
      sessionId: 'new',
      bank: 'Example Bank',
      linked: 1,
      toLink: 1,
      lost: [],
    });
  });

  it('never says the accounts stay linked when the renewal keeps none linked', () => {
    const before = bank('old', [account('a', { iban: 'FR1', ignored: true })]);
    const after = bank('new', [account('b', { iban: 'FR1', ignored: true })]);
    const arrival = arrivalOf([before], [after], 'new');
    expect(arrival).toMatchObject({ kind: 'renewed', linked: 0, toLink: 0, lost: [] });
    expect(formatEnglish(arrivalNote(arrival!))).toBe('Example Bank reconnected.');
  });

  it('takes a bank of the same name in another country for a new one', () => {
    const before = {
      ...bank('old', [account('a', { accountId: 'wf-1' })]),
      aspsp: { name: 'Example Bank', country: 'DE' },
    };
    expect(arrivalOf([before], [before, bank('new', [account('b')])], 'new')).toMatchObject({ kind: 'connected' });
  });
});

describe('linkedArrival', () => {
  it('tells the accounts linked once the found accounts are saved, in the singular and the plural', () => {
    const one = bank('s', [account('1', { accountId: 'wf-1' }), account('2', { ignored: true })], 'Sample Online Bank');
    expect(formatEnglish(arrivalNote(linkedArrival(one)))).toBe('Sample Online Bank connected. 1 account linked.');
    const two = bank(
      's',
      [account('1', { accountId: 'wf-1' }), account('2', { accountId: 'wf-2' })],
      'Sample Online Bank',
    );
    expect(formatEnglish(arrivalNote(linkedArrival(two)))).toBe('Sample Online Bank connected. 2 accounts linked.');
  });

  it('tells first what is still to link', () => {
    const some = bank('s', [account('1', { accountId: 'wf-1' }), account('2')], 'Sample Online Bank');
    expect(formatEnglish(arrivalNote(linkedArrival(some)))).toBe('Sample Online Bank connected. 1 account to link.');
  });
});

describe('initialFlow', () => {
  it('opens on the answer being read, its bank not known yet, for an answer or a refusal, else on the choice', () => {
    expect(initialFlow('?code=c&state=s')).toEqual({ step: 'connecting' });
    expect(initialFlow('?error=access_denied&state=s')).toEqual({ step: 'connecting' });
    expect(initialFlow('')).toEqual({ step: 'choose' });
    expect(initialFlow('?foo=bar')).toEqual({ step: 'choose' });
  });
});

describe('arrivalNow', () => {
  it('counts again what a sign-in brought as the list holds it now', () => {
    const before = bank('s', [account('1'), account('2')]);
    const told = linkedArrival(before);
    const now = bank('s', [account('1', { accountId: 'wf-1' }), account('2')]);
    expect(arrivalNow(told, [now])).toMatchObject({ kind: 'connected', linked: 1, toLink: 1 });
    const renewed = arrivalOf([bank('old', [account('a', { accountId: 'wf-1' })])], [before], 's', true)!;
    expect(arrivalNow(renewed, [now])).toMatchObject({ kind: 'renewed', linked: 1, toLink: 1 });
  });

  it('keeps the same arrival while its counts hold, and forgets it once its session left the list', () => {
    const fresh = bank('s', [account('1')]);
    const told = linkedArrival(fresh);
    expect(arrivalNow(told, [fresh])).toBe(told);
    expect(arrivalNow(told, [])).toBeUndefined();
  });
});

describe('answerLanding', () => {
  it('keeps the user on Settings whatever the answer: what they typed there stays', () => {
    const settings = { view: 'settings' as const, flow: { step: 'choose' as const }, starting: false };
    const flow = { step: 'spent' as const, bank: { name: 'Example Bank', country: 'FR' }, renewal: false };
    expect(answerLanding({ kind: 'renewed' }, settings)).toEqual({ stay: true });
    expect(answerLanding({ kind: 'connected', sessionId: 's' }, settings)).toEqual({ stay: true });
    expect(answerLanding({ kind: 'stopped', flow }, settings)).toEqual({ stay: true });
    expect(answerLanding({ kind: 'stopped', flow: { step: 'signIn' } }, settings)).toEqual({ stay: true });
  });

  it('keeps the user on a step of the setup guide whatever the answer: an address or a key given there stays', () => {
    const guide = { view: 'guide' as const, flow: { step: 'choose' as const }, starting: false };
    expect(answerLanding({ kind: 'renewed' }, guide)).toEqual({ stay: true });
    expect(answerLanding({ kind: 'connected', sessionId: 's' }, guide)).toEqual({ stay: true });
    expect(answerLanding({ kind: 'stopped', flow: { step: 'signIn' } }, guide)).toEqual({ stay: true });
  });

  const DEMO = { name: 'Demo Bank', country: 'FR' };
  const screen = (view: View, flow: Flow = { step: 'choose' }, starting = false) => ({ view, flow, starting });
  const found: Flow = { step: 'accounts', sessionId: 'other' };

  it('brings a renewal to the overview from its own page, the overview or the transactions', () => {
    for (const view of ['renew', 'overview', 'entries'] as const) {
      expect(answerLanding({ kind: 'renewed' }, screen(view, { step: 'signIn' }))).toEqual({
        view: 'overview',
        flow: { step: 'choose' },
      });
    }
    expect(answerLanding({ kind: 'renewed' }, screen('add'))).toEqual({ view: 'overview', flow: { step: 'choose' } });
  });

  it('keeps the page on screen while a sign-in of its own still starts, and Add a bank with found accounts', () => {
    expect(answerLanding({ kind: 'renewed' }, screen('add', { step: 'signIn' }, true))).toEqual({ stay: true });
    expect(answerLanding({ kind: 'renewed' }, screen('renew', { step: 'signIn' }, true))).toEqual({ stay: true });
    expect(answerLanding({ kind: 'renewed' }, screen('add', found))).toEqual({ stay: true });
  });

  it('opens the found accounts of a new bank, unless those of another bank are on screen', () => {
    const accounts = { view: 'add', flow: { step: 'accounts', sessionId: 'new' } };
    expect(answerLanding({ kind: 'connected', sessionId: 'new' }, screen('overview'))).toEqual(accounts);
    expect(answerLanding({ kind: 'connected', sessionId: 'new' }, screen('add', { step: 'signIn' }))).toEqual(accounts);
    expect(answerLanding({ kind: 'connected', sessionId: 'new' }, screen('add', found))).toEqual({ stay: true });
    expect(
      answerLanding({ kind: 'connected', sessionId: 'new' }, screen('add', { step: 'accounts', sessionId: 'new' })),
    ).toEqual(accounts);
  });

  it('shows a stop on the page of its sign-in: Renew for a bank already listed, Add a bank otherwise', () => {
    const renewal: Flow = { step: 'noAccounts', bank: DEMO, renewal: true };
    const added: Flow = { step: 'spent', bank: DEMO, renewal: false };
    expect(answerLanding({ kind: 'stopped', flow: renewal }, screen('overview'))).toEqual({
      view: 'renew',
      flow: renewal,
    });
    expect(answerLanding({ kind: 'stopped', flow: added }, screen('renew'))).toEqual({ view: 'add', flow: added });
    expect(answerLanding({ kind: 'stopped', flow: { step: 'signIn' }, renewal: true }, screen('overview'))).toEqual({
      view: 'renew',
      flow: { step: 'signIn' },
    });
  });

  it('never puts a stop or a refusal over a sign-in still starting on the page on screen', () => {
    const stop: Flow = { step: 'spent', bank: DEMO, renewal: false };
    for (const view of ['add', 'renew'] as const) {
      const starting = screen(view, { step: 'signIn' }, true);
      expect(answerLanding({ kind: 'stopped', flow: stop }, starting)).toEqual({ stay: true });
      expect(answerLanding({ kind: 'stopped', flow: { step: 'signIn' } }, starting)).toEqual({ stay: true });
    }
  });

  it('never puts a stop over found accounts on screen', () => {
    const stop: Flow = { step: 'notSaved', bank: DEMO, renewal: false };
    expect(answerLanding({ kind: 'stopped', flow: stop }, screen('add', found))).toEqual({ stay: true });
    expect(answerLanding({ kind: 'stopped', flow: { step: 'signIn' } }, screen('add', found))).toEqual({
      stay: true,
    });
  });
});

describe('stopTitle', () => {
  it('words each stop after the answer as its page titles it', () => {
    const bank = { name: 'Demo Bank', country: 'FR' };
    expect(formatEnglish(stopTitle({ step: 'noAccounts', bank, renewal: false }))).toBe('Demo Bank sent no account');
    expect(formatEnglish(stopTitle({ step: 'notSaved', bank, renewal: true }))).toBe(
      'Wealthfolio could not save Demo Bank: nothing was connected.',
    );
    expect(formatEnglish(stopTitle({ step: 'spent', bank, renewal: false }))).toBe(
      'The answer from Demo Bank is no longer valid',
    );
  });
});

describe('the sign-ins the overview tells waiting', () => {
  const NOW = Date.parse('2026-12-20T12:00:00Z');
  const HOUR = 3_600_000;
  const A = { name: 'Bank A', country: 'FR' };
  const B = { name: 'Bank B', country: 'DE', maximum_consent_validity: 7_776_000 };
  const pending = (state: string, hoursAgo: number, bank: PendingAspsp = A) => ({
    state,
    at: NOW - hoursAgo * HOUR,
    bank,
  });
  const listed = (consentStart?: string): Connection => ({ ...bank('s', [], 'Bank A'), consentStart });

  it('keeps those of the last 24 hours, never one this tab still shows or starts', () => {
    const list = [pending('fresh', 1), pending('day', 24), pending('old', 24.01), pending('mine', 0)];
    expect(waitingSignIns(list, { now: NOW, connections: [], started: new Set(['mine']) }).map((p) => p.state)).toEqual(
      ['fresh', 'day'],
    );
  });

  it('drops one whose bank has a consent that started after it, as a later sign-in renewed it', () => {
    const list = [pending('before', 2)];
    const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();
    const shown = (connections: Connection[]) =>
      waitingSignIns(list, { now: NOW, connections, started: new Set() }).length;
    expect(shown([listed(at(1))])).toBe(0);
    expect(shown([listed(at(2))])).toBe(0);
    expect(shown([listed(at(3))])).toBe(1);
    expect(shown([listed()])).toBe(1);
    expect(shown([listed('not a date')])).toBe(1);
    expect(shown([{ ...listed(at(1)), aspsp: { name: 'Bank A', country: 'DE' } }])).toBe(1);
  });

  it('names each bank once, the newest sign-in first, with the consent length it asked for', () => {
    const list = [pending('b', 1, B), pending('a1', 2), pending('a2', 3, { ...A, maximum_consent_validity: 1 })];
    expect(pendingBanks(list)).toEqual([B, A]);
  });

  it('tells one bank waiting, or several in one sentence', () => {
    expect(formatEnglish(pendingNote([pending('a1', 1), pending('a2', 2)]))).toBe(
      "A sign-in to Bank A is still waiting for the bank's answer.",
    );
    expect(formatEnglish(pendingNote([pending('a', 1), pending('b', 2, B)]))).toBe(
      "Sign-ins to Bank A and Bank B are still waiting for the banks' answers.",
    );
  });
});

describe('bankAccess', () => {
  const NOW = Date.parse('2026-12-21T10:00:00Z');
  const EXAMPLE = { name: 'Example Bank', country: 'FR' };
  const ended = { validUntil: '2026-12-20T10:00:00Z' };
  const refused = account('1', {
    accountId: 'wf-1',
    lastResult: { at: NOW - 1000, accountId: 'wf-1', failure: { cause: 'consent', status: 401 } },
  });

  it('finds the connection of a listed bank and its place in the list, by its name and its country', () => {
    const example = bank('b', []);
    const list = [bank('a', [], 'Other Bank'), example];
    expect(bankAccess(list, EXAMPLE, NOW)).toEqual({ connection: example, index: 1, renew: false });
    expect(bankAccess(list, { ...EXAMPLE, country: 'DE' }, NOW)).toBeUndefined();
    expect(bankAccess([], EXAMPLE, NOW)).toBeUndefined();
  });

  it('renews a consent that has ended, or that a sync found revoked before its end date', () => {
    expect(bankAccess([{ ...bank('a', []), ...ended }], EXAMPLE, NOW)).toMatchObject({ renew: true });
    expect(bankAccess([bank('a', [refused])], EXAMPLE, NOW)).toMatchObject({ renew: true });
  });

  it('takes the first of two connections already stored for one bank, the one a renewal replaces', () => {
    const list = [{ ...bank('first', []), ...ended }, bank('second', [])];
    expect(bankAccess(list, EXAMPLE, NOW)).toMatchObject({ connection: { sessionId: 'first' }, renew: true });
  });
});
