import {
  apiProblem,
  bankRateLimited,
  problemCause,
  sessionEnded,
  sessionUnknown,
  type FailureCause,
} from './api-problem';
import { ApiError } from './client';
import { AddonError, inLines, msg, wordingOf, type Wording } from './message';
import { listedSessions, type Connection } from './state';
import { MissingCredentialsError } from './token';

const KEY = 'eb-unclosed-consents';
// Far past what failed closings can leave: past it, the consent that ends first goes, as it closes by itself soonest.
const KEPT = 20;
// Past the minute a call may take, credentials included: the page that was closing it is gone.
const CLOSING_MS = 120_000;

/**
 * A consent the addon no longer uses, which Enable Banking did not close: its bank was removed or renewed, or its
 * session could not be kept. It stays open until `validUntil` unless a new try closes it.
 */
export interface UnclosedConsent {
  sessionId: string;
  bank: { name: string; country: string };
  validUntil: string;
  /** Enable Banking did not know the session: opened with another application, so only the user tries it again. */
  unknown?: true;
  /** When its first closing started, still to answer: a page closed meanwhile leaves it there. */
  closing?: number;
}

interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Whether the consent has closed by itself. A date that cannot be read says nothing. */
export const consentOver = (validUntil: string, now: number) => Date.parse(validUntil) <= now;

/** Whether its first closing may still be under way, in this tab or another; the clock that dated it may be ahead. */
const isClosing = ({ closing }: UnclosedConsent, now: number) =>
  closing !== undefined && Math.abs(now - closing) < CLOSING_MS;

// Every write reads the list and writes it back: one at a time in this module, or one is lost.
let tail: Promise<unknown> = Promise.resolve();

function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/** What storage holds, whatever wrote it: an entry that cannot be read is left out. */
async function read(store: Pick<Store, 'get'>): Promise<UnclosedConsent[]> {
  const raw = await store.get(KEY);
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry: unknown): UnclosedConsent[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { sessionId, bank, validUntil, unknown, closing } = entry as Record<string, unknown>;
    const { name, country } = (typeof bank === 'object' && bank !== null ? bank : {}) as Record<string, unknown>;
    if (typeof sessionId !== 'string' || !sessionId || typeof validUntil !== 'string') return [];
    if (typeof name !== 'string' || typeof country !== 'string') return [];
    return [
      {
        sessionId,
        bank: { name, country },
        validUntil,
        ...(unknown === true && { unknown }),
        ...(typeof closing === 'number' && { closing }),
      },
    ];
  });
}

const write = (store: Store, list: UnclosedConsent[]) =>
  list.length ? store.set(KEY, JSON.stringify(list)) : store.delete(KEY);

/** The consents kept whose end has not passed, the oldest first, those being closed included. Only reads. */
export async function listUnclosed(store: Pick<Store, 'get'>, now: number): Promise<UnclosedConsent[]> {
  return (await read(store)).filter((c) => !consentOver(c.validUntil, now));
}

/**
 * Keeps a consent for a new try, in place of what was kept of the same session, and says whether it did: not one
 * without a date that can be read, which could never be let go, nor when storage fails.
 */
export function keepUnclosed(store: Store, consent: UnclosedConsent, now: number): Promise<boolean> {
  const { sessionId, bank, validUntil, unknown, closing } = consent;
  if (Number.isNaN(Date.parse(validUntil))) return Promise.resolve(false);
  return queued(async () => {
    const others = (await listUnclosed(store, now)).filter((c) => c.sessionId !== sessionId);
    if (others.length >= KEPT) {
      const first = others.reduce((a, b) => (Date.parse(b.validUntil) < Date.parse(a.validUntil) ? b : a));
      others.splice(others.indexOf(first), 1);
    }
    const kept: UnclosedConsent = {
      sessionId,
      bank: { name: bank.name, country: bank.country },
      validUntil,
      ...(unknown && { unknown }),
      ...(closing !== undefined && { closing }),
    };
    await write(store, [...others, kept]);
    return true;
  }).catch(() => false);
}

/** Forgets consents, closed or given up, and returns those it held. */
export function dropUnclosed(store: Store, sessionIds: readonly string[]): Promise<UnclosedConsent[]> {
  return queued(async () => {
    const list = await read(store);
    const dropped = list.filter((c) => sessionIds.includes(c.sessionId));
    if (dropped.length) {
      await write(
        store,
        list.filter((c) => !dropped.includes(c)),
      );
    }
    return dropped;
  });
}

/** Keeps whether Enable Banking knows the session, unless it was forgotten meanwhile. */
function markUnclosed(store: Store, sessionId: string, unknown: boolean): Promise<void> {
  return queued(async () => {
    const list = await read(store);
    const found = list.find((c) => c.sessionId === sessionId);
    if (!found || (found.unknown === true) === unknown) return;
    const { unknown: _, ...known } = found;
    await write(
      store,
      list.map((c) => (c !== found ? c : unknown ? { ...known, unknown } : known)),
    );
  });
}

/**
 * What the overview tells: never a consent the bank list holds, whose removal could not be saved, nor one still being
 * closed, here or in another tab.
 */
