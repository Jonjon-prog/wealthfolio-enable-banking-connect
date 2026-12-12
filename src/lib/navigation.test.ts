import { describe, expect, it, vi } from 'vitest';
import { formatEnglish, msg } from './message';
import {
  CONTROL_PANEL_URL,
  hostNavigation,
  openAuthPage as open,
  openPage,
  pasteAllowed,
  readHostRedirectUri,
  returnMode,
  type HostNavigation,
  type OpenOutcome,
} from './navigation';

const URL = 'https://tilisy.enablebanking.com/ais/start?sessionid=abc';
const STATE = '0b6f3f7e-6a43-4a5e-9a39-3c1f0f9d2b11';
/** A desktop return page, as Settings holds it. */
const RELAY = 'https://example.com/wf-callback';
const AUTH = { url: URL, state: STATE, mode: 'flow', isCurrent: () => true } as const;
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
const TIMED_OUT =
  'The sign-in did not finish within 10 minutes, so Wealthfolio stopped waiting. If your bank sent you to your redirect page, paste its address below; otherwise open your bank again.';
const HOST_STOPPED =
  "Wealthfolio could not bring your bank's answer back. You can still paste the address your bank returned to.";
const BROWSER_FAILED =
  'Wealthfolio could not open your bank. Copy the link into your browser, then paste the address your bank returns to.';
const TIMEOUT = 'The sign-in did not complete in time';

type Shown = Exclude<OpenOutcome, { kind: 'manual' }> | { kind: 'manual'; reason?: string; detail?: string };

/** The outcome with its sentence in English, as the user reads it, and the host text apart. */
const english = (outcome: OpenOutcome): Shown => {
  if (outcome.kind !== 'manual' || !outcome.note) return outcome;
  const { message, detail } = outcome.note;
  return { kind: 'manual', reason: formatEnglish(message), ...(detail && { detail }) };
};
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
      callback: { error: 'access_denied', description: 'User cancelled', state: STATE },
    });
  });

  it('reports the bank error code alone when it gives no description', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE, error: 'access_denied' }) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'returned',
      callback: { error: 'access_denied', state: STATE },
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
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: HOST_STOPPED, detail: message });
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

  it('says the sign-in timed out, offers the paste, and keeps the host text apart', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(TIMEOUT)) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: TIMED_OUT, detail: TIMEOUT });
  });

  it('keeps why the redirect flow ended apart from the sentence', async () => {
    for (const message of ['Another sign-in replaced this one', 'The sign-in was cancelled']) {
      const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(message)) });
      await expect(openAuthPage(n, AUTH)).resolves.toEqual({ kind: 'manual', reason: HOST_STOPPED, detail: message });
    }
  });

  it('tells the user they declined to open the page in the browser', async () => {
    const n = nav({ openExternal: vi.fn().mockRejectedValue(DECLINED) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: DECLINED_REASON,
    });
  });

  it('says the bank did not open, and keeps why apart', async () => {
    const n = nav({
      openExternal: vi.fn().mockRejectedValue(new Error('External URLs cannot be confirmed right now')),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: BROWSER_FAILED,
      detail: 'External URLs cannot be confirmed right now',
    });
  });
});

describe('openAuthPage when the host is not approved', () => {
  const REFUSAL = new Error('Addon external URL host is not an approved network host');
  const reason = (host: string) => formatEnglish(msg('hostApproval.page', { host }));
  const sandboxReason = (host: string) => formatEnglish(msg('hostApproval.sandboxPage', { host }));

  it('names the host instead of the host text, and offers the paste, when the redirect flow is refused', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(REFUSAL) });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: reason('tilisy.enablebanking.com'),
    });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('says a Sandbox host is only for a Sandbox application', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(REFUSAL) });
    const url = 'https://tilisy-sandbox.enablebanking.com/ais/start?sessionid=abc';
    await expect(openAuthPage(n, { ...AUTH, url })).resolves.toEqual({
      kind: 'manual',
      reason: sandboxReason('tilisy-sandbox.enablebanking.com'),
    });
  });

  it('names the host when the browser opening is refused', async () => {
    const n = nav({ openExternal: vi.fn().mockRejectedValue(REFUSAL) });
    await expect(openAuthPage(n, { ...AUTH, mode: 'web-elsewhere' })).resolves.toEqual({
      kind: 'manual',
      reason: reason('tilisy.enablebanking.com'),
    });
  });

  it('names the host on the web host too, where nothing can be pasted', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockRejectedValue(REFUSAL) });
    await expect(openAuthPage(n, { ...AUTH, mode: 'web-host' })).resolves.toEqual({
      kind: 'manual',
      reason: reason('tilisy.enablebanking.com'),
    });
  });

  it('keeps a local-host refusal as the host wrote it, apart from the sentence', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error('Addon external URL host is not allowed')),
    });
    await expect(openAuthPage(n, AUTH)).resolves.toEqual({
      kind: 'manual',
      reason: HOST_STOPPED,
      detail: 'Addon external URL host is not allowed',
    });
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

