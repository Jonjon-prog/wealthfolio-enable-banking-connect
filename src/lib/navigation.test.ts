import { describe, expect, it, vi } from 'vitest';
import { formatEnglish } from './message';
import {
  hostNavigation,
  openAuthPage as open,
  readHostRedirectUri,
  type HostNavigation,
  type OpenOutcome,
} from './navigation';

const URL = 'https://tilisy.enablebanking.com/ais/start?sessionid=abc';
const STATE = '0b6f3f7e-6a43-4a5e-9a39-3c1f0f9d2b11';
/** A desktop return page, as Settings holds it. */
const RELAY = 'https://example.com/wf-callback';
const AUTH = { url: URL, state: STATE, redirectUrl: RELAY, isCurrent: () => true };
const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
/** The addon route a web install declared before the host had its own return page. */
const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';
const PASTE = 'You can still paste the address your bank returned to.';
const DECLINED = 'The user declined to open the external URL';
const MOBILE = 'Sign-in redirects are not available in the mobile app';
const unknown = (method: string) => new Error(`Unknown addon host API method 'navigation.${method}'`);

const DECLINED_REASON =
  'You chose not to open your bank. To connect anyway, copy the link into your browser, then paste the address your bank returns to.';

/** The outcome with its reason in English, as the user reads it today. */
const english = (outcome: OpenOutcome) =>
  outcome.kind === 'manual' && outcome.reason ? { ...outcome, reason: formatEnglish(outcome.reason) } : outcome;
const openAuthPage = async (...args: Parameters<typeof open>) => english(await open(...args));

function nav(overrides: Partial<HostNavigation> = {}): Partial<HostNavigation> {
  return {
    startRedirectFlow: vi.fn().mockRejectedValue(unknown('startRedirectFlow')),
    openExternal: vi.fn().mockRejectedValue(unknown('openExternal')),
    ...overrides,
  };
}

describe('openAuthPage', () => {
  it('returns the code when the host brings the bank answer back', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ code: 'c0de', state: STATE }) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'returned',
      callback: { code: 'c0de', state: STATE },
    });
    expect(n.startRedirectFlow).toHaveBeenCalledWith({ url: URL, state: STATE });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('reports the bank error and ignores any code next to it', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockResolvedValue({
        code: 'c0de',
        state: STATE,
        error: 'access_denied',
        errorDescription: 'User cancelled',
      }),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'returned',
      callback: { error: 'access_denied: User cancelled' },
    });
  });

  it('reports the bank error code alone when it gives no description', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE, error: 'access_denied' }) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'returned',
      callback: { error: 'access_denied' },
    });
  });

  it('refuses an answer for another state', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockResolvedValue({ code: 'c0de', state: 'ffffffff-ffff-ffff-ffff-ffffffffffff' }),
    });
    const outcome = await openAuthPage(n, AUTH);
    expect(outcome).toEqual({
      kind: 'manual',
      reason: `The answer from the bank does not match this sign-in. ${PASTE}`,
    });
    expect(JSON.stringify(outcome)).not.toContain('c0de');
    expect(JSON.stringify(outcome)).not.toContain(STATE);
  });

  it('refuses an answer with neither code nor error', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE }) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: `The bank sent no answer back. ${PASTE}`,
    });
  });

  it('opens the page in the browser when the host has no redirect flow', async () => {
    const n = nav({ openExternal: vi.fn().mockResolvedValue(undefined) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'opened' });
    expect(n.openExternal).toHaveBeenCalledWith(URL);
  });

  it('opens the page in the browser on the mobile app', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error(MOBILE)),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'opened' });
    expect(n.openExternal).toHaveBeenCalledWith(URL);
  });

  it('tells the user they declined the browser after the mobile app refused the redirect flow', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error(MOBILE)),
      openExternal: vi.fn().mockRejectedValue(new Error(DECLINED)),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: DECLINED_REASON });
  });

  it('does not open the browser for a sign-in replaced while the redirect flow was pending', async () => {
    let current = true;
    const n = nav({
      startRedirectFlow: vi.fn().mockImplementation(async () => {
        current = false;
        throw new Error(MOBILE);
      }),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, { ...AUTH, isCurrent: () => current })).resolves.toEqual({ kind: 'manual' });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('keeps the transient "cannot be received" refusal as a stop, without the browser', async () => {
    const message = 'Sign-in results cannot be received right now';
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error(message)),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: `${message}. ${PASTE}` });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('opens the page in the browser on the older desktop-only wording', async () => {
    const n = nav({
      startRedirectFlow: vi
        .fn()
        .mockRejectedValue(new Error('Sign-in redirects are available only in the desktop app')),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'opened' });
  });

  it('treats a missing method as an older host', async () => {
    const n: Partial<HostNavigation> = { openExternal: vi.fn().mockResolvedValue(undefined) };
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'opened' });
  });

  it('falls back to copy and paste on a host with neither method', async () => {
    await expect(openAuthPage(nav(), AUTH)).resolves.toEqual({ kind: 'manual' });
    await expect(openAuthPage({}, AUTH)).resolves.toEqual({ kind: 'manual' });
  });

  it('does not ask again in the browser once the user declined the redirect flow', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error(DECLINED)),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: DECLINED_REASON,
    });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('passes on why the redirect flow ended', async () => {
    for (const message of [
      'The sign-in did not complete in time',
      'Another sign-in replaced this one',
      'The sign-in was cancelled',
    ]) {
      const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(message)) });
      await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: `${message}. ${PASTE}` });
    }
  });

  it('tells the user they declined to open the page in the browser', async () => {
    const n = nav({ openExternal: vi.fn().mockRejectedValue(DECLINED) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: DECLINED_REASON,
    });
  });

  it('passes on why the browser did not open', async () => {
    const n = nav({
      openExternal: vi.fn().mockRejectedValue(new Error('External URLs cannot be confirmed right now')),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: `External URLs cannot be confirmed right now. ${PASTE}`,
    });
  });
});

