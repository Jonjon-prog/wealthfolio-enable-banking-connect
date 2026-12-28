import { describe, expect, it } from 'vitest';
import {
  accountCurrency,
  accountLabel,
  accountTitle,
  accountWithCurrency,
  buildAccountPayload,
  currencyLabel,
  defaultAccountName,
  maskIban,
  maskNumbers,
  numbersUnnamed,
  offeredAccounts,
} from './accounts';
import { formatEnglish, msg } from './message';

describe('offeredAccounts', () => {
  const wf = (id: string, over = {}) => ({ id, name: `Name ${id}`, isActive: true, isArchived: false, ...over });

  it('offers the active accounts only', () => {
    const accounts = [wf('a'), wf('b', { isArchived: true }), wf('c', { isActive: false })];
    expect(offeredAccounts(accounts, undefined)).toEqual([{ id: 'a', name: 'Name a' }]);
    expect(offeredAccounts(accounts, 'a')).toEqual([{ id: 'a', name: 'Name a' }]);
  });

  it('keeps the account linked once archived, with its name while the host still gives it', () => {
    expect(offeredAccounts([wf('a'), wf('b', { isActive: false })], 'b')).toEqual([
      { id: 'a', name: 'Name a' },
      { id: 'b', name: 'Name b' },
    ]);
    expect(offeredAccounts([wf('a')], 'gone')).toEqual([
      { id: 'a', name: 'Name a' },
      { id: 'gone', name: undefined },
    ]);
  });
});

describe('buildAccountPayload', () => {
  it('creates a cash account tracked by transactions, the type Spending can follow', () => {
    expect(
      buildAccountPayload('Crédit Agricole', { uid: 'u1', name: 'JOHN DOE', currency: 'EUR', iban: 'FR76123' }),
    ).toEqual({
      name: 'Crédit Agricole JOHN DOE',
      accountType: 'CASH',
      currency: 'EUR',
      isDefault: false,
      isActive: true,
      trackingMode: 'TRANSACTIONS',
      accountNumber: 'FR76123',
    });
  });

  it('omits the account number when the bank does not provide an IBAN', () => {
    expect(buildAccountPayload('B', { uid: 'u1', name: 'A', currency: 'EUR' })).not.toHaveProperty('accountNumber');
  });

  it('names an account the bank gave no name after the bank alone, without a trailing space', () => {
    expect(buildAccountPayload('Bank', { uid: 'u1', name: '', currency: 'EUR' }).name).toBe('Bank');
    expect(buildAccountPayload('Bank', { uid: 'u1', name: '  ', currency: 'EUR' }).name).toBe('Bank');
  });

  it('never puts in the name the id an older version stored as the name', () => {
    expect(buildAccountPayload('Bank', { uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }).name).toBe('Bank');
  });
});

describe('the name of a Wealthfolio account created for a bank account', () => {
  it('proposes the bank and the account, or the bank alone for an account without a name', () => {
    expect(defaultAccountName('Example Bank', { uid: 'u1', name: 'JANE DOE' })).toBe('Example Bank JANE DOE');
    expect(defaultAccountName('Example Bank', { uid: 'u1', name: ' ' })).toBe('Example Bank');
    expect(defaultAccountName('Example Bank', { uid: 'acc-1', name: 'acc-1' })).toBe('Example Bank');
  });

  it('takes the name the user typed, without its outer spaces', () => {
    const source = { uid: 'u1', name: 'JANE DOE', currency: 'EUR' };
    expect(buildAccountPayload('Example Bank', source, '  Daily account ').name).toBe('Daily account');
  });

  it('keeps the proposed name when the typed one is blank', () => {
    const source = { uid: 'u1', name: 'JANE DOE', currency: 'EUR' };
    expect(buildAccountPayload('Example Bank', source, '   ').name).toBe('Example Bank JANE DOE');
  });
});

describe('maskIban', () => {
  it('keeps the first four and the last four characters, as the found accounts show them', () => {
    expect(maskIban('FR7630006000011234567890189')).toBe('FR76 •••• •••• 0189');
  });

  it('reads an IBAN written in groups', () => {
    expect(maskIban('FR76 3000 6000 0112 3456 7890 189')).toBe('FR76 •••• •••• 0189');
  });

  it('shows nothing without an IBAN, or for one too short to hide anything', () => {
    expect(maskIban(undefined)).toBeUndefined();
    expect(maskIban('')).toBeUndefined();
    expect(maskIban('  ')).toBeUndefined();
    expect(maskIban('FR761234')).toBeUndefined();
  });
});

