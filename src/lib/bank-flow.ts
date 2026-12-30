import { parseCallback } from './auth-callback';
import { consentEnded, lostAtRenewal, sameBank } from './bank';
import type { Aspsp } from './client';
import { andList, msg, type Message } from './message';
import { consentFailed, sentences } from './overview';
import { pasteAllowed, type ReturnMode } from './navigation';
import { RECENT_MS, type PendingAspsp, type PendingSignIn } from './pending';
import { endCount, endSentence, type Ending } from './setup-end';
import type { GuideScreen } from './setup-guide';
import { accountState, type Connection, type LinkedAccount } from './state';

/**
 * The page the addon shows: `opening` until what is saved tells whether the setup guide or the overview opens. Add a
 * bank and Renew are the two pages of a bank sign-in.
 */
export type View = 'opening' | 'guide' | 'overview' | 'add' | 'renew' | 'entries' | 'settings';

/** A bank as a sign-in knows it: its name, its country and, once read, the longest consent it allows. */
export type FlowBank = Pick<Aspsp, 'name' | 'country' | 'maximum_consent_validity'>;

/**
 * Where a sign-in stands on Add a bank or Renew: choosing a bank (Add a bank only); a sign-in on screen, waiting
 * for the bank, to paste or refused; the bank's answer read and its session opening, its bank not known yet while
 * an answer read on load is being looked up; the accounts the bank sent, to link (Add a bank only); or a stop
 * after the answer: no account sent, the bank not saved, or an answer Enable Banking no longer accepts.
 * `renewal`: the bank was connected already, so choosing another one makes no sense there.
 */
export type Flow =
  | { step: 'choose' }
  | { step: 'signIn' }
  | { step: 'connecting'; bank?: FlowBank }
  | { step: 'accounts'; sessionId: string }
  | StopFlow;

/** A bank of Enable Banking's list that is connected already. */
export interface BankAccess {
  connection: Connection;
  /** Its place in the list, which gives a connection without a stored color its default one. */
  index: number;
  /** Its consent has ended, or a sync found it expired or revoked before its end date: only a renewal helps. */
  renew: boolean;
}

/**
 * The connection of `bank`, if it is connected: one access per bank, so Add a bank opens or renews that one rather
 * than connect again. The first when an older list holds two, as it is the one a renewal replaces.
 */
export function bankAccess(connections: Connection[], bank: FlowBank, now: number): BankAccess | undefined {
  const index = connections.findIndex((c) => sameBank(c.aspsp, bank));
  if (index < 0) return undefined;
  const connection = connections[index];
  return { connection, index, renew: consentEnded(connection, now) || consentFailed(connection, now) };
}

/** The bank to go on with in the setup guide: the last one with accounts to link, else the last one connected. */
export const bankToResume = (connections: readonly Connection[]): Connection | undefined =>
  connections.filter((c) => c.accounts.some((a) => accountState(a) === 'toLink')).at(-1) ?? connections.at(-1);

/** Why the choice of a connected bank opens no sign-in. The setup guide, open, leads to its accounts itself. */
export function accessNote({ connection, renew }: BankAccess, guide: boolean): Message {
  const params = { bank: connection.aspsp.name };
  if (renew) return sentences(msg('addBank.choice.connectedEnded', params), msg('overview.consent.failedNote'));
  if (!guide) return msg('addBank.choice.connectedNote', params);
  const states = connection.accounts.map(accountState);
  const toLink = states.filter((s) => s === 'toLink').length;
  if (toLink) return msg('guide.bank.toLink', { ...params, count: toLink });
  return states.includes('linked') ? msg('guide.bank.linked', params) : msg('guide.bank.notImported', params);
}

/**
 * Where the bank sign-in stands: waiting on the host, opened in the browser, left to copy and paste,
 * or refused by the bank, which ends it: only a new sign-in can follow.
 */
export type AuthStatus = 'waiting' | 'opened' | 'manual' | 'refused';

/**
 * The wait for `bank`, from the sign-in the hook shows. One still starting has neither link nor status yet: those the
 * hook holds are of a sign-in to another bank (`own`). `waiting`: an answer may come without the user; `stopped`: none
 * will, and nothing can be pasted, so only a new sign-in can follow.
 */
export function waitOf(signIn: {
  bank: FlowBank;
  shown: FlowBank | undefined;
  status: AuthStatus | undefined;
  link: string | undefined;
  mode: ReturnMode | undefined;
}) {
  const own = !signIn.shown || sameBank(signIn.shown, signIn.bank);
  const status = own ? signIn.status : undefined;
  const link = own ? signIn.link : undefined;
  const paste = pasteAllowed(signIn.mode);
  const stopped = !!link && !paste && status !== 'waiting';
  const waiting = !stopped && (!link || status === 'waiting' || status === 'opened');
  return { own, link, status, paste, waiting, stopped };
}