describe('openAuthPage return address', () => {
  const code = () => vi.fn().mockResolvedValue({ code: 'c0de', state: STATE });
  const returned = { kind: 'returned', callback: { code: 'c0de', state: STATE } };
  const host = (redirectUri: string, overrides: Partial<HostNavigation> = {}) =>
    nav({
      getRedirectUri: vi.fn().mockResolvedValue(redirectUri),
      startRedirectFlow: code(),
      openExternal: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });

  it('waits for the web redirect flow when the saved address is the host return page', async () => {
    const n = host(WEB_RETURN);
    await expect(openAuthPage(n, { ...AUTH, redirectUrl: WEB_RETURN })).resolves.toEqual(returned);
    expect(n.startRedirectFlow).toHaveBeenCalledWith({ url: URL, state: STATE });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('opens the browser on the web when the saved address is the old addon route', async () => {
    const n = host(WEB_RETURN);
    await expect(openAuthPage(n, { ...AUTH, redirectUrl: OLD_ROUTE })).resolves.toEqual({ kind: 'opened' });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
    expect(n.openExternal).toHaveBeenCalledWith(URL);
  });

  it('falls back to copy and paste, without a reason, when that web host cannot open the browser', async () => {
    const n = host(WEB_RETURN, { openExternal: vi.fn().mockRejectedValue(unknown('openExternal')) });
    await expect(openAuthPage(n, { ...AUTH, redirectUrl: OLD_ROUTE })).resolves.toEqual({ kind: 'manual' });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
  });

  it('asks only once on that web host when the user declines to open the browser', async () => {
    const n = host(WEB_RETURN, { openExternal: vi.fn().mockRejectedValue(new Error(DECLINED)) });
    await expect(openAuthPage(n, { ...AUTH, redirectUrl: OLD_ROUTE })).resolves.toEqual({
      kind: 'manual',
      reason: DECLINED_REASON,
    });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
  });

  it('treats a local http instance as the web', async () => {
    const n = host('http://localhost:8088/addon-callback/enable-banking-connect');
    const redirectUrl = 'http://localhost:8088/addons/enable-banking-connect';
    await expect(openAuthPage(n, { ...AUTH, redirectUrl })).resolves.toEqual({ kind: 'opened' });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
  });

  it('keeps the redirect flow on desktop, where Settings holds the return page', async () => {
    const n = host(DESKTOP_RETURN);
    await expect(openAuthPage(n, AUTH)).resolves.toEqual(returned);
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('keeps the current order on a host without getRedirectUri', async () => {
    for (const n of [
      host(WEB_RETURN, { getRedirectUri: vi.fn().mockRejectedValue(unknown('getRedirectUri')) }),
      nav({ startRedirectFlow: code(), openExternal: vi.fn().mockResolvedValue(undefined) }),
    ]) {
      await expect(openAuthPage(n, { ...AUTH, redirectUrl: OLD_ROUTE })).resolves.toEqual(returned);
      expect(n.openExternal).not.toHaveBeenCalled();
    }
  });

  it('keeps the current order when getRedirectUri fails otherwise', async () => {
    const n = host(WEB_RETURN, { getRedirectUri: vi.fn().mockRejectedValue(new Error('Something went wrong')) });
    await expect(openAuthPage(n, { ...AUTH, redirectUrl: OLD_ROUTE })).resolves.toEqual(returned);
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('leaves the bank to a newer sign-in started during the lookup', async () => {
    for (const redirectUrl of [WEB_RETURN, OLD_ROUTE]) {
      const n = host(WEB_RETURN);
      await expect(openAuthPage(n, { ...AUTH, redirectUrl, isCurrent: () => false })).resolves.toEqual({
        kind: 'manual',
      });
      expect(n.startRedirectFlow).not.toHaveBeenCalled();
      expect(n.openExternal).not.toHaveBeenCalled();
    }
  });

  it('compares the addresses exactly, as Enable Banking does', async () => {
    for (const redirectUrl of [
      `${WEB_RETURN}/`,
      'https://Wealthfolio.example.com/addon-callback/enable-banking-connect',
    ]) {
      const n = host(WEB_RETURN);
      await expect(openAuthPage(n, { ...AUTH, redirectUrl })).resolves.toEqual({ kind: 'opened' });
      expect(n.startRedirectFlow).not.toHaveBeenCalled();
    }
  });
});

describe('readHostRedirectUri', () => {
  it('gives the address the host expects', async () => {
    await expect(readHostRedirectUri({ getRedirectUri: vi.fn().mockResolvedValue(WEB_RETURN) })).resolves.toBe(
      WEB_RETURN,
    );
  });

  it('gives nothing on a host that lacks the method, fails or answers something else', async () => {
    for (const n of [
      {},
      { getRedirectUri: vi.fn().mockRejectedValue(unknown('getRedirectUri')) },
      { getRedirectUri: vi.fn().mockRejectedValue(new Error('Something went wrong')) },
      { getRedirectUri: vi.fn().mockResolvedValue(42 as unknown as string) },
    ]) {
      await expect(readHostRedirectUri(n)).resolves.toBeUndefined();
    }
    await expect(readHostRedirectUri(undefined as unknown as object)).resolves.toBeUndefined();
  });
});

describe('hostNavigation', () => {
  it('exposes the navigation object with the newer methods typed as optional', () => {
    const navigation = { navigate: async () => undefined };
    expect(hostNavigation(navigation)).toBe(navigation);
  });
});
