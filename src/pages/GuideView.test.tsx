// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync, OtherApplication, SaveOutcome } from '../hooks/useBankSync';
import type { CheckedApplication } from '../lib/credentials';
import type { GuideScreen } from '../lib/setup-guide';
import type { Wording } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { GuideView as View } from './GuideView';

/** The guide as the page shows it, without the end screen that Finish opens. */
const GuideView = ({ app }: { app: BankSync }) => (
  <View app={app} covered={false} onFinish={() => app.finishImport()} />
);

beforeAll(() => installTestI18n());

afterEach(cleanup);

const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
const LOCAL_RETURN = 'http://localhost:8088/addon-callback/enable-banking-connect';
const OLD_ROUTE = 'https://wealthfolio.example.com/addons/enable-banking-connect';
const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
const RELAY = 'https://example.com/wf-callback';
const SAVED_ID = '11111111-1111-4111-8111-111111111111';
const FILE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const PEM = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----';
const CHECKED: CheckedApplication = {
  kid: SAVED_ID,
  name: 'My app',
  environment: 'PRODUCTION',
  active: true,
  redirectUrls: [RELAY, WEB_RETURN],
  checkedOn: '2026-12-14',
  checkedAt: Date.parse('2026-12-14T02:10:00Z'),
};
type Outcome = Awaited<ReturnType<BankSync['checkSavedCredentials']>>;

const NOTHING = { configured: false, savedAppId: undefined, application: undefined, redirectUrl: '' };
const NO_KEY = { configured: false, savedAppId: undefined, application: undefined };

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    view: 'guide',
    guideOpen: true,
    guide: 1,
    flow: { step: 'choose' },
    linking: undefined,
    configured: true,
    savedAppId: SAVED_ID,
    application: CHECKED,
    refusedAt: undefined,
    redirectUrl: RELAY,
    redirectUnread: false,
    hostRedirectUri: DESKTOP_RETURN,
    connections: [],
    approvals: undefined,
    apiHost: undefined,
    credentialsUnread: false,
    setView: vi.fn(),
    setFlow: vi.fn(),
    openGuide: vi.fn(),
    continueGuide: vi.fn(),
    rereadCredentials: vi.fn(async () => {}),
    rereadRedirectUrl: vi.fn(async () => {}),
    askHostRedirectUri: vi.fn(async () => undefined),
    openAddons: vi.fn(async () => {}),
    saveRedirectUrl: vi.fn(async () => true),
    saveCredentials: vi.fn(async (): Promise<SaveOutcome> => 'saved'),
    checkSavedCredentials: vi.fn(async (): Promise<Outcome> => 'ok'),
    api: { toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() }, navigation: {} },
    ...overrides,
  } as unknown as BankSync;
}

