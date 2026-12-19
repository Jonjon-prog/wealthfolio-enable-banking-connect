import { msg, type Message } from './message';

/*
 * Wealthfolio refuses an address whose host the user has not approved for the addon. Since Wealthfolio #3021, a
 * refused network call is an `Error` with the code `ADDON_HOST_NOT_APPROVED` and a translated text that names no
 * host, so the host comes from the address asked for. Older versions (3.13) send no code: their text names the host
 * where it reaches the addon, and the web server answers a generic text that tells nothing. A page opening names
 * no host either, on purpose, so it comes from the address too.
 * The refusals for local hosts ("is not allowed") are another matter: approving would not fix them.
 */
const NOT_APPROVED_CODE = 'ADDON_HOST_NOT_APPROVED';
const NETWORK = /^Addon network host '([^']+)' is not approved$/;
const PAGE = /^Addon external URL host is not an approved network host$/;

/** Every call to the Enable Banking API goes to this host. */
export const API_HOST = 'api.enablebanking.com';
const SIGN_IN_HOST = 'tilisy.enablebanking.com';
// The Sandbox pages are served from here; only a Sandbox application needs it.
const SANDBOX_HOST = 'tilisy-sandbox.enablebanking.com';

/** Where the bank's sign-in page opens for an application of `environment`; unknown until it is checked. */
export function signInHost(environment: string | undefined): string | undefined {
  if (environment === 'SANDBOX') return SANDBOX_HOST;
  if (environment === 'PRODUCTION') return SIGN_IN_HOST;
  return undefined;
}

/** What the addon asked for: a network call to `request`, or the browser to open `page`. */
export type Target = { request: string } | { page: string };

const textOf = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '');
const codeOf = (error: unknown) =>
  typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
const normalized = (host: string) => host.trim().toLowerCase().replace(/\.$/, '');

function hostOf(url: string): string | undefined {
  try {
    return normalized(new URL(url).hostname) || undefined;
  } catch {
    return undefined;
  }
}

/** The host to approve, or nothing when the error is something else. */
export function unapprovedHost(error: unknown, target: Target): string | undefined {
  const url = 'request' in target ? target.request : target.page;
  if (codeOf(error) === NOT_APPROVED_CODE) return hostOf(url);
  const text = textOf(error);
  if ('request' in target) {
    const named = NETWORK.exec(text)?.[1];
    return named ? normalized(named) : undefined;
  }
  return PAGE.test(text) ? hostOf(url) : undefined;
}

/** The sentence naming the host and where to tick it, or nothing when the error is something else. */
export function unapprovedMessage(error: unknown, target: Target): Message | undefined {
  const host = unapprovedHost(error, target);
  if (!host) return undefined;
  if ('request' in target) return msg('hostApproval.request', { host });
  return host === SANDBOX_HOST ? msg('hostApproval.sandboxPage', { host }) : msg('hostApproval.page', { host });
}

/*
 * Approved hosts, from a method newer than the published @wealthfolio/addon-sdk (3.13.1). Mirrors `NetworkAPI` in
 * the SDK's host-api.ts; drop it once a published SDK declares it. An older host rejects the call ("Unknown addon
 * host API method"), and its sandbox proxy hides the method's absence from `typeof`: detect by calling.
 */
export interface HostNetwork {
  getApprovedHosts(): Promise<string[]>;
}

/**
 * The entries of `network.allowedHosts` the user approved, or nothing when they are unknown: an older host, or a
 * refusal. Unknown is not none: nothing is said of a host then. Never throws.
 */
export async function readApprovedHosts(network: object): Promise<string[] | undefined> {
  try {
    const hosts: unknown = await (network as Partial<HostNetwork>).getApprovedHosts!();
    return Array.isArray(hosts) && hosts.every((h) => typeof h === 'string') ? hosts : undefined;
  } catch {
    return undefined;
  }
}

// Wealthfolio reloads every addon once the user saves approvals, so one read per loaded module is enough. Keyed by
// the network object, which a new context replaces.
const reads = new WeakMap<object, Promise<HostApprovals | undefined>>();

/**
 * `readApprovedHosts`, asked once for each `network` and dated when it answered, shared by the screen and the auto
 * sync; nothing while the approvals are unknown.
 */
export function approvedHostsOnce(network: object, now: () => number = Date.now): Promise<HostApprovals | undefined> {
  let read = reads.get(network);
  if (!read) {
    read = readApprovedHosts(network).then((hosts) => hosts && { hosts, readAt: now() });
    reads.set(network, read);
  }
  return read;
}

/** Whether `host` is approved: an entry names it, or a wildcard `*.domain` covers it, never `domain` itself. */
export function isHostApproved(hosts: readonly string[], host: string): boolean {
  const wanted = normalized(host);
  return hosts
    .map(normalized)
    .some((entry) => (entry.startsWith('*.') ? wanted.endsWith(entry.slice(1)) : entry === wanted));
}

/** The approvals as read once the addon loaded: the hosts, and when they were read. */
export interface HostApprovals {
  hosts: readonly string[];
  readAt: number;
}

/** Whether a host was approved when the approvals were read, and when; nothing while they are unknown. */
export interface HostStatus {
  approved: boolean;
  readAt: number;
}

export function hostStatus(approvals: HostApprovals | undefined, host: string): HostStatus | undefined {
  return approvals && { approved: isHostApproved(approvals.hosts, host), readAt: approvals.readAt };
}

/**
 * What to warn of before a call: api.enablebanking.com, then, for a step that opens the bank's sign-in page
 * (`signIn`), the sign-in host of the checked application, each only once known to be unapproved. `apiTold`: the
 * page says it already where the call would show its answer, such as the list of banks.
 */
export function hostWarnings(
  approvals: HostApprovals | undefined,
  environment: string | undefined,
  signIn: boolean,
  { apiTold = false }: { apiTold?: boolean } = {},
): Message[] {
  if (!approvals) return [];
  const warnings: Message[] = [];
  if (!apiTold && !isHostApproved(approvals.hosts, API_HOST)) {
    warnings.push(msg('hostApproval.blocked', { host: API_HOST }));
  }
  const page = signIn ? signInHost(environment) : undefined;
  if (page && !isHostApproved(approvals.hosts, page)) warnings.push(msg('hostApproval.blockedSignIn', { host: page }));
  return warnings;
}
