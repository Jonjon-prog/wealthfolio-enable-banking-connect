import type { Refusal } from './auth-callback';
import { ApiError } from './client';
import { AddonError, msg } from './message';

const KEY_PREFIX = 'eb-pending:';
// Storage cannot list its keys: the pending sign-ins are found again through this list of `{ state, at }`.
const INDEX_KEY = 'eb-pending-index';
const CONNECTED_KEY = 'eb-connected';
const REFUSED_KEY = 'eb-refused';
const CANCELED_KEY = 'eb-canceled';
// Several are kept, so a later sign-in does not hide an earlier one, in one key, so nothing piles up.
const KEPT = 10;
const DAY_MS = 86_400_000;
// Enable Banking gives no lifetime for a sign-in link or its code, and a bank sign-in takes minutes: a week is
// far past any answer still to come.
const MAX_AGE_MS = 7 * DAY_MS;
// Another tab may still wait for a sign-in this young: it is never dropped to keep the count. The overview tells
// one left waiting for as long.
export const RECENT_MS = DAY_MS;

/** The bank a sign-in was started with, kept under its state until the bank answers. */
export interface PendingAspsp {
  name: string;
  country: string;
  /** In seconds, as Enable Banking lists it, so a new sign-in with the same bank asks for the same length. */
  maximum_consent_validity?: number;
}

interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

interface IndexEntry {
  state: string;
  at: number;
  /** The bank answered it for good, a refusal: its bank is kept, for a new sign-in, but nothing waits for it. */
  answered?: true;
}

// Every write of these keys reads a list and writes it back: one at a time in this module, or one is lost.
// Other tabs cannot be locked out: their iframe has an opaque origin.
let tail: Promise<unknown> = Promise.resolve();

function queued<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work);
  tail = run.catch(() => undefined);
  return run;
}

/**
 * Keeps the bank of a sign-in under its state until the bank answers, and drops the sign-ins nothing will answer
 * any more: those older than a week, and past the last ten, those older than a day.
 */
export function savePending(store: Store, state: string, aspsp: PendingAspsp, now = Date.now()) {
  return queued(async () => {
    await store.set(KEY_PREFIX + state, JSON.stringify(aspsp));
    // The sign-in is saved: a failure to keep the index tidy only leaves keys behind.
    await tidyIndex(store, { state, at: now }, now).catch(() => undefined);
  });
}

async function tidyIndex(store: Store, added: IndexEntry, now: number) {
  const others = (await readIndex(store)).filter((e) => e.state !== added.state).sort((a, b) => b.at - a.at);
  const kept: IndexEntry[] = [added];
  const stuck: IndexEntry[] = [];
  for (const entry of others) {
    const age = now - entry.at;
    if (age <= MAX_AGE_MS && (kept.length < KEPT || age <= RECENT_MS)) {
      kept.push(entry);
      continue;
    }
    // One left in place is tried again at the next sign-in.
    await store.delete(KEY_PREFIX + entry.state).catch(() => stuck.push(entry));
  }
  await store.set(INDEX_KEY, JSON.stringify([...kept, ...stuck]));
}

async function unindex(store: Store, state: string) {
  const index = await readIndex(store);
  const rest = index.filter((e) => e.state !== state);
  if (rest.length === index.length) return;
  if (rest.length === 0) await store.delete(INDEX_KEY);
  else await store.set(INDEX_KEY, JSON.stringify(rest));
}

async function readIndex(store: Pick<Store, 'get'>): Promise<IndexEntry[]> {
  return (await readList(store, INDEX_KEY)).flatMap((entry): IndexEntry[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { state, at, answered } = entry as Record<string, unknown>;
    if (typeof state !== 'string' || typeof at !== 'number') return [];
    return [answered === true ? { state, at, answered } : { state, at }];
  });
}

/** The bank of a sign-in, left in place: a refused sign-in still tells which bank to open again. */
export async function peekPending(store: Pick<Store, 'get'>, state: string): Promise<PendingAspsp | null> {
  const raw = await store.get(KEY_PREFIX + state);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingAspsp;
  } catch {
    return null;
  }
}

/** A sign-in started here or in another tab, its bank's answer still to come. */
export interface PendingSignIn {
  state: string;
  /** When it started, in milliseconds. */
  at: number;
  bank: PendingAspsp;
}

/**
 * The sign-ins still waiting for the bank, the newest first: those of the index whose bank is still kept, but the
 * ones a removal or a cancel ended, those that connected their bank and those refused or stopped after the
 * answer, recorded or marked. Only reads, outside the queue: what it lists is shown, and a write under way shows at the next read.
 */
export async function listPending(store: Pick<Store, 'get'>): Promise<PendingSignIn[]> {
  const index = (await readIndex(store)).sort((a, b) => b.at - a.at);
  const ended = new Set([
    ...(await readStates(store, CANCELED_KEY)),
    ...(await readConnected(store)),
    ...(await readRefused(store)).map((r) => r.state),
  ]);
  const listed: PendingSignIn[] = [];
  for (const { state, at, answered } of index) {
    if (answered || ended.has(state)) continue;
    const bank = await peekPending(store, state).catch(() => null);
    if (typeof bank?.name !== 'string' || typeof bank.country !== 'string') continue;
    listed.push({ state, at, bank });
  }
  return listed;
}

