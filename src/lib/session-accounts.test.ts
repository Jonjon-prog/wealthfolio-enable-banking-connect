import { describe, expect, it } from 'vitest';
import { awaitsHashes, isReadable, sessionAccounts, withAccountHashes } from './session-accounts';
import type { Connection } from './state';

describe('sessionAccounts', () => {
  it('keeps what the bank sends of each account, in its order', () => {
    expect(
      sessionAccounts([
        { uid: 'u1', name: 'JANE DOE', details: 'Current', currency: 'EUR', account_id: { iban: 'FR76A' } },
        { uid: 'u2', details: 'Savings', currency: 'USD' },
      ]),
    ).toEqual([
      { uid: 'u1', name: 'JANE DOE', currency: 'EUR', iban: 'FR76A' },
      { uid: 'u2', name: 'Savings', currency: 'USD' },
    ]);
  });

  it('names an account after its IBAN when the bank gives no name, else leaves the name empty, never its id', () => {
    const [byIban, unnamed] = sessionAccounts([{ uid: 'u1', account_id: { iban: 'FR76A' } }, { uid: 'u2' }]);
    expect(byIban.name).toBe('FR76A');
    expect(unnamed.name).toBe('');
  });

  it('keeps the hash Enable Banking identifies the account by, and nothing in place of a missing one', () => {
    const hashes = sessionAccounts([
      { uid: 'u1', identification_hash: 'h1' },
      { uid: 'u2' },
      { uid: 'u3', identification_hash: ' ' },
      { uid: 'u4', identification_hash: 4 },
    ]);
    expect(hashes[0].identificationHash).toBe('h1');
    for (const account of hashes.slice(1)) expect(account).not.toHaveProperty('identificationHash');
  });

  it('keeps a missing currency as missing, not as the EUR assumed for display', () => {
    expect(sessionAccounts([{ uid: 'u1' }])[0].currency).toBe('');
  });

  it.each([undefined, null, ''])('says an account sent with %s as its id cannot be read', (uid) => {
    const [blocked, open] = sessionAccounts([{ uid, name: 'Blocked' }, { uid: 'u2' }]);
    expect(isReadable(blocked)).toBe(false);
    expect(blocked.name).toBe('Blocked');
    expect(isReadable(open)).toBe(true);
  });
});

describe('the hashes of a bank connected before they were kept', () => {
  const bank = (sessionId: string, ...accounts: Array<[uid: string, identificationHash?: string]>): Connection => ({
    sessionId,
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: accounts.map(([uid, identificationHash]) => ({
      uid,
      name: '',
      currency: 'EUR',
      accountId: `wf-${uid}`,
      ...(identificationHash && { identificationHash }),
    })),
  });
  const data = (...accounts: Array<[uid: unknown, identification_hash: unknown]>) =>
    accounts.map(([uid, identification_hash]) => ({ uid, identification_hash }));

  it('are asked for while one account has none', () => {
    expect(awaitsHashes(bank('s1', ['u1', 'h1'], ['u2']))).toBe(true);
    expect(awaitsHashes(bank('s1', ['u1', 'h1']))).toBe(false);
    expect(awaitsHashes(bank('s1'))).toBe(false);
  });

  it('are written on their accounts alone, by their id, with nothing else changed', () => {
    const list = [bank('s1', ['u1'], ['u2'], ['u3']), bank('s2', ['u1'])];
    expect(withAccountHashes(list, 's1', data(['u2', 'h2'], ['other', 'h9'], ['u1', 'h1']))).toEqual([
      bank('s1', ['u1', 'h1'], ['u2', 'h2'], ['u3']),
      list[1],
    ]);
  });

  it('change nothing once the session left the list, or for an account that has one', () => {
    const list = [bank('s1', ['u1', 'h1'])];
    expect(withAccountHashes(list, 'gone', data(['u1', 'h2']))).toBe(list);
    expect(withAccountHashes(list, 's1', data(['u1', 'h2']))).toBe(list);
  });

  it.each([
    ['no list', undefined],
    ['something else than a list', { u1: 'h1' }],
    ['no hash', data(['u1', undefined], ['u1', ''], ['u1', 4])],
    ['no account', [null, 'u1', {}]],
    ['two hashes for one account', data(['u1', 'h1'], ['u1', 'h2'])],
  ])('change nothing when Enable Banking sends %s', (_, sent) => {
    const list = [bank('s1', ['u1'])];
    expect(withAccountHashes(list, 's1', sent)).toBe(list);
  });
});
