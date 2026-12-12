import { msg, type Message } from './message';

/*
 * Wealthfolio refuses an address whose host the user has not approved for the addon. The
 * answers reach the addon as a plain `Error` with only this text, no code or prefix.
 * A network call names the host; a page opening does not, on purpose, so it comes from the address.
 * The refusals for local hosts ("is not allowed") are another matter: approving would not fix them.
 */
const NETWORK = /^Addon network host '([^']+)' is not approved$/;
const PAGE = /^Addon external URL host is not an approved network host$/;

// The Sandbox pages are served from here; only a Sandbox application needs it.
const SANDBOX_HOST = 'tilisy-sandbox.enablebanking.com';

const textOf = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '');

/** The host to approve, or nothing when the error is something else. `url` is the page the addon asked to open. */
export function unapprovedHost(error: unknown, url?: string): string | undefined {
  const text = textOf(error);
  const named = NETWORK.exec(text)?.[1];
  if (named) return named.toLowerCase();
  if (!PAGE.test(text) || url === undefined) return undefined;
  try {
    return new URL(url).hostname.toLowerCase() || undefined;
  } catch {
    return undefined;
  }
}

/** The sentence naming the host and where to tick it, or nothing when the error is something else. A `url` means a page. */
export function unapprovedMessage(error: unknown, url?: string): Message | undefined {
  const host = unapprovedHost(error, url);
  if (!host) return undefined;
  if (url === undefined) return msg('hostApproval.request', { host });
  return host === SANDBOX_HOST ? msg('hostApproval.sandboxPage', { host }) : msg('hostApproval.page', { host });
}
