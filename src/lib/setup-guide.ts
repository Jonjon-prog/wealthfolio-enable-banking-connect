import {
  hasSynced,
  redirectUndeclared,
  setupProgress,
  type SetupInput,
  type SetupProgress,
  type SetupStep,
} from './setup';
import { accountState, type Connection } from './state';

/** What the guide shows: its welcome, then a step. The bank's, 3, shows the screens of Add a bank and Renew. */
export type GuideScreen = 'welcome' | SetupStep;

const SETUP_DONE_KEY = 'eb-setup-done';

interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

/** Whether a linked account synced once, even if its bank is gone since. */
export const loadSetupDone = async (store: KeyValueStore) => (await store.get(SETUP_DONE_KEY)) !== null;

/** Records it: the list alone would forget it with the last bank removed, and the guide would open again. */
export async function keepSetupDone(store: KeyValueStore) {
  if (!(await loadSetupDone(store))) await store.set(SETUP_DONE_KEY, '1');
}

/**
 * Whether the guide no longer opens on its own: a linked account synced, now or before. What could not be read
 * (`undefined`) counts as done, as a user already set up must never be sent back to the guide.
 */
export function guideOver({
  connections,
  setupDone,
}: {
  connections: readonly Connection[] | undefined;
  setupDone: boolean | undefined;
}): boolean {
  return connections === undefined || setupDone !== false || hasSynced(connections);
}

/** What is saved, as the load read it: `undefined` for an address, or for credentials, that could not be read. */
export type SavedSetup = Omit<SetupInput, 'redirectUrl'> & { redirectUrl: string | undefined };

/** Where the guide opens: the first step not done, or nowhere once an account synced, as one may have meanwhile. */
export function guideScreen(saved: SavedSetup): GuideScreen | undefined {
  const { redirectUrl, configured, connections } = saved;
  if (hasSynced(connections)) return undefined;
  if (redirectUrl === undefined) return 1;
  if (!redirectUrl) return configured === false ? 'welcome' : 1;
  return setupProgress({ ...saved, redirectUrl }).current;
}

/**
 * Whether Back of step 1 leads to the welcome. A first setup shows it only while nothing is saved; a guide opened from
 * Settings (`fromSettings`) starts there, whatever is saved.
 */
export function backToWelcome({
  fromSettings,
  redirectUrl,
  redirectUnread,
  configured,
}: Pick<AsideInput, 'redirectUrl' | 'redirectUnread' | 'configured'> & { fromSettings: boolean }): boolean {
  return fromSettings || (!redirectUrl && !redirectUnread && configured === false);
}

/** What the hook knows of the setup, once the user left the guide or the addon opened on the overview. */
export interface AsideInput extends SetupInput {
  /** The setup was read, and is not over. */
  setupUnfinished: boolean;
  guideOpen: boolean | undefined;
  savedUnread: boolean;
  redirectUnread: boolean;
  credentialsUnread: boolean;
}

/** The guide set aside: how many steps are done, and the one to go on with. */
export interface SetupAside {
  done: number;
  next: SetupStep;
}

/**
 * The setup left before its end, for the overview to offer to resume. Nothing while something it counts is unread: a
 * step would show as to do again. Never the welcome, seen already.
 */
export function setupAside(state: AsideInput): SetupAside | undefined {
  const unread = state.savedUnread || state.redirectUnread || state.credentialsUnread || state.configured === undefined;
  if (!state.setupUnfinished || state.guideOpen !== false || unread) return undefined;
  const { mode, current, steps } = setupProgress(state);
  if (mode === 'daily' || !current) return undefined;
  return { done: Object.values(steps).filter((s) => s.status === 'done').length, next: current };
}

/** The banks with a linked account, in the order of the list: what the import brings, and whose accounts to review. */
export const linkedBanks = (connections: readonly Connection[]) =>
  connections.filter((c) => c.accounts.some((a) => accountState(a) === 'linked'));

/**
 * Where the guide goes on, once the screen shown is done: the bank stays until an account is linked. An account that
 * synced meanwhile closes the guide, unless its own import did it (`importing`) and left another account to import.
 * `reopened`: the user goes through it again, so what synced closes nothing, and the bank shows even with an account
 * linked.
 */
export function guideNext(
  screen: GuideScreen,
  connections: readonly Connection[],
  { importing = false, reopened = false }: { importing?: boolean; reopened?: boolean } = {},
): GuideScreen | 'overview' {
  if (!importing && !reopened && hasSynced(connections)) return 'overview';
  if (screen === 'welcome') return 1;
  if (screen === 1) return 2;
  if (screen === 2 && reopened) return 3;
  return linkedBanks(connections).length ? 4 : 3;
}

/** How a step stands in the header. `redo`: done before, or saved, and to fix now. */
export type StepState = 'todo' | 'current' | 'wait' | 'done' | 'redo' | 'fail';
export type HeaderStates = Record<SetupStep, StepState>;

/** What Enable Banking said of the saved credentials that the user has to fix. */
const toFix = ({ steps }: SetupProgress) => {
  const { reason } = steps[2];
  return reason === 'refused' || reason === 'undeclared' || reason === 'inactive';
};

/**
 * The header's four steps, from the one on screen. A step stays current once done, until the user goes on, so the
 * header confirms it as they leave it.
 */