describe('returnMode', () => {
  it('leaves the return to the web host when the saved address is its return page', () => {
    expect(returnMode(WEB_RETURN, WEB_RETURN)).toBe('web-host');
    const local = 'http://localhost:8088/addon-callback/enable-banking-connect';
    expect(returnMode(local, local)).toBe('web-host');
  });

  it('sends the bank elsewhere on the web when the saved address differs, even by one character', () => {
    for (const saved of [
      OLD_ROUTE,
      `${WEB_RETURN}/`,
      'https://Wealthfolio.example.com/addon-callback/enable-banking-connect',
      RELAY,
      '',
    ]) {
      expect(returnMode(WEB_RETURN, saved)).toBe('web-elsewhere');
    }
    expect(returnMode('http://localhost:8088/addon-callback/enable-banking-connect', OLD_ROUTE)).toBe('web-elsewhere');
  });

  it('keeps the redirect flow on desktop, on mobile and on a host without getRedirectUri', () => {
    expect(returnMode(DESKTOP_RETURN, RELAY)).toBe('flow');
    expect(returnMode(DESKTOP_RETURN, DESKTOP_RETURN)).toBe('flow');
    expect(returnMode(undefined, OLD_ROUTE)).toBe('flow');
    expect(returnMode(undefined, WEB_RETURN)).toBe('flow');
  });
});

describe('pasteAllowed', () => {
  it('offers to paste everywhere but where the web host keeps the return', () => {
    expect(pasteAllowed('web-host')).toBe(false);
    expect(pasteAllowed('web-elsewhere')).toBe(true);
    expect(pasteAllowed('flow')).toBe(true);
    expect(pasteAllowed(undefined)).toBe(true);
  });
});

