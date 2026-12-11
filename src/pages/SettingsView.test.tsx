// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installHostUiI18n } from '../../demo/host-ui-i18n';
import type { BankSync } from '../hooks/useBankSync';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import { SettingsView } from './SettingsView';

beforeAll(() => {
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: () => {},
    useAddonTranslation: () => ({ t: (key, options) => translate(resources, 'en', key, options), language: 'en' }),
  };
  installHostUiI18n('en');
});

afterEach(cleanup);

const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';
const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
const RELAY = 'https://example.com/wf-callback';
const FIELD = 'Redirect URL declared at Enable Banking';
const DIFFERS = /Your saved address is different/;

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    configured: true,
    redirectUrl: '',
    hostRedirectUri: undefined,
    settings: { rewrites: [] },
    setView: vi.fn(),
    updateSettings: vi.fn(async () => {}),
    saveCredentials: vi.fn(async () => {}),
    saveRedirectUrl: vi.fn(async () => true),
    api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}

const field = () => screen.getByLabelText<HTMLInputElement>(FIELD);
const saveAddress = () => screen.getByRole('button', { name: 'Save address' });

describe('SettingsView: the return address card', () => {
  it('shows the address a web host expects, to copy or to use', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ hostRedirectUri: WEB_RETURN });
    render(<SettingsView app={app} />);

    expect(screen.getByText('The address to declare at Enable Banking for this Wealthfolio:')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Address Wealthfolio expects').value).toBe(WEB_RETURN);
    expect(field().placeholder).toBe(`e.g. ${WEB_RETURN}`);

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await expect(navigator.clipboard.readText()).resolves.toBe(WEB_RETURN);
    expect(app.api.toast.success).toHaveBeenCalledWith('Address copied');

    await user.click(screen.getByRole('button', { name: 'Use this address' }));
    expect(field().value).toBe(WEB_RETURN);
    // Filling the field saves nothing: the address must be declared at Enable Banking first.
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
  });

  it('warns when the saved address is not the one the web host expects', () => {
    render(<SettingsView app={fakeApp({ hostRedirectUri: WEB_RETURN, redirectUrl: OLD_ROUTE })} />);
    expect(screen.getByText(DIFFERS)).toBeTruthy();
    expect(field().value).toBe(OLD_ROUTE);
  });

  it('does not warn when the saved address is the one the web host expects', () => {
    render(<SettingsView app={fakeApp({ hostRedirectUri: WEB_RETURN, redirectUrl: WEB_RETURN })} />);
    expect(screen.queryByText(DIFFERS)).toBeNull();
  });

  it('does not warn before any address is saved', () => {
    render(<SettingsView app={fakeApp({ hostRedirectUri: WEB_RETURN })} />);
    expect(screen.queryByText(DIFFERS)).toBeNull();
  });

  it('tells the desktop app where the return page forwards the answer', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp({ hostRedirectUri: DESKTOP_RETURN, redirectUrl: RELAY })} />);

    expect(screen.getByText(/On the desktop app, that page forwards the bank's answer to:/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Address Wealthfolio expects').value).toBe(DESKTOP_RETURN);
    expect(screen.queryByRole('button', { name: 'Use this address' })).toBeNull();
    expect(screen.queryByText(DIFFERS)).toBeNull();
    expect(field().placeholder).toBe(`e.g. ${RELAY}`);

    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await expect(navigator.clipboard.readText()).resolves.toBe(DESKTOP_RETURN);
  });

  it('shows no host address on a host without getRedirectUri, and a neutral example', () => {
    render(<SettingsView app={fakeApp({ redirectUrl: OLD_ROUTE })} />);
    expect(screen.queryByLabelText('Address Wealthfolio expects')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(screen.queryByText(DIFFERS)).toBeNull();
    expect(field().placeholder).toBe(`e.g. ${RELAY}`);
  });

  it('saves the address alone, without the credentials', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ hostRedirectUri: WEB_RETURN, configured: false });
    render(<SettingsView app={app} />);

    expect(saveAddress()).toHaveProperty('disabled', true);
    await user.type(field(), ` ${WEB_RETURN}/ `);
    await user.click(saveAddress());

    // The spaces around go, the trailing slash stays: Enable Banking compares it as typed.
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(`${WEB_RETURN}/`);
    expect(app.saveCredentials).not.toHaveBeenCalled();
  });

  it('lets the credentials be saved without an address', async () => {
    const user = userEvent.setup();
    const app = fakeApp();
    render(<SettingsView app={app} />);

    await user.type(screen.getByPlaceholderText('Application ID'), 'app-id');
    const pem = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----';
    await user.click(screen.getByPlaceholderText(/paste its content here/));
    await user.paste(pem);
    await user.click(screen.getByRole('button', { name: 'Save credentials' }));

    expect(app.saveCredentials).toHaveBeenCalledWith('app-id', expect.stringContaining('BEGIN PRIVATE KEY'));
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
  });

  it('refuses the wealthfolio:// address and says why', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ hostRedirectUri: DESKTOP_RETURN });
    render(<SettingsView app={app} />);

    await user.type(field(), DESKTOP_RETURN);
    await user.click(saveAddress());

    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    expect(screen.getByText(/Enable Banking only accepts https:\/\/ addresses/)).toBeTruthy();

    // The explanation goes once the address changes.
    await user.clear(field());
    await user.type(field(), RELAY);
    expect(screen.queryByText(/Enable Banking only accepts https:\/\/ addresses/)).toBeNull();
  });

  it('refuses an http address unless it is the local host itself', async () => {
    const user = userEvent.setup();
    const local = 'http://localhost:8088/addon-callback/enable-banking-connect';
    const app = fakeApp({ hostRedirectUri: local });
    render(<SettingsView app={app} />);

    await user.type(field(), 'http://localhost:8088/addons/enable-banking-connect');
    await user.click(saveAddress());
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a full address starting with https://, without spaces.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Use this address' }));
    await user.click(saveAddress());
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(local);
  });

  it('keeps the address and its buttons still while the save is on its way', async () => {
    const user = userEvent.setup();
    let finish = (_saved: boolean) => {};
    const saveRedirectUrl = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(<SettingsView app={fakeApp({ hostRedirectUri: WEB_RETURN, saveRedirectUrl })} />);

    await user.click(screen.getByRole('button', { name: 'Use this address' }));
    await user.click(saveAddress());

    expect(field()).toHaveProperty('disabled', true);
    expect(saveAddress()).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Use this address' })).toHaveProperty('disabled', true);
    await act(async () => finish(true));
    expect(field()).toHaveProperty('disabled', false);
    expect(saveRedirectUrl).toHaveBeenCalledTimes(1);
  });
});
