import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import { createClient, createSyncDeps } from '../src/lib/api-deps';
import { renewConnection } from '../src/lib/bank';
import { sessionAccounts, withAccountHashes } from '../src/lib/session-accounts';
import { loadConnections } from '../src/lib/state';
import { syncConnection } from '../src/lib/sync';
import { createDemoContext } from './mock-context';
import { baseUid, baseWorld, demoHash, sessionAccountsFor, SCENARIOS } from './scenarios';

const open = async (id: string) => (await createDemoContext(SCENARIOS.find((s) => s.id === id)!)).api;

async function syncCard(api: Awaited<ReturnType<typeof open>>, uid = 'uid-card') {
  const [bank] = await loadConnections(api.storage);
  const { outcomes } = await syncConnection(bank, await createSyncDeps(api), uid);
  return outcomes[0].result;
}

describe('the demo host, on a credit card account', () => {
  const row = (activityType: string, sourceRecordId: string) =>
    ({
      accountId: 'wf-card',
      activityType,
      sourceRecordId,
      amount: 1,
      date: '2026-12-01',
    }) as unknown as ActivityImport;

  it('refuses a deposit alone and calls the import a success, as Wealthfolio does', async () => {
    const api = await open('credit-card');
    const { summary } = await api.activities.import([row('DEPOSIT', 'new-1'), row('TRANSFER_IN', 'new-2')]);
    expect(summary).toEqual({ imported: 1, duplicates: 0, skipped: 1, success: true });
  });

  it('takes the payment and the refund the scenario gives, once', async () => {
    const api = await open('credit-card');
    expect(await syncCard(api)).toMatchObject({ imported: 2 });
    const added = (await api.activities.getAll('wf-card')).filter((a) => a.id.startsWith('imported-'));
    expect(added.map((a) => a.activityType)).toEqual(['TRANSFER_IN', 'TRANSFER_IN']);
    expect(await syncCard(api)).toMatchObject({ imported: 0 });
  });

  it('refuses alone the transactions the scenario names, at each sync', async () => {
    const api = await open('sync-partly-refused');
    expect(await syncCard(api)).toMatchObject({ imported: 0, refused: 2 });
    expect(await syncCard(api)).toMatchObject({ imported: 0, refused: 2 });
  });

  it('sends the two transactions the addon cannot read among the others', async () => {
    const result = await syncCard(await open('sync-unreadable'), 'uid-checking');
    expect(result).toMatchObject({ unreadable: 2 });
    expect((result as { imported: number }).imported).toBeGreaterThan(0);
  });

  it('imports the rest of the account whose transactions the guide has refused alone', async () => {
    const result = await syncCard(await open('guide-import-part-refused'));
    expect(result).toMatchObject({ refused: 2 });
    expect((result as { imported: number }).imported).toBeGreaterThan(0);
  });
});

describe('the demo host, on the texts of an import', () => {
  const row = (sourceRecordId: string, payee?: string) =>
    ({
      accountId: 'wf-checking',
      activityType: 'WITHDRAWAL',
      sourceRecordId,
      amount: 1,
      date: '2026-12-01',
      description: 'CARD PAYMENT',
      payee,
    }) as unknown as ActivityImport;

  it('keeps the description and the payee, each on its own', async () => {
    const api = await open('connected');
    await api.activities.import([row('new-1', 'Shop'), row('new-2')]);
    const added = (await api.activities.getAll('wf-checking')).filter((a) => a.id.startsWith('imported-'));
    expect(added).toMatchObject([
      { description: 'CARD PAYMENT', payee: 'Shop' },
      { description: 'CARD PAYMENT', payee: undefined },
    ]);
  });

  it('refuses the whole import for one payee past 200 characters, as Wealthfolio does', async () => {
    const api = await open('connected');
    const rows = [row('new-1', 'n'.repeat(201)), row('new-2', `  ${'🥖'.repeat(200)} `)];
    const checked = await api.activities.checkImport(rows);
    expect(checked.map((r) => Object.keys(r.errors ?? {}))).toEqual([['payee'], []]);
    const { summary } = await api.activities.import(rows);
    expect(summary).toEqual({ imported: 0, duplicates: 0, skipped: 1, success: false });
    expect((await api.activities.import([rows[1]])).summary).toMatchObject({ imported: 1, success: true });
  });
});

describe('the demo host, on a renewal only the hashes tell', () => {
  it('gives each account back its link and what it was left out of', async () => {
    const api = await open('renew-by-hash');
    const list = await loadConnections(api.storage);
    const [bank] = list;
    const { accounts_data } = await (await createClient(api)).getSession(bank.sessionId);
    const world = baseWorld();
    SCENARIOS.find((s) => s.id === 'renew-by-hash')!.apply!(world);
    const accounts = sessionAccounts(
      sessionAccountsFor(world, bank.aspsp.name).map((a) => ({
        ...a,
        uid: `${a.uid}-s1`,
        identification_hash: demoHash(`${a.uid}-s1`),
      })),
    );
    const settled = (from: typeof accounts) =>
      Object.fromEntries(from.map((a) => [baseUid(a.uid), a.ignored ? 'left out' : a.accountId]));

    const fresh = { ...bank, sessionId: 'demo-session-1', accounts };
    const [guessed] = renewConnection(list, fresh);
    const [renewed] = renewConnection(withAccountHashes(list, bank.sessionId, accounts_data), fresh);

    expect(Object.values(settled(guessed.accounts))).toEqual([undefined, undefined, undefined, undefined]);
    expect(settled(renewed.accounts)).toEqual(settled(bank.accounts));
    expect(renewed.accounts.map((a) => baseUid(a.uid))).toEqual(bank.accounts.map((a) => a.uid).reverse());
  });
});
