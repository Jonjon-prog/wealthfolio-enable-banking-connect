import { describe, expect, it } from 'vitest';
import {
  accountCurrency,
  accountFacts,
  accountHeading,
  accountLabel,
  accountNumber,
  accountTitle,
  accountWithCurrency,
  buildAccountPayload,
  currencyLabel,
  defaultAccountName,
  maskIban,
  maskNumbers,
  numbersAlike,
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
    expect(defaultAccountName('Example Bank', { uid: 'u1', name: 'JANE DOE', currency: 'EUR' })).toBe(
      'Example Bank JANE DOE',
    );
    expect(defaultAccountName('Example Bank', { uid: 'u1', name: ' ', currency: 'EUR' })).toBe('Example Bank');
    expect(defaultAccountName('Example Bank', { uid: 'acc-1', name: 'acc-1', currency: 'EUR' })).toBe('Example Bank');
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
    ['Livret 2 31–12–2026', 'Livret 2 31–12–2026'],
    ['2 2026–12–31 1', '2 2026–12–31 1'],
    ['31.12.2026 00012345678', '31.12.2026 •••• 5678'],
    ['4970-1012-3456-4821', '•••• 4821'],
    ['99/99/2024 1234', '•••• 1234'],
    ['(FR7630006000011234567890189)', '(FR76 •••• •••• 0189)'],
    // Eight digits in two groups, which only two years are allowed to be.
    ['Account 1234 5678', 'Account •••• 5678'],
    ['Account 1234-5678', 'Account •••• 5678'],
    ['PEL 2019 5678', 'PEL •••• 5678'],
    ['Account 1234 - 5678', 'Account •••• 5678'],
    ['4970 - 1012 - 3456 - 4821', '•••• 4821'],
    ['4970–1012–3456–4821', '•••• 4821'],
    ['Account 1234 – 5678', 'Account •••• 5678'],
    ['2024 2025 5678', '•••• 5678'],
    ['2024 2025 2026 5678', '•••• 5678'],
    ['5678 2024 2025 2026', '•••• 2026'],
    ['2024 2025 20', '•••• 2520'],
    ['1234 – 5678 – 9012 – 34', '•••• 1234'],
    ['2024 - 2025 - 5678', '•••• 5678'],
    // What follows an IBAN never takes the place of its end.
    ['Compte FR7630006000011234567890189 2026', 'Compte FR76 •••• •••• 0189 2026'],
    ['FR7630006000011234567890189 / 1234 5678', 'FR76 •••• •••• 0189 / •••• 5678'],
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
    'Plan 2024 2025',
    'Plan 2024-2025',
    'Plan 2024 - 2025',
    'Plan 2024 – 2025',
    'Plan 2024 - 2025 - 2026',
    'Plan 2024 2025 2026',
    'Plan 2024-2025-2026',
    'Plan 2024 - 2025 2',
    'PEA 10 000 - 50 000',
    'Plan 1999/2000',
    'Up to 1 000 000',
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

  it('does not repeat it under itself', () => {
    expect(accountNumber(account)).toBeUndefined();
    expect(accountFacts(account, [account])).toBeUndefined();
  });
});

