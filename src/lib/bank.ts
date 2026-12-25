import { accountCurrency, accountLabel, isUnnamed } from './accounts';
import { FAILURE_CAUSES, type FailureCause } from './api-problem';
import { calendarDate, span } from './formatting';
import { msg, type Wording } from './message';
import { isReadable } from './session-accounts';
import {
  accountState,
  type AccountResult,
  type Connection,
  type CredentialsVerdict,
  type LinkedAccount,
  type StoredFailure,
} from './state';

// The user picks a bank's color, so these are data, not theme colors. A badge is tinted: the color on a
// faint fill of itself. The dark theme takes the color lightened here, in sRGB, rather than by color-mix
// in the stylesheet, so the swatch, the badge and the tests agree on one value.
export const BANK_COLORS = ['#669128', '#2b88db', '#b57728', '#f14536', '#ab5fef', '#848484', '#10938f', '#b2005e'];

// Up to 2.x the palette was dark, and a bank keeps the color stored then: it is read as its new color.
const LEGACY_COLORS = new Map([
  ['#35500a', '#669128'],
  ['#234e78', '#2b88db'],
  ['#7a4a00', '#b57728'],
  ['#8a1c14', '#f14536'],
  ['#5a3a7a', '#ab5fef'],
  ['#151515', '#848484'],
]);

const HEX = /^#[0-9a-f]{6}$/;

/** The color a stored value stands for: an older palette color reads as its new one. */
export function bankColor(stored: string): string {
  const color = stored.toLowerCase();
  return LEGACY_COLORS.get(color) ?? color;
}

/** The color mixed with a share of white (255) or black (0), channel by channel in sRGB. */
const mixed = (hex: string, toward: 0 | 255, share: number) =>
  '#' +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + toward * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

/** The color mixed with 35% white. */
export const lighten = (hex: string) => mixed(hex, 255, 0.35);

export interface BankTint {
  ink: string;
  fill: string;
  inkDark: string;
  fillDark: string;
  text: string;
  textDark: string;
}

/**
 * The initials and fill of a badge: the color at 12% in light, the lightened color at 18% in dark. `text`: the words
 * of a label on that fill, darker in light and lighter in dark than the initials, to stay readable at a small size.
 */
export function bankTint(stored: string): BankTint {
  const color = bankColor(stored);
  const ink = HEX.test(color) ? color : BANK_COLORS[0];
  const inkDark = lighten(ink);
  return {
    ink,
    fill: `${ink}1F`,
    inkDark,
    fillDark: `${inkDark}2E`,
    text: mixed(ink, 0, 0.35),
    textDark: mixed(ink, 255, 0.6),
  };
}

/** What a screen reader says for a bank color; a color from elsewhere is shown as stored. */
export function colorName(color: string): Wording {
  switch (bankColor(color)) {
    case '#669128':
      return msg('manageBank.colors.olive');
    case '#2b88db':
      return msg('manageBank.colors.blue');
    case '#b57728':
      return msg('manageBank.colors.brown');
    case '#f14536':
      return msg('manageBank.colors.red');
    case '#ab5fef':
      return msg('manageBank.colors.purple');
    case '#848484':
      return msg('manageBank.colors.gray');
    case '#10938f':
      return msg('manageBank.colors.teal');
    case '#b2005e':
      return msg('manageBank.colors.raspberry');
    default:
      return color;
  }
}

const DAY_MS = 86_400_000;
const FILLER_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'of', 'the', 'and', 'et']);
const SOON_DAYS = 15;

export function bankInitials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w && !FILLER_WORDS.has(w.toLowerCase()));
  const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? name).slice(0, 2);
  return initials.toUpperCase();
}

export const defaultBankColor = (index: number) => BANK_COLORS[index % BANK_COLORS.length];

/**
 * The color a bank shows: the one stored, else the default of its place in the list. A connection saved
 * before colors were stored at sign-in has none, and its color is never written for it.
 */
export const connectionColor = (connection: Pick<Connection, 'color'>, index: number) =>
  bankColor(connection.color ?? defaultBankColor(index));

/**
 * What removing a bank keeps and stops: the transactions imported into the accounts the addon reads, and its
 * linked accounts, paused ones included. An account left out of imports counts in neither.
 */
export function removalSummary(
  connection: Connection,
  stats: Readonly<Record<string, { imported: number } | undefined>>,
): { kept: number; syncing: number } {
  const read = connection.accounts.filter((a) => accountState(a) !== 'ignored');
  return {
    kept: read.reduce((n, a) => n + (stats[a.uid]?.imported ?? 0), 0),
    syncing: read.filter((a) => accountState(a) === 'linked').length,
  };
}

export function setBankColor(connections: Connection[], sessionId: string, color: string): Connection[] {
  return connections.map((c) => (c.sessionId === sessionId ? { ...c, color } : c));
}

