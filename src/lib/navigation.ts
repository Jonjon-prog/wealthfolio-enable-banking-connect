import type { Callback } from './auth-callback';
import type { AuthNote } from './auth-refusal';
import { unapprovedMessage } from './host-approval';
import { msg, type Message } from './message';

/*
 * Navigation methods our own declaration holds from before @wealthfolio/addon-sdk
 * had them. The SDK declares them since 3.14.0 (`NavigationAPI` in its host-api.ts):
 * this mirror can go.
 */

export interface RedirectFlowResult {
  code?: string;
  state: string;
  error?: string;
  errorDescription?: string;
}

export interface HostNavigation {
  openExternal(url: string): Promise<void>;
  getRedirectUri(): Promise<string>;
  startRedirectFlow(options: { url: string; state: string }): Promise<RedirectFlowResult>;
}

/** Every newer method is optional: an older host lacks it, and its sandbox proxy hides that from `typeof`. */
export function hostNavigation(navigation: object): Partial<HostNavigation> {
  return navigation as Partial<HostNavigation>;
}

export type OpenOutcome =
  /** The host brought the bank's answer back. */
  | { kind: 'returned'; callback: Callback }
  /** The bank page opened in the browser; the user pastes the return address. */
  | { kind: 'opened' }
  /**
   * Nothing opened, or the automatic return stopped; the user copies the link and pastes the return address,
   * or starts again where nothing can be pasted (`pasteAllowed`).
   * `note` is what to show the user, when something worth telling happened.
   */
  | { kind: 'manual'; note?: AuthNote };

// Host texts for "no redirect flow here": the method is missing on an older host, the first desktop-only
// wording ("available only in the desktop app") ran in some dev builds, and the mobile app says
// "not available in the mobile app". Nothing broader: other refusals must stay stops.
const UNSUPPORTED =
  /unknown addon host api method|available only in the desktop app|not available in the mobile app|is not a function/i;

// The host words a refusal for developers ("The user declined…"); the person who just clicked Cancel reads it.
const DECLINED = /declined/i;

