// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, OtherApplication, SaveOutcome } from '../hooks/useBankSync';
import { msg, type Wording } from '../lib/message';
import type { CheckedApplication } from '../lib/credentials';
import { installTestI18n } from '../test-utils/i18n';
import { SettingsView } from './SettingsView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';
const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
const RELAY = 'https://example.com/wf-callback';
const SAVED_ID = '11111111-1111-4111-8111-111111111111';
const FILE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const PEM = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----';
const CHECKED_AT = Date.parse('2026-12-14T02:10:00Z');
const CHECKED: CheckedApplication = {
  kid: SAVED_ID,
  name: 'My app',
  environment: 'SANDBOX',
  active: true,
  redirectUrls: [RELAY],
  checkedOn: '2026-12-14',
  checkedAt: CHECKED_AT,
};

type Outcome = Awaited<ReturnType<BankSync['checkSavedCredentials']>>;

/** Credentials checked and an address declared, on the desktop app. */
function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    configured: true,
    savedAppId: SAVED_ID,
    application: CHECKED,
    refusedAt: undefined,
    redirectUrl: RELAY,
    hostRedirectUri: DESKTOP_RETURN,
    connections: [],
    settings: { rewrites: [] },
    settingsLoaded: true,
    settingsUnread: false,
    rereadSettings: vi.fn(async () => {}),
    credentialsUnread: false,
    rereadCredentials: vi.fn(async () => {}),
    setView: vi.fn(),
    updateSettings: vi.fn(async () => true),
    readBankTexts: vi.fn(async () => []),
    saveCredentials: vi.fn(async (): Promise<SaveOutcome> => 'saved'),
    checkSavedCredentials: vi.fn(async (): Promise<Outcome> => 'ok'),
    saveRedirectUrl: vi.fn(async () => true),
    api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } },
    ...overrides,
  } as unknown as BankSync;
}
const nothingSaved = { configured: false, savedAppId: undefined, application: undefined };

const credentials = () => within(screen.getByRole('region', { name: 'Enable Banking credentials' }));
const address = () => within(screen.getByRole('region', { name: 'Return address' }));
type Card = ReturnType<typeof credentials>;
const press = (card: Card, name: string | RegExp) => card.getByRole<HTMLButtonElement>('button', { name });
const filled = (card: Card) => card.queryAllByRole('button').filter((b) => b.className.includes('ebs-btn-primary'));
const idField = () => credentials().queryByLabelText<HTMLInputElement>('Application ID');
const chooser = () => credentials().getByLabelText<HTMLInputElement>(/Drop the \.pem file here/);

describe('SettingsView: the page', () => {
  it('offers no rule to write while the saved ones are not read, the credentials read or not', () => {
    render(<SettingsView app={fakeApp({ settingsLoaded: false })} />);
    const rules = screen.getByText('Description rewrite').closest('section')!;
    expect(within(rules as HTMLElement).getByText('Loading…')).toBeTruthy();
    expect(within(rules as HTMLElement).queryByRole('button', { name: 'Add a rule' })).toBeNull();
  });

  it('says the saved rules could not be read, and reads them again on Retry', async () => {
    const app = fakeApp({ settingsLoaded: false, settingsUnread: true, rereadSettings: vi.fn(async () => {}) });
    render(<SettingsView app={app} />);
    const rules = within(screen.getByText('Description rewrite').closest('section') as HTMLElement);
    expect(rules.getByText('The saved rules could not be read.')).toBeTruthy();
    expect(rules.queryByText('Loading…')).toBeNull();
    expect(rules.queryByRole('button', { name: 'Add a rule' })).toBeNull();
    await userEvent.click(rules.getByRole('button', { name: 'Retry' }));
    expect(app.rereadSettings).toHaveBeenCalled();
  });

  it('goes back to the overview by its arrow', async () => {
    const app = fakeApp();
    render(<SettingsView app={app} />);
    await userEvent.click(screen.getByRole('button', { name: 'Back to overview' }));
    expect(app.setView).toHaveBeenCalledWith('overview');
  });

  it('has one filled button in each card at most, whatever the state', () => {
    const missing = { ...CHECKED, redirectUrls: [] };
    const states: Partial<BankSync>[] = [
      {},
      nothingSaved,
      { application: undefined },
      { refusedAt: CHECKED_AT },
      { application: { ...CHECKED, active: false } },
      { application: missing },
      { hostRedirectUri: WEB_RETURN, redirectUrl: '' },
      { hostRedirectUri: WEB_RETURN, redirectUrl: OLD_ROUTE, application: missing },
      { hostRedirectUri: WEB_RETURN, redirectUrl: WEB_RETURN, application: missing },
      { hostRedirectUri: undefined },
    ];
    for (const state of states) {
      render(<SettingsView app={fakeApp(state)} />);
      expect(filled(credentials()).length).toBeLessThanOrEqual(1);
      expect(filled(address()).length).toBeLessThanOrEqual(1);
      cleanup();
    }
  });
});

