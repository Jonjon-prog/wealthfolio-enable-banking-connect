// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { msg } from '../lib/message';
import type { CheckedApplication } from '../lib/credentials';
import { installTestI18n } from '../test-utils/i18n';
import { SettingsView } from './SettingsView';

beforeAll(() => installTestI18n());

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
    savedAppId: undefined,
    application: undefined,
    saveCredentials: vi.fn(async () => undefined),
    checkSavedCredentials: vi.fn(async () => undefined),
    saveRedirectUrl: vi.fn(async () => true),
    api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}

const field = () => screen.getByLabelText<HTMLInputElement>(FIELD);
const appIdField = () => screen.getByLabelText<HTMLInputElement>('Application ID');
const keyField = () => screen.getByLabelText<HTMLTextAreaElement>('Private key');
const saveCredentials = () => screen.getByRole('button', { name: 'Save credentials' });
const PEM = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----';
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

    await user.type(appIdField(), 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    await user.click(keyField());
    await user.paste(PEM);
    await user.click(saveCredentials());

    expect(app.saveCredentials).toHaveBeenCalledWith({
      appId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      privateKey: expect.stringContaining('BEGIN PRIVATE KEY'),
    });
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

const SAVED_ID = '11111111-1111-4111-8111-111111111111';
const FILE_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const CHECKED: CheckedApplication = {
  kid: SAVED_ID,
  name: 'My app',
  environment: 'SANDBOX',
  active: true,
  redirectUrls: [RELAY],
  checkedOn: '2026-12-01',
};
const REFUSED = /refused this application ID and key/;
const UNKNOWN = /does not know this application ID\. Check that it was copied whole/;
const NOT_DECLARED = /not among the redirect URLs declared/;
const NOT_AN_ID = /does not look like an application ID/;

describe('SettingsView: the credentials card', () => {
  it('labels the id and the key fields, beyond their placeholder', () => {
    render(<SettingsView app={fakeApp({ configured: false })} />);
    expect(appIdField().tagName).toBe('INPUT');
    expect(keyField().tagName).toBe('TEXTAREA');
    expect(screen.getByLabelText('Choose a .pem file…')).toHaveProperty('type', 'file');
  });

  it('says nothing is saved on a first run', () => {
    render(<SettingsView app={fakeApp({ configured: false })} />);
    expect(screen.getByText('No credentials saved yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('shows the saved id and that a key is saved, never the key', () => {
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID })} />);
    expect(appIdField().value).toBe(SAVED_ID);
    expect(keyField().value).toBe('');
    expect(screen.getByText('A private key is saved. Leave this field empty to keep it.')).toBeTruthy();
    expect(screen.getByText('Saved, not checked yet.')).toBeTruthy();
  });

  it('shows the application the last check found', () => {
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID, application: CHECKED, redirectUrl: RELAY })} />);
    expect(screen.getByText(/Connected to application My app \(Sandbox\), checked on/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
    expect(screen.queryByText(NOT_DECLARED)).toBeNull();
    expect(screen.queryByText('Enable Banking reports this application as inactive.')).toBeNull();
  });

  it('notes a saved return address the application does not declare', () => {
    const application = { ...CHECKED, redirectUrls: ['https://other.example.com/callback'] };
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID, application, redirectUrl: RELAY })} />);
    expect(screen.getByText(NOT_DECLARED)).toBeTruthy();
  });

  it('notes an inactive application', () => {
    const application = { ...CHECKED, active: false };
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID, application })} />);
    expect(screen.getByText('Enable Banking reports this application as inactive.')).toBeTruthy();
  });

  it('keeps a refused check on screen, in the card', async () => {
    const user = userEvent.setup();
    const app = fakeApp({
      savedAppId: SAVED_ID,
      checkSavedCredentials: vi.fn(async () => msg('settings.checkError.refused')),
    });
    render(<SettingsView app={app} />);

    await user.click(screen.getByRole('button', { name: 'Check now' }));

    expect(screen.getByText(REFUSED)).toBeTruthy();
    expect(app.api.toast.error).not.toHaveBeenCalled();
  });

  it('keeps an unknown application on screen with what was typed, and saves nothing', async () => {
    const user = userEvent.setup();
    const app = fakeApp({
      savedAppId: SAVED_ID,
      saveCredentials: vi.fn(async () => msg('settings.checkError.unknownApplication')),
    });
    render(<SettingsView app={app} />);

    await user.clear(appIdField());
    await user.type(appIdField(), FILE_ID);
    await user.click(keyField());
    await user.paste(PEM);
    await user.click(saveCredentials());

    expect(screen.getByText(UNKNOWN)).toBeTruthy();
    expect(appIdField().value).toBe(FILE_ID);
    expect(keyField().value).toBe(PEM);

    // The explanation goes once the user changes something.
    await user.type(appIdField(), 'x');
    expect(screen.queryByText(UNKNOWN)).toBeNull();
  });

  it('says an id is not shaped like one and saves nothing', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ savedAppId: SAVED_ID });
    render(<SettingsView app={app} />);

    await user.type(appIdField(), ')');
    await user.click(keyField());
    await user.paste(PEM);

    expect(screen.getByText(NOT_AN_ID)).toBeTruthy();
    expect(saveCredentials()).toHaveProperty('disabled', true);

    await user.type(appIdField(), '{Backspace}');
    expect(screen.queryByText(NOT_AN_ID)).toBeNull();
    expect(saveCredentials()).toHaveProperty('disabled', false);
  });

  it('corrects the id alone, keeping the saved key', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ savedAppId: SAVED_ID });
    render(<SettingsView app={app} />);

    expect(saveCredentials()).toHaveProperty('disabled', true);
    await user.clear(appIdField());
    await user.type(appIdField(), FILE_ID);
    await user.click(saveCredentials());

    expect(app.saveCredentials).toHaveBeenCalledWith({ appId: FILE_ID });
  });

  it('replaces the key alone, keeping the saved id, and empties the key field afterwards', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ savedAppId: SAVED_ID });
    render(<SettingsView app={app} />);

    await user.click(keyField());
    await user.paste(PEM);
    await user.click(saveCredentials());

    expect(app.saveCredentials).toHaveBeenCalledWith({ appId: SAVED_ID, privateKey: expect.any(String) });
    expect(keyField().value).toBe('');
  });

  it('takes the id from the name of a .pem file of another application, and says so', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID })} />);

    await user.upload(screen.getByLabelText('Choose a .pem file…'), new File([PEM], `${FILE_ID}.pem`));

    expect(appIdField().value).toBe(FILE_ID);
    expect(screen.getByText('Application ID taken from the file name.')).toBeTruthy();
    expect(keyField().value).toBe(PEM);

    await user.type(appIdField(), 'x');
    expect(screen.queryByText('Application ID taken from the file name.')).toBeNull();
  });

  it('shows one card once the first credentials are saved, before any return address', () => {
    const { rerender } = render(<SettingsView app={fakeApp({ configured: false })} />);
    rerender(<SettingsView app={fakeApp({ savedAppId: FILE_ID, application: { ...CHECKED, kid: FILE_ID } })} />);

    expect(screen.getAllByLabelText('Application ID')).toHaveLength(1);
    expect(appIdField().value).toBe(FILE_ID);
    expect(screen.queryByText('No credentials saved yet.')).toBeNull();
  });

  it('leaves the id alone when the file holds the same id or none', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp({ savedAppId: SAVED_ID })} />);

    await user.upload(screen.getByLabelText('Choose a .pem file…'), new File([PEM], `${SAVED_ID}.pem`));
    await user.upload(screen.getByLabelText('Choose a .pem file…'), new File([PEM], 'private.pem'));

    expect(appIdField().value).toBe(SAVED_ID);
    expect(screen.queryByText('Application ID taken from the file name.')).toBeNull();
  });
});

