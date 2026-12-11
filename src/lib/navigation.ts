import type { Callback } from './auth-callback';
import { msg, type Message, type Wording } from './message';

/*
 * Navigation methods newer than the published @wealthfolio/addon-sdk (3.13.1).
 * Mirrors `NavigationAPI` in the SDK's host-api.ts; drop it once a published
 * SDK declares them.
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
   * Nothing opened, or the automatic return stopped; the user copies the link and pastes the return address.
   * `reason` is a sentence to show the user, when something worth telling happened.
   */
  | { kind: 'manual'; reason?: Message };

// Host texts for "no redirect flow here": the method is missing on an older host, the first desktop-only
// wording ("available only in the desktop app") ran in some dev builds, and the mobile app says
// "not available in the mobile app". Nothing broader: other refusals must stay stops.
const UNSUPPORTED =
  /unknown addon host api method|available only in the desktop app|not available in the mobile app|is not a function/i;

// The host words a refusal for developers ("The user declined…"); the person who just clicked Cancel reads it.
const DECLINED = /declined/i;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

// A reason from the host stays as the host wrote it, inside our own sentence.
function stopped(reason: Wording): OpenOutcome {
  if (typeof reason === 'string' && DECLINED.test(reason)) return { kind: 'manual', reason: msg('auth.declined') };
  return { kind: 'manual', reason: msg('auth.stopped', { reason }) };
}

const WEB_ADDRESS = /^https?:\/\//;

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
 * A web install may still declare the addon route (`/addons/<id>`) at Enable Banking, from before the
 * host had its own return page: the bank comes back there, never where the redirect flow waits.
 * Exact, as Enable Banking compares them. The desktop address (`wealthfolio://`) is never what Settings
 * holds, and a host without `getRedirectUri` keeps the redirect flow.
 */
async function returnsElsewhere(nav: Partial<HostNavigation>, redirectUrl: string): Promise<boolean> {
  let hostUri: unknown;
  try {
    hostUri = await nav.getRedirectUri!();
  } catch {
    return false;
  }
  return typeof hostUri === 'string' && WEB_ADDRESS.test(hostUri) && hostUri !== redirectUrl;
}

/**
 * Opens the bank page with the best the host offers: the redirect flow, else the
 * browser, else nothing. Never puts the address, the code or the state in a reason.
 * `redirectUrl` is the return address Settings holds, the one sent to Enable Banking.
 * `isCurrent` tells whether this sign-in is still the latest one.
 */
export async function openAuthPage(
  nav: Partial<HostNavigation>,
  { url, state, redirectUrl, isCurrent }: { url: string; state: string; redirectUrl: string; isCurrent: () => boolean },
): Promise<OpenOutcome> {
  const elsewhere = await returnsElsewhere(nav, redirectUrl);
  // A newer sign-in started during the lookup opens the bank itself: one host dialog, for the latest.
  if (!isCurrent()) return { kind: 'manual' };
  if (elsewhere) return openInBrowser(nav, url);
  let result: RedirectFlowResult;
  try {
    result = await nav.startRedirectFlow!({ url, state });
  } catch (e) {
    // Only a host without the redirect flow (an older one, or the mobile app) moves on: after a refusal, a second dialog would ask again.
    // A newer sign-in may have started while the flow was pending: it opens the bank itself.
    if (UNSUPPORTED.test(message(e))) return isCurrent() ? openInBrowser(nav, url) : { kind: 'manual' };
    return stopped(message(e));
  }
  if (result.state !== state) return stopped(msg('auth.stateMismatch'));
  if (result.error) {
    const error = result.errorDescription ? `${result.error}: ${result.errorDescription}` : result.error;
    return { kind: 'returned', callback: { error } };
  }
  if (!result.code) return stopped(msg('auth.noAnswer'));
  return { kind: 'returned', callback: { code: result.code, state } };
}

async function openInBrowser(nav: Partial<HostNavigation>, url: string): Promise<OpenOutcome> {
  try {
    await nav.openExternal!(url);
    return { kind: 'opened' };
  } catch (e) {
    return UNSUPPORTED.test(message(e)) ? { kind: 'manual' } : stopped(message(e));
  }
}