describe('SettingsView: the credentials', () => {
  it('shows the application checked, its id and that a key is saved, never a field for them', () => {
    render(<SettingsView app={fakeApp()} />);
    const card = credentials();
    expect(card.getByText('My app')).toBeTruthy();
    expect(card.getByText('Sandbox')).toBeTruthy();
    expect(card.getByText(SAVED_ID)).toBeTruthy();
    expect(card.getByText('Key saved, hidden')).toBeTruthy();
    expect(card.getByText('Application active')).toBeTruthy();
    expect(card.getByRole('status').textContent).toMatch(/^Checked with Enable Banking on .+ at .+/);
    expect(card.queryByRole('textbox')).toBeNull();
  });

  it('gives the day alone of a check an older version made', () => {
    const { checkedAt: _, ...older } = CHECKED;
    render(<SettingsView app={fakeApp({ application: older })} />);
    expect(credentials().getByRole('status').textContent).toMatch(/^Checked with Enable Banking on [^a]+$/);
  });

  it('says the saved credentials could not be read, and offers to read them again', async () => {
    const app = fakeApp({ ...nothingSaved, configured: undefined, credentialsUnread: true });
    render(<SettingsView app={app} />);
    expect(credentials().getByText('The saved credentials could not be read.')).toBeTruthy();
    await userEvent.click(press(credentials(), 'Retry'));
    expect(app.rereadCredentials).toHaveBeenCalled();
  });

  it('says nothing of the credentials until they are read', () => {
    render(<SettingsView app={fakeApp({ ...nothingSaved, configured: undefined })} />);
    expect(credentials().getByText('Loading…')).toBeTruthy();
    expect(credentials().queryByRole('button')).toBeNull();
  });

  it('asks for the key at once when nothing is saved, with nothing to cancel', async () => {
    const user = userEvent.setup();
    const app = fakeApp(nothingSaved);
    render(<SettingsView app={app} />);
    expect(credentials().queryByRole('button', { name: 'Cancel' })).toBeNull();
    await user.upload(chooser(), new File([PEM], `${FILE_ID}.pem`));
    await user.click(press(credentials(), 'Check and save'));
    expect(app.saveCredentials).toHaveBeenCalledWith({ appId: FILE_ID, privateKey: PEM }, undefined);
  });

  it('offers a first check of credentials an older version saved without one', async () => {
    const app = fakeApp({ application: undefined });
    render(<SettingsView app={app} />);
    expect(credentials().getByText('Saved application')).toBeTruthy();
    expect(credentials().getByText('Not checked yet')).toBeTruthy();
    expect(credentials().queryByText('Application active')).toBeNull();
    await userEvent.click(press(credentials(), 'Check now'));
    expect(app.checkSavedCredentials).toHaveBeenCalled();
  });

  it('says when Enable Banking refused them, and what to do', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp({ refusedAt: CHECKED_AT + 60_000 })} />);
    const card = credentials();
    expect(card.getByRole('status').textContent).toMatch(/^Refused by Enable Banking on .+ at .+/);
    expect(card.getByRole('alert').textContent).toContain('Enable Banking refuses these credentials');
    expect(card.queryByText('Application active')).toBeNull();
    expect(address().getByText('Not checked while the credentials are refused')).toBeTruthy();
    await user.click(press(card, 'Replace the key'));
    expect(idField()!.value).toBe('');
  });

  it('says an application is not active yet, and how to activate it', () => {
    render(<SettingsView app={fakeApp({ application: { ...CHECKED, active: false } })} />);
    expect(credentials().getByRole('alert').textContent).toContain('Activate by linking accounts');
    expect(credentials().queryByText('Application active')).toBeNull();
    expect(filled(credentials())[0].textContent).toBe('Check again');
  });

  it('shows the check at work in both cards, then when it was accepted, at each check of the same day', async () => {
    const user = userEvent.setup();
    let answer = (_: Outcome) => {};
    const checkSavedCredentials = vi.fn(() => new Promise<Outcome>((r) => (answer = r)));
    const app = fakeApp({ checkSavedCredentials, application: { ...CHECKED, redirectUrls: [] } });
    const { rerender } = render(<SettingsView app={app} />);
    const before = credentials().getByRole('status').textContent;

    await user.click(press(credentials(), 'Check again'));
    try {
      expect(credentials().getByRole('status').textContent).toBe('Checking with Enable Banking…');
      expect(press(credentials(), 'Checking…').disabled).toBe(true);
      // Only the button pressed says so; the other waits.
      expect(press(address(), 'Check again').disabled).toBe(true);
      rerender(
        <SettingsView
          app={{ ...app, application: { ...app.application!, checkedAt: CHECKED_AT + 5 * 60_000 } } as BankSync}
        />,
      );
    } finally {
      await act(async () => answer('ok'));
    }
    const after = credentials().getByRole('status').textContent;
    expect(after).toMatch(/^Checked with/);
    expect(after).not.toBe(before);
    expect(press(credentials(), 'Check again').disabled).toBe(false);
  });

  it('gives the buttons back when a check breaks off', async () => {
    const user = userEvent.setup();
    const checkSavedCredentials = vi.fn(async (): Promise<Outcome> => ({ problem: 'The vault is locked' }));
    render(<SettingsView app={fakeApp({ checkSavedCredentials })} />);
    await user.click(press(credentials(), 'Check again'));
    expect(press(credentials(), 'Check again').disabled).toBe(false);
    const alert = credentials().getByRole('alert').textContent;
    expect(alert).toContain('The check did not go through');
    expect(alert).toContain('Your saved credentials have not changed.');
    expect(alert).toContain('The vault is locked');
    // What the last check learned still stands.
    expect(credentials().getByText('Application active')).toBeTruthy();
  });

  it('tells a check asked from the address card there', async () => {
    const user = userEvent.setup();
    const checkSavedCredentials = vi.fn(async (): Promise<Outcome> => ({ problem: msg('errors.unreachable') }));
    render(<SettingsView app={fakeApp({ checkSavedCredentials, application: { ...CHECKED, redirectUrls: [] } })} />);
    await user.click(press(address(), 'Check again'));
    expect(address().getByRole('alert').textContent).toContain('The check did not go through');
    expect(credentials().queryByRole('alert')).toBeNull();
  });
});