describe('SettingsView: the Control Panel button', () => {
  const PANEL = 'https://enablebanking.com/cp/applications';
  const open = () => screen.getByRole('button', { name: 'Open the Enable Banking Control Panel' });
  const copyField = () => screen.queryByLabelText<HTMLInputElement>('Enable Banking Control Panel address');
  const withOpen = (openExternal: () => Promise<void>) =>
    fakeApp({
      api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() }, navigation: { openExternal } },
    } as unknown as Partial<BankSync>);

  it('opens the Control Panel in the browser, with nothing more on screen', async () => {
    const user = userEvent.setup();
    const openExternal = vi.fn(async () => {});
    render(<SettingsView app={withOpen(openExternal)} />);

    await user.click(open());

    expect(openExternal).toHaveBeenCalledWith(PANEL);
    expect(copyField()).toBeNull();
  });

  it('shows nothing more when the user declines', async () => {
    const user = userEvent.setup();
    render(
      <SettingsView
        app={withOpen(async () => {
          throw new Error('The user declined to open the external URL');
        })}
      />,
    );

    await user.click(open());

    expect(copyField()).toBeNull();
  });

  it.each([
    ['an older host, without the method', "Unknown addon host API method 'navigation.openExternal'"],
    ['a host that has not approved the address', 'Addon external URL host is not an approved network host'],
  ])('gives the address to copy on %s', async (_, reason) => {
    const user = userEvent.setup();
    const app = withOpen(async () => {
      throw new Error(reason);
    });
    render(<SettingsView app={app} />);

    await user.click(open());

    expect(screen.getByText('Wealthfolio cannot open it from here. Copy this address into your browser:')).toBeTruthy();
    expect(copyField()!.value).toBe(PANEL);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await expect(navigator.clipboard.readText()).resolves.toBe(PANEL);
    expect(app.api.toast.success).toHaveBeenCalledWith('Address copied');
  });

  it('takes the address away once a later attempt opens the Control Panel', async () => {
    const user = userEvent.setup();
    const openExternal = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('Addon external URL host is not an approved network host'))
      .mockResolvedValueOnce(undefined);
    render(<SettingsView app={withOpen(openExternal)} />);

    await user.click(open());
    expect(copyField()).not.toBeNull();
    await user.click(open());

    expect(openExternal).toHaveBeenCalledTimes(2);
    expect(copyField()).toBeNull();
  });

  it('gives the address to copy on a host with no navigation method at all', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp({ api: { toast: { success: vi.fn() }, navigation: {} } } as never)} />);

    await user.click(open());

    expect(copyField()!.value).toBe(PANEL);
  });
});

describe('SettingsView: a host left unapproved', () => {
  const API = /Wealthfolio blocks the requests to Enable Banking because api\.enablebanking\.com is not approved/;

  it('warns that the credentials cannot be checked, with the add-ons one click away', async () => {
    const app = fakeApp({ approvals: { hosts: [], readAt: 1 }, openAddons: vi.fn(async () => {}) });
    render(<SettingsView app={app} />);

    expect(screen.getByText(API)).toBeTruthy();
    expect(screen.queryByText(/sign-in page/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open Add-ons' }));
    expect(app.openAddons).toHaveBeenCalled();
  });

  it('says nothing once the host is approved, or while the approvals are unknown', () => {
    render(<SettingsView app={fakeApp({ approvals: { hosts: ['api.enablebanking.com'], readAt: 1 } })} />);
    expect(screen.queryByText(API)).toBeNull();
    cleanup();
    render(<SettingsView app={fakeApp()} />);
    expect(screen.queryByText(API)).toBeNull();
  });
});
