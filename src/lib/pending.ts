import type { Refusal } from './auth-callback';

const KEY_PREFIX = 'eb-pending:';
const CONNECTED_KEY = 'eb-connected';
const REFUSED_KEY = 'eb-refused';
// Several are kept, so a later sign-in does not hide an earlier one, in one key, so nothing piles up.
const KEPT = 10;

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

export function savePending(store: Store, state: string, aspsp: PendingAspsp) {
  return store.set(KEY_PREFIX + state, JSON.stringify(aspsp));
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

export async function consumePending(store: Store, state: string): Promise<PendingAspsp | null> {
  const key = KEY_PREFIX + state;
  const raw = await store.get(key);
  if (!raw) return null;
  await store.delete(key);
  try {
    return JSON.parse(raw) as PendingAspsp;
  } catch {
    return null;
  }
}

/**
 * The states of the last sign-ins that connected a bank, written once the bank is saved: a tab still showing one
 * closes it, and not another to the same bank.
 */
export async function saveConnected(store: Pick<Store, 'get' | 'set'>, state: string) {
  const kept = (await readConnected(store)).filter((s) => s !== state);
  await store.set(CONNECTED_KEY, JSON.stringify([state, ...kept].slice(0, KEPT)));
}

export async function wasConnected(store: Pick<Store, 'get'>, state: string) {
  return (await readConnected(store)).includes(state);
}

async function readConnected(store: Pick<Store, 'get'>): Promise<string[]> {
  return (await readList(store, CONNECTED_KEY)).filter((s): s is string => typeof s === 'string');
}

/** A refused sign-in: the bank's answer, under the state it answers. */
export type StateRefusal = Refusal & { state: string };

/**
 * The last refusals of sign-ins started here, written once logged: a tab still showing one of them shows the
 * refusal too. Only the state and the bank's text, nothing secret.
 */
export async function saveRefused(store: Pick<Store, 'get' | 'set'>, refusal: StateRefusal) {
  const kept = (await readRefused(store)).filter((r) => r.state !== refusal.state);
  await store.set(REFUSED_KEY, JSON.stringify([refusal, ...kept].slice(0, KEPT)));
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
