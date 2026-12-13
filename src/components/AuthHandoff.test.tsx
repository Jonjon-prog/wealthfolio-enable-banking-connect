// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installHostUiI18n } from '../../demo/host-ui-i18n';
import type { AuthStatus, BankSync } from '../hooks/useBankSync';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import { msg } from '../lib/message';
import type { ReturnMode } from '../lib/navigation';
import { AuthHandoff } from './AuthHandoff';

beforeAll(() => {
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: () => {},
    useAddonTranslation: () => ({ t: (key, options) => translate(resources, 'en', key, options), language: 'en' }),
  };
  installHostUiI18n('en');
});

afterEach(cleanup);

const LINK = 'https://tilisy.enablebanking.com/ais/start?sessionid=abc';

function fakeApp(authMode: ReturnMode, authStatus: AuthStatus, overrides: Partial<BankSync> = {}): BankSync {
  return {
    authUrl: LINK,
    authMode,
    authStatus,
    authNote: undefined,
    canReopen: true,
    reopenAuth: vi.fn(),
    submitReturnUrl: vi.fn(async () => false),
    api: { toast: { success: vi.fn(), info: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}

const pasteField = () => screen.queryByLabelText('Address the bank returned to');
const link = () => screen.queryByLabelText('Bank authorization link');
const openAgain = () => screen.getByRole('button', { name: 'Open my bank again' });

describe('AuthHandoff when the web host keeps the return', () => {
  it('keeps the link while waiting, without offering to paste', () => {
    render(<AuthHandoff app={fakeApp('web-host', 'waiting')} />);
    expect(link()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByText(/Keep this tab open/)).toBeTruthy();
    expect(pasteField()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finish' })).toBeNull();
  });

  it('only offers to start again once the sign-in stopped, with the host text folded apart', () => {
    const app = fakeApp('web-host', 'manual', {
      authNote: { message: msg('auth.timedOutRestart'), detail: 'The sign-in did not complete in time', tone: 'alert' },
    });
    const { container } = render(<AuthHandoff app={app} />);
    expect(container.querySelector('.ebs-note')!.className).toContain('ebs-warn');
    expect(pasteField()).toBeNull();
    expect(link()).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'The sign-in did not finish within 10 minutes, so Wealthfolio stopped waiting. Open your bank again to start a new sign-in.',
    );
    const details = screen.getByText('Details').closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('The sign-in did not complete in time');
    expect(openAgain().className).toContain('ebs-btn-primary');
    openAgain().click();
    expect(app.reopenAuth).toHaveBeenCalled();
  });

  it('stays neutral when the user declined the dialog', () => {
    const app = fakeApp('web-host', 'manual', { authNote: { message: msg('auth.declinedRestart'), tone: 'neutral' } });
    const { container } = render(<AuthHandoff app={app} />);
    expect(container.querySelector('.ebs-note')!.className).toContain('ebs-info');
    expect(screen.queryByText('Details')).toBeNull();
  });

  it('says the bank opens in another tab, which sends the user back here', () => {
    render(<AuthHandoff app={fakeApp('web-host', 'waiting')} />);
    expect(
      screen.getByText(
        /Waiting for your bank in another tab… Once you authorize there, the other tab asks you to come back here\./,
      ),
    ).toBeTruthy();
  });

  it('says the sign-in did not finish when it stopped without a reason', () => {
    render(<AuthHandoff app={fakeApp('web-host', 'manual')} />);
    expect(pasteField()).toBeNull();
    expect(screen.getByText('This sign-in did not finish. Open your bank again to start a new one.')).toBeTruthy();
  });
});

describe('AuthHandoff everywhere else', () => {
  it.each<[ReturnMode | undefined, AuthStatus]>([
    ['flow', 'waiting'],
    ['flow', 'manual'],
    ['flow', 'opened'],
    ['web-elsewhere', 'opened'],
    ['web-elsewhere', 'manual'],
    [undefined, 'manual'],
  ])('keeps the link and the paste field (%s, %s)', (mode, status) => {
    render(<AuthHandoff app={fakeApp(mode as ReturnMode, status)} />);
    expect(link()).toBeTruthy();
    expect(pasteField()).toBeTruthy();
    expect(screen.getByText(/Paste the full address shown there/)).toBeTruthy();
    expect(openAgain().className).not.toContain('ebs-btn-primary');
  });
});

describe('AuthHandoff while waiting', () => {
  it.each<[ReturnMode | undefined, string]>([
    ['flow', 'Waiting for your bank… Once you authorize there, Wealthfolio brings you back here.'],
    [undefined, 'Waiting for your bank… Once you authorize there, Wealthfolio brings you back here.'],
    ['web-elsewhere', 'Opening your bank in a new tab…'],
  ])('words the wait for the return mode (%s)', (mode, sentence) => {
    const { container } = render(<AuthHandoff app={fakeApp(mode as ReturnMode, 'waiting')} />);
    expect(container.textContent).toContain(`1. ${sentence}`);
  });

  it('turns the area to a warning when the host stopped, keeping the paste', () => {
    const app = fakeApp('flow', 'manual', {
      authNote: { message: msg('auth.timedOut'), detail: 'The sign-in did not complete in time', tone: 'alert' },
    });
    const { container } = render(<AuthHandoff app={app} />);
    expect(container.querySelector('.ebs-note')!.className).toContain('ebs-warn');
    expect(screen.getByRole('status').textContent).toMatch(/^The sign-in did not finish within 10 minutes/);
    expect(pasteField()).toBeTruthy();
  });
});

describe('AuthHandoff once the bank refused', () => {
  const REFUSED = {
    message: msg('auth.refused.accessDenied'),
    detail: 'access_denied: Denied data sharing consent',
    tone: 'alert' as const,
  };

  it.each([
    ['the sign-in on screen', LINK],
    ['an answer read on load, with no link', undefined],
  ])('keeps the explanation and a new sign-in, nothing to paste (%s)', (_label, authUrl) => {
    const app = fakeApp('flow', 'refused', { authUrl, authNote: REFUSED });
    const { container } = render(<AuthHandoff app={app} />);
    expect(container.querySelector('.ebs-note')!.className).toContain('ebs-warn');
    expect(screen.getByRole('status').textContent).toBe(
      'Access was declined at your bank, so no account was connected. Open your bank again when you are ready to authorize.',
    );
    const details = screen.getByText('Details').closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('access_denied: Denied data sharing consent');
    expect(screen.getByRole('status').textContent).not.toContain('Denied data sharing consent');
    expect(pasteField()).toBeNull();
    expect(link()).toBeNull();
    expect(openAgain().className).toContain('ebs-btn-primary');
    openAgain().click();
    expect(app.reopenAuth).toHaveBeenCalled();
  });

  it('offers no new sign-in when the bank is unknown', () => {
    render(
      <AuthHandoff app={fakeApp('flow', 'refused', { authUrl: undefined, authNote: REFUSED, canReopen: false })} />,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open my bank again' })).toBeNull();
  });
});

describe('AuthHandoff and the address being typed', () => {
  const field = () => pasteField() as HTMLInputElement;
  const type = (value: string) => fireEvent.change(field(), { target: { value } });

  it('starts each sign-in with an empty field, even after one the bank refused', () => {
    const { rerender } = render(<AuthHandoff app={fakeApp('flow', 'manual')} />);
    type('https://return.example/cb?code=old');
    rerender(<AuthHandoff app={fakeApp('flow', 'refused', { authUrl: undefined })} />);
    rerender(<AuthHandoff app={fakeApp('flow', 'waiting', { authUrl: `${LINK}-next` })} />);

    expect(field().value).toBe('');
  });

  it('keeps what was typed while the same sign-in stays on screen', () => {
    const { rerender } = render(<AuthHandoff app={fakeApp('flow', 'manual')} />);
    type('https://return.example/cb');
    rerender(<AuthHandoff app={fakeApp('flow', 'opened')} />);

    expect(field().value).toBe('https://return.example/cb');
  });

  it('empties the field only if it still holds the address that was sent', async () => {
    const settles: Array<(done: boolean) => void> = [];
    const submitReturnUrl = vi.fn(() => new Promise<boolean>((resolve) => settles.push(resolve)));
    render(<AuthHandoff app={fakeApp('flow', 'manual', { submitReturnUrl })} />);
    const finish = () => fireEvent.click(screen.getByRole('button', { name: 'Finish' }));

    type('https://return.example/cb?error=access_denied');
    finish();
    type('https://return.example/cb?code=newer');
    await act(async () => settles[0](true));
    expect(field().value).toBe('https://return.example/cb?code=newer');

    finish();
    await act(async () => settles[1](true));
    expect(field().value).toBe('');
  });
});
