// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { installTestI18n } from '../test-utils/i18n';
import { OverviewView } from './OverviewView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

describe('OverviewView: the accounts', () => {
  it('calls an account the bank gives no name an unnamed account, never by its id', () => {
    const app = {
      connections: [
        {
          sessionId: 'session-1',
          aspsp: { name: 'Demo Bank', country: 'FR' },
          validUntil: '2027-03-01T00:00:00Z',
          accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }],
        },
      ],
      stats: {},
      settings: DEFAULT_SETTINGS,
      now: Date.parse('2026-12-16T12:00:00Z'),
      log: [],
      busy: null,
      spending: null,
      warningFor: () => null,
      wfAccountName: () => undefined,
      setView: vi.fn(),
      setDialog: vi.fn(),
      sync: vi.fn(),
      updateSettings: vi.fn(),
    } as unknown as BankSync;

    render(<OverviewView app={app} />);

    expect(screen.getByTitle('Unnamed account').textContent).toBe('Unnamed account');
    expect(document.body.textContent).not.toContain('acc-7f3e');
  });
});