export function shownUnclosed(
  unclosed: readonly UnclosedConsent[],
  connections: ReadonlyArray<Pick<Connection, 'sessionId'>>,
  now: number,
): UnclosedConsent[] {
  return unclosed.filter(
    (c) =>
      !consentOver(c.validUntil, now) &&
      !isClosing(c, now) &&
      !connections.some(({ sessionId }) => sessionId === c.sessionId),
  );
}

interface SessionCloser {
  deleteSession(sessionId: string): Promise<void>;
}

/** Closes a session. One Enable Banking already closed, such as one whose consent expired, is as closed as it can be. */
export async function closeSession(client: SessionCloser, sessionId: string): Promise<void> {
  try {
    await client.deleteSession(sessionId);
  } catch (e) {
    if (!sessionEnded(e)) throw e;
  }
}

export interface ClosingFailure {
  consent: UnclosedConsent;
  error: unknown;
  /** Enable Banking does not know the session. */
  unknown: boolean;
}

export interface ClosingDeps {
  store: Store;
  /** The client for one call; rejects without credentials. */
  client(): Promise<SessionCloser>;
  now(): number;
  /** Tries those Enable Banking did not know too, as the user asks. */
  unknown?: boolean;
  /** The sessions closed already, which storage may not have let go. The pass adds each one as soon as it closes. */
  over?: Set<string>;
}

export interface ClosingOutcome {
  closed: UnclosedConsent[];
  failures: ClosingFailure[];
  /** What stopped the pass outside a call to Enable Banking. */
  error?: unknown;
}

// Every other call would get the same answer. An error of the server is not one of them: it may come from one session
// alone, which would then keep the others from ever closing; nor is the rate limit of one bank.
const STOPS: readonly FailureCause[] = ['unreachable', 'hostNotApproved', 'credentials', 'rateLimit'];
const stopsAll = (error: unknown) => STOPS.includes(problemCause(error)) && !bankRateLimited(error);

/**
 * Tries each consent left open once, and forgets those that closed. The bank list is read again just before each
 * call, and nothing closes over a list that cannot be read: a consent it holds is one in use. Never rejects: `error` is
 * what stopped it then, or without credentials, beside what it closed before.
 */
export async function closeUnclosed(deps: ClosingDeps): Promise<ClosingOutcome> {
  const outcome: ClosingOutcome = { closed: [], failures: [] };
  try {
    await closeEach(deps, outcome);
  } catch (error) {
    outcome.error = error;
  }
  return outcome;
}

async function closeEach({ store, client, now, unknown, over }: ClosingDeps, { closed, failures }: ClosingOutcome) {
  const inUse = async (sessionId: string) => {
    try {
      return (await listedSessions(store)).has(sessionId);
    } catch {
      // The error may quote what storage holds, a session id included.
      throw new AddonError(msg('unclosed.banksUnread'));
    }
  };
  for (const { sessionId } of await listUnclosed(store, now())) {
    if (over?.has(sessionId)) continue;
    const current = async () => {
      const consent = (await listUnclosed(store, now())).find((c) => c.sessionId === sessionId);
      return consent && (unknown || !consent.unknown) && !isClosing(consent, now()) ? consent : undefined;
    };
    if (!(await current())) continue;
    const session = await client();
    const consent = await current();
    if (!consent || (await inUse(sessionId))) continue;
    try {
      await closeSession(session, sessionId);
    } catch (error) {
      const stops = stopsAll(error);
      const lost = sessionUnknown(error);
      failures.push({ consent, error, unknown: lost });
      if (stops) break;
      await markUnclosed(store, sessionId, lost).catch(() => undefined);
      continue;
    }
    over?.add(sessionId);
    // One no longer there was told by the tab that closed it, or given up. One storage keeps is the caller's to remember.
    const dropped = await dropUnclosed(store, [sessionId]).catch(() => [consent]);
    closed.push(...dropped);
  }
}

/**
 * What `word` says of a closing that failed, but never an answer that names the session, whose id is as good as a
 * secret: its status alone.
 */
export function closingError(
  error: unknown,
  sessionId: string,
  word: (error: unknown) => Wording = wordingOf,
): Wording {
  return error instanceof ApiError && error.apiMessage.toLowerCase().includes(sessionId.toLowerCase())
    ? msg('errors.apiNoDetail', { status: error.status })
    : word(error);
}

/**
 * Why a try the user asked for left consents open: the cause that stopped it, or one line for each bank. Nothing of an
 * unknown session, as its own line says it, nor of missing credentials, a state the overview tells.
 */
export function closingProblem({ failures, error }: Pick<ClosingOutcome, 'failures' | 'error'>): Wording | undefined {
  const lines = failures
    .filter((f) => !f.unknown)
    .map(({ consent: { bank, sessionId }, error }): Wording => {
      const problem = closingError(error, sessionId, (e) => apiProblem(e, 'other'));
      return stopsAll(error) ? problem : msg('errors.forBank', { bank: bank.name, error: problem });
    });
  if (error !== undefined && !(error instanceof MissingCredentialsError)) lines.push(wordingOf(error));
  return lines.length > 1 ? msg('unclosed.problems', { problems: inLines(lines) }) : lines[0];
}
