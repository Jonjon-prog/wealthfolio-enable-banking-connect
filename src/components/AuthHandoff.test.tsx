// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
      authNote: { message: msg('auth.timedOutRestart'), detail: 'The sign-in did not complete in time' },
    });
    render(<AuthHandoff app={app} />);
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