describe('what tells the accounts of a bank apart', () => {
  const holder = { name: 'JANE DOE', currency: 'EUR' };
  const heading = (a: Parameters<typeof accountHeading>[0], bank = [a]) => formatEnglish(accountHeading(a, bank));
  const alone = (a: Parameters<typeof accountHeading>[0], bank = [a]) => formatEnglish(accountWithCurrency(a, bank));
  const facts = (a: Parameters<typeof accountHeading>[0], bank = [a]) => {
    const found = accountFacts(a, bank);
    return found && formatEnglish(found);
  };

  it('calls it by its description, else its product, else its holder', () => {
    expect(heading({ ...holder, uid: 'u1', details: 'Livret A', product: 'Savings plan' })).toBe('Livret A · EUR');
    expect(heading({ ...holder, uid: 'u1', product: 'LDDS' })).toBe('LDDS · EUR');
    expect(heading({ ...holder, uid: 'u1' })).toBe('JANE DOE · EUR');
    expect(heading({ uid: 'u1', name: '', currency: 'EUR' })).toBe('Unnamed account · EUR');
  });

  it.each(['', ' ', 'FR76'])('is unnamed without a name when its IBAN is "%s"', (iban) => {
    expect(heading({ uid: 'u1', name: '', currency: 'EUR', iban })).toBe('Unnamed account · EUR');
  });

  it('hides a number the bank wrote in the description or the name', () => {
    expect(heading({ ...holder, uid: 'u1', details: 'Compte 00012345678' })).toBe('Compte •••• 5678 · EUR');
    expect(facts({ uid: 'u1', name: 'DOE 00012345678', currency: 'EUR', details: 'Livret A' })).toBe('DOE •••• 5678');
  });

  it('says the type, then the holder, under it', () => {
    expect(facts({ ...holder, uid: 'u1', details: 'Livret A', kind: 'SVGS' })).toBe('Savings · JANE DOE');
    expect(facts({ ...holder, uid: 'u1', details: 'Visa', kind: 'CARD' })).toBe('Card · JANE DOE');
    expect(facts({ ...holder, uid: 'u1', kind: 'CACC' })).toBe('Checking account');
    expect(facts({ ...holder, uid: 'u1', kind: 'LOAN' })).toBe('Loan');
    expect(facts({ ...holder, uid: 'u1', details: 'Livret A' })).toBe('JANE DOE');
  });

  it('says nothing it does not know: no type, no holder, a type of another version, a name that repeats', () => {
    expect(facts({ ...holder, uid: 'u1' })).toBeUndefined();
    expect(facts({ ...holder, uid: 'u1', kind: 'NEW' })).toBeUndefined();
    expect(facts({ ...holder, uid: 'u1', details: 'Jane Doe' })).toBeUndefined();
    expect(facts({ uid: 'acc-7', name: 'acc-7', currency: 'EUR', details: 'Livret A' })).toBeUndefined();
  });

  it('shows the end of the number: the IBAN, else the other identifier', () => {
    expect(accountNumber({ ...holder, uid: 'u1', iban: 'FR7630006000011234567890189' })).toBe('FR76 •••• •••• 0189');
    expect(accountNumber({ ...holder, uid: 'u1', otherId: '4821' })).toBe('•••• 4821');
    expect(accountNumber({ ...holder, uid: 'u1' })).toBeUndefined();
  });

  it('adds to its name alone, where nothing else shows, what tells it from a namesake', () => {
    const bank = [
      { ...holder, uid: 'u1', iban: 'FR7630006000011234567890189' },
      { ...holder, uid: 'u2', kind: 'SVGS' },
      { ...holder, uid: 'u3' },
      { ...holder, uid: 'u4', currency: 'USD' },
    ];
    expect(bank.map((a) => alone(a, bank))).toEqual([
      'JANE DOE · EUR · FR76 •••• •••• 0189',
      'JANE DOE · EUR · Savings',
      'JANE DOE · EUR',
      'JANE DOE · USD',
    ]);
    expect(bank.map((a) => heading(a, bank))).toEqual([
      'JANE DOE · EUR',
      'JANE DOE · EUR',
      'JANE DOE · EUR',
      'JANE DOE · USD',
    ]);
  });

  it('tells by the holder, or the product, two accounts of one description', () => {
    const holders = [
      { uid: 'u1', name: 'JANE DOE', currency: 'EUR', details: 'Livret A' },
      { uid: 'u2', name: 'JOHN DOE', currency: 'EUR', details: 'Livret A' },
    ];
    expect(holders.map((a) => alone(a, holders))).toEqual(['Livret A · EUR · JANE DOE', 'Livret A · EUR · JOHN DOE']);
    const products = [
      { ...holder, uid: 'u1', details: 'Savings', product: 'LDDS' },
      { ...holder, uid: 'u2', details: 'Savings', product: 'PEL' },
    ];
    expect(products.map((a) => alone(a, products))).toEqual(['Savings · EUR · LDDS', 'Savings · EUR · PEL']);
    expect(products.map((a) => facts(a, products))).toEqual(['LDDS · JANE DOE', 'PEL · JANE DOE']);
  });

  it('numbers those nothing tells apart, in the order of the bank, everywhere', () => {
    const bank = [
      { ...holder, uid: 'u1', kind: 'SVGS' },
      { ...holder, uid: 'u2', iban: 'FR7630006000011234567890189' },
      { ...holder, uid: 'u3', kind: 'SVGS' },
    ];
    const told = ['JANE DOE 1 · EUR', 'JANE DOE · EUR · FR76 •••• •••• 0189', 'JANE DOE 2 · EUR'];
    expect(bank.map((a) => alone(a, bank))).toEqual(told);
    expect(bank.map((a) => heading(a, bank))).toEqual(['JANE DOE 1 · EUR', 'JANE DOE · EUR', 'JANE DOE 2 · EUR']);
    expect(numbersAlike(bank)).toBe(true);
    expect(numbersAlike(bank.slice(0, 2))).toBe(false);
    expect(numbersAlike([])).toBe(false);
  });

  it('leaves out a number that would give an account the title of another one', () => {
    const bank = ['JANE DOE', 'JANE DOE 1', 'JANE DOE'].map((name, n) => ({ uid: `u${n}`, name, currency: 'EUR' }));
    expect(bank.map((a) => alone(a, bank))).toEqual(['JANE DOE 2 · EUR', 'JANE DOE 1 · EUR', 'JANE DOE 3 · EUR']);
    const abroad = bank.map((a, n) => (n === 1 ? { ...a, currency: 'USD' } : a));
    expect(abroad.map((a) => defaultAccountName('Bank', a, abroad))).toEqual([
      'Bank JANE DOE 2',
      'Bank JANE DOE 1',
      'Bank JANE DOE 3',
    ]);
    expect(alone(abroad[0], abroad)).toBe('JANE DOE 2 · EUR');
  });

  it('gives an account without any name the number the log gives it', () => {
    const bank = [
      { uid: 'u1', name: '', currency: 'EUR', details: 'Livret A' },
      { uid: 'u2', name: 'u2', currency: 'EUR' },
    ];
    expect(alone(bank[1], bank)).toBe('Unnamed account 2 · EUR');
    expect(formatEnglish(accountLabel(bank[1], bank))).toBe('Unnamed account 2');
    expect(numbersAlike(bank)).toBe(true);
    expect(numbersAlike([bank[0], { ...bank[1], name: 'JANE' }])).toBe(false);
  });

  it('never tells an account by what another one shows too, be it of another kind', () => {
    const bank = [
      { uid: 'u1', name: 'JANE', currency: 'EUR', details: 'Savings', product: 'Premium' },
      { uid: 'u2', name: 'Premium', currency: 'EUR', details: 'Savings' },
    ];
    expect(bank.map((a) => alone(a, bank))).toEqual(['Savings · EUR · JANE', 'Savings · EUR']);
  });
});

