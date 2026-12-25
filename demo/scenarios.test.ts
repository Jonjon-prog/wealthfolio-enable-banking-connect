import { describe, expect, it } from 'vitest';
import { leftToImport } from '../src/lib/first-import';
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

describe('the scenario with rows Spending does not track', () => {
  it('shows no tracked account: one paused, one failed, one healthy with entries to import, one to link', () => {
    const w = world('untracked-rows');
    const [paused, failed, healthy, unlinked] = w.connections[0].accounts;
    expect(w.spending).toEqual({ enabled: true, accountIds: [] });
    expect(paused.syncEnabled).toBe(false);
    expect(failed.lastResult).toMatchObject({ failure: { cause: 'bank' } });
    expect(healthy.lastResult).not.toHaveProperty('failure');
    expect(w.notImported[healthy.uid]).toBeGreaterThan(0);
    expect(unlinked.accountId).toBeUndefined();
  });

  it('stores its accounts in the shape the addon writes', () => {
    for (const account of world('untracked-rows').connections[0].accounts) {
      expect(account).not.toHaveProperty('cash_account_type');
    }
  });

  it('offers no two Wealthfolio accounts under one name when linking', () => {
    const names = world('untracked-rows').wfAccounts.map((a) => a.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('the scenario with transactions Wealthfolio refuses', () => {
  it('leaves transactions of the refused account to import alone', () => {
    const w = world('sync-rejected');
    const refused = w.connections[0].accounts.find((a) => a.accountId === w.refusesImport)!;
    expect(w.notImported[refused.uid]).toBeGreaterThan(0);
  });
});

describe('sessionAccountsFor', () => {
  it('falls back on the accounts every new session returns', () => {
    const w = baseWorld();
    expect(sessionAccountsFor(w, 'Unknown Bank')).toBe(w.sessionAccounts);
  });
});

describe('the scenarios of a guide reopened', () => {
  it('are a setup over, with nothing left to import, one account or one paused', () => {
    const left = ['guide-reopened', 'guide-reopened-left', 'guide-reopened-paused'].map((id) => {
      const w = world(id);
      expect(w.setupDone).toBe(true);
      const { ready, paused } = leftToImport(w.connections);
      return [ready, paused];
    });
    expect(left).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
  });
});
