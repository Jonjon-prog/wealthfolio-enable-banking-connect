import { describe, expect, it } from 'vitest';
import { isReadable, sessionAccounts } from './session-accounts';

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