describe('the name proposed for a new Wealthfolio account', () => {
  const holder = { name: 'JANE DOE', currency: 'EUR' };
  const proposed = (bank: Array<typeof holder & { uid: string }>) =>
    bank.map((a) => defaultAccountName('Bank', a, bank));

  it('is the bank and what the account is called', () => {
    expect(proposed([{ ...holder, uid: 'u1', details: 'Livret A' } as never])).toEqual(['Bank Livret A']);
  });

  it('ends with the last digits, else the currency, of two that would be the same', () => {
    const iban = 'FR7630006000011234567890189';
    expect(
      proposed([
        { ...holder, uid: 'u1', iban } as never,
        { ...holder, uid: 'u2', otherId: '4821' } as never,
        { ...holder, uid: 'u3' },
      ]),
    ).toEqual(['Bank JANE DOE 0189', 'Bank JANE DOE 4821', 'Bank JANE DOE']);
    expect(
      proposed([{ ...holder, uid: 'u1', iban } as never, { ...holder, uid: 'u2', iban, currency: 'USD' } as never]),
    ).toEqual(['Bank JANE DOE 0189 EUR', 'Bank JANE DOE 0189 USD']);
  });

  it('ends with a number for those nothing else would tell apart', () => {
    expect(proposed([1, 2].map((n) => ({ ...holder, uid: `u${n}` })))).toEqual(['Bank JANE DOE 1', 'Bank JANE DOE 2']);
    expect(proposed([1, 2].map((n) => ({ uid: `u${n}`, name: '', currency: 'EUR' })))).toEqual(['Bank 1', 'Bank 2']);
    expect(
      proposed([
        { ...holder, uid: 'u1' },
        { ...holder, uid: 'u2' },
        { ...holder, uid: 'u3', currency: 'USD' },
      ]),
    ).toEqual(['Bank JANE DOE EUR 1', 'Bank JANE DOE EUR 2', 'Bank JANE DOE USD']);
  });

  it('never gives one account the name another one ends up with', () => {
    expect(
      proposed([
        { ...holder, uid: 'u1', otherId: '1234' } as never,
        { ...holder, uid: 'u2', otherId: '1234', currency: 'USD' } as never,
        { uid: 'u3', name: 'JANE DOE 1234 EUR', currency: 'EUR' },
      ]),
    ).toEqual(['Bank JANE DOE 1234 EUR', 'Bank JANE DOE 1234 USD', 'Bank JANE DOE 1234 EUR 2']);
    expect(
      proposed([
        { ...holder, uid: 'u1' },
        { uid: 'u2', name: 'JANE DOE 1', currency: 'EUR' },
        { ...holder, uid: 'u3' },
      ]),
    ).toEqual(['Bank JANE DOE 2', 'Bank JANE DOE 1', 'Bank JANE DOE 3']);
  });

  it('gives an account the number the screen gives it', () => {
    const bank = [
      { ...holder, uid: 'u1', kind: 'SVGS' },
      { ...holder, uid: 'u2' },
      { ...holder, uid: 'u3' },
    ];
    expect(bank.map((a) => formatEnglish(accountHeading(a, bank)))).toEqual([
      'JANE DOE · EUR',
      'JANE DOE 1 · EUR',
      'JANE DOE 2 · EUR',
    ]);
    expect(proposed(bank)).toEqual(['Bank JANE DOE', 'Bank JANE DOE 1', 'Bank JANE DOE 2']);
    const unnamed = ['USD', 'EUR', 'EUR'].map((currency, n) => ({ uid: `u${n}`, name: '', currency }));
    expect(formatEnglish(accountHeading(unnamed[1], unnamed))).toBe('Unnamed account 2 · EUR');
    expect(proposed(unnamed)).toEqual(['Bank USD', 'Bank EUR 2', 'Bank EUR 3']);
  });

  it('reads the texts of a bank once, however many accounts ask for their name', () => {
    let reads = 0;
    const bank = Array.from({ length: 20 }, (_, n) => ({
      ...holder,
      uid: `u${n}`,
      get details() {
        reads++;
        return 'Livret A';
      },
    }));
    expect(new Set(proposed(bank)).size).toBe(20);
    const once = reads;
    proposed(bank);
    expect(reads).toBe(once);
    expect(defaultAccountName('Other', bank[0], bank)).toBe('Other Livret A 1');
  });

  it('numbers two long names that only differ past the 50 characters', () => {
    const details = 'Joint account for the house and the holidays of the ';
    expect(proposed(['whole', 'other'].map((end, n) => ({ ...holder, uid: `u${n}`, details: details + end })))).toEqual(
      ['Bank Joint account for the house and the holidays', 'Bank Joint account for the house and the holiday 2'],
    );
  });

  it('keeps the number that ends a long name within the 50 characters', () => {
    const details = 'Joint account for the house and the holidays of the whole family';
    const names = proposed([1, 2].map((n) => ({ ...holder, uid: `u${n}`, details })));
    expect(names).toEqual([
      'Bank Joint account for the house and the holiday 1',
      'Bank Joint account for the house and the holiday 2',
    ]);
    expect(names[0]).toHaveLength(50);
  });

  it('fits the 50 characters Wealthfolio allows, its last digits kept', () => {
    const details = 'Joint account for the house and the holidays of the whole family';
    const bank = [
      { ...holder, uid: 'u1', details, otherId: '4821' },
      { ...holder, uid: 'u2', details, otherId: '9999' },
    ];
    const [first] = proposed(bank);
    expect(first).toBe('Bank Joint account for the house and the holi 4821');
    expect(first).toHaveLength(50);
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