/** A stop after the bank's answer, shown on the page of its sign-in. */
export type StopFlow = { step: 'noAccounts' | 'unreadable' | 'notSaved' | 'spent'; bank: FlowBank; renewal: boolean };

/**
 * The step the addon opens on: the bank's answer in its address shows at once, before its session opens, so the
 * overview never shows in between; the wheel alone until its sign-in tells the bank, and so the page.
 */
export function initialFlow(search: string): Flow {
  return parseCallback(search) ? { step: 'connecting' } : { step: 'choose' };
}

/** What a stop after the answer is titled, on its page or in a toast when that page cannot show it. */
export function stopTitle({ step, bank }: StopFlow): Message {
  const params = { bank: bank.name };
  if (step === 'noAccounts') return msg('addBank.noAccounts.title', params);
  if (step === 'unreadable') return msg('addBank.unreadable.title', params);
  if (step === 'notSaved') return msg('addBank.notSaved.title', params);
  return msg('addBank.spent.title', params);
}

/** What the bank's answer became, as far as where the user goes next is concerned. */
export type Answer =
  | { kind: 'renewed' }
  | { kind: 'connected'; sessionId: string }
  | { kind: 'stopped'; flow: StopFlow }
  /** A refusal, its sign-in renewing a bank already listed or not. */
  | { kind: 'stopped'; flow: { step: 'signIn' }; renewal?: boolean };

/** Where the user is when an answer lands: the page, its step, and whether a sign-in of that page is starting. */
export interface Screen {
  view: View;
  flow: Flow;
  starting: boolean;
  /** Where the setup guide goes on from its bank, while it is open. */
  guide?: GuideScreen | 'overview';
}

/** Where an answer takes the user, or nowhere: what is on screen stays, and the answer is told otherwise. */
export type Landing = { view: 'overview' | 'add' | 'renew' | 'guide'; flow: Flow } | { stay: true };

/**
 * Where an answer takes the user, the same whichever tab got it. A renewal lands on the overview, which tells it, or
 * goes on in the setup guide, on its import (`guide`) once an account is linked; a new bank on its found accounts;
 * a stop or a refusal on the page of its sign-in, Renew for a bank already listed. Found accounts on screen are never
 * replaced, nor a sign-in still starting on the page on screen by a renewal, a stop or a refusal: the user stays, and
 * the overview or a toast tells the rest. They stay on Settings and on the guide's own steps too, where leaving would
 * lose a key or an address not saved yet.
 */
export function answerLanding(answer: Answer, { view, flow, starting, guide }: Screen): Landing {
  if (view === 'settings' || view === 'guide') return { stay: true };
  const found = view === 'add' && flow.step === 'accounts';
  if (answer.kind === 'renewed') {
    if (found || starting) return { stay: true };
    const next = guide === 4 ? 'guide' : guide === 3 ? 'add' : 'overview';
    return { view: next, flow: { step: 'choose' } };
  }
  if (answer.kind === 'connected') {
    if (found && flow.sessionId !== answer.sessionId) return { stay: true };
    return { view: 'add', flow: { step: 'accounts', sessionId: answer.sessionId } };
  }
  if (found || starting) return { stay: true };
  const renewal = 'renewal' in answer.flow ? answer.flow.renewal : 'renewal' in answer && answer.renewal === true;
  return { view: renewal ? 'renew' : 'add', flow: answer.flow };
}

/**
 * The sign-ins the overview tells waiting for their bank: those of the last day, but the ones this tab still
 * shows or starts on their page, and the ones whose bank has a consent that started since, which a later sign-in
 * opened.
 */
export function waitingSignIns(
  pending: readonly PendingSignIn[],
  { now, connections, started }: { now: number; connections: readonly Connection[]; started: ReadonlySet<string> },
): PendingSignIn[] {
  return pending.filter(({ state, at, bank }) => {
    if (now - at > RECENT_MS || started.has(state)) return false;
    return !connections.some((c) => sameBank(c.aspsp, bank) && Date.parse(c.consentStart ?? '') >= at);
  });
}

/** The banks of the sign-ins waiting, each once, the newest first, with the consent length its sign-in asked. */
export function pendingBanks(waiting: readonly PendingSignIn[]): PendingAspsp[] {
  return waiting.reduce<PendingAspsp[]>(
    (banks, { bank }) => (banks.some((b) => sameBank(b, bank)) ? banks : [...banks, bank]),
    [],
  );
}

