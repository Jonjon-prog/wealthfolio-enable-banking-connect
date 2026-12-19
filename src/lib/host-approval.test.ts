import { describe, expect, it, vi } from 'vitest';
import {
  API_HOST,
  approvedHostsOnce,
  hostStatus,
  hostWarnings,
  isHostApproved,
  readApprovedHosts,
  signInHost,
  unapprovedHost,
  unapprovedMessage,
} from './host-approval';
import { formatEnglish, msg } from './message';

const NETWORK = "Addon network host 'api.enablebanking.com' is not approved";
const PAGE = 'Addon external URL host is not an approved network host';
const API_URL = 'https://api.enablebanking.com/application';

/** A refusal as Wealthfolio sends it since #3021: a translated text that names no host, and a code. */
const coded = (text = "This add-on's network host is not approved.") =>
  Object.assign(new Error(text), { code: 'ADDON_HOST_NOT_APPROVED' });

describe('unapprovedHost', () => {
  it('takes the host of a refusal with its code from the address asked for, since the text names none', () => {
    expect(unapprovedHost(coded(), { request: API_URL })).toBe('api.enablebanking.com');
    expect(unapprovedHost(coded(), { request: 'https://API.EnableBanking.com./x' })).toBe('api.enablebanking.com');
  });

  it('trusts the code whatever the language of the text', () => {
    expect(
      unapprovedHost(coded('L’hôte réseau de ce module complémentaire n’est pas autorisé.'), { request: API_URL }),
    ).toBe('api.enablebanking.com');
  });

  it('reads the host an older Wealthfolio names in its text', () => {
    expect(unapprovedHost(new Error(NETWORK), { request: API_URL })).toBe('api.enablebanking.com');
    expect(unapprovedHost(NETWORK, { request: API_URL })).toBe('api.enablebanking.com');
  });

  it('takes the host of a refused page from the address, since the host does not name it', () => {
    expect(unapprovedHost(new Error(PAGE), { page: 'https://Tilisy.EnableBanking.com/ais/start?x=1' })).toBe(
      'tilisy.enablebanking.com',
    );
    expect(unapprovedHost(coded(), { page: 'https://enablebanking.com/cp' })).toBe('enablebanking.com');
  });

  it('does not guess a host when no valid address is known', () => {
    expect(unapprovedHost(new Error(PAGE), { page: 'not an address' })).toBeUndefined();
    expect(unapprovedHost(coded(), { request: 'not an address' })).toBeUndefined();
  });

  it('ignores the refusals for local hosts, which approving would not fix', () => {
    expect(unapprovedHost(new Error('Addon network host is not allowed'), { request: API_URL })).toBeUndefined();
    expect(
      unapprovedHost(new Error('Addon external URL host is not allowed'), { page: 'https://localhost/' }),
    ).toBeUndefined();
  });

  it('ignores any other error, and another code', () => {
    expect(unapprovedHost(new Error('The user declined to open the external URL'), { page: API_URL })).toBeUndefined();
    expect(unapprovedHost(new Error('Failed to fetch'), { request: API_URL })).toBeUndefined();
    expect(unapprovedHost(undefined, { request: API_URL })).toBeUndefined();
    expect(unapprovedHost({ message: NETWORK }, { request: API_URL })).toBeUndefined();
    expect(
      unapprovedHost(Object.assign(new Error('x'), { code: 'ADDON_PERMISSION_DENIED' }), { request: API_URL }),
    ).toBeUndefined();
  });
});

