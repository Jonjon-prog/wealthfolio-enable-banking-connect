import { parseCallback } from './auth-callback';
import { lostAtRenewal, sameBank } from './bank';
import type { Aspsp } from './client';
import { msg, type Message } from './message';
import { sentences } from './overview';
import { accountState, type Connection, type LinkedAccount } from './state';

/** A bank as a sign-in knows it: its name, its country and, once read, the longest consent it allows. */
export type FlowBank = Pick<Aspsp, 'name' | 'country' | 'maximum_consent_validity'>;

/**
 * Where Add a bank stands: choosing a bank; a sign-in on screen, waiting for the bank, to paste or refused; the
 * bank's answer read and its session opening; the accounts the bank sent, to link; or a stop after the answer: no
 * account sent, or the bank not saved. `renewal`: the bank was connected already, so choosing another one makes
 * no sense there.
 */
export type Flow =
  | { step: 'choose' }
  | { step: 'signIn' }
  | { step: 'connecting' }
  | { step: 'accounts'; sessionId: string }
  | { step: 'noAccounts'; bank: FlowBank; renewal: boolean }
  | { step: 'notSaved'; bank: FlowBank; renewal: boolean };

/**
 * The step the addon opens on: the bank's answer in its address shows on Add a bank at once, before its session
 * opens, so the overview never shows in between.
 */
export function initialFlow(search: string): Flow {
  const callback = parseCallback(search);
  if (!callback) return { step: 'choose' };
  return 'error' in callback ? { step: 'signIn' } : { step: 'connecting' };
}

/**
 * What a sign-in that just ended brought, as the overview tells it once: a new bank and its accounts, or a renewal,
 * with the accounts it brings to link and the linked ones the bank no longer provides.
 */
export type Arrival =
  | { kind: 'connected'; sessionId: string; bank: string; linked: number; toLink: number }
  | { kind: 'renewed'; sessionId: string; bank: string; linked: number; toLink: number; lost: LinkedAccount[] };

const count = (connection: Connection, state: 'linked' | 'toLink') =>
  connection.accounts.filter((a) => accountState(a) === state).length;

/** A new bank as the list holds it now: once its found accounts are saved, what was linked and what is left. */
export const linkedArrival = (connection: Connection): Arrival => ({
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
): Arrival | undefined {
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
export function arrivalNow(arrival: Arrival, list: Connection[]): Arrival | undefined {
  const fresh = list.find((c) => c.sessionId === arrival.sessionId);
  if (!fresh) return undefined;
  const linked = count(fresh, 'linked');
  const toLink = count(fresh, 'toLink');
  if (linked === arrival.linked && toLink === arrival.toLink) return arrival;
  return { ...arrival, linked, toLink };
}

/** The band's sentence once a sign-in ends: what is still to link comes first, as it is what to do next. */
export function arrivalNote(arrival: Arrival): Message {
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