/** The overview's sentence for the sign-ins waiting: their banks, in one list. */
export function pendingNote(waiting: readonly PendingSignIn[]): Message {
  const banks = pendingBanks(waiting);
  return msg('pending.waiting', { count: banks.length, banks: andList(banks.map((b) => b.name)) });
}

/**
 * What a sign-in that just ended brought, as the overview tells it once: a new bank and its accounts, or a renewal,
 * with the accounts it brings to link and the linked ones the bank no longer provides.
 */
export type SignInArrival =
  | { kind: 'connected'; sessionId: string; bank: string; linked: number; toLink: number }
  | { kind: 'renewed'; sessionId: string; bank: string; linked: number; toLink: number; lost: LinkedAccount[] };

/**
 * What the band tells once in place of the last sync: a sign-in, the end of the setup guide where nothing moves, or
 * what a guide reopened imported, finished after a partial failure.
 */
export type Arrival = SignInArrival | { kind: 'ready'; ending: Ending } | { kind: 'imported'; ending: Ending };

const count = (connection: Connection, state: 'linked' | 'toLink') =>
  connection.accounts.filter((a) => accountState(a) === state).length;

/** A new bank as the list holds it now: once its found accounts are saved, what was linked and what is left. */
export const linkedArrival = (connection: Connection): SignInArrival => ({
  kind: 'connected',
  sessionId: connection.sessionId,
  bank: connection.aspsp.name,
  linked: count(connection, 'linked'),
  toLink: count(connection, 'toLink'),
});

/**
 * What the session `sessionId`, just written, brought: a renewal when `previous`, the list before it was written,
 * held the same bank under another session, or when the sign-in is known to be one (`renewal`), as when another
 * tab wrote it and a read already showed it here; else a new bank. Nothing for a session the list does not hold.
 */
export function arrivalOf(
  previous: Connection[],
  list: Connection[],
  sessionId: string,
  renewal = false,
): SignInArrival | undefined {
  const fresh = list.find((c) => c.sessionId === sessionId);
  if (!fresh) return undefined;
  const before = previous.find((c) => c.sessionId !== sessionId && sameBank(c.aspsp, fresh.aspsp));
  if (!before && !renewal) return linkedArrival(fresh);
  return {
    kind: 'renewed',
    sessionId,
    bank: fresh.aspsp.name,
    linked: count(fresh, 'linked'),
    toLink: count(fresh, 'toLink'),
    lost: before ? lostAtRenewal(before, fresh) : [],
  };
}

/**
 * What a sign-in brought, counted again on the list as it is now: accounts linked or left out since, from Manage
 * bank or another tab, change what is left to link. The same arrival while nothing changed; none once its session
 * left the list.
 */
export function arrivalNow(arrival: SignInArrival, list: Connection[]): SignInArrival | undefined;
export function arrivalNow(arrival: Arrival, list: Connection[]): Arrival | undefined;
export function arrivalNow(arrival: Arrival, list: Connection[]): Arrival | undefined {
  if (arrival.kind === 'ready' || arrival.kind === 'imported') return list.length ? arrival : undefined;
  const fresh = list.find((c) => c.sessionId === arrival.sessionId);
  if (!fresh) return undefined;
  const linked = count(fresh, 'linked');
  const toLink = count(fresh, 'toLink');
  if (linked === arrival.linked && toLink === arrival.toLink) return arrival;
  return { ...arrival, linked, toLink };
}

/**
 * The band's sentence once a sign-in, or the setup guide, ends: what is still to link comes first, as it is what to do
 * next. `format`: a whole number in the user's format.
 */
export function arrivalNote(arrival: Arrival, format: (n: number) => string = String): Message {
  if (arrival.kind === 'ready') return endSentence(arrival.ending, format(arrival.ending.total));
  if (arrival.kind === 'imported') return endCount(arrival.ending, format(arrival.ending.total));
  const { bank } = arrival;
  if (arrival.kind === 'connected') {
    return arrival.toLink
      ? msg('arrival.connectedToLink', { bank, count: arrival.toLink })
      : msg('arrival.connected', { bank, count: arrival.linked });
  }
  const lost = arrival.lost.length;
  const first = arrival.toLink
    ? msg('arrival.renewedToLink', { bank, count: arrival.toLink })
    : lost || !arrival.linked
      ? msg('arrival.renewedOnly', { bank })
      : msg('arrival.renewed', { bank });
  return sentences(first, lost ? msg('arrival.lost', { count: lost }) : undefined);
}
