import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import { createSyncDeps } from '../src/lib/api-deps';
import { loadConnections } from '../src/lib/state';
import { syncConnection } from '../src/lib/sync';
import { createDemoContext } from './mock-context';
import { SCENARIOS } from './scenarios';

const open = async (id: string) => (await createDemoContext(SCENARIOS.find((s) => s.id === id)!)).api;

async function syncCard(api: Awaited<ReturnType<typeof open>>) {
  const [bank] = await loadConnections(api.storage);
  const { outcomes } = await syncConnection(bank, await createSyncDeps(api), 'uid-card');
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
});
