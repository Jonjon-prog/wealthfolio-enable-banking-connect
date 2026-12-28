import { formatEnglish, msg, type Message, type Wording } from './message';
import type { LinkedAccount } from './state';

/** Some banks, Boursorama among them, send no currency or XXX, the ISO code for none; EUR is then assumed. */
export function accountCurrency(code: string | undefined): { code: string; assumed: boolean } {
  return code && /^[A-Z]{3}$/.test(code) && code !== 'XXX' ? { code, assumed: false } : { code: 'EUR', assumed: true };
}

export function currencyLabel(code: string | undefined): Wording {
  const { code: shown, assumed } = accountCurrency(code);
  return assumed ? msg('common.currencyAssumed', { currency: shown }) : shown;
}

/**
 * Whether the bank gave the account no name: none, or blank, or its id, which versions up to 2.0 stored when the
 * bank sent nothing better. That stored name is never rewritten, only read this way.
 */
export const isUnnamed = ({ uid, name }: Pick<LinkedAccount, 'uid' | 'name'>) =>
  typeof name !== 'string' || !name.trim() || name === uid;

type Named = Pick<LinkedAccount, 'uid' | 'name'>;

/** The rank of an account without a name among those of its bank, when there are several. */
function unnamedRank(account: Named, bankAccounts: readonly Named[]): number | undefined {
  const unnamed = bankAccounts.filter(isUnnamed);
  const rank = unnamed.findIndex((a) => a.uid === account.uid);
  return unnamed.length > 1 && rank >= 0 ? rank + 1 : undefined;
}

const compactOf = (text: string | undefined) => (text ?? '').replace(/\s+/g, '');

// No lookbehind here: WebKit before Safari 16.4 has none, and the whole addon would not load.
const IBAN_WHOLE = /(^|[^A-Za-z0-9])([A-Z]{2}\d{2}[A-Z0-9]{11,30})(?![A-Za-z0-9])/g;
// In groups of four, each past the first with a digit, or the words after a full last group would pass for its end.
const IBAN_GROUPS =
  /(^|[^A-Za-z0-9])([A-Z]{2}\d{2}\s{1,2}[A-Z0-9]{4}(?:\s{1,2}(?=[A-Z]*\d)[A-Z0-9]{4}){1,6}(?:\s{1,2}(?=[A-Z]*\d)[A-Z0-9]{1,3})?)(?![A-Za-z0-9])/g;
// What a bank writes between the groups of a number: spaces, dots, slashes, and dashes of any kind.
const GAP = '[\\s./\\u2010-\\u2015\\u2212-]';
const YEARS = `(?:19|20)\\d{2}(?:${GAP}{1,3}(?:19|20)\\d{2})+`;
// Years alone, kept, else seven digits in a row, nine in groups, or groups of four, two years and a digit apart.
const LONG_NUMBER = new RegExp(
  [
    `(${YEARS})(?!${GAP}{0,3}\\d)`,
    `(?:\\d${GAP}{0,2}){8,}\\d`,
    '\\d{7,}',
    `(?!${YEARS}(?!${GAP}{0,3}\\d{4}))\\d{4}(?:${GAP}{1,3}\\d{4})+(?:${GAP}{1,3}\\d{1,3}(?!\\d))?`,
  ].join('|'),
  'g',
);
const IBAN_MASKED = /([A-Z]{2}\d{2} •••• •••• [A-Z0-9]{4})/;
const DATE =
  /(^|\D)((?:0?[1-9]|[12]\d|3[01])([./\u2010-\u2015\u2212-])(?:0?[1-9]|1[0-2])\3(?:19|20)\d{2}|(?:19|20)\d{2}([./\u2010-\u2015\u2212-])(?:0[1-9]|1[0-2])\4(?:0[1-9]|[12]\d|3[01]))(?!\d)/g;

// Around the IBANs already masked: with digits after it, the end of one would pass for the start of a number.
const maskLong = (text: string) =>
  text
    .split(IBAN_MASKED)
    .map((part, i) =>
      i % 2 ? part : part.replace(LONG_NUMBER, (found, years) => years ?? `•••• ${found.replace(/\D/g, '').slice(-4)}`),
    )
    .join('');