describe('unapprovedMessage', () => {
  const REQUEST =
    "Wealthfolio blocked this request because api.enablebanking.com is not approved for this addon. In Wealthfolio's Settings, open Add-ons, choose Enable Banking Connect, then View permissions, tick api.enablebanking.com and try again.";

  it('names the host and the way to tick it, for a request refused with its code or by its text', () => {
    expect(formatEnglish(unapprovedMessage(coded(), { request: API_URL })!)).toBe(REQUEST);
    expect(formatEnglish(unapprovedMessage(new Error(NETWORK), { request: API_URL })!)).toBe(REQUEST);
  });

  it('asks to open the page again, for a page', () => {
    const text = formatEnglish(
      unapprovedMessage(new Error(PAGE), { page: 'https://enablebanking.com/cp/applications' })!,
    );
    expect(text).toContain('enablebanking.com is not approved');
    expect(text).toContain('open the page again');
  });

  it('says tilisy-sandbox is only for a Sandbox application', () => {
    const text = formatEnglish(
      unapprovedMessage(new Error(PAGE), { page: 'https://tilisy-sandbox.enablebanking.com/ais' })!,
    );
    expect(text).toContain('tilisy-sandbox.enablebanking.com');
    expect(text).toContain('only for a Sandbox application');
  });

  it('leaves another error alone', () => {
    expect(unapprovedMessage(new Error('Addon network host is not allowed'), { request: API_URL })).toBeUndefined();
    expect(unapprovedMessage(new Error('boom'), { page: 'https://enablebanking.com/' })).toBeUndefined();
  });
});

describe('isHostApproved', () => {
  it('matches an entry exactly, whatever its case or a final dot', () => {
    expect(isHostApproved(['api.enablebanking.com'], 'api.enablebanking.com')).toBe(true);
    expect(isHostApproved(['API.EnableBanking.com.'], 'api.enablebanking.com')).toBe(true);
    expect(isHostApproved(['enablebanking.com'], 'api.enablebanking.com')).toBe(false);
    expect(isHostApproved([], 'api.enablebanking.com')).toBe(false);
  });

  it('lets a wildcard cover the subdomains, not the domain itself', () => {
    expect(isHostApproved(['*.enablebanking.com'], 'api.enablebanking.com')).toBe(true);
    expect(isHostApproved(['*.enablebanking.com'], 'a.b.enablebanking.com')).toBe(true);
    expect(isHostApproved(['*.enablebanking.com'], 'enablebanking.com')).toBe(false);
    expect(isHostApproved(['*.enablebanking.com'], 'notenablebanking.com')).toBe(false);
  });
});

describe('readApprovedHosts', () => {
  it('gives the hosts the user approved', async () => {
    const network = { getApprovedHosts: vi.fn(async () => ['api.enablebanking.com']) };
    await expect(readApprovedHosts(network)).resolves.toEqual(['api.enablebanking.com']);
  });

  it('gives an empty list when none is approved: that is known, not unknown', async () => {
    await expect(readApprovedHosts({ getApprovedHosts: async () => [] })).resolves.toEqual([]);
  });

  it.each([
    ['an older Wealthfolio', new Error("Unknown addon host API method 'network.getApprovedHosts'")],
    ['any other refusal', new Error('Addon host call failed')],
  ])('leaves the approvals unknown for %s', async (_, error) => {
    await expect(readApprovedHosts({ getApprovedHosts: async () => Promise.reject(error) })).resolves.toBeUndefined();
  });

  it('leaves them unknown when the method is missing, or answers something else', async () => {
    await expect(readApprovedHosts({})).resolves.toBeUndefined();
    await expect(readApprovedHosts({ getApprovedHosts: async () => 'api.enablebanking.com' })).resolves.toBeUndefined();
    await expect(readApprovedHosts({ getApprovedHosts: async () => [1] })).resolves.toBeUndefined();
  });
});