describe('openAuthPage by return mode', () => {
  const code = () => vi.fn().mockResolvedValue({ code: 'c0de', state: STATE });
  const returned = { kind: 'returned', callback: { code: 'c0de', state: STATE } };
  const host = (overrides: Partial<HostNavigation> = {}) =>
    nav({ startRedirectFlow: code(), openExternal: vi.fn().mockResolvedValue(undefined), ...overrides });
  const WEB_HOST = { ...AUTH, mode: 'web-host' } as const;
  const ELSEWHERE = { ...AUTH, mode: 'web-elsewhere' } as const;
  const RESTART = 'Open your bank again to start a new sign-in.';
  const DECLINED_RESTART = 'You chose not to open your bank. To connect anyway, open your bank again and confirm.';

  it('waits for the web redirect flow when the web host keeps the return', async () => {
    const n = host();
    await expect(openAuthPage(n, WEB_HOST)).resolves.toEqual(returned);
    expect(n.startRedirectFlow).toHaveBeenCalledWith({ url: URL, state: STATE });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('never asks the host for its address itself', async () => {
    const n = host({ getRedirectUri: vi.fn().mockResolvedValue(WEB_RETURN) });
    for (const auth of [AUTH, WEB_HOST, ELSEWHERE]) await openAuthPage(n, auth);
    expect(n.getRedirectUri).not.toHaveBeenCalled();
  });

  it('asks to start again, without pasting, when the user declines on the web host', async () => {
    const n = host({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(DECLINED)) });
    await expect(openAuthPage(n, WEB_HOST)).resolves.toEqual({ kind: 'manual', reason: DECLINED_RESTART });
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('says the sign-in timed out and asks to start again, without pasting, on the web host', async () => {
    const n = host({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(TIMEOUT)) });
    await expect(openAuthPage(n, WEB_HOST)).resolves.toEqual({
      kind: 'manual',
      reason: `The sign-in did not finish within 10 minutes, so Wealthfolio stopped waiting. ${RESTART}`,
      detail: TIMEOUT,
    });
  });

  it('asks to start again, without pasting, whenever the web host stops waiting', async () => {
    for (const message of [
      'The sign-in was cancelled',
      'Another sign-in replaced this one',
      'Sign-in results cannot be received right now',
    ]) {
      const n = host({ startRedirectFlow: vi.fn().mockRejectedValue(new Error(message)) });
      await expect(openAuthPage(n, WEB_HOST)).resolves.toEqual({
        kind: 'manual',
        reason: `Wealthfolio could not bring your bank's answer back. ${RESTART}`,
        detail: message,
      });
    }
    const mismatch = host({
      startRedirectFlow: vi.fn().mockResolvedValue({ code: 'c0de', state: 'other-state-0000' }),
    });
    await expect(openAuthPage(mismatch, WEB_HOST)).resolves.toEqual({
      kind: 'manual',
      reason: `The answer from the bank does not match this sign-in. ${RESTART}`,
    });
    const empty = host({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE }) });
    await expect(openAuthPage(empty, WEB_HOST)).resolves.toEqual({
      kind: 'manual',
      reason: `The bank sent no answer back. ${RESTART}`,
    });
  });

  it('does not open the browser on the web host, where the bank could not come back', async () => {
    const n = host({ startRedirectFlow: vi.fn().mockRejectedValue(unknown('startRedirectFlow')) });
    const outcome = await openAuthPage(n, WEB_HOST);
    expect(outcome).toMatchObject({ kind: 'manual' });
    expect(outcome.kind === 'manual' && outcome.reason).toContain(RESTART);
    expect(n.openExternal).not.toHaveBeenCalled();
  });

  it('opens the browser on the web when the saved address is elsewhere', async () => {
    const n = host();
    await expect(openAuthPage(n, ELSEWHERE)).resolves.toEqual({ kind: 'opened' });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
    expect(n.openExternal).toHaveBeenCalledWith(URL);
  });

  it('falls back to copy and paste, without a reason, when that web host cannot open the browser', async () => {
    const n = host({ openExternal: vi.fn().mockRejectedValue(unknown('openExternal')) });
    await expect(openAuthPage(n, ELSEWHERE)).resolves.toEqual({ kind: 'manual' });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
  });

  it('keeps pasting in the reason when the user declines the browser on that web host', async () => {
    const n = host({ openExternal: vi.fn().mockRejectedValue(new Error(DECLINED)) });
    await expect(openAuthPage(n, ELSEWHERE)).resolves.toEqual({ kind: 'manual', reason: DECLINED_REASON });
    expect(n.startRedirectFlow).not.toHaveBeenCalled();
  });

  it('keeps the redirect flow first in the flow mode', async () => {
    const n = host();
    await expect(openAuthPage(n, AUTH)).resolves.toEqual(returned);
    expect(n.openExternal).not.toHaveBeenCalled();
  });
});

describe('hostNavigation', () => {
  it('exposes the navigation object with the newer methods typed as optional', () => {
    const navigation = { navigate: async () => undefined };
    expect(hostNavigation(navigation)).toBe(navigation);
  });
});

describe('openPage', () => {
  it('opens the Control Panel in the browser', async () => {
    const openExternal = vi.fn().mockResolvedValue(undefined);
    await expect(openPage({ openExternal }, CONTROL_PANEL_URL)).resolves.toBe('opened');
    expect(openExternal).toHaveBeenCalledWith('https://enablebanking.com/cp/applications');
  });

  it('shows nothing more when the user declines', async () => {
    await expect(openPage({ openExternal: vi.fn().mockRejectedValue(new Error(DECLINED)) }, URL)).resolves.toBe(
      'declined',
    );
    await expect(openPage({ openExternal: vi.fn().mockRejectedValue(DECLINED) }, URL)).resolves.toBe('declined');
  });

  it.each([
    ['an older host, without the method', unknown('openExternal')],
    ['a passing refusal', new Error('External URLs cannot be confirmed right now')],
  ])('leaves the address to copy on %s', async (_, error) => {
    await expect(openPage({ openExternal: vi.fn().mockRejectedValue(error) }, URL)).resolves.toBe('manual');
  });

  it('names the host to approve, and still leaves the address to copy, when the host is not approved', async () => {
    const refusal = new Error('Addon external URL host is not an approved network host');
    const result = await openPage({ openExternal: vi.fn().mockRejectedValue(refusal) }, CONTROL_PANEL_URL);
    expect(result).toEqual({ unapproved: msg('hostApproval.page', { host: 'enablebanking.com' }) });
  });

  it('does not take a local-host refusal for an approval', async () => {
    const refusal = new Error('Addon external URL host is not allowed');
    await expect(openPage({ openExternal: vi.fn().mockRejectedValue(refusal) }, URL)).resolves.toBe('manual');
  });

  it('leaves the address to copy when the host has no openExternal at all', async () => {
    await expect(openPage({}, URL)).resolves.toBe('manual');
  });
});
