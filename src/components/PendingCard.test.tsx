// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import type { PendingSignIn } from '../lib/pending';
import { installTestI18n } from '../test-utils/i18n';
import { PendingCard } from './PendingCard';

beforeAll(() => installTestI18n());
afterEach(cleanup);

const NOW = Date.parse('2026-12-20T12:00:00Z');
const DEMO = { name: 'Demo Bank', country: 'FR' };
const OTHER = { name: 'Other Bank', country: 'FI' };
const left = (state: string, bank: PendingSignIn['bank'], minutes: number): PendingSignIn => ({
  state,
  at: NOW - minutes * 60_000,
  bank,
});

function appWith(over: Partial<BankSync> = {}): BankSync {
  return {
    waiting: [left('s1', DEMO, 5)],
    redirectUrl: 'https://example.test/return',
    hostRedirectUri: undefined,
    submitReturnUrl: vi.fn(async () => true),
    reopenPending: vi.fn(async () => {}),
    abandonPending: vi.fn(async () => {}),
    ...over,
  } as unknown as BankSync;
}

const filled = () => document.querySelectorAll('button.ebs-btn-primary');

describe('PendingCard', () => {
  it('shows nothing while no sign-in waits', () => {
    const { container } = render(<PendingCard app={appWith({ waiting: [] })} />);
    expect(container.innerHTML).toBe('');
  });

  it('tells the bank a sign-in left waiting is for, with a way to finish it, start again or give up', async () => {
    const user = userEvent.setup();
    const app = appWith();
    render(<PendingCard app={app} />);

    expect(screen.getByRole('region').textContent).toContain(
      "A sign-in to Demo Bank is still waiting for the bank's answer.",
    );
    expect(filled()).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Reopen Demo Bank' }));
    expect(app.reopenPending).toHaveBeenCalledWith(DEMO);
    await user.click(screen.getByRole('button', { name: 'Give up' }));
    expect(app.abandonPending).toHaveBeenCalled();
  });

  it('names every bank once in one sentence, the newest first, each with its own Reopen', async () => {
    const user = userEvent.setup();
    const app = appWith({ waiting: [left('s3', OTHER, 2), left('s2', DEMO, 4), left('s1', OTHER, 9)] });
    render(<PendingCard app={app} />);

    expect(screen.getByRole('region').textContent).toContain(
      "Sign-ins to Other Bank and Demo Bank are still waiting for the banks' answers.",
    );
    expect(screen.getAllByRole('button', { name: /^Reopen / }).map((b) => b.textContent)).toEqual([
      'Reopen Other Bank',
      'Reopen Demo Bank',
    ]);
    await user.click(screen.getByRole('button', { name: 'Reopen Other Bank' }));
    expect(app.reopenPending).toHaveBeenCalledWith(OTHER);
  });

  it('takes the address the bank returned to, and clears it once it is answered', async () => {
    const user = userEvent.setup();
    const app = appWith();
    render(<PendingCard app={app} />);

    const field = screen.getByRole('textbox', { name: 'Paste here the address your browser shows after the bank' });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await user.type(field, 'https://example.test/return?code=c&state=s1');
    await user.click(confirm);

    expect(app.submitReturnUrl).toHaveBeenCalledWith('https://example.test/return?code=c&state=s1');
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('keeps the address when it could not be used, for another try', async () => {
    const user = userEvent.setup();
    const app = appWith({ submitReturnUrl: vi.fn(async () => false) });
    render(<PendingCard app={app} />);

    const field = screen.getByRole('textbox');
    await user.type(field, 'https://example.test/return?state=s1');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect((field as HTMLInputElement).value).toBe('https://example.test/return?state=s1');
  });

  it('sends one address once while it is being answered', async () => {
    const user = userEvent.setup();
    let answer!: (ok: boolean) => void;
    const app = appWith({ submitReturnUrl: vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve))) });
    render(<PendingCard app={app} />);

    await user.type(screen.getByRole('textbox'), 'https://example.test/return?code=c&state=s1');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect((screen.getByRole('button', { name: 'Connecting…' }) as HTMLButtonElement).disabled).toBe(true);
    answer(true);
    expect(await screen.findByRole('button', { name: 'Confirm' })).toBeTruthy();
    expect(app.submitReturnUrl).toHaveBeenCalledTimes(1);
  });

  it('has no field where the web host keeps the return, as its page leaves nothing to paste', () => {
    const address = 'https://wf.example/auth/callback';
    render(<PendingCard app={appWith({ hostRedirectUri: address, redirectUrl: address })} />);

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Reopen Demo Bank' })).toBeTruthy();
  });

  it('cannot start a new sign-in without a return address', () => {
    render(<PendingCard app={appWith({ redirectUrl: '' })} />);

    expect((screen.getByRole('button', { name: 'Reopen Demo Bank' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