// The host gives up after 10 minutes (ADDON_REDIRECT_FLOW_TIMEOUT_MS) with "The sign-in did not complete in time", no code.
const TIMEOUT = /did not complete in time/i;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * How the bank's answer comes back, decided once per sign-in from the saved return address.
 * - `web-host`: on the web, the saved address is the host's own return page, which hands the answer
 *   to a tab still waiting for it; with no tab waiting it clears the query, so nothing can be pasted.
 * - `web-elsewhere`: on the web, the bank goes to another address (the addon route of 3.13.1, or a
 *   page of the user's), never where the redirect flow waits: open the browser, then paste.
 * - `flow`: the desktop or mobile app, or a host without `getRedirectUri`: the redirect flow, else the
 *   browser, else copy and paste.
 */
export type ReturnMode = 'web-host' | 'web-elsewhere' | 'flow';

/** Whether the user can finish by pasting the address the bank returned to. */
export const pasteAllowed = (mode: ReturnMode | undefined) => mode !== 'web-host';

const manual = (note: AuthNote): OpenOutcome => ({ kind: 'manual', note });

/** What the host was doing when it stopped: waiting for the bank's answer, or opening the browser. */
type Step = 'wait' | 'open';

// Our own reasons go inside our sentence. The host's words are English, so they go in `detail`, never
// inside it. Where nothing can be pasted, the sentence asks to start again instead.
function stopped(reason: Message | string, mode: ReturnMode, step: Step = 'wait'): OpenOutcome {
  const restart = !pasteAllowed(mode);
  if (typeof reason !== 'string') {
    const message = restart ? msg('auth.stoppedRestart', { reason }) : msg('auth.stopped', { reason });
    return manual({ message, tone: 'alert' });
  }
  // The user's own choice: nothing went wrong, so nothing to warn about.
  if (DECLINED.test(reason)) {
    return manual({ message: restart ? msg('auth.declinedRestart') : msg('auth.declined'), tone: 'neutral' });
  }
  return manual({ message: hostStop(reason, restart, step), detail: reason, tone: 'alert' });
}

function hostStop(reason: string, restart: boolean, step: Step): Message {
  // The browser only opens where pasting is offered, so this one has no restart wording.
  if (step === 'open') return msg('auth.browserFailed');
  if (TIMEOUT.test(reason)) return restart ? msg('auth.timedOutRestart') : msg('auth.timedOut');
  return restart ? msg('auth.hostStoppedRestart') : msg('auth.hostStopped');
}

// A host the user has not approved is named, with where to tick it, instead of the host's own text.
// The paste or the restart stays on screen as before: the sentence says to open the page again.
function refused(error: unknown, url: string, mode: ReturnMode, step: Step = 'wait'): OpenOutcome {
  const message = unapprovedMessage(error, { page: url });
  return message ? manual({ message, tone: 'alert' }) : stopped(messageOf(error), mode, step);
}

/** Whether the address the host expects is on the web, where the desktop and mobile apps give `wealthfolio://`. */
export const isWebAddress = (uri: string) => /^https?:\/\//.test(uri);

/** The address the host expects the bank to return to, or nothing on a host without it. Never throws. */
export async function readHostRedirectUri(nav: Partial<HostNavigation>): Promise<string | undefined> {
  try {
    const uri: unknown = await nav.getRedirectUri!();
    return typeof uri === 'string' ? uri : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Compares the addresses exactly, as Enable Banking does. The desktop address (`wealthfolio://`)
 * is never what Settings holds, and a host without `getRedirectUri` keeps the redirect flow.
 */
export function returnMode(hostRedirectUri: string | undefined, redirectUrl: string): ReturnMode {
  if (!hostRedirectUri || !isWebAddress(hostRedirectUri)) return 'flow';
  return hostRedirectUri === redirectUrl ? 'web-host' : 'web-elsewhere';
}

/**
 * Opens the bank page with the best the host offers for `mode`: the redirect flow, else the
 * browser, else nothing. Never puts the address, the code or the state in a note.
 * `isCurrent` tells whether this sign-in is still the latest one.
 */
export async function openAuthPage(
  nav: Partial<HostNavigation>,
  { url, state, mode, isCurrent }: { url: string; state: string; mode: ReturnMode; isCurrent: () => boolean },
): Promise<OpenOutcome> {
  if (mode === 'web-elsewhere') return openInBrowser(nav, url, mode);
  let result: RedirectFlowResult;
  try {
    result = await nav.startRedirectFlow!({ url, state });
  } catch (e) {
    // Only a host without the redirect flow (an older one, or the mobile app) moves on: after a refusal, a second dialog would ask again.
    // On the web host the bank would come back to a page that cannot hand its answer over, so the browser does not help.
    // A newer sign-in may have started while the flow was pending: it opens the bank itself.
    if (mode === 'flow' && UNSUPPORTED.test(messageOf(e))) {
      return isCurrent() ? openInBrowser(nav, url, mode) : { kind: 'manual' };
    }
    return refused(e, url, mode);
  }
  if (result.state !== state) return stopped(msg('auth.stateMismatch'), mode);
  if (result.error) {
    const { error, errorDescription: description } = result;
    return { kind: 'returned', callback: { error, ...(description && { description }), state } };
  }
  if (!result.code) return stopped(msg('auth.noAnswer'), mode);
  return { kind: 'returned', callback: { code: result.code, state } };
}

async function openInBrowser(nav: Partial<HostNavigation>, url: string, mode: ReturnMode): Promise<OpenOutcome> {
  try {
    await nav.openExternal!(url);
    return { kind: 'opened' };
  } catch (e) {
    return UNSUPPORTED.test(messageOf(e)) ? { kind: 'manual' } : refused(e, url, mode, 'open');
  }
}

/**
 * The Enable Banking Control Panel, on its API applications page, for production and Sandbox alike.
 * https://enablebanking.com/docs/api/control-panel/ links it as such; its host is in `network.allowedHosts`.
 */
export const CONTROL_PANEL_URL = 'https://enablebanking.com/cp/applications';

/**
 * Opens a page in the browser. `declined`: the user said no, nothing more to show. `manual`: nothing opened
 * (an older host, or the host refused the address), so the user copies it. `unapproved`: the same, and
 * the host is left unapproved: the sentence names it and where to tick it.
 */
export async function openPage(
  nav: Partial<HostNavigation>,
  url: string,
): Promise<'opened' | 'declined' | 'manual' | { unapproved: Message }> {
  try {
    await nav.openExternal!(url);
    return 'opened';
  } catch (e) {
    if (DECLINED.test(messageOf(e))) return 'declined';
    const unapproved = unapprovedMessage(e, { page: url });
    return unapproved ? { unapproved } : 'manual';
  }
}
