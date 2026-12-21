import { describe, expect, it } from 'vitest';
import { SCENARIOS, baseWorld, sessionAccountsFor } from './scenarios';

const world = (id: string) => {
  const w = baseWorld();
  SCENARIOS.find((s) => s.id === id)!.apply?.(w);
  return w;
};

describe('the scenarios with several banks', () => {
  it('store no session id a new sign-in could be given', () => {
    for (const connection of [...world('banks-4').connections, ...world('add-connected').connections]) {
      expect(connection.sessionId).not.toMatch(/^demo-session-\d+$/);
    }
  });

  it('renew each bank with its own accounts, every stored one included', () => {
    const w = world('banks-4');
    for (const connection of w.connections) {
      const names = sessionAccountsFor(w, connection.aspsp.name).map((a) => a.name);
      for (const account of connection.accounts) expect(names).toContain(account.name);
    }
  });
});

describe('sessionAccountsFor', () => {
  it('falls back on the accounts every new session returns', () => {
    const w = baseWorld();
    expect(sessionAccountsFor(w, 'Unknown Bank')).toBe(w.sessionAccounts);
  });
});