/** The page over a hook that moves and keeps what it is told, as the real one does. */
function Live({ start, onApp }: { start: Partial<BankSync>; onApp?: (app: BankSync) => void }) {
  const [state, setState] = useState<Partial<BankSync>>(start);
  const app = fakeApp({
    openGuide: ((guide: GuideScreen) => setState((s) => ({ ...s, guide }))) as BankSync['openGuide'],
    continueGuide: () => setState((s) => ({ ...s, guide: s.guide === 'welcome' ? 1 : 2 })),
    saveRedirectUrl: async (redirectUrl: string) => {
      setState((s) => ({ ...s, redirectUrl }));
      return true;
    },
    saveCredentials: async ({ appId }) => {
      setState((s) => ({ ...s, configured: true, savedAppId: appId, application: { ...CHECKED, kid: appId } }));
      return 'saved';
    },
    ...state,
  });
  onApp?.(app);
  return <GuideView app={app} />;
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const filled = () => screen.queryAllByRole('button').filter((b) => b.className.includes('ebs-btn-primary'));
const step = (n: number) => button(new RegExp(`^Step ${n} of 4: `));
const chooser = () => screen.getByLabelText<HTMLInputElement>(/Drop the \.pem file here/);
const pem = (name = `${FILE_ID}.pem`) => new File([PEM], name, { type: 'text/plain' });
const relayField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Address of your return page' });

describe('GuideView: the page', () => {
  it('welcomes with the four steps and one way on, with no progress and nothing to skip yet', async () => {
    const app = fakeApp({ guide: 'welcome', ...NOTHING });
    render(<GuideView app={app} />);
    expect(title()).toBe('Import your bank transactions into Wealthfolio');
    expect(screen.getByRole('img', { name: /^Your bank, then Enable Banking, then Wealthfolio/ })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.getByText('About 10 minutes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Leave the guide' })).toBeNull();
    await userEvent.click(button('Get started'));
    expect(app.continueGuide).toHaveBeenCalled();
  });

  it('has one filled button on each screen at most', () => {
    const states: Array<Partial<BankSync>> = [
      { guide: 'welcome', ...NOTHING },
      { guide: 'welcome', fromSettings: true, ...NOTHING },
      { guide: 1, ...NOTHING },
      { guide: 1, hostRedirectUri: WEB_RETURN, redirectUrl: OLD_ROUTE },
      { guide: 1, hostRedirectUri: undefined, ...NOTHING },
      { guide: 1, redirectUnread: true },
      { guide: 2, ...NO_KEY },
      { guide: 2 },
      { guide: 2, application: undefined },
      { guide: 2, refusedAt: 5 },
      { guide: 2, application: { ...CHECKED, active: false, redirectUrls: [] } },
      { guide: 2, apiHost: { approved: false, readAt: 1 } },
      { guide: 2, configured: undefined, application: undefined, credentialsUnread: true },
    ];
    for (const state of states) {
      render(<GuideView app={fakeApp(state)} />);
      expect(filled().length, JSON.stringify(state)).toBeLessThanOrEqual(1);
      cleanup();
    }
  });

  it('skips to the overview from any step', async () => {
    const app = fakeApp({ guide: 2, ...NO_KEY });
    render(<GuideView app={app} />);
    await userEvent.click(button('Skip for now'));
    expect(app.setView).toHaveBeenCalledWith('overview');
  });

  it('gives the focus to the title of the step it goes to, but takes none as it opens', async () => {
    render(<Live start={{ guide: 1 }} />);
    expect(document.activeElement).toBe(document.body);
    await userEvent.click(button('Continue'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })));
    expect(title()).toBe('Connect the addon');
  });
});

describe('GuideView: the header', () => {
  it('tells each step and its state in words', () => {
    render(<GuideView app={fakeApp({ guide: 2, ...NO_KEY })} />);
    const nav = within(screen.getByRole('navigation', { name: 'Setup' }));
    expect(nav.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Step 1 of 4: Create the application, Done',
      'Step 2 of 4: Connect the addon, In progress',
      'Step 3 of 4: Connect your bank, To come',
      'Step 4 of 4: Import, To come',
    ]);
    expect(step(2).getAttribute('aria-current')).toBe('step');
    expect(step(1).getAttribute('aria-current')).toBeNull();
  });

  it('confirms the step just done as the user goes on, and plays nothing as it opens or on the way back', async () => {
    render(<Live start={{ guide: 1, ...NO_KEY }} />);
    expect(step(1).className).not.toMatch(/just-/);
    await userEvent.click(button('Continue'));
    expect(step(1).className).toMatch(/just-done/);
    expect(step(2).className).toMatch(/just-lit/);
    await userEvent.click(button('Back'));
    expect(step(1).className + step(2).className).not.toMatch(/just-/);
  });

  it('shows a change on the same step at once, without what the last move still plays', async () => {
    render(<Live start={{ guide: 1, ...NO_KEY }} />);
    await userEvent.click(button('Continue'));
    await userEvent.type(screen.getByLabelText('Application ID'), SAVED_ID);
    await userEvent.upload(chooser(), pem());
    await waitFor(() => expect(step(2).className).toMatch(/fail/));
    expect(step(2).className).not.toMatch(/just-/);
  });

  it('goes back to a step done, and nowhere else', async () => {
    const app = fakeApp({ guide: 2, ...NO_KEY });
    render(<GuideView app={app} />);
    expect([1, 2, 3, 4].map((n) => step(n).disabled)).toEqual([false, true, true, true]);
    await userEvent.click(step(1));
    expect(app.openGuide).toHaveBeenCalledWith(1);
  });

  it('opens a key to fix from step 1', async () => {
    const app = fakeApp({ guide: 1, application: { ...CHECKED, active: false } });
    render(<GuideView app={app} />);
    expect(step(2).getAttribute('aria-label')).toMatch(/, To fix$/);
    await userEvent.click(step(2));
    expect(app.openGuide).toHaveBeenCalledWith(2);
  });

  it('goes on to a bank already done, as from a key to replace', async () => {
    const linked = {
      sessionId: 's',
      aspsp: { name: 'Demo Bank', country: 'FR' },
      validUntil: '2027-01-01',
      accounts: [{ uid: 'u', name: 'A', currency: 'EUR', accountId: 'w' }],
    };
    const app = fakeApp({ guide: 2, refusedAt: 5, connections: [linked] });
    render(<GuideView app={app} />);
    expect(step(3).getAttribute('aria-label')).toMatch(/, Done$/);
    await userEvent.click(step(3));
    expect(app.openGuide).toHaveBeenCalledWith(3);
  });
});

