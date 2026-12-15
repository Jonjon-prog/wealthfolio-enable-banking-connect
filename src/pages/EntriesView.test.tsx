// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { ApiError } from '../lib/client';
import { installTestI18n } from '../test-utils/i18n';
import { EntriesView } from './EntriesView';

beforeAll(() => installTestI18n());

afterEach(cleanup);

describe('EntriesView: a failed read', () => {
  it('explains what Enable Banking answered, as a sync does, without the call', async () => {
    const error = vi.fn();
    const app = {
      api: { toast: { success: vi.fn(), error } },
      connections: [],
      fetchEntries: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/acc-secret/transactions?transaction_status=BOOK',
          apiMessage: 'Error interacting with ASPSP',
        });
      }),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    const shown = error.mock.calls[0][0] as string;
    expect(shown).toContain('The bank did not answer Enable Banking');
    // The read covers every bank, so the failure cannot name the consent to renew.
    expect(shown).not.toContain('renew the consent');
    expect(shown).toContain('Error interacting with ASPSP');
    expect(shown).not.toContain('acc-secret');
  });

  it('does not name one consent to renew when a session ended, since the read covers every bank', async () => {
    const error = vi.fn();
    const app = {
      api: { toast: { success: vi.fn(), error } },
      connections: [],
      fetchEntries: vi.fn(async () => {
        throw new ApiError({
          status: 400,
          method: 'GET',
          path: '/accounts/acc-secret/transactions',
          apiMessage: 'Session is expired',
          apiCode: 'EXPIRED_SESSION',
        });
      }),
    } as unknown as BankSync;

    render(<EntriesView app={app} />);

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(error.mock.calls[0][0]).toContain('one of your banks');
    expect(error.mock.calls[0][0]).not.toContain('this bank');
    // A revoked consent is not an expired one: the advice covers any bank that no longer works.
    expect(error.mock.calls[0][0]).toContain('renew the consent of any that no longer works');
  });
});