describe('accountLabel', () => {
  it('shows the name the bank gave', () => {
    expect(accountLabel({ uid: 'u1', name: 'JANE DOE' })).toBe('JANE DOE');
  });

  it('says the account has no name when the bank gave none, or only spaces', () => {
    expect(accountLabel({ uid: 'u1', name: '' })).toEqual(msg('common.unnamedAccount'));
    expect(accountLabel({ uid: 'u1', name: ' ' })).toEqual(msg('common.unnamedAccount'));
    expect(formatEnglish(accountLabel({ uid: 'u1', name: '' }))).toBe('Unnamed account');
  });

  it('never shows the id an older version stored as the name', () => {
    expect(accountLabel({ uid: 'acc-7f3e', name: 'acc-7f3e' })).toEqual(msg('common.unnamedAccount'));
  });

  // Two unnamed accounts of one bank: an older id kept as the name, a blank name, a named one between them.
  const BANK = [
    { uid: 'acc-7f3e', name: 'acc-7f3e' },
    { uid: 'u2', name: 'JANE DOE' },
    { uid: 'u3', name: '' },
  ];

  it('numbers the accounts a bank gives no name, in the order of the bank, among them only', () => {
    expect(accountLabel(BANK[0], BANK)).toEqual(msg('common.unnamedAccountNumbered', { number: 1 }));
    expect(accountLabel(BANK[2], BANK)).toEqual(msg('common.unnamedAccountNumbered', { number: 2 }));
    expect(formatEnglish(accountLabel(BANK[2], BANK))).toBe('Unnamed account 2');
  });

  it('leaves a named account, and the only unnamed account of its bank, without a number', () => {
    expect(accountLabel(BANK[1], BANK)).toBe('JANE DOE');
    const alone = [BANK[1], { uid: 'u4', name: '' }];
    expect(accountLabel(alone[1], alone)).toEqual(msg('common.unnamedAccount'));
  });

  it('gives no number to an account its bank does not list', () => {
    expect(accountLabel({ uid: 'u9', name: '' }, BANK)).toEqual(msg('common.unnamedAccount'));
  });
});

describe('numbersUnnamed', () => {
  it('tells whether a bank numbers its accounts: two of them or more without a name', () => {
    expect(
      numbersUnnamed([
        { uid: 'u1', name: '' },
        { uid: 'u2', name: 'u2' },
      ]),
    ).toBe(true);
    expect(
      numbersUnnamed([
        { uid: 'u1', name: '' },
        { uid: 'u2', name: 'JANE DOE' },
      ]),
    ).toBe(false);
    expect(numbersUnnamed([])).toBe(false);
  });
});

describe('maskNumbers', () => {
  it.each([
    ['FR7630006000011234567890189', 'FR76 •••• •••• 0189'],
    ['Livret FR76 3000 6000 0112 3456 7890 189', 'Livret FR76 •••• •••• 0189'],
    ['GB29NWBK60161331926819 daily', 'GB29 •••• •••• 6819 daily'],
    ['fr7630006000011234567890189', 'fr•••• 0189'],
    ['Visa 4970101234564821', 'Visa •••• 4821'],
    ['Visa 4970 1012 3456 4821', 'Visa •••• 4821'],
    ['Compte n° 00012345678', 'Compte n° •••• 5678'],
    // An IBAN of four full groups or more: the words after it are not its end.
    ['BE68 5390 0754 7034 JANE DOE', 'BE68 •••• •••• 7034 JANE DOE'],
    ['BE68 5390 0754 7034 DOE', 'BE68 •••• •••• 7034 DOE'],
    ['ES91 2100 0418 4502 0005 1332 JUAN PEREZ', 'ES91 •••• •••• 1332 JUAN PEREZ'],
    ['GB29 NWBK 6016 1331 9268 19 VISA', 'GB29 •••• •••• 6819 VISA'],
    ['FR14\u00a02004\u00a01010\u00a00505\u00a00001\u00a03M02\u00a0606', 'FR14 •••• •••• 2606'],
    ['4970/1012/3456/4821', '•••• 4821'],
    ['4970  1012  3456  4821', '•••• 4821'],
    ['4970\u00a01012\u00a03456\u00a04821', '•••• 4821'],
    // A date beside other digits stays whole, and hides nothing of a number.
    ['Dépôt à terme 31/12/2027 3,5 %', 'Dépôt à terme 31/12/2027 3,5 %'],
    ['Livret 2 01/01/2024', 'Livret 2 01/01/2024'],
    ['01/01/2024-31/12/2025', '01/01/2024-31/12/2025'],
    ['2 2026-12-31 1', '2 2026-12-31 1'],
    ['31.12.2026 00012345678', '31.12.2026 •••• 5678'],
    ['4970-1012-3456-4821', '•••• 4821'],
    ['99/99/2024 1234', '•••• 1234'],
    ['(FR7630006000011234567890189)', '(FR76 •••• •••• 0189)'],
  ])('hides the number in %s', (sent, shown) => expect(maskNumbers(sent)).toBe(shown));

  it.each([
    'Livret A',
    'Visa 4821',
    'PEL 2019',
    'Opened 2026-12-31',
    'Opened 31.12.2026',
    '01/01/2026 - 31/12/2026',
    'LDDS',
    '497010XXXXXX4821',
  ])('leaves %s as it is', (sent) => expect(maskNumbers(sent)).toBe(sent));
});