describe('GuideView: step 1, on the web', () => {
  const web = { guide: 1 as const, hostRedirectUri: WEB_RETURN, ...NOTHING };

  it('gives each field of the form, in its own words, and the address to declare', () => {
    render(<GuideView app={fakeApp(web)} />);
    expect(screen.getAllByRole('term').map((e) => e.textContent)).toEqual([
      'Environment',
      'Private key',
      'Application name',
      'Allowed redirect URLs',
      'Description',
      'Email for data protection matters',
      'Privacy URL',
      'Terms URL',
    ]);
    expect(screen.getByText(WEB_RETURN)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText('Host the return page')).toBeNull();
  });

  it("saves Wealthfolio's address on Continue, never before, without a toast", async () => {
    const app = fakeApp(web);
    render(<GuideView app={app} />);
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(WEB_RETURN, { quiet: true, ifNone: true });
    expect(app.continueGuide).toHaveBeenCalled();
  });

  it('stays when the address could not be saved', async () => {
    const app = fakeApp({ ...web, saveRedirectUrl: vi.fn(async () => false) });
    render(<GuideView app={app} />);
    await userEvent.click(button('Continue'));
    expect(app.continueGuide).not.toHaveBeenCalled();
    expect(button('Continue').disabled).toBe(false);
  });

  it('never replaces another saved address on its own, and offers to', async () => {
    const app = fakeApp({ ...web, redirectUrl: OLD_ROUTE });
    render(<GuideView app={app} />);
    expect(screen.getByText('Another address is saved')).toBeTruthy();
    expect(screen.getByText(OLD_ROUTE)).toBeTruthy();
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    expect(app.continueGuide).toHaveBeenCalled();
    await userEvent.click(button('Use this address'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(WEB_RETURN, { quiet: true });
  });

  it('locks the page while the address is saved, so two clicks save it once', async () => {
    let release = (_: boolean) => {};
    const saveRedirectUrl = vi.fn(() => new Promise<boolean>((resolve) => (release = resolve)));
    const app = fakeApp({ ...web, saveRedirectUrl });
    render(<GuideView app={app} />);
    await userEvent.click(button('Continue'));
    expect(button('Continue').disabled).toBe(true);
    expect(button('Skip for now').disabled).toBe(true);
    await userEvent.click(button('Continue'));
    await act(async () => release(true));
    expect(saveRedirectUrl).toHaveBeenCalledTimes(1);
    expect(app.continueGuide).toHaveBeenCalledTimes(1);
  });

  it('copies a value and says so, or selects it where the copy is blocked', async () => {
    const user = userEvent.setup();
    const app = fakeApp(web);
    render(<GuideView app={app} />);
    const row = within(screen.getByText('Application name').parentElement!);
    const copy = row.getByRole('button', { name: 'Copy' });
    expect(copy.getAttribute('aria-describedby')).toBe(screen.getByText('Application name').id);
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValueOnce();
    await user.click(copy);
    expect(write).toHaveBeenCalledWith('Wealthfolio');
    write.mockRejectedValueOnce(new Error('blocked'));
    await user.click(row.getByRole('button', { name: 'Copied' }));
    expect(getSelection()?.toString()).toBe('Wealthfolio');
    expect(app.api.toast.info).toHaveBeenCalledWith(
      'Copy is blocked here: the text is selected, press Cmd+C or Ctrl+C',
    );
  });
});

describe('GuideView: step 1, on a web address without https', () => {
  const local = { guide: 1 as const, hostRedirectUri: LOCAL_RETURN, ...NOTHING };
  const enter = () => screen.queryByRole('button', { name: 'Enter another address' });
  const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Return address' });

  it('lets the user enter another address, as Enable Banking asks for https', async () => {
    const app = fakeApp(local);
    render(<GuideView app={app} />);
    expect(screen.getByText(LOCAL_RETURN)).toBeTruthy();
    await userEvent.click(enter()!);
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('');
    expect(button('Continue').disabled).toBe(true);
    await userEvent.type(field(), 'example.com');
    await userEvent.click(button('Continue'));
    expect(screen.getByRole('alert').textContent).toMatch(/starting with https/);
    await userEvent.clear(field());
    await userEvent.type(field(), RELAY);
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(RELAY, { quiet: true });
    expect(app.continueGuide).toHaveBeenCalled();
  });

  it("goes back to Wealthfolio's address without keeping what was typed", async () => {
    const app = fakeApp(local);
    render(<GuideView app={app} />);
    await userEvent.click(enter()!);
    await userEvent.type(field(), RELAY);
    await userEvent.click(button('Cancel'));
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(LOCAL_RETURN, { quiet: true, ifNone: true });
  });

  it('changes another address saved before, starting from it', async () => {
    const app = fakeApp({ ...local, redirectUrl: RELAY });
    render(<GuideView app={app} />);
    await userEvent.click(enter()!);
    expect(field().value).toBe(RELAY);
    await userEvent.type(field(), '/');
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(`${RELAY}/`, { quiet: true });
  });

  it('gives the address saved to declare, never the one without https, back on the step', async () => {
    render(<Live start={local} />);
    await userEvent.click(enter()!);
    await userEvent.type(field(), RELAY);
    await userEvent.click(button('Continue'));
    await userEvent.click(button('Back'));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(within(screen.getByText('Allowed redirect URLs').parentElement!).getByText(RELAY)).toBeTruthy();
    expect(screen.queryByText(LOCAL_RETURN)).toBeNull();
    expect(screen.queryByText('Another address is saved')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Use this address' })).toBeNull();
    expect(enter()).toBeTruthy();
  });

  it('offers it on no https address', () => {
    render(<GuideView app={fakeApp({ ...local, hostRedirectUri: WEB_RETURN })} />);
    expect(enter()).toBeNull();
    cleanup();
    render(<GuideView app={fakeApp({ ...local, hostRedirectUri: WEB_RETURN, redirectUrl: OLD_ROUTE })} />);
    expect(enter()).toBeNull();
  });
});

describe('GuideView: step 1, on the desktop app', () => {
  const desktop = { guide: 1 as const, ...NOTHING };

  it('asks for the address of the return page, and says why it cannot go on without', () => {
    render(<GuideView app={fakeApp(desktop)} />);
    expect(screen.getByText('Host the return page')).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'The address the return page calls, already in its code' }).textContent,
    ).toBe(DESKTOP_RETURN);
    const go = button('Continue');
    expect(go.disabled).toBe(true);
    expect(document.getElementById(go.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Type the return address first',
    );
  });

  it('checks the address typed, then saves it as typed, without the spaces around', async () => {
    const app = fakeApp(desktop);
    render(<GuideView app={app} />);
    await userEvent.type(relayField(), 'example.com');
    await userEvent.click(button('Continue'));
    expect(screen.getByRole('alert').textContent).toMatch(/starting with https:\/\//);
    expect(relayField().getAttribute('aria-invalid')).toBe('true');
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    await userEvent.clear(relayField());
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.type(relayField(), ` ${RELAY}/ `);
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).toHaveBeenCalledExactlyOnceWith(`${RELAY}/`, { quiet: true });
    expect(app.continueGuide).toHaveBeenCalled();
  });

  it('goes on without saving again an address already saved', async () => {
    const app = fakeApp({ guide: 1 });
    render(<GuideView app={app} />);
    expect(relayField().value).toBe(RELAY);
    await userEvent.click(button('Continue'));
    expect(app.saveRedirectUrl).not.toHaveBeenCalled();
    expect(app.continueGuide).toHaveBeenCalled();
  });

  it('keeps an address typed and not saved, back from the welcome', async () => {
    render(<Live start={{ ...desktop }} />);
    await userEvent.type(relayField(), 'https://exa');
    await userEvent.click(button('Back'));
    await userEvent.click(button('Get started'));
    expect(relayField().value).toBe('https://exa');
  });

  it('goes back to the welcome only while nothing is saved', async () => {
    const app = fakeApp(desktop);
    const { rerender } = render(<GuideView app={app} />);
    await userEvent.click(button('Back'));
    expect(app.openGuide).toHaveBeenCalledWith('welcome');
    rerender(<GuideView app={fakeApp({ guide: 1, ...NO_KEY })} />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    rerender(<GuideView app={fakeApp({ guide: 1, redirectUrl: '' })} />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });
});

describe('GuideView: step 1, at its edges', () => {
  it('asks a silent host again, and takes any address meanwhile, without the words of the app', () => {
    const app = fakeApp({ guide: 1, ...NOTHING, hostRedirectUri: undefined });
    render(<GuideView app={app} />);
    expect(app.askHostRedirectUri).toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Return address' })).toBeTruthy();
    expect(screen.queryByText('Host the return page')).toBeNull();
  });

  it('says the address could not be read, and saves nothing over it until it is', async () => {
    const app = fakeApp({ guide: 1, ...NOTHING, redirectUnread: true });
    render(<GuideView app={app} />);
    expect(screen.getByText('The saved return address could not be read.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Address of your return page' })).toBeNull();
    expect(button('Continue').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(button('Retry'));
    expect(app.rereadRedirectUrl).toHaveBeenCalled();
  });
});

describe('GuideView: step 2', () => {
  it('takes the key, checks it, then shows the four lines and the way on', async () => {
    render(<Live start={{ guide: 2, ...NO_KEY }} />);
    expect(button('Check and save').disabled).toBe(true);
    expect(screen.getByText('Drop the .pem file first')).toBeTruthy();
    await userEvent.upload(chooser(), pem());
    await userEvent.click(button('Check and save'));
    await screen.findByText('My app');
    expect(screen.getByText(FILE_ID)).toBeTruthy();
    for (const line of ['Key saved, hidden', 'Return address declared', 'Application active']) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(step(2).getAttribute('aria-label')).toMatch(/, In progress$/);
    expect(button('Continue').disabled).toBe(false);
    expect(document.body.innerHTML).not.toContain('MIIB');
  });

  it('forgets the key once saved: replacing it starts from an empty form', async () => {
    render(<Live start={{ guide: 2, ...NO_KEY }} />);
    await userEvent.upload(chooser(), pem());
    await userEvent.click(button('Check and save'));
    await userEvent.click(await screen.findByRole('button', { name: 'Replace' }));
    expect(chooser()).toBeTruthy();
    expect(button('Check and save').disabled).toBe(true);
    await userEvent.click(button('Cancel'));
    expect(screen.getByText('Key saved, hidden')).toBeTruthy();
  });

  it('keeps what was given for the key over a detour by step 1', async () => {
    render(<Live start={{ guide: 2, ...NO_KEY }} />);
    await userEvent.upload(chooser(), pem());
    await waitFor(() => expect(button('Check and save').disabled).toBe(false));
    await userEvent.click(button('Back'));
    expect(title()).toBe('Create the application');
    await userEvent.click(button('Continue'));
    expect(button('Check and save').disabled).toBe(false);
  });

  it('shows a refusal in the form and in the header, until something changes', async () => {
    const problem = 'refused' as Wording;
    const app = fakeApp({ guide: 2, ...NO_KEY, saveCredentials: vi.fn(async () => ({ problem })) });
    render(<GuideView app={app} />);
    await userEvent.upload(chooser(), pem());
    await userEvent.click(button('Check and save'));
    expect((await screen.findByRole('alert')).textContent).toBe('refused');
    expect(step(2).getAttribute('aria-label')).toMatch(/, Failed$/);
    await userEvent.type(screen.getByLabelText('Application ID'), 'x');
    expect(step(2).getAttribute('aria-label')).toMatch(/, In progress$/);
  });

  it('fails on an id and a file that do not go together', async () => {
    render(<GuideView app={fakeApp({ guide: 2, ...NO_KEY })} />);
    await userEvent.type(screen.getByLabelText('Application ID'), SAVED_ID);
    await userEvent.upload(chooser(), pem());
    expect(await screen.findByText('The ID and the key do not go together')).toBeTruthy();
    expect(step(2).getAttribute('aria-label')).toMatch(/, Failed$/);
  });

  it('locks every way out while the key is checked', async () => {
    let release = (_: SaveOutcome) => {};
    const app = fakeApp({
      guide: 2,
      ...NO_KEY,
      saveCredentials: vi.fn(() => new Promise<SaveOutcome>((resolve) => (release = resolve))),
    });
    render(<GuideView app={app} />);
    await userEvent.upload(chooser(), pem());
    await userEvent.click(button('Check and save'));
    expect(step(2).getAttribute('aria-label')).toMatch(/, Waiting$/);
    for (const name of ['Back', 'Skip for now', 'Checking…']) expect(button(name).disabled).toBe(true);
    expect(step(1).disabled).toBe(true);
    await act(async () => release('saved'));
    expect(button('Back').disabled).toBe(false);
  });

  it('asks before another application replaces the saved one', async () => {
    const other: OtherApplication = {
      application: { ...CHECKED, kid: FILE_ID, name: 'Other' },
      replaces: { kid: SAVED_ID },
    };
    const app = fakeApp({ guide: 2, saveCredentials: vi.fn(async (): Promise<SaveOutcome> => ({ other })) });
    render(<GuideView app={app} />);
    await userEvent.click(button('Replace'));
    await userEvent.upload(chooser(), pem());
    await userEvent.click(button('Check and save'));
    expect(await screen.findByText('This ID belongs to another application')).toBeTruthy();
    expect(filled().map((b) => b.textContent)).toEqual(['Change application']);
    await userEvent.click(button('Keep the saved application'));
    expect(screen.getByText('Key saved, hidden')).toBeTruthy();
  });

  it('says the key is right when the address is not declared, which ones are, and leads to correct it', async () => {
    const declared = 'https://example.com/other';
    render(<Live start={{ guide: 2, application: { ...CHECKED, redirectUrls: [declared] } }} />);
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText('Your key is valid.')).toBeTruthy();
    expect(alert.getByText('If the address is wrong, correct it.')).toBeTruthy();
    expect(alert.getByText('Your address:')).toBeTruthy();
    expect(alert.getByText(RELAY)).toBeTruthy();
    expect(alert.getByText('Declared at the last check:')).toBeTruthy();
    expect(alert.getByText(declared)).toBeTruthy();
    await userEvent.click(button('Correct the address'));
    expect(title()).toBe('Create the application');
    await userEvent.clear(relayField());
    await userEvent.type(relayField(), declared);
    await userEvent.click(button('Continue'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Continue').disabled).toBe(false);
  });

  it("does not ask to correct Wealthfolio's own address, only to declare it", () => {
    const own = { guide: 2 as const, hostRedirectUri: WEB_RETURN, redirectUrl: WEB_RETURN };
    render(<GuideView app={fakeApp({ ...own, application: { ...CHECKED, redirectUrls: [] } })} />);
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByText('Your key is valid.')).toBeTruthy();
    expect(alert.getByText(/^Add it as is, character for character/)).toBeTruthy();
    expect(alert.queryByText('If the address is wrong, correct it.')).toBeNull();
    expect(alert.getByText('No address was declared at the last check.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Correct the address' })).toBeNull();
  });

  it('asks for the key only until it is saved, then for what is left to check', () => {
    const asks = () => !!screen.queryByText(/^Give the addon your application's private key/);
    const saved = () => !!screen.queryByText('Your key is saved.');
    const lines = () => !!screen.queryByText('To continue, every line below must be checked.');
    const shows = (state: Partial<BankSync>) => {
      render(<GuideView app={fakeApp({ guide: 2, ...state })} />);
      const seen = [asks(), saved(), lines()];
      cleanup();
      return seen;
    };
    const blocked = { apiHost: { approved: false, readAt: 1 } };
    expect(shows(NO_KEY)).toEqual([true, false, false]);
    expect(shows({ ...NO_KEY, ...blocked })).toEqual([true, false, false]);
    expect(shows({ configured: undefined, application: undefined })).toEqual([true, false, false]);
    expect(shows(blocked)).toEqual([false, true, false]);
    for (const state of [{}, { application: undefined }, { refusedAt: 5 }]) {
      expect(shows(state), JSON.stringify(state)).toEqual([false, true, true]);
    }
  });

  it('counts what is left to fix, and goes no further', async () => {
    const app = fakeApp({ guide: 2, application: { ...CHECKED, redirectUrls: [], active: false } });
    render(<GuideView app={app} />);
    expect(screen.getByText('This return address is not declared in your application')).toBeTruthy();
    expect(screen.getByText(RELAY)).toBeTruthy();
    expect(screen.getByText('The application is not active yet')).toBeTruthy();
    expect(screen.getByText(/every account you want to import/)).toBeTruthy();
    expect(screen.getByText('There are 2 things left to fix')).toBeTruthy();
    expect(step(2).getAttribute('aria-label')).toMatch(/, Failed$/);
    expect(button('Continue').disabled).toBe(true);
    const [recheck] = screen.getAllByRole('button', { name: 'Check again' });
    await userEvent.click(recheck);
    expect(app.checkSavedCredentials).toHaveBeenCalledTimes(1);
  });

  it('checks credentials saved but never checked, before anything else', async () => {
    const app = fakeApp({ guide: 2, application: undefined });
    render(<GuideView app={app} />);
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
    expect(filled().map((b) => b.textContent)).toEqual(['Check now']);
    await userEvent.click(button('Check now'));
    expect(app.checkSavedCredentials).toHaveBeenCalled();
  });

  it('says why a check did not go through, and that nothing changed', async () => {
    const app = fakeApp({
      guide: 2,
      application: undefined,
      checkSavedCredentials: vi.fn(async (): Promise<Outcome> => ({ problem: 'No network' })),
    });
    render(<GuideView app={app} />);
    await userEvent.click(button('Check now'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/The check did not go through.*No network/);
  });

  it('offers to replace refused credentials', async () => {
    render(<GuideView app={fakeApp({ guide: 2, refusedAt: 5 })} />);
    expect(screen.getByText('Enable Banking refuses these credentials')).toBeTruthy();
    expect(screen.queryByText('Return address declared')).toBeNull();
    expect(screen.getByText('There is 1 thing left to fix')).toBeTruthy();
    await userEvent.click(button('Replace the key'));
    expect(document.activeElement).toBe(chooser());
  });

  it('asks for the host to approve in place of the form, with the page of the add-ons one click away', async () => {
    const app = fakeApp({ guide: 2, ...NO_KEY, apiHost: { approved: false, readAt: 1 } });
    render(<GuideView app={app} />);
    expect(screen.getByRole('alert').textContent).toMatch(/^Host not approved: api\.enablebanking\.com/);
    expect(screen.queryByLabelText('Application ID')).toBeNull();
    expect(screen.queryByRole('button', { name: /Check/ })).toBeNull();
    await userEvent.click(button('Open Add-ons'));
    expect(app.openAddons).toHaveBeenCalled();
  });

  it('says the vault could not be read, and reads it again', async () => {
    const app = fakeApp({ guide: 2, configured: undefined, application: undefined, credentialsUnread: true });
    render(<GuideView app={app} />);
    expect(screen.getByText('The saved credentials could not be read.')).toBeTruthy();
    expect(screen.queryByLabelText('Application ID')).toBeNull();
    await userEvent.click(button('Retry'));
    expect(app.rereadCredentials).toHaveBeenCalled();
  });
});

describe('GuideView: opened from Settings while the setup is not over', () => {
  it('is skipped to the overview from its welcome, which still gives the duration', async () => {
    const app = fakeApp({ fromSettings: true, guide: 'welcome', ...NO_KEY });
    render(<GuideView app={app} />);
    expect(screen.getByText('About 10 minutes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Leave the guide' })).toBeNull();
    await userEvent.click(button('Skip for now'));
    expect(app.setView).toHaveBeenCalledExactlyOnceWith('overview');
  });

  it('goes back to its welcome from step 1, with an address saved too', async () => {
    const app = fakeApp({ fromSettings: true, guide: 1, ...NO_KEY });
    render(<GuideView app={app} />);
    await userEvent.click(button('Back'));
    expect(app.openGuide).toHaveBeenCalledExactlyOnceWith('welcome');
  });
});

describe('GuideView: reopened from Settings', () => {
  const synced = {
    sessionId: 'session-1',
    aspsp: { name: 'Demo Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [{ uid: 'uid-1', name: 'JANE DOE', currency: 'EUR', accountId: 'wf-1', lastSyncedAt: 1 }],
  };
  const stateOf = (n: number) =>
    button(new RegExp(`^Step ${n} of 4: `))
      .getAttribute('aria-label')!
      .replace(/^.*, /, '');

  const reopened: Partial<BankSync> = { reopened: true, fromSettings: true, connections: [synced] };

  it.each(['welcome', 1] as const)('is left for Settings from %s', async (guide) => {
    const app = fakeApp({ ...reopened, guide });
    render(<GuideView app={app} />);
    expect(screen.queryByRole('button', { name: 'Skip for now' })).toBeNull();
    expect(filled()).toHaveLength(1);
    await userEvent.click(button('Leave the guide'));
    expect(app.setView).toHaveBeenCalledExactlyOnceWith('settings');
  });

  it('goes from the welcome to step 1 and back, keeping an address typed and not saved', async () => {
    render(<Live start={{ ...reopened, guide: 'welcome' }} />);
    expect(title()).toBe('Import your bank transactions into Wealthfolio');
    await userEvent.click(button('Get started'));
    expect(title()).toBe('Create the application');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    await userEvent.clear(relayField());
    await userEvent.type(relayField(), 'https://exa');
    await userEvent.click(button('Back'));
    expect(title()).toBe('Import your bank transactions into Wealthfolio');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    await userEvent.click(button('Get started'));
    expect(relayField().value).toBe('https://exa');
  });

  it('gives no duration to who has set everything up', () => {
    render(<GuideView app={fakeApp({ ...reopened, guide: 'welcome' })} />);
    expect(screen.getByRole('heading', { name: 'Four steps' })).toBeTruthy();
    expect(screen.queryByText('About 10 minutes')).toBeNull();
  });

  it('shows the import done, or to do while a linked account never synced', () => {
    const states = () => [1, 2, 3, 4].map(stateOf);
    render(<GuideView app={fakeApp({ reopened: true, connections: [synced] })} />);
    expect(states()).toEqual(['In progress', 'Done', 'Done', 'Done']);
    cleanup();
    const accounts = [...synced.accounts, { uid: 'uid-2', name: 'CARD', currency: 'EUR', accountId: 'wf-2' }];
    render(<GuideView app={fakeApp({ reopened: true, connections: [{ ...synced, accounts }] })} />);
    expect(states()).toEqual(['In progress', 'Done', 'Done', 'To come']);
  });
});