/**
 * Changes an account's settings. Once it feeds another Wealthfolio account, it is an account never synced: that one
 * received nothing yet, and the last sync shown would be the former one's.
 */
export function updateAccount(
  connections: Connection[],
  sessionId: string,
  uid: string,
  patch: Partial<Pick<LinkedAccount, 'accountId' | 'syncEnabled' | 'importFrom'>>,
): Connection[] {
  return changeAccount(connections, sessionId, uid, (a) => {
    const next = { ...a, ...patch };
    // A link brings an account left out of imports back in.
    if (patch.accountId) delete next.ignored;
    if (patch.accountId && patch.accountId !== a.accountId) {
      delete next.lastSyncedOn;
      delete next.lastSyncedAt;
    }
    return next;
  });
}

const linkedAccounts = (connections: readonly Connection[]) =>
  connections.flatMap((c) => c.accounts).filter((a) => accountState(a) === 'linked');

/** Whether accounts are linked and the user paused every one of them: no sync has anything to do. */
export function allPaused(connections: readonly Connection[]): boolean {
  const linked = linkedAccounts(connections);
  return linked.length > 0 && linked.every((a) => a.syncEnabled === false);
}

/** Lifts the pause of every linked account, only while all are paused: another tab may have resumed the one to sync. */
export function resumeAll(connections: Connection[]): Connection[] {
  if (!allPaused(connections)) return connections;
  return connections.map((c) => ({
    ...c,
    accounts: c.accounts.map((a) => (accountState(a) === 'linked' ? { ...a, syncEnabled: true } : a)),
  }));
}

/**
 * Leaves an account out of imports: it forgets the link, the sync settings and the last results, so an older
 * version sees an account to link and imports nothing. The start date stays, so a new link does not import what
 * the user had left out. What was imported stays in Wealthfolio.
 */
export function ignoreAccount(connections: Connection[], sessionId: string, uid: string): Connection[] {
  return changeAccount(connections, sessionId, uid, (a) => {
    const next: LinkedAccount = { ...a, ignored: true };
    (['accountId', 'syncEnabled', 'lastSyncedOn', 'lastSyncedAt', 'lastResult', 'credentialsVerdict'] as const).forEach(
      (key) => delete next[key],
    );
    return next;
  });
}

function changeAccount(
  connections: Connection[],
  sessionId: string,
  uid: string,
  change: (account: LinkedAccount) => LinkedAccount,
): Connection[] {
  return connections.map((c) =>
    c.sessionId === sessionId ? { ...c, accounts: c.accounts.map((a) => (a.uid === uid ? change(a) : a)) } : c,
  );
}

export const removeConnection = (connections: Connection[], sessionId: string) =>
  connections.filter((c) => c.sessionId !== sessionId);

/** Days left until the consent ends, a started day counted whole: none only once it has ended. */
export const daysLeft = (validUntil: string, now: number) =>
  Math.max(0, Math.ceil((Date.parse(validUntil) - now) / DAY_MS));

/** Whether a consent has ended: the bank serves none of its accounts any more. */
export const consentEnded = (connection: Pick<Connection, 'validUntil'>, now: number) =>
  daysLeft(connection.validUntil, now) === 0;

/**
 * Why the auto sync waits, whatever its schedule: no bank connected, or every consent ended. The overview shows
 * the same pause, and the auto sync then runs nothing and records nothing.
 */
export function autoSyncPause(connections: Connection[], now: number): 'noBank' | 'expired' | undefined {
  if (!connections.length) return 'noBank';
  return connections.every((c) => consentEnded(c, now)) ? 'expired' : undefined;
}

export function consentTone(days: number): 'ok' | 'soon' | 'expired' {
  if (days <= 0) return 'expired';
  return days < SOON_DAYS ? 'soon' : 'ok';
}