describe('approvedHostsOnce', () => {
  it('asks the host once for the same network, dated when it answered, and again for another one', async () => {
    const network = { getApprovedHosts: vi.fn(async () => ['api.enablebanking.com']) };
    await approvedHostsOnce(network, () => 7);
    await expect(approvedHostsOnce(network, () => 9)).resolves.toEqual({ hosts: ['api.enablebanking.com'], readAt: 7 });
    expect(network.getApprovedHosts).toHaveBeenCalledTimes(1);

    const other = { getApprovedHosts: vi.fn(async () => []) };
    await expect(approvedHostsOnce(other, () => 9)).resolves.toEqual({ hosts: [], readAt: 9 });
    expect(other.getApprovedHosts).toHaveBeenCalledTimes(1);
  });

  it('does not ask again after a refusal: an older Wealthfolio stays one until the addon reloads', async () => {
    const network = { getApprovedHosts: vi.fn(async () => Promise.reject(new Error('Unknown addon host API method'))) };
    await expect(approvedHostsOnce(network)).resolves.toBeUndefined();
    await expect(approvedHostsOnce(network)).resolves.toBeUndefined();
    expect(network.getApprovedHosts).toHaveBeenCalledTimes(1);
  });
});

describe('hostStatus', () => {
  it('tells whether a host is approved, with when it was read', () => {
    const approvals = { hosts: ['api.enablebanking.com'], readAt: 5 };
    expect(hostStatus(approvals, API_HOST)).toEqual({ approved: true, readAt: 5 });
    expect(hostStatus(approvals, 'tilisy.enablebanking.com')).toEqual({ approved: false, readAt: 5 });
  });

  it('says nothing while the approvals are unknown', () => {
    expect(hostStatus(undefined, API_HOST)).toBeUndefined();
  });
});

describe('signInHost', () => {
  it('is the Sandbox pages for a Sandbox application, the production ones otherwise', () => {
    expect(signInHost('SANDBOX')).toBe('tilisy-sandbox.enablebanking.com');
    expect(signInHost('PRODUCTION')).toBe('tilisy.enablebanking.com');
  });

  it('is unknown while the application is', () => {
    expect(signInHost(undefined)).toBeUndefined();
    expect(signInHost('')).toBeUndefined();
  });
});

describe('hostWarnings', () => {
  const approvals = (...hosts: string[]) => ({ hosts, readAt: 1 });
  const api = msg('hostApproval.blocked', { host: 'api.enablebanking.com' });
  const signIn = (host: string) => msg('hostApproval.blockedSignIn', { host });

  it('warns of api.enablebanking.com before any call, once it is known to be unapproved', () => {
    expect(hostWarnings(approvals(), undefined, false)).toEqual([api]);
    expect(hostWarnings(approvals('api.enablebanking.com'), undefined, false)).toEqual([]);
    expect(formatEnglish(api)).toBe(
      "Wealthfolio blocks the requests to Enable Banking because api.enablebanking.com is not approved for this addon. In Wealthfolio's Settings, open Add-ons, choose Enable Banking Connect, then View permissions, and tick api.enablebanking.com.",
    );
  });

  it('warns of the sign-in host of the checked application too, when the step opens it', () => {
    expect(hostWarnings(approvals('api.enablebanking.com'), 'PRODUCTION', true)).toEqual([
      signIn('tilisy.enablebanking.com'),
    ]);
    expect(hostWarnings(approvals(), 'SANDBOX', true)).toEqual([api, signIn('tilisy-sandbox.enablebanking.com')]);
    expect(hostWarnings(approvals('*.enablebanking.com'), 'SANDBOX', true)).toEqual([]);
    expect(hostWarnings(approvals('api.enablebanking.com'), 'PRODUCTION', false)).toEqual([]);
  });

  it('leaves api.enablebanking.com to a page that tells it where its list would be', () => {
    expect(hostWarnings(approvals(), 'SANDBOX', true, { apiTold: true })).toEqual([
      signIn('tilisy-sandbox.enablebanking.com'),
    ]);
    expect(hostWarnings(approvals(), 'PRODUCTION', false, { apiTold: true })).toEqual([]);
  });

  it('says nothing of a host it cannot know: approvals unknown, or no application checked', () => {
    expect(hostWarnings(undefined, 'PRODUCTION', true)).toEqual([]);
    expect(hostWarnings(approvals('api.enablebanking.com'), undefined, true)).toEqual([]);
  });
});