/**
 * Marks a sign-in its bank refused: the overview no longer tells it waiting, even once the capped record of
 * refusals has dropped it, while its bank stays readable, so the same refusal read again still offers a new sign-in.
 */
export function settlePending(store: Store, state: string): Promise<void> {
  return queued(async () => {
    const index = await readIndex(store);
    if (!index.some((e) => e.state === state && !e.answered)) return;
    const marked = index.map((e): IndexEntry => (e.state === state ? { ...e, answered: true } : e));
    await store.set(INDEX_KEY, JSON.stringify(marked));
  });
}

/** Takes a sign-in out of storage, so only one answer for it is ever handled in this module. */
export function consumePending(store: Store, state: string): Promise<PendingAspsp | null> {
  return queued(async () => {
    const key = KEY_PREFIX + state;
    const raw = await store.get(key);
    if (!raw) return null;
    await store.delete(key);
    await unindex(store, state).catch(() => undefined);
    try {
      return JSON.parse(raw) as PendingAspsp;
    } catch {
      return null;
    }
  });
}

/** Forgets a sign-in nothing should finish any more: an answer that comes back for it is unknown. */
export function dropPending(store: Store, state: string): Promise<void> {
  return queued(async () => {
    await store.delete(KEY_PREFIX + state);
    await unindex(store, state).catch(() => undefined);
  });
}

/**
 * Ends a sign-in whose bank was removed: its state is recorded first, so an answer for it never connects the bank,
 * whichever tab reads it and even once the addon is reloaded, then its pending sign-in is dropped. Either one
 * keeps an answer from connecting the bank, so each is tried when the other fails; rejects when one failed.
 */
export function cancelPending(store: Store, state: string): Promise<void> {
  return queued(async () => {
    let failed: { error: unknown } | undefined;
    try {
      const kept = (await readStates(store, CANCELED_KEY)).filter((s) => s !== state);
      await store.set(CANCELED_KEY, JSON.stringify([state, ...kept].slice(0, KEPT)));
    } catch (error) {
      failed = { error };
    }
    await store.delete(KEY_PREFIX + state);
    await unindex(store, state).catch(() => undefined);
    if (failed) throw failed.error;
  });
}

export async function wasCanceled(store: Pick<Store, 'get'>, state: string) {
  return (await readStates(store, CANCELED_KEY)).includes(state);
}

/** The answer of a sign-in the user gave up, or whose bank they removed, here or in another tab. */
export class SignInEndedError extends AddonError {
  constructor() {
    super(msg('auth.ended'));
    this.name = 'SignInEndedError';
  }
}

/**
 * Whether Enable Banking refused the bank's answer itself, as it does for a code already used, expired or wrong:
 * the same answer would fail again. Credentials, a rate limit, a server error or no answer at all may pass.
 */
export function answerSpent(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 403, 408, 429].includes(error.status)
  );
}

/**
 * The states of the last sign-ins that connected a bank, written once the bank is saved: a tab still showing one
 * closes it, and not another to the same bank.
 */
export function saveConnected(store: Pick<Store, 'get' | 'set'>, state: string) {
  return queued(async () => {
    const kept = (await readConnected(store)).filter((s) => s !== state);
    await store.set(CONNECTED_KEY, JSON.stringify([state, ...kept].slice(0, KEPT)));
  });
}

export async function wasConnected(store: Pick<Store, 'get'>, state: string) {
  return (await readConnected(store)).includes(state);
}

function readConnected(store: Pick<Store, 'get'>): Promise<string[]> {
  return readStates(store, CONNECTED_KEY);
}

async function readStates(store: Pick<Store, 'get'>, key: string): Promise<string[]> {
  return (await readList(store, key)).filter((s): s is string => typeof s === 'string');
}

/** A refused sign-in: the bank's answer, under the state it answers. */
export type StateRefusal = Refusal & { state: string };

/**
 * A sign-in that ended after the bank's answer without connecting the bank, recorded with the refusals under a code
 * no bank sends: a tab still showing it shows the same stop. An older version reads it as a refusal.
 */
export const SIGN_IN_STOPPED = {
  noAccounts: 'eb_no_accounts',
  unreadable: 'eb_accounts_unreadable',
  notSaved: 'eb_not_saved',
  spent: 'eb_answer_spent',
} as const;

/**
 * The last refusals of sign-ins started here, written once logged: a tab still showing one of them shows the
 * refusal too. Only the state and the bank's text, nothing secret.
 */
export function saveRefused(store: Pick<Store, 'get' | 'set'>, refusal: StateRefusal) {
  return queued(async () => {
    const kept = (await readRefused(store)).filter((r) => r.state !== refusal.state);
    await store.set(REFUSED_KEY, JSON.stringify([refusal, ...kept].slice(0, KEPT)));
  });
}

export async function refusedFor(store: Pick<Store, 'get'>, state: string): Promise<StateRefusal | null> {
  return (await readRefused(store)).find((r) => r.state === state) ?? null;
}

async function readRefused(store: Pick<Store, 'get'>): Promise<StateRefusal[]> {
  return (await readList(store, REFUSED_KEY)).flatMap((entry): StateRefusal[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const { state, error, description } = entry as Record<string, unknown>;
    if (typeof state !== 'string' || typeof error !== 'string') return [];
    return [{ state, error, ...(typeof description === 'string' && { description }) }];
  });
}

async function readList(store: Pick<Store, 'get'>, key: string): Promise<unknown[]> {
  const raw = await store.get(key);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
