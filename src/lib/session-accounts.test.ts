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
      { uid: 'u1', name: 'JANE DOE', currency: 'EUR', iban: 'FR76A', details: 'Current' },
      { uid: 'u2', name: 'Savings', currency: 'USD', details: 'Savings' },
    ]);
  });

  it('keeps what tells accounts apart beside the name, which stays as sent for the renewals', () => {
    const [account] = sessionAccounts([
      { uid: 'u1', name: ' JANE DOE ', details: ' Livret A ', product: 'Regulated savings', cash_account_type: 'SVGS' },
    ]);
    expect(account).toMatchObject({
      name: ' JANE DOE ',
      details: 'Livret A',
      product: 'Regulated savings',
      kind: 'SVGS',
    });
  });

  it.each([
    ['nothing', {}],
    ['blank texts', { details: ' ', product: '', cash_account_type: '' }],
    ['something else than texts', { details: 12, product: ['A'], cash_account_type: { code: 'SVGS' } }],
    ['types that say nothing', { cash_account_type: 'OTHR' }],
    ['a type for cash payments, which Wealthfolio calls something else', { cash_account_type: 'CASH' }],
    ['a type it does not document', { cash_account_type: 'toString' }],
  ])('adds nothing for %s', (_, sent) => {
    const [account] = sessionAccounts([{ uid: 'u1', name: 'JANE DOE', currency: 'EUR', ...sent }]);
    expect(account).toEqual({ uid: 'u1', name: 'JANE DOE', currency: 'EUR' });
  });

  it('takes a name that is no text for none', () => {
    const [byDetails, unnamed] = sessionAccounts([
      { uid: 'u1', name: 12, details: 'Livret A' },
      { uid: 'u2', name: {}, details: 4 },
    ]);
    expect(byDetails.name).toBe('Livret A');
    expect(unnamed.name).toBe('');
  });

  it('cuts a very long description, never in the middle of a character', () => {
    const [{ details }] = sessionAccounts([{ uid: 'u1', details: '💶'.repeat(300) }]);
    expect(details).toBe('💶'.repeat(200));
  });

  describe('the other identifier of an account without an IBAN', () => {
    const otherId = (other: unknown, iban?: string) =>
      sessionAccounts([{ uid: 'u1', account_id: { ...(iban && { iban }), other } }])[0].otherId;

    it.each(['BBAN', 'MIBN', 'CPAN', 'BGNR', 'PGNR'])('keeps its last four characters alone for %s', (scheme_name) => {
      expect(otherId({ identification: '4970 10XX XXXX 4821', scheme_name })).toBe('4821');
    });

    it.each(['CCPT', 'SOSE', 'NIDN', 'TXID', 'CUST', 'IBAN', 'constructor', undefined, 4])(
      'keeps nothing for %s, which may identify a person',
      (scheme_name) => expect(otherId({ identification: '1234567890', scheme_name })).toBeUndefined(),
    );

    it.each([
      ['with an IBAN', { identification: '1234567890', scheme_name: 'BBAN' }, 'FR7630006000011234567890189'],
      ['too short to hide anything', { identification: '12345678', scheme_name: 'BBAN' }],
      ['ending with its hidden part', { identification: '49701234XXXX', scheme_name: 'CPAN' }],
      ['that is no text', { identification: 1234567890, scheme_name: 'BBAN' }],
      ['missing', null],
    ])('keeps nothing of one %s', (_, other, iban?: string) => expect(otherId(other, iban)).toBeUndefined());
  });

  describe('the number a bank gives a card under its own scheme', () => {
    const otherId = (identification: string, cash_account_type?: string) =>
      sessionAccounts([
        { uid: 'u1', cash_account_type, account_id: { other: { identification, scheme_name: 'BANK' } } },
      ])[0].otherId;

    it('keeps its last four digits alone', () => {
      expect(otherId('4970100000001111', 'CARD')).toBe('1111');
      expect(otherId('4970 1000 0000 1111', 'CARD')).toBe('1111');
    });

    it('keeps nothing of what may be anything else', () => {
      expect(otherId('4970100000001111', 'CACC')).toBeUndefined();
      expect(otherId('4970100000001111')).toBeUndefined();
      expect(otherId('497010000000', 'CARD')).toBeUndefined();
      expect(otherId('49701000000000001111', 'CARD')).toBeUndefined();
      expect(otherId('DOE1984-00001111', 'CARD')).toBeUndefined();
    });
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
