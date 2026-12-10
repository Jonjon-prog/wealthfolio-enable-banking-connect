import { describe, expect, it, vi } from 'vitest';
import { formatEnglish } from './message';
import { hostNavigation, openAuthPage as open, type HostNavigation, type OpenOutcome } from './navigation';

const URL = 'https://tilisy.enablebanking.com/ais/start?sessionid=abc';
const STATE = '0b6f3f7e-6a43-4a5e-9a39-3c1f0f9d2b11';
const PASTE = 'You can still paste the address your bank returned to.';
const DECLINED = 'The user declined to open the external URL';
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
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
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
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
      kind: 'returned',
      callback: { error: 'access_denied: User cancelled' },
    });
  });

  it('reports the bank error code alone when it gives no description', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE, error: 'access_denied' }) });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
      kind: 'returned',
      callback: { error: 'access_denied' },
    });
  });

  it('refuses an answer for another state', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockResolvedValue({ code: 'c0de', state: 'ffffffff-ffff-ffff-ffff-ffffffffffff' }),
    });
    const outcome = await openAuthPage(n, URL, STATE);
    expect(outcome).toEqual({
      kind: 'manual',
      reason: `The answer from the bank does not match this sign-in. ${PASTE}`,
    });
    expect(JSON.stringify(outcome)).not.toContain('c0de');
    expect(JSON.stringify(outcome)).not.toContain(STATE);
  });

  it('refuses an answer with neither code nor error', async () => {
    const n = nav({ startRedirectFlow: vi.fn().mockResolvedValue({ state: STATE }) });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
      kind: 'manual',
      reason: `The bank sent no answer back. ${PASTE}`,
    });
  });

  it('opens the page in the browser when the host has no redirect flow', async () => {
    const n = nav({ openExternal: vi.fn().mockResolvedValue(undefined) });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({ kind: 'opened' });
    expect(n.openExternal).toHaveBeenCalledWith(URL);
  });

  it('opens the page in the browser outside the desktop app', async () => {
    const n = nav({
      startRedirectFlow: vi
        .fn()
        .mockRejectedValue(new Error('Sign-in redirects are available only in the desktop app')),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({ kind: 'opened' });
  });

  it('treats a missing method as an older host', async () => {
    const n: Partial<HostNavigation> = { openExternal: vi.fn().mockResolvedValue(undefined) };
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({ kind: 'opened' });
  });

  it('falls back to copy and paste on a host with neither method', async () => {
    await expect(openAuthPage(nav(), URL, STATE)).resolves.toEqual({ kind: 'manual' });
    await expect(openAuthPage({}, URL, STATE)).resolves.toEqual({ kind: 'manual' });
  });

  it('does not ask again in the browser once the user declined the redirect flow', async () => {
    const n = nav({
      startRedirectFlow: vi.fn().mockRejectedValue(new Error(DECLINED)),
      openExternal: vi.fn().mockResolvedValue(undefined),
    });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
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
      await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({ kind: 'manual', reason: `${message}. ${PASTE}` });
    }
  });

  it('tells the user they declined to open the page in the browser', async () => {
    const n = nav({ openExternal: vi.fn().mockRejectedValue(DECLINED) });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
      kind: 'manual',
      reason: DECLINED_REASON,
    });
  });

  it('passes on why the browser did not open', async () => {
    const n = nav({
      openExternal: vi.fn().mockRejectedValue(new Error('External URLs cannot be confirmed right now')),
    });
    await expect(openAuthPage(n, URL, STATE)).resolves.toEqual({
      kind: 'manual',
      reason: `External URLs cannot be confirmed right now. ${PASTE}`,
    });
  });
});

describe('hostNavigation', () => {
  it('exposes the navigation object with the newer methods typed as optional', () => {
    const navigation = { navigate: async () => undefined };
    expect(hostNavigation(navigation)).toBe(navigation);
  });
});
