import type { Callback } from './auth-callback';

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
  | { kind: 'manual'; reason?: string };

const UNSUPPORTED = /unknown addon host api method|available only in the desktop app|is not a function/i;

// The host words a refusal for developers ("The user declined…"); the person who just clicked Cancel reads it.
const DECLINED = /declined/i;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function stopped(reason: string): OpenOutcome {
  if (DECLINED.test(reason)) {
    return {
      kind: 'manual',
      reason:
        'You chose not to open your bank. To connect anyway, copy the link into your browser, then paste the address your bank returns to.',
    };
  }
  return { kind: 'manual', reason: `${reason}. You can still paste the address your bank returned to.` };
}

/**
 * Opens the bank page with the best the host offers: the redirect flow, else the
 * browser, else nothing. Never puts the address, the code or the state in a reason.
 */
export async function openAuthPage(nav: Partial<HostNavigation>, url: string, state: string): Promise<OpenOutcome> {
  let result: RedirectFlowResult;
  try {
    result = await nav.startRedirectFlow!({ url, state });
  } catch (e) {
    // Only an older host or a non-desktop build moves on: after a refusal, a second dialog would ask again.
    if (UNSUPPORTED.test(message(e))) return openInBrowser(nav, url);
    return stopped(message(e));
  }
  if (result.state !== state) return stopped('The answer from the bank does not match this sign-in');
  if (result.error) {
    const error = result.errorDescription ? `${result.error}: ${result.errorDescription}` : result.error;
    return { kind: 'returned', callback: { error } };
  }
  if (!result.code) return stopped('The bank sent no answer back');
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