/** How long ago, formatted where shown: compute it at each render, never store it. */
export function timeAgo(timestamp: number | undefined, now: number): Wording {
  if (timestamp === undefined) return msg('time.never');
  if (now - timestamp < 60_000) return msg('time.justNow');
  return span(timestamp - now);
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

// Being left out of imports goes over like a link: only when the match is sure, else the account comes to link.
// What the syncs learned of the credentials goes over too: they do not depend on the consent.
const CARRIED = [
  'accountId',
  'syncEnabled',
  'importFrom',
  'lastSyncedOn',
  'lastSyncedAt',
  'ignored',
  'credentialsVerdict',
] as const;

export const sameBank = (a: Connection['aspsp'], b: Connection['aspsp']) =>
  a.name === b.name && a.country === b.country;

/**
 * Whether two accounts stand for one across a renewal: the same IBAN when both have one, else the same name. An
 * account without a name is never matched by it: two such accounts, even alone on each side, may be two different
 * ones, and a link must never go to the wrong one.
 */
const sameAccount = (a: LinkedAccount, b: LinkedAccount) =>
  a.iban && b.iban ? a.iban === b.iban : !isUnnamed(a) && !isUnnamed(b) && a.name === b.name;

/** Whether `a` may be `b`, though nothing says so: without both IBANs, an account without a name may be any. */
const maybeSame = (a: LinkedAccount, b: LinkedAccount) =>
  sameAccount(a, b) || (!(a.iban && b.iban) && (isUnnamed(a) || isUnnamed(b)));

/**
 * The old account each renewed one takes over from: only a match that is unique on both sides, as a wrong one
 * would import a bank account into another's Wealthfolio account. IBANs pair first, so an account without one
 * does not make its namesake that has one ambiguous. An IBAN found on both sides never falls back to the name.
 * Only when the IBAN or the name is ambiguous does the currency tell accounts apart, such as the pockets a bank
 * shows for each currency of one multi-currency account; the same currency, or none (XXX included), stays
 * ambiguous.
 */
export function renewalMatches(
  before: readonly LinkedAccount[],
  after: readonly LinkedAccount[],
): Map<LinkedAccount, LinkedAccount> {
  const matches = new Map<LinkedAccount, LinkedAccount>();
  const sameIban = (a: LinkedAccount, b: LinkedAccount) => !!a.iban && a.iban === b.iban;
  const pair = (olds: readonly LinkedAccount[], news: readonly LinkedAccount[], same: typeof sameAccount) => {
    const unique = (a: LinkedAccount, test: typeof sameAccount) => {
      const candidates = olds.filter((o) => test(o, a));
      return candidates.length === 1 && news.filter((n) => test(candidates[0], n)).length === 1
        ? candidates[0]
        : undefined;
    };
    const sameCurrency = (a: LinkedAccount, b: LinkedAccount) =>
      same(a, b) && !accountCurrency(a.currency).assumed && a.currency === b.currency;
    news.forEach((a) => {
      const old = unique(a, same) ?? unique(a, sameCurrency);
      if (old) matches.set(a, old);
    });
  };
  pair(before, after, sameIban);
  pair(
    before.filter((o) => !after.some((a) => sameIban(o, a))),
    after.filter((a) => !before.some((o) => sameIban(o, a))),
    sameAccount,
  );
  return matches;
}

/**
 * The list with the bank just connected, in place of its former consent if it had one. The accounts that cannot be read
 * are left out, but only once matched: one of them may be the account its namesake would otherwise pass for.
 */
export function renewConnection(connections: Connection[], fresh: Connection): Connection[] {
  const old = connections.find((c) => sameBank(c.aspsp, fresh.aspsp));
  const readable = fresh.accounts.filter(isReadable);
  if (!old) return [...connections, { ...fresh, accounts: readable }];

  const matches = renewalMatches(old.accounts, fresh.accounts);
  const merged: Connection = {
    ...fresh,
    color: old.color ?? fresh.color,
    accounts: readable.map((a) => {
      const previous = matches.get(a);
      if (!previous) return a;
      const carried: Partial<LinkedAccount> = {};
      CARRIED.forEach((key) => {
        if (previous[key] !== undefined) Object.assign(carried, { [key]: previous[key] });
      });
      // A failure most likely came from the old consent: the new one has not been tried yet.
      const result: unknown = previous.lastResult;
      if (isObject(result) && typeof result.imported === 'number') carried.lastResult = previous.lastResult;
      return { ...a, ...carried };
    }),
  };
  return connections.map((c) => (c === old ? merged : c));
}

/**
 * The linked accounts of `before` that the renewed consent no longer provides: no account of `after` is them, nor
 * may be them. One that an account to link may be is not gone: it waits for the user.
 */
export const lostAtRenewal = (before: Connection, after: Connection): LinkedAccount[] =>
  before.accounts.filter(
    (old) => accountState(old) === 'linked' && !after.accounts.some((fresh) => maybeSame(fresh, old)),
  );

/**
 * The account's last result, if it holds for the Wealthfolio account linked now: a result kept for an earlier
 * link is ignored, and so is a failure older than the last success. Checks the shape, since storage may hold what another version wrote, and reads a cause it does
 * not know as `other`.
 */
export function lastResultOf(account: LinkedAccount): AccountResult | undefined {
  const stored: unknown = account.lastResult;
  if (!isObject(stored) || !account.accountId) return undefined;
  const { at, accountId, imported, refused, failure } = stored;
  if (typeof at !== 'number' || accountId !== account.accountId) return undefined;
  const sent = typeof stored.sentAt === 'number' ? { sentAt: stored.sentAt } : {};
  if (typeof imported === 'number') {
    return { at, ...sent, accountId, imported, ...(typeof refused === 'number' && refused > 0 && { refused }) };
  }
  // A success came since, recorded by a version that does not write results: the failure is over.
  if (!isObject(failure) || (account.lastSyncedAt ?? 0) > at) return undefined;
  const { cause, status, apiMessage } = failure;
  const known: StoredFailure = {
    cause: FAILURE_CAUSES.includes(cause as FailureCause) ? (cause as FailureCause) : 'other',
  };
  if (typeof status === 'number') {
    known.status = status;
    if (typeof apiMessage === 'string' && apiMessage.trim()) known.apiMessage = apiMessage;
  }
  return { at, ...sent, accountId, failure: known };
}

/** What the account's syncs learned of the credentials, as another version may have written it: numbers only. */
export function credentialsVerdictOf(account: LinkedAccount): CredentialsVerdict {
  const stored: unknown = account.credentialsVerdict;
  if (!isObject(stored)) return {};
  const { accepted, refusedAt } = stored;
  return {
    ...(isObject(accepted) &&
      typeof accepted.sentAt === 'number' &&
      typeof accepted.at === 'number' && { accepted: { sentAt: accepted.sentAt, at: accepted.at } }),
    ...(typeof refusedAt === 'number' && { refusedAt }),
  };
}

/**
 * Whether Enable Banking accepted the credentials of this result's request: a success, or an answer about the consent,
 * the bank or the period, which it gives only past them, and transactions Wealthfolio then refused. A failure with no
 * answer, or a limit it may set before reading them, tells nothing.
 */
export const credentialsAccepted = (result: AccountResult) =>
  'imported' in result ||
  result.failure.cause === 'rejected' ||
  (result.failure.status !== undefined && ['consent', 'bank', 'period'].includes(result.failure.cause));

/** When the request of a result went out: what it says of the credentials holds from then. */
export const sentAtOf = (result: AccountResult) => result.sentAt ?? result.at;

export interface Successor {
  connection?: Connection;
  account?: LinkedAccount;
}

/**
 * What took over from `gone`, a bank whose session left the list, and from its account `uid`: the same bank
 * renewed, and the one account that is the same bank account. The IBAN says so when both have one, whatever
 * link another tab set; without one, the name and the link must both match, as a link can change and be
 * shared, and an account without a name is never found by it. No connection once the bank was removed, no
 * account when none or several match.
 */
export function successor(connections: Connection[], gone: Connection, uid?: string): Successor {
  const connection = connections.find((c) => sameBank(c.aspsp, gone.aspsp));
  const account = gone.accounts.find((a) => a.uid === uid);
  if (!connection || !account) return { connection, account: undefined };
  const byIban = connection.accounts.filter((a) => account.iban && a.iban === account.iban);
  const heirs = byIban.length
    ? byIban
    : connection.accounts.filter((a) => sameAccount(a, account) && a.accountId === account.accountId);
  return { connection, account: heirs.length === 1 ? heirs[0] : undefined };
}

/**
 * Why a change on `gone` was not made, or why the dialog showing it moved: `created` names the Wealthfolio
 * account a "create and link" made before the bank changed.
 */
export function goneNotice(
  gone: Connection,
  next: Successor,
  { uid, created }: { uid?: string; created?: string } = {},
) {
  const bank = gone.aspsp.name;
  if (created) return msg('changedElsewhere.createdUnlinked', { account: created, bank });
  if (!next.connection) return msg('changedElsewhere.removed', { bank });
  const account = gone.accounts.find((a) => a.uid === uid);
  // `successor` finds none when several could be it, its link changed or it has no name: it is gone only if
  // nothing there may be it.
  if (account && !next.account && !next.connection.accounts.some((a) => maybeSame(a, account)))
    return msg('changedElsewhere.accountGone', { account: accountLabel(account, gone.accounts), bank });
  return msg('changedElsewhere.renewed', { bank });
}

type Synced = Array<Pick<LinkedAccount, 'lastSyncedAt' | 'lastSyncedOn'>>;

/** The latest sync of the accounts: a timestamp, else the date older versions saved. */
export function lastSync(accounts: Synced): { at: number } | { on: string } | null {
  const at = Math.max(0, ...accounts.map((a) => a.lastSyncedAt ?? 0));
  if (at) return { at };
  const on = accounts
    .map((a) => a.lastSyncedOn)
    .filter((d): d is string => !!d)
    .sort()
    .pop();
  return on ? { on } : null;
}

/** When the accounts last synced, as a value under a "Last sync" label. */
export function syncLabel(accounts: Synced, now: number): Wording {
  const last = lastSync(accounts);
  if (!last) return msg('time.never');
  return 'at' in last ? timeAgo(last.at, now) : msg('time.on', { date: calendarDate(last.on) });
}