describe('SettingsView: replacing the key', () => {
  const OTHER: OtherApplication = {
    application: { ...CHECKED, kid: FILE_ID, name: 'Demo application' },
    replaces: { kid: SAVED_ID, name: 'My app' },
  };
  const give = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(press(credentials(), 'Replace'));
    await user.upload(chooser(), new File([PEM], `${FILE_ID}.pem`));
    await user.click(press(credentials(), 'Check and save'));
  };

  it('opens an empty form, and gives the focus back once it is canceled', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp()} />);
    await user.click(press(credentials(), 'Replace'));
    expect(idField()!.value).toBe('');
    expect(document.activeElement).toBe(chooser());
    await user.click(press(credentials(), 'Cancel'));
    expect(idField()).toBeNull();
    expect(document.activeElement).toBe(press(credentials(), 'Replace'));
  });

  it('closes the form once the key is saved', async () => {
    const user = userEvent.setup();
    const app = fakeApp();
    render(<SettingsView app={app} />);
    await give(user);
    expect(idField()).toBeNull();
    expect(document.activeElement).toBe(press(credentials(), 'Replace'));
  });

  it('keeps the form and says why when the key is refused, without calling the saved one refused', async () => {
    const user = userEvent.setup();
    const saveCredentials = vi.fn(async (): Promise<SaveOutcome> => ({ problem: msg('settings.checkError.refused') }));
    render(<SettingsView app={fakeApp({ saveCredentials })} />);
    await give(user);
    expect(credentials().getByRole('alert').textContent).toMatch(/refused this application ID and key/);
    expect(idField()!.value).toBe(FILE_ID);
    await user.click(press(credentials(), 'Cancel'));
    expect(credentials().queryByRole('alert')).toBeNull();
    expect(credentials().getByText('Application active')).toBeTruthy();
  });

  it('asks before another application replaces the saved one, naming both', async () => {
    const user = userEvent.setup();
    const saveCredentials = vi
      .fn<BankSync['saveCredentials']>()
      .mockResolvedValueOnce({ other: OTHER })
      .mockResolvedValueOnce('saved');
    render(<SettingsView app={fakeApp({ saveCredentials, connections: [{ accounts: [] }] as never })} />);
    await give(user);

    const alert = credentials().getByRole('alert').textContent;
    expect(alert).toContain(`for “Demo application” (${FILE_ID}), not for My app (${SAVED_ID})`);
    expect(alert).toContain('the banks already connected may have to be reconnected');
    expect(filled(credentials()).map((b) => b.textContent)).toEqual(['Change application']);

    await user.click(press(credentials(), 'Change application'));
    expect(saveCredentials).toHaveBeenLastCalledWith({ appId: FILE_ID, privateKey: PEM }, OTHER);
    expect(credentials().queryByRole('alert')).toBeNull();
  });

  it('keeps the saved application and forgets the key given', async () => {
    const user = userEvent.setup();
    const saveCredentials = vi.fn(async (): Promise<SaveOutcome> => ({ other: OTHER }));
    render(<SettingsView app={fakeApp({ saveCredentials })} />);
    await give(user);
    // No bank connected: nothing to reconnect.
    expect(credentials().getByRole('alert').textContent).not.toContain('reconnected');
    await user.click(press(credentials(), 'Keep My app'));
    expect(saveCredentials).toHaveBeenCalledTimes(1);
    expect(credentials().getByText('Application active')).toBeTruthy();
    await user.click(press(credentials(), 'Replace'));
    expect(idField()!.value).toBe('');
  });

  it('names an application without a name by its id, and an unchecked one as the saved one', async () => {
    const user = userEvent.setup();
    const other: OtherApplication = {
      application: { ...OTHER.application, name: '' },
      replaces: { kid: SAVED_ID },
    };
    render(<SettingsView app={fakeApp({ saveCredentials: vi.fn(async () => ({ other })) })} />);
    await give(user);
    expect(credentials().getByRole('alert').textContent).toContain(
      `for “${FILE_ID}” (${FILE_ID}), not for the saved application (${SAVED_ID})`,
    );
    expect(press(credentials(), 'Keep the saved application')).toBeTruthy();
  });

  it('says why the change could not be saved, still offering it', async () => {
    const user = userEvent.setup();
    const saveCredentials = vi
      .fn<BankSync['saveCredentials']>()
      .mockResolvedValueOnce({ other: OTHER })
      .mockResolvedValueOnce({ problem: 'The vault is locked' as Wording });
    render(<SettingsView app={fakeApp({ saveCredentials })} />);
    await give(user);
    await user.click(press(credentials(), 'Change application'));
    expect(credentials().getByText('The vault is locked')).toBeTruthy();
    expect(press(credentials(), 'Change application').disabled).toBe(false);
  });
});