/** A text of the bank as the screen and the log may show it: only the end of an account or card number in it. */
export function maskNumbers(text: string): string {
  const maskFound = (found: string, before: string, iban: string) =>
    compactOf(iban).length < 15 ? found : `${before}${maskIban(iban)}`;
  const masked = text.replace(IBAN_WHOLE, maskFound).replace(IBAN_GROUPS, maskFound);
  // Around the dates: with a digit beside it, one would pass for a number.
  let shown = '';
  let at = 0;
  for (const { index, 1: before, 2: date } of masked.matchAll(DATE)) {
    const start = index + before.length;
    shown += maskLong(masked.slice(at, start)) + date;
    at = start + date.length;
  }
  return shown + maskLong(masked.slice(at));
}

/** Whether the account is only named after its IBAN, as `sessionAccounts` does when the bank gives nothing better. */
const isNamedByIban = ({ name, iban }: Pick<LinkedAccount, 'name' | 'iban'>) =>
  !!compactOf(iban) && compactOf(name) === compactOf(iban);

/**
 * What the log and `logger.warn` call a bank account: its name, never its id, nor a whole number (`maskNumbers`).
 * The screens say more (`accountWithCurrency`). Given the accounts of its bank, one of several without
 * a name gets its rank among them, in the order the bank listed them. Neither the label nor the number is stored:
 * the language can change, and so can the accounts of a renewed consent.
 */
export function accountLabel(account: Named, bankAccounts: readonly Named[] = []): Wording {
  if (!isUnnamed(account)) return maskNumbers(account.name);
  const number = unnamedRank(account, bankAccounts);
  return number === undefined ? msg('common.unnamedAccount') : msg('common.unnamedAccountNumbered', { number });
}

/**
 * What the overview and the history call an account: the Wealthfolio account it feeds, by its name in `names`
 * (Wealthfolio account id to name), else the bank account as `accountLabel` gives it.
 */
export function accountTitle(
  account: Named & Pick<LinkedAccount, 'accountId'>,
  bankAccounts: readonly Named[],
  names: ReadonlyMap<string, string>,
): Wording {
  return (account.accountId && names.get(account.accountId)) || accountLabel(account, bankAccounts);
}

// Nothing for OTHR, nor for CASH, "used for the payment of cash", which Wealthfolio's word for a bank account would
// turn into something else. A card does not say whether it is a credit one.
const KINDS = {
  CACC: msg('common.kind.checking'),
  SVGS: msg('common.kind.savings'),
  CARD: msg('common.kind.card'),
  LOAN: msg('common.kind.loan'),
};

/** Whether the bank's `cash_account_type` tells the user something of the account. */
export const isAccountKind = (kind: unknown): kind is keyof typeof KINDS =>
  typeof kind === 'string' && Object.hasOwn(KINDS, kind);

type Described = Named & Pick<LinkedAccount, 'currency' | 'iban' | 'details' | 'product' | 'kind' | 'otherId'>;

/** What the bank calls the account: its description, else its product, else its holder. Undefined when none. */
function calledBy(account: Described): string | undefined {
  const called = account.details || account.product;
  if (called) return maskNumbers(called);
  return isUnnamed(account) || isNamedByIban(account) ? undefined : maskNumbers(account.name).trim();
}

const titleOf = (account: Described, bankAccounts: readonly Described[]): Wording =>
  calledBy(account) ?? maskIban(account.iban) ?? accountLabel(account, bankAccounts);

const same = (a: Wording | undefined, b: Wording | undefined) =>
  a !== undefined && b !== undefined && formatEnglish(a).toLowerCase() === formatEnglish(b).toLowerCase();

/** The end of the account's number, unless it is what the account is called by. */
export function accountNumber(account: Described): string | undefined {
  const iban = maskIban(account.iban);
  if (iban) return calledBy(account) === undefined ? undefined : iban;
  return account.otherId && `•••• ${account.otherId}`;
}

const kindOf = ({ kind }: Described) => (isAccountKind(kind) ? KINDS[kind] : undefined);

/** Who holds the account, unless that is what it is called by. */
function holderOf(account: Described): string | undefined {
  if (isUnnamed(account) || isNamedByIban(account)) return undefined;
  const holder = maskNumbers(account.name).trim();
  return same(holder, calledBy(account)) ? undefined : holder;
}

const productOf = (account: Described) =>
  account.details && account.product && !same(account.product, account.details)
    ? maskNumbers(account.product)
    : undefined;

/** What may tell an account from a namesake, the surest first. */
const FACETS: ReadonlyArray<(account: Described) => Wording | undefined> = [accountNumber, productOf, holderOf, kindOf];

