// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installHostUiI18n } from '../../demo/host-ui-i18n';
import type { BankSync } from '../hooks/useBankSync';
import { resources } from '../i18n';
import { translate } from '../i18n/format';
import { AddBankView } from './AddBankView';

beforeAll(() => {
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: () => {},
    useAddonTranslation: () => ({ t: (key, options) => translate(resources, 'en', key, options), language: 'en' }),
  };
  installHostUiI18n('en');
});

afterEach(cleanup);

const BANK = { name: 'Demo Bank', country: 'FR', maximum_consent_validity: 7_776_000 };
const MISSING = 'Enable Banking return address is missing.';

function fakeApp(overrides: Partial<BankSync> = {}): BankSync {
  return {
    configured: true,
    redirectUrl: 'https://example.com/wf-callback',
    connections: [],
    authUrl: undefined,
    setView: vi.fn(),
    connect: vi.fn(async () => {}),
    listBanks: vi.fn(async () => [BANK]),
    ...overrides,
  } as unknown as BankSync;
}

async function listBanks() {
  await userEvent.click(screen.getByRole('button', { name: 'List banks' }));
  return screen.findByRole('button', { name: /Demo Bank/ });
}

describe('AddBankView without a return address', () => {
  it('points to Settings and keeps the banks visible but closed', async () => {
    const app = fakeApp({ redirectUrl: '' });
    render(<AddBankView app={app} />);

    expect(screen.getByText(MISSING)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(app.setView).toHaveBeenCalledWith('settings');

    const bank = await listBanks();
    expect(bank).toHaveProperty('disabled', true);
    await userEvent.click(bank);
    expect(app.connect).not.toHaveBeenCalled();
  });

  it('says nothing about the address once one is saved', async () => {
    const app = fakeApp();
    render(<AddBankView app={app} />);
    expect(screen.queryByText(MISSING)).toBeNull();
    await userEvent.click(await listBanks());
    expect(app.connect).toHaveBeenCalledWith(BANK);
  });

  it('asks for the credentials first when both are missing', () => {
    render(<AddBankView app={fakeApp({ configured: false, redirectUrl: '' })} />);
    expect(screen.getByText('Enable Banking credentials are missing.')).toBeTruthy();
    expect(screen.queryByText(MISSING)).toBeNull();
  });
});
