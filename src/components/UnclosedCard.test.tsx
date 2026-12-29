// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { inLines, msg } from '../lib/message';
import { installTestI18n } from '../test-utils/i18n';
import { STYLES } from '../styles';
import { UnclosedCard } from './UnclosedCard';

beforeAll(() => installTestI18n());
afterEach(cleanup);

const LEFT = {
  sessionId: 'secret-session',
  bank: { name: 'Demo Bank', country: 'FR' },
  validUntil: '2027-03-01T12:00:00Z',
};

function appWith(over: Partial<BankSync> = {}): BankSync {
  return {
    leftOpen: [LEFT],
    retryingUnclosed: false,
    unclosedProblem: undefined,
    configured: true,
    apiHost: undefined,
    retryUnclosed: vi.fn(async () => {}),
    ignoreUnclosed: vi.fn(async () => {}),
    ...over,
  } as unknown as BankSync;
}
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

describe('UnclosedCard', () => {
  it('shows nothing while every consent is closed', () => {
    const { container } = render(<UnclosedCard app={appWith({ leftOpen: [] })} />);
    expect(container.innerHTML).toBe('');
  });

  it('tells the bank and the end of its consent, with Retry and Ignore, neither filled', async () => {
    const user = userEvent.setup();
    const app = appWith();
    const { container } = render(<UnclosedCard app={app} />);

    const card = screen.getByRole('region', { name: /^The addon could not close this consent/ });
    const line = within(card).getByRole('listitem');
    expect(line.textContent).toContain('Demo Bank');
    expect(line.textContent).toMatch(/Open until .*2027/);
    expect(container.innerHTML).not.toContain('secret-session');
    expect(container.querySelector('.ebs-btn-primary')).toBeNull();

    await user.click(button('Retry'));
    expect(app.retryUnclosed).toHaveBeenCalledOnce();
    await user.click(button('Ignore'));
    expect(app.ignoreUnclosed).toHaveBeenCalledOnce();
  });

  it('gives each consent its line, two of the same bank included, and says which one is unknown', () => {
    render(<UnclosedCard app={appWith({ leftOpen: [LEFT, { ...LEFT, sessionId: 'other', unknown: true }] })} />);
    const lines = screen.getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).not.toContain('does not know this consent');
    expect(lines[1].textContent).toContain('Enable Banking does not know this consent for the saved application');
  });

  it('keeps both buttons off while it closes, and tells why it failed after', () => {
    const { rerender } = render(<UnclosedCard app={appWith({ retryingUnclosed: true })} />);
    expect(button('Closing…').disabled).toBe(true);
    expect(button('Ignore').disabled).toBe(true);

    rerender(<UnclosedCard app={appWith({ unclosedProblem: msg('errors.apiProblem.unavailable') })} />);
    expect(screen.getByRole('status').textContent).toBe('Enable Banking is unavailable for now. Try again later.');
    expect(button('Retry').disabled).toBe(false);
  });

  it('sets the reason of each bank on its own line', () => {
    const problems = inLines(['Bank A: no.', 'Bank B: no.']);
    render(<UnclosedCard app={appWith({ unclosedProblem: msg('unclosed.problems', { problems }) })} />);
    const told = screen.getByRole('status').firstElementChild!;
    expect(told.textContent).toBe('Bank A: no.\nBank B: no.');
    // jsdom lays nothing out: without this rule, a browser shows the line break as a space.
    const rule = new RegExp(`\\.${told.className}\\{([^}]*)\\}`).exec(STYLES)?.[1];
    expect(rule).toContain('white-space:pre-line');
  });

  it.each([
    ['the credentials are missing', { configured: false }],
    ['the host is not approved', { apiHost: { approved: false, readAt: 0 } }],
  ])('leaves only Ignore while %s', (_what, over) => {
    render(<UnclosedCard app={appWith(over)} />);
    expect(button('Retry').disabled).toBe(true);
    expect(button('Ignore').disabled).toBe(false);
  });
});