export function headerStates({
  screen,
  progress,
  working = false,
  failed = false,
  unread = false,
  over = false,
  importing = false,
  left,
}: {
  screen: SetupStep;
  progress: SetupProgress;
  /** Enable Banking is being asked. */
  working?: boolean;
  /** The step on screen shows an error. */
  failed?: boolean;
  /**
   * What is saved is still read, over the bank's answer the addon opened on. Its sign-in could not start without an
   * address and a key, so the first two steps show done rather than to come for a moment.
   */
  unread?: boolean;
  /** Every account is imported: the setup is done, all of it. */
  over?: boolean;
  /** The guide's import left an account to import: the step is not done, even with another one synced. */
  importing?: boolean;
  /** Once the guide is reopened, whether a linked account never synced: one that did says nothing of the others. */
  left?: boolean;
}): HeaderStates {
  const state = (n: SetupStep): StepState => {
    if (over) return 'done';
    // On its own step, the import first tells how it goes.
    if (n === 4 && left !== undefined && !(n === screen && (working || failed))) {
      return left ? (n === screen ? 'current' : 'todo') : 'done';
    }
    if (n === 4 && n !== screen && importing) return 'todo';
    if (n === screen) return working ? 'wait' : failed ? 'fail' : 'current';
    if (progress.steps[n].status === 'done' || (unread && n < 3)) return 'done';
    return n === 2 && progress.steps[1].status === 'done' && toFix(progress) ? 'redo' : 'todo';
  };
  return { 1: state(1), 2: state(2), 3: state(3), 4: state(4) };
}

/** The accounts, on the wire to the import. `done`: they are linked, and lead back to where they were chosen. */
export interface AccountsChip {
  count: number;
  done: boolean;
  /** A sign-in to another bank waits: going back to the accounts would take it off the screen for good. */
  held?: true;
}

/** The accounts chosen while the user links them (`chosen`), else those linked; nothing without any. */
export function accountsChip({
  screen,
  linked,
  chosen,
  held = false,
}: {
  screen: SetupStep;
  linked: number;
  held?: boolean;
  /** How many accounts the found accounts on screen would link; none while they are not on screen. */
  chosen: number | undefined;
}): AccountsChip | undefined {
  const choosing = screen === 3 && chosen !== undefined;
  const count = choosing ? chosen : linked;
  return count ? { count, done: !choosing, ...(held && { held }) } : undefined;
}

/** A stretch of the wire, named after the step it leads to. */
export type Wire = 'idle' | 'armed' | 'wait' | 'live' | 'redo' | 'fail';
/** How the points travel: past a chip or up to it, back and forth, or off a step that failed. */
export type Points = 'through' | 'rush' | 'stopmid' | 'stopend' | 'ping' | 'bouncemid' | 'bounceend';

function wire(from: StepState, to: StepState): Wire {
  if (from !== 'done') return 'idle';
  if (to === 'done') return 'live';
  if (to === 'todo') return 'idle';
  return to === 'current' ? 'armed' : to;
}

const TO_KEY: Partial<Record<Wire, Points>> = {
  armed: 'stopmid',
  wait: 'stopmid',
  redo: 'bouncemid',
  fail: 'bouncemid',
};
const PAST_KEY: Record<Wire, Points> = {
  idle: 'stopmid',
  armed: 'stopend',
  wait: 'ping',
  live: 'through',
  redo: 'bounceend',
  fail: 'bounceend',
};
const TO_IMPORT: Partial<Record<Wire, Points>> = {
  armed: 'stopend',
  wait: 'rush',
  live: 'through',
  redo: 'bounceend',
  fail: 'bounceend',
};

const allDone = (states: HeaderStates) => Object.values(states).every((s) => s === 'done');

/** The wire's three stretches, and what travels on it before the bank (`first`) and after (`second`). */
export function headerWires(states: HeaderStates) {
  const key = wire(states[1], states[2]);
  const bank = wire(states[2], states[3]);
  const last = wire(states[3], states[4]);
  const over = allDone(states);
  return {
    key,
    bank,
    import: last,
    first: over ? undefined : key === 'live' ? PAST_KEY[bank] : TO_KEY[key],
    second: over ? undefined : TO_IMPORT[last],
  };
}

export interface HeaderView {
  screen: SetupStep;
  states: HeaderStates;
}

export interface HeaderMotion {
  done: SetupStep[];
  lit: SetupStep[];
  run: Array<'key' | 'bank' | 'import'>;
  over?: true;
}

/**
 * What the header plays as the user goes on to a later step: the steps just done, the one that lights up, the
 * stretches that fill. Nothing on the way back, nor for a change on the same step, except the last one: every account
 * imported marks the whole header (`over`), but not a step still to start, which another sync left nothing to import.
 */
export function headerMotion(before: HeaderView, now: HeaderView): HeaderMotion | undefined {
  if (now.screen === before.screen) {
    const ends = now.screen === 4 && allDone(now.states) && ['wait', 'fail'].includes(before.states[4]);
    return ends ? { done: [], lit: [], run: [], over: true } : undefined;
  }
  if (now.screen < before.screen) return undefined;
  const steps = [1, 2, 3, 4] as const;
  const was = headerWires(before.states);
  const is = headerWires(now.states);
  return {
    done: steps.filter((n) => now.states[n] === 'done' && before.states[n] !== 'done'),
    lit: steps.filter((n) => ['current', 'wait'].includes(now.states[n]) && before.states[n] === 'todo'),
    run: (['key', 'bank', 'import'] as const).filter((w) => is[w] === 'live' && was[w] !== 'live'),
  };
}

/** How many things the last check found to fix before a bank can be connected. */
export function pointsLeft({
  application,
  redirectUrl,
  refusedAt,
}: Pick<SetupInput, 'application' | 'refusedAt'> & { redirectUrl: string | undefined }): number {
  // Nothing else is known of an application whose key is refused.
  if (refusedAt !== undefined) return 1;
  if (!application) return 0;
  return Number(redirectUndeclared(application, redirectUrl ?? '')) + Number(!application.active);
}
