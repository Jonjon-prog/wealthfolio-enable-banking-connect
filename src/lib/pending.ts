const KEY_PREFIX = 'eb-pending:';
const CONNECTED_KEY = 'eb-connected';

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
 * The state of the last sign-in that connected a bank, written once the bank is saved: a tab still showing that
 * sign-in can close it, and not another to the same bank. One key, overwritten, so nothing piles up.
 */
export function saveConnected(store: Pick<Store, 'set'>, state: string) {
  return store.set(CONNECTED_KEY, state);
}

export async function wasConnected(store: Pick<Store, 'get'>, state: string) {
  return (await store.get(CONNECTED_KEY)) === state;
}