/** What tells an account from those of its bank called the same in the same currency: a fact, else a rank, else nothing. */
function apart(account: Described, bankAccounts: readonly Described[]): { fact?: Wording; rank?: number } {
  const called = calledBy(account);
  if (called === undefined) return {};
  const { code } = accountCurrency(account.currency);
  const titles = bankAccounts.map(calledBy);
  const alike = bankAccounts
    .filter((a, i) => same(titles[i], called) && accountCurrency(a.currency).code === code)
    .map((a) => ({ uid: a.uid, shown: FACETS.map((facet) => facet(a)) }));
  if (alike.length < 2) return {};
  // Not one that another shows as something else either, such as a product named as its holder.
  const factOf = ({ uid, shown }: (typeof alike)[number]) =>
    shown.find(
      (fact) =>
        fact !== undefined && !alike.some((other) => other.uid !== uid && other.shown.some((one) => same(one, fact))),
    );
  const mine = alike.find((a) => a.uid === account.uid);
  const fact = mine && factOf(mine);
  if (fact !== undefined) return { fact };
  const untold = alike.filter((a) => factOf(a) === undefined);
  const place = untold.findIndex((a) => a.uid === account.uid);
  if (untold.length < 2 || place < 0) return {};
  // Never a number that would give it the title of another, such as "Livret 2".
  const free = (rank: number) => !titles.some((title) => same(title, `${called} ${rank}`));
  let rank = 0;
  for (let left = place; left >= 0; left--) {
    rank++;
    while (!free(rank)) rank++;
  }
  return { rank };
}

/**
 * Whether a bank numbers some of its accounts, in the order it lists them: those it gives no name, or those nothing
 * it gives tells apart.
 */
export const numbersAlike = (accounts: readonly Described[]) =>
  accounts.some((a) => apart(a, accounts).rank !== undefined) ||
  (accounts.filter(isUnnamed).length > 1 && accounts.some((a) => isUnnamed(a) && calledBy(a) === undefined));

/**
 * The title of a bank account where `accountFacts` and `accountNumber` show under it: what the bank calls it, with its
 * currency, and its rank when nothing tells it from another: "Livret A · EUR".
 */
export function accountHeading(account: Described, bankAccounts: readonly Described[]): Message {
  const title = titleOf(account, bankAccounts);
  const { rank } = apart(account, bankAccounts);
  return msg('common.accountWithCurrency', {
    account: rank === undefined ? title : msg('common.accountNumbered', { account: title, number: rank }),
    currency: currencyLabel(account.currency),
  });
}

/**
 * A bank account on screen where its title stands alone, or is read aloud: with what tells it from another of its bank
 * called the same, only then: "JANE DOE · EUR · FR76 •••• •••• 0189".
 */
export function accountWithCurrency(account: Described, bankAccounts: readonly Described[]): Message {
  const heading = accountHeading(account, bankAccounts);
  const { fact } = apart(account, bankAccounts);
  return fact === undefined ? heading : msg('common.twoFacts', { first: heading, second: fact });
}

/** What the bank says of the account under its title: its type, its product when it takes that, and its holder. */
export function accountFacts(account: Described, bankAccounts: readonly Described[]): Wording | undefined {
  const product = productOf(account);
  const facts = [
    kindOf(account),
    same(apart(account, bankAccounts).fact, product) ? product : undefined,
    holderOf(account),
  ].filter((fact) => fact !== undefined);
  return facts.length ? facts.reduceRight((second, first) => msg('common.twoFacts', { first, second })) : undefined;
}

/** The longest name Wealthfolio's own account form takes: a longer one could not be edited there. */
const MAX_ACCOUNT_NAME = 50;

const cut = (text: string, length: number) => [...text].slice(0, length).join('').trim();

/** How many times each text comes back. */
function counted(texts: readonly string[]): (text: string) => number {
  const counts = new Map<string, number>();
  texts.forEach((text) => counts.set(text, (counts.get(text) ?? 0) + 1));
  return (text) => counts.get(text) ?? 0;
}