describe('an account whose only name is its number', () => {
  const account = {
    uid: 'u1',
    name: 'FR7630006000011234567890189',
    iban: 'FR7630006000011234567890189',
    currency: 'EUR',
  };

  it('never shows it whole, on screen, in the log nor in the name proposed', () => {
    expect(accountLabel(account)).toBe('FR76 •••• •••• 0189');
    expect(formatEnglish(accountWithCurrency(account, [account]))).toBe('FR76 •••• •••• 0189 · EUR');
    expect(defaultAccountName('Example Bank', account)).toBe('Example Bank');
  });
});

describe('accountWithCurrency', () => {
  it('names the bank account with its currency, as the bank gives them', () => {
    const account = { uid: 'u1', name: 'JANE DOE', currency: 'EUR' };
    expect(accountWithCurrency(account, [account])).toEqual(
      msg('common.accountWithCurrency', { account: 'JANE DOE', currency: 'EUR' }),
    );
    expect(formatEnglish(accountWithCurrency(account, [account]))).toBe('JANE DOE · EUR');
  });

  it('numbers an unnamed account and says when its currency is assumed', () => {
    const bank = [
      { uid: 'u1', name: '', currency: '' },
      { uid: 'u2', name: '', currency: 'EUR' },
    ];
    expect(formatEnglish(accountWithCurrency(bank[0], bank))).toBe(
      'Unnamed account 1 · EUR (assumed, the bank sends no currency)',
    );
  });
});

describe('accountCurrency', () => {
  it('keeps a currency code the bank sent', () => {
    expect(accountCurrency('SEK')).toEqual({ code: 'SEK', assumed: false });
  });

  it('assumes EUR when the bank sends none, or XXX, the ISO code for no currency', () => {
    expect(accountCurrency(undefined)).toEqual({ code: 'EUR', assumed: true });
    expect(accountCurrency('')).toEqual({ code: 'EUR', assumed: true });
    expect(accountCurrency('XXX')).toEqual({ code: 'EUR', assumed: true });
  });

  it('says when the currency is assumed', () => {
    expect(formatEnglish(currencyLabel('XXX'))).toBe('EUR (assumed, the bank sends no currency)');
    expect(currencyLabel('EUR')).toBe('EUR');
  });

  it('never creates an account in XXX', () => {
    expect(buildAccountPayload('Boursorama', { uid: 'u1', name: 'M DOE', currency: 'XXX' }).currency).toBe('EUR');
  });
});

describe('accountTitle', () => {
  const named = { uid: 'u1', name: 'JANE DOE', accountId: 'wf-1' };
  const unnamed = [
    { uid: 'u2', name: '', accountId: 'wf-2' },
    { uid: 'u3', name: 'u3', accountId: 'wf-3' },
  ];
  const names = new Map([['wf-1', 'Checking']]);

  it('names an account after the Wealthfolio account it feeds, as its line on the overview does', () => {
    expect(accountTitle(named, [named], names)).toBe('Checking');
  });

  it('falls back to the bank account, numbered among those without a name, never to an id', () => {
    expect(accountTitle(named, [named], new Map())).toBe('JANE DOE');
    expect(accountTitle({ ...named, accountId: undefined }, [named], names)).toBe('JANE DOE');
    expect(accountTitle(unnamed[1], unnamed, names)).toEqual(msg('common.unnamedAccountNumbered', { number: 2 }));
    expect(accountTitle(named, [named], new Map([['wf-1', '']]))).toBe('JANE DOE');
  });
});