describe('SettingsView: the return address of an app', () => {
  const field = () => address().getByRole<HTMLInputElement>('textbox', { name: 'Address of your return page' });
  const save = () => press(address(), 'Save address');

  it('shows the saved address in its field and that it is declared, with nothing to save', () => {
    render(<SettingsView app={fakeApp()} />);
    expect(field().value).toBe(RELAY);
    expect(address().getByText('Return address declared')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('saves the address alone, as typed but for the spaces around it', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ redirectUrl: '' });
    render(<SettingsView app={app} />);
    expect(address().getByText('No return address saved yet')).toBeTruthy();
    expect(field().placeholder).toBe(`e.g. ${RELAY}`);
    await user.type(field(), ` ${RELAY}/ `);
    await user.click(save());
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(`${RELAY}/`);
    expect(app.saveCredentials).not.toHaveBeenCalled();
  });

  it('no longer says declared of an address being changed', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp()} />);
    await user.type(field(), '/');
    expect(address().queryByText('Return address declared')).toBeNull();
    expect(save().disabled).toBe(false);
    await user.type(field(), '{Backspace}');
    expect(address().getByText('Return address declared')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('takes the saved address once it is read, and keeps what was typed before', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SettingsView app={fakeApp({ redirectUrl: '' })} />);
    rerender(<SettingsView app={fakeApp()} />);
    expect(field().value).toBe(RELAY);
    await user.type(field(), '/2');
    rerender(<SettingsView app={fakeApp({ application: { ...CHECKED } })} />);
    expect(field().value).toBe(`${RELAY}/2`);
  });

  it('refuses the wealthfolio:// address and says why, until it changes', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ redirectUrl: '' });
    render(<SettingsView app={app} />);
    await user.type(field(), DESKTOP_RETURN);
    await user.click(save());
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    expect(address().getByRole('alert').textContent).toMatch(/Enable Banking only accepts https:\/\/ addresses/);
    await user.clear(field());
    expect(address().queryByRole('alert')).toBeNull();
  });

  it('keeps the address still while it is saved, and what was typed when that fails', async () => {
    const user = userEvent.setup();
    let finish = (_saved: boolean) => {};
    const saveRedirectUrl = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    render(<SettingsView app={fakeApp({ saveRedirectUrl })} />);
    await user.type(field(), '/2');
    await user.click(save());
    try {
      expect(field().disabled).toBe(true);
      expect(save().disabled).toBe(true);
    } finally {
      await act(async () => finish(false));
    }
    expect(field().disabled).toBe(false);
    expect(field().value).toBe(`${RELAY}/2`);
    expect(save().disabled).toBe(false);
  });

  it('says the address is not declared, and which ones are', () => {
    const declared = 'https://other.example.com/callback';
    render(<SettingsView app={fakeApp({ application: { ...CHECKED, redirectUrls: [declared] } })} />);
    expect(address().getByText('This return address is not declared in your application')).toBeTruthy();
    expect(address().getByText(declared)).toBeTruthy();
    expect(filled(address()).map((b) => b.textContent)).toEqual(['Check again']);
    cleanup();
    render(<SettingsView app={fakeApp({ application: { ...CHECKED, redirectUrls: [] } })} />);
    expect(address().getByText('No address was declared at the last check.')).toBeTruthy();
  });

  it('explains the return page, folded, with its code and the address it must call to copy', async () => {
    const user = userEvent.setup();
    render(<SettingsView app={fakeApp()} />);
    expect(address().queryByText('Host the return page')).toBeNull();
    await user.click(press(address(), 'How it works'));
    await user.click(press(address(), 'Copy the page code'));
    const code = await navigator.clipboard.readText();
    expect(code).toContain('<!doctype html>');
    expect(code).toContain('wealthfolio:');
    expect(
      address().getByRole('textbox', { name: 'The address the return page calls, already in its code' }).textContent,
    ).toBe(DESKTOP_RETURN);
  });

  it('selects the address the alert could not copy, as it says it did', async () => {
    const user = userEvent.setup();
    const app = fakeApp({ application: { ...CHECKED, redirectUrls: [] } });
    render(<SettingsView app={app} />);
    const blocked = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    try {
      await user.click(press(address(), 'Copy the address'));
    } finally {
      blocked.mockRestore();
    }
    const field = address().getByRole<HTMLInputElement>('textbox');
    expect(document.activeElement).toBe(field);
    expect(field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)).toBe(RELAY);
    expect(app.api.toast.info).toHaveBeenCalledWith(expect.stringMatching(/^Copy is blocked here/));
  });

  it('shows the code to copy by hand where the frame blocks the clipboard', async () => {
    const user = userEvent.setup();
    const app = fakeApp();
    render(<SettingsView app={app} />);
    await user.click(press(address(), 'How it works'));
    const blocked = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'));
    try {
      await user.click(press(address(), 'Copy the page code'));
    } finally {
      blocked.mockRestore();
    }
    const code = address().getByRole<HTMLTextAreaElement>('textbox', { name: 'Code of the return page' });
    expect(code.readOnly).toBe(true);
    expect(code.selectionEnd).toBe(code.value.length);
    expect(app.api.toast.info).toHaveBeenCalledWith(expect.stringContaining('the code is selected'));
  });

  it('names the address neutrally on a host that does not say its own', () => {
    render(<SettingsView app={fakeApp({ hostRedirectUri: undefined, redirectUrl: OLD_ROUTE })} />);
    expect(address().getByRole<HTMLInputElement>('textbox', { name: 'Return address' }).value).toBe(OLD_ROUTE);
  });
});