function proposedNames(bankName: string, bankAccounts: readonly Described[]): ReadonlyMap<string, string> {
  const rows = bankAccounts.map((account) => {
    const called = calledBy(account);
    const base = `${bankName} ${called ?? ''}`.trim();
    const named = (end = '') =>
      end ? `${cut(base, MAX_ACCOUNT_NAME - end.length - 1)} ${end}` : cut(base, MAX_ACCOUNT_NAME);
    const number = maskIban(account.iban) ? compactOf(account.iban).slice(-4) : (account.otherId ?? '');
    const { code } = accountCurrency(account.currency);
    // The number the screen gives it.
    const rank = () => (called === undefined ? unnamedRank(account, bankAccounts) : apart(account, bankAccounts).rank);
    return { uid: account.uid, named, number, code, rank };
  });
  const alike = counted(rows.map((row) => row.named()));
  const alikeByNumber = counted(rows.map((row) => row.named(row.number)));
  const alikeByCode = counted(rows.map((row) => `${row.code} ${row.named(row.number)}`));
  const ended = rows.map((row) => {
    const name = row.named(row.number);
    const others = alikeByNumber(name) > alikeByCode(`${row.code} ${name}`);
    const end = alike(row.named()) < 2 ? '' : others ? `${row.number} ${row.code}`.trim() : row.number;
    return { ...row, end, name: row.named(end) };
  });

  const alikeAtLast = counted(ended.map(({ name }) => name));
  const names = new Map(ended.filter(({ name }) => alikeAtLast(name) < 2).map(({ uid, name }) => [uid, name]));
  const taken = new Set(names.values());
  const tied = ended.filter(({ uid }) => !names.has(uid)).map((row) => ({ ...row, rank: row.rank() }));
  // Those the screen numbers go first, so both give the same number.
  for (const { uid, named, end, name, rank } of [...tied.filter((a) => a.rank), ...tied.filter((a) => !a.rank)]) {
    let number = rank;
    let proposed = number ? named(`${end} ${number}`.trim()) : name;
    while (taken.has(proposed)) {
      number = (number ?? 1) + 1;
      proposed = named(`${end} ${number}`.trim());
    }
    names.set(uid, proposed);
    taken.add(proposed);
  }
  return names;
}

// Each account of a bank asks for its name at each render, and each name depends on all the others.
const namesOf = new WeakMap<readonly Described[], { bankName: string; names: ReadonlyMap<string, string> }>();

/**
 * The name proposed for a Wealthfolio account created for a bank account: the bank, then what it calls the account.
 * Two of the bank that would be the same end with the last four characters of their number, then with their currency if
 * it differs, else with a number: the addon cannot rename an account once created. The list is never changed in place.
 */
export function defaultAccountName(
  bankName: string,
  source: Described,
  bankAccounts: readonly Described[] = [],
): string {
  let held = namesOf.get(bankAccounts);
  if (held?.bankName !== bankName) {
    held = { bankName, names: proposedNames(bankName, bankAccounts) };
    namesOf.set(bankAccounts, held);
  }
  return held.names.get(source.uid) ?? proposedNames(bankName, [source]).get(source.uid)!;
}

/**
 * The Wealthfolio accounts a menu offers a bank account: the active ones, then the one it is linked to once that one
 * is archived, so the menu shows the link a save would keep. Its name may be gone, as the host leaves it out.
 */
export function offeredAccounts(
  accounts: ReadonlyArray<{ id: string; name: string; isActive: boolean; isArchived: boolean }>,
  linked: string | undefined,
): Array<{ id: string; name?: string }> {
  const active = accounts.filter((a) => a.isActive && !a.isArchived).map(({ id, name }) => ({ id, name }));
  if (!linked || active.some((a) => a.id === linked)) return active;
  return [...active, { id: linked, name: accounts.find((a) => a.id === linked)?.name }];
}

/** An IBAN as the screen may show it: its first and last four characters. Nothing for one too short to hide. */
export function maskIban(iban: string | undefined): string | undefined {
  const compact = (iban ?? '').replace(/\s+/g, '');
  if (compact.length <= 8) return undefined;
  return `${compact.slice(0, 4)} •••• •••• ${compact.slice(-4)}`;
}

/** A cash account for `source`, named `name` when the user typed one. */
export function buildAccountPayload(
  bankName: string,
  source: Described,
  name?: string,
  bankAccounts: readonly Described[] = [],
) {
  return {
    name: name?.trim() || defaultAccountName(bankName, source, bankAccounts),
    accountType: 'CASH',
    currency: accountCurrency(source.currency).code,
    isDefault: false,
    isActive: true,
    trackingMode: 'TRANSACTIONS',
    ...(source.iban && { accountNumber: source.iban }),
  };
}
