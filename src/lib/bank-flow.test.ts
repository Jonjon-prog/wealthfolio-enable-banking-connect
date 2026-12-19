import { describe, expect, it } from 'vitest';
import { arrivalNote, arrivalNow, arrivalOf, initialFlow, linkedArrival } from './bank-flow';
import { formatEnglish } from './message';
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
  it('opens on the session being opened for an answer, on the refusal for a refusal, else on the choice', () => {
    expect(initialFlow('?code=c&state=s')).toEqual({ step: 'connecting' });
    expect(initialFlow('?error=access_denied&state=s')).toEqual({ step: 'signIn' });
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