describe('SettingsView: the return address on the web', () => {
  const fixed = () => address().getByRole('textbox', { name: "Wealthfolio's return address" });
  const web = (over: Partial<BankSync> = {}) => fakeApp({ hostRedirectUri: WEB_RETURN, redirectUrl: '', ...over });

  it('shows the address of Wealthfolio, read-only, and saves it as it is', async () => {
    const user = userEvent.setup();
    const app = web();
    render(<SettingsView app={app} />);
    expect(fixed().textContent).toBe(WEB_RETURN);
    expect(fixed().getAttribute('aria-readonly')).toBe('true');
    expect(address().queryByRole('button', { name: 'Save address' })).toBeNull();
    await user.click(press(address(), 'Use this address'));
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(WEB_RETURN);
  });

  it('has nothing left to do once it is saved and declared', () => {
    const application = { ...CHECKED, redirectUrls: [WEB_RETURN] };
    render(<SettingsView app={web({ redirectUrl: WEB_RETURN, application })} />);
    expect(address().getByText('Return address declared')).toBeTruthy();
    expect(address().queryByRole('button', { name: 'Use this address' })).toBeNull();
    expect(filled(address())).toHaveLength(0);
  });

  it('says another address is saved, without changing it', async () => {
    const user = userEvent.setup();
    const app = web({ redirectUrl: OLD_ROUTE });
    render(<SettingsView app={app} />);
    expect(address().getByText('Another address is saved')).toBeTruthy();
    expect(address().getByText(OLD_ROUTE)).toBeTruthy();
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    await user.click(press(address(), 'Use this address'));
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(WEB_RETURN);
  });

  it('lets another address be typed, and canceled', async () => {
    const user = userEvent.setup();
    const app = web();
    render(<SettingsView app={app} />);
    await user.click(press(address(), 'Enter another address'));
    const field = () => address().getByRole<HTMLInputElement>('textbox', { name: 'Return address' });
    expect(document.activeElement).toBe(field());
    await user.type(field(), RELAY);
    await user.click(press(address(), 'Cancel'));
    expect(fixed()).toBeTruthy();

    await user.click(press(address(), 'Enter another address'));
    expect(field().value).toBe('');
    await user.type(field(), RELAY);
    await user.click(press(address(), 'Save address'));
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(RELAY);
    expect(fixed()).toBeTruthy();
  });

  it('takes the plain http address of a local host as it is', async () => {
    const user = userEvent.setup();
    const local = 'http://localhost:8088/addon-callback/enable-banking-connect';
    const app = web({ hostRedirectUri: local });
    render(<SettingsView app={app} />);
    await user.click(press(address(), 'Use this address'));
    expect(app.saveRedirectUrl).toHaveBeenCalledWith(local);
  });

  it('explains it without a page to host', async () => {
    render(<SettingsView app={web()} />);
    await userEvent.click(press(address(), 'How it works'));
    expect(address().queryByText('Host the return page')).toBeNull();
    expect(address().getByText('Declare it at Enable Banking')).toBeTruthy();
  });
});

describe('SettingsView: the Control Panel button', () => {
  const PANEL = 'https://enablebanking.com/cp/applications';
  const open = () => press(credentials(), 'Open the Control Panel');
  const copyField = () => screen.queryByLabelText<HTMLInputElement>('Address of the Control Panel');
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
    await user.click(press(credentials(), 'Copy'));
    await expect(navigator.clipboard.readText()).resolves.toBe(PANEL);
    expect(press(credentials(), 'Copied')).toBeTruthy();
    expect(app.api.toast.success).not.toHaveBeenCalled();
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

describe('SettingsView: the setup guide again', () => {
  const LINK = 'Go through the setup guide again';
  const link = () => screen.getByRole<HTMLButtonElement>('button', { name: LINK });
  const asked = () => screen.queryByRole('dialog', { name: 'Open the guide without saving?' });
  const show = (overrides: Partial<BankSync> = {}) => {
    const app = fakeApp({ reopenGuide: vi.fn(), ...overrides });
    const view = render(<SettingsView app={app} />);
    return { app, ...view };
  };
  const replaceKey = () => userEvent.click(press(credentials(), 'Replace'));
  const rulesCard = () => within(screen.getByText('Description rewrite').closest('section') as HTMLElement);

  it('opens at once, saying that nothing is erased, while nothing typed would be lost', async () => {
    const { app } = show();
    expect(screen.getByText(/^It opens at the first step\./)).toBeTruthy();
    expect(screen.getByText(/^Nothing is erased: /)).toBeTruthy();
    expect(link().className).not.toContain('ebs-btn-primary');
    await userEvent.click(link());
    expect(asked()).toBeNull();
    expect(app.reopenGuide).toHaveBeenCalledTimes(1);
  });

  it('asks nothing of a form only opened, nor of an address typed back as it was', async () => {
    const { app } = show();
    await replaceKey();
    const field = address().getByRole<HTMLInputElement>('textbox');
    await userEvent.type(field, 'x{Backspace}');
    await userEvent.click(link());
    expect(asked()).toBeNull();
    expect(app.reopenGuide).toHaveBeenCalledTimes(1);
  });

  const entries: Array<[string, () => Promise<unknown>, () => unknown]> = [
    [
      'a key file',
      async () => {
        await replaceKey();
        await userEvent.upload(chooser(), new File([PEM], `${FILE_ID}.pem`));
        await screen.findByText(`${FILE_ID}.pem`);
      },
      () => screen.getByText(`${FILE_ID}.pem`),
    ],
    [
      'an id',
      async () => {
        await replaceKey();
        await userEvent.type(idField()!, FILE_ID);
      },
      () => expect(idField()!.value).toBe(FILE_ID),
    ],
    [
      'an address',
      () => userEvent.type(address().getByRole('textbox'), '/new'),
      () => expect(address().getByRole<HTMLInputElement>('textbox').value).toBe(`${RELAY}/new`),
    ],
    [
      'a rule',
      async () => {
        await userEvent.click(rulesCard().getByRole('button', { name: 'Add a rule' }));
        await userEvent.type(rulesCard().getAllByRole('textbox')[0], 'CARTE');
      },
      () => expect(rulesCard().getAllByRole<HTMLInputElement>('textbox')[0].value).toBe('CARTE'),
    ],
  ];

  it.each(entries)('asks before %s not saved is lost, and keeps it unless the user goes on', async (_, give, kept) => {
    const { app } = show();
    await give();
    for (const refuse of [
      () => userEvent.click(screen.getByRole('button', { name: 'Stay in Settings' })),
      () => userEvent.keyboard('{Escape}'),
    ]) {
      await userEvent.click(link());
      const dialog = within(asked()!);
      expect(dialog.getByText('What you entered in Settings is not saved and will be lost.')).toBeTruthy();
      expect(filled(dialog).map((b) => b.textContent)).toEqual(['Open the guide']);
      await refuse();
      await waitFor(() => expect(asked()).toBeNull());
      kept();
      expect(app.reopenGuide).not.toHaveBeenCalled();
    }
    await userEvent.click(link());
    await userEvent.click(screen.getByRole('button', { name: 'Open the guide' }));
    expect(app.reopenGuide).toHaveBeenCalledTimes(1);
  });

  it('lets its question fade out, for a moment at most', async () => {
    const animation = { finished: new Promise(() => {}), pending: false, playState: 'running', effect: null };
    Element.prototype.getAnimations = function (this: Element) {
      return this.hasAttribute('data-closed') ? [animation as unknown as Animation] : [];
    };
    try {
      show();
      await userEvent.type(address().getByRole('textbox'), '/new');
      await userEvent.click(link());
      await userEvent.click(screen.getByRole('button', { name: 'Stay in Settings' }));
      const popup = () => document.querySelector('[data-slot="dialog-content"]');
      expect(popup()!.hasAttribute('data-closed')).toBe(true);
      expect(popup()!.hasAttribute('inert')).toBe(true);
      await waitFor(() => expect(popup()).toBeNull(), { timeout: 2000 });
    } finally {
      delete (Element.prototype as Partial<Element>).getAnimations;
    }
  });

  it('asks before the answer about another application is lost', async () => {
    const other = { application: { ...CHECKED, kid: FILE_ID }, replaces: { kid: SAVED_ID, name: 'My app' } };
    show({ saveCredentials: vi.fn(async () => ({ other }) as unknown as SaveOutcome) });
    await replaceKey();
    await userEvent.upload(chooser(), new File([PEM], `${FILE_ID}.pem`));
    await screen.findByText(`${FILE_ID}.pem`);
    await userEvent.click(press(credentials(), 'Check and save'));
    await screen.findByText('This ID belongs to another application');
    await userEvent.click(link());
    expect(asked()).not.toBeNull();
  });

  it('asks nothing more once the entry is saved or dropped', async () => {
    const { app } = show();
    await replaceKey();
    await userEvent.type(idField()!, FILE_ID);
    await userEvent.click(press(credentials(), 'Cancel'));
    await userEvent.click(link());
    expect(asked()).toBeNull();
    expect(app.reopenGuide).toHaveBeenCalledTimes(1);
  });

  it('waits for a check and for each save, and until what is saved is read', async () => {
    let end = () => {};
    const held = <T,>(value: T) =>
      vi.fn(
        () =>
          new Promise<T>((resolve) => {
            end = () => resolve(value);
          }),
      );
    const ended = () => act(async () => end());
    try {
      show({ checkSavedCredentials: held<Outcome>('ok') });
      await userEvent.click(press(credentials(), 'Check again'));
      expect(link().disabled).toBe(true);
      await ended();
      expect(link().disabled).toBe(false);
      cleanup();

      show({ saveRedirectUrl: held(true) });
      await userEvent.type(address().getByRole('textbox'), '/new');
      await userEvent.click(press(address(), 'Save address'));
      expect(link().disabled).toBe(true);
      await ended();
      expect(link().disabled).toBe(false);
      cleanup();

      show({ updateSettings: held(true) });
      await userEvent.click(rulesCard().getByRole('button', { name: 'Add a rule' }));
      await userEvent.type(rulesCard().getAllByRole('textbox')[0], 'CARTE');
      await userEvent.click(rulesCard().getByRole('button', { name: /^Save/ }));
      expect(link().disabled).toBe(true);
      await ended();
      expect(link().disabled).toBe(false);
      cleanup();
    } finally {
      end();
    }
    show({ savedUnread: true });
    expect(link().disabled).toBe(true);
  });
});
