import type { ActivityDetails, ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createClient, createSyncDeps } from '../src/lib/api-deps';
import { renewConnection } from '../src/lib/bank';
import { readAnswer } from '../src/lib/bank-transaction';
import { changedSince, entryNote, twiceNote } from '../src/lib/entry-detail';
import { correctAlone, linkOf, type HostActivity } from '../src/lib/entry-correct';
import { checkAlone } from '../src/lib/entry-import';
import { entryItems, maybeTwice, type AccountLoad } from '../src/lib/entry-list';
import { mapEntry } from '../src/lib/mapping';
import { formatEnglish } from '../src/lib/message';
import { sessionAccounts, withAccountHashes } from '../src/lib/session-accounts';
import { loadConnections } from '../src/lib/state';
import { fetchHistory, syncConnection } from '../src/lib/sync';
import { createDemoContext, hostAccounts, signIns, type DemoSignIn } from './mock-context';
import { baseUid, baseWorld, demoHash, sessionAccountsFor, SCENARIOS } from './scenarios';

const open = async (id: string) => (await createDemoContext(SCENARIOS.find((s) => s.id === id)!)).api;

async function syncCard(api: Awaited<ReturnType<typeof open>>, uid = 'uid-card') {
  const [bank] = await loadConnections(api.storage);
  const { outcomes } = await syncConnection(bank, await createSyncDeps(api), uid);
  return outcomes[0].result;
}

describe('the demo host, on an archived or deleted account', () => {
  it('tells them as Wealthfolio does, and restores the archived one with what it holds', async () => {
    const api = await open('accounts-gone');
    const read = async () => Object.fromEntries((await createSyncDeps(api)).absent!);
    expect(await read()).toEqual({ 'wf-joint': 'archived', 'wf-gone': 'deleted' });
    expect(await api.activities.getAll('wf-joint')).toEqual([]);
    const gone = { accountId: 'wf-gone', activityType: 'WITHDRAWAL', sourceRecordId: 'new', amount: 1 };
    await expect(api.activities.import([gone as unknown as ActivityImport])).rejects.toThrow('Record not found');
    hostAccounts.set(hostAccounts.get().map((a) => ({ ...a, isArchived: false })));
    expect(await read()).toEqual({ 'wf-gone': 'deleted' });
    expect((await api.activities.getAll('wf-joint')).length).toBeGreaterThan(0);
  });

  it('never gives the id of an account to another one, even after a deletion', async () => {
    const api = await open('accounts-gone');
    const create = async (name: string) =>
      (await api.accounts.create({ name } as Parameters<typeof api.accounts.create>[0])).id;
    const first = await create('First');
    const [deleted] = hostAccounts.get();
    hostAccounts.set(hostAccounts.get().filter((a) => a !== deleted));
    expect(await create('Second')).not.toBe(first);
  });

  it('imports into the account linked after a deletion what the deleted one held', async () => {
    const api = await open('accounts-gone');
    const row = (accountId: string) =>
      ({
        accountId,
        activityType: 'WITHDRAWAL',
        sourceRecordId: 'same',
        amount: 1,
        date: '2026-12-01',
      }) as unknown as ActivityImport;
    const { id } = await api.accounts.create({ name: 'Next' } as Parameters<typeof api.accounts.create>[0]);
    hostAccounts.set(hostAccounts.get().map((a) => ({ ...a, isArchived: false })));
    expect((await api.activities.import([row('wf-joint')])).summary).toMatchObject({ imported: 1, duplicates: 0 });
    expect((await api.activities.import([row(id)])).summary).toMatchObject({ imported: 1, duplicates: 0 });
    expect((await api.activities.import([row(id)])).summary).toMatchObject({ imported: 0, duplicates: 1 });
  });

  it('has every other scenario link its banks to accounts that are there', () => {
    const absent = SCENARIOS.filter((s) => {
      const world = baseWorld();
      s.apply?.(world);
      const there = new Set(world.wfAccounts.filter((a) => !a.isArchived).map((a) => a.id));
      return world.connections.some((c) => c.accounts.some((a) => a.accountId && !there.has(a.accountId)));
    });
    expect(absent.map((s) => s.id)).toEqual(['guide-reopened-archived', 'accounts-gone', 'guide-account-archived']);
  });
});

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

const NOW = Date.now();

/** The lines of a scenario, each account over the days given. */
async function linesOf(id: string, daysOf: (uid: string) => number) {
  const api = await open(id);
  const deps = await createSyncDeps(api);
  const connections = await loadConnections(api.storage);
  const accounts = connections.flatMap((c) => c.accounts);
  const loads = await Promise.all(
    accounts.map(async ({ uid }): Promise<[string, AccountLoad]> => {
      const from = new Date(NOW - daysOf(uid) * 86_400_000).toISOString().slice(0, 10);
      const { transactions } = await fetchHistory(deps.getTransactions, uid, { dateFrom: from });
      return [uid, { fetched: { transactions, unreadable: [], days: 365, since: from, at: NOW, sentAt: NOW, run: 1 } }];
    }),
  );
  const linked = accounts.flatMap((a) => a.accountId ?? []);
  const activities = await Promise.all(
    linked.map(async (id): Promise<[string, ActivityDetails[]]> => [id, await api.activities.getAll(id)]),
  );
  const wfAccounts = await api.accounts.getAll();
  const items = entryItems(
    {
      connections,
      loads: new Map(loads),
      activities: new Map(activities),
      names: new Map(wfAccounts.map((a) => [a.id, a.name])),
      types: new Map(wfAccounts.map((a) => [a.id, a.accountType as string])),
      unread: new Map(),
    },
    '',
  );
  return { api, deps, connections, items };
}

describe('the scenario with each reason a transaction is not in Wealthfolio', () => {
  it('gives each bank its own accounts at a renewal, so every link is carried over', async () => {
    const api = await open('entries-reasons');
    const list = await loadConnections(api.storage);
    const world = baseWorld();
    SCENARIOS.find((s) => s.id === 'entries-reasons')!.apply!(world);
    expect(list).toHaveLength(2);
    for (const bank of list) {
      const accounts = sessionAccounts(sessionAccountsFor(world, bank.aspsp.name));
      const renewed = renewConnection(list, { ...bank, sessionId: 'demo-session-1', accounts });
      const links = (of: typeof bank) => of.accounts.map((a) => [a.name, a.accountId]);
      expect(links(renewed.find((c) => c.sessionId === 'demo-session-1')!)).toEqual(links(bank));
    }
  });

  /** The lines of the list over a year, each with the note its detail gives once Wealthfolio checked it. */
  async function notes() {
    // Over a month, but for the account whose old transaction shows over a year alone.
    const { api, deps, connections, items } = await linesOf('entries-reasons', (uid) =>
      uid === 'uid-checking' ? 365 : 30,
    );
    const told = await Promise.all(
      items
        .filter((item) => !item.activity)
        .map(async (item) => {
          const connection = connections.find((c) => c.sessionId === item.sessionId)!;
          const { accountId } = connection.accounts.find((a) => a.uid === item.accountUid)!;
          const check = item.reason === 'new' ? await checkAlone(item, accountId!, [], deps.checkImport) : undefined;
          const { sentence, action } = entryNote({ item, connection, now: NOW, configured: true, check });
          return { ref: item.reference!, said: formatEnglish(sentence), action };
        }),
    );
    return { api, items, told };
  }

  it('gives the same references once a bank is renewed, so nothing comes twice', async () => {
    const api = await open('entries-reasons');
    const client = await createClient(api);
    const references = async (uid: string) =>
      readAnswer(await client.getTransactions(uid, {})).transactions.map((t) => t.entry_reference);
    const before = await references('uid-dcu-1');
    signIns.set([{ n: 1, bank: 'Demo Credit Union', country: 'DE', state: 'demo' } as DemoSignIn]);
    onTestFinished(() => signIns.set([]));
    await client.createSession('demo-code-1');
    expect(before.length).toBeGreaterThan(0);
    expect(await references('uid-dcu-1-s1')).toEqual(before);
  });

  it('has a line for each of them', async () => {
    const { told, items } = await notes();
    const said = (ref: string) => {
      const note = told.find((n) => n.ref === ref)!;
      return [note.said.replace(/^Last (?:successful )?sync of this account: [\d-]+\. /, ''), note.action];
    };
    expect(said('97001000')).toEqual(['The next sync will import it; you can also import it now.', 'import']);
    expect(said('97001002')).toEqual([expect.stringMatching(/^Wealthfolio refuses this/), undefined]);
    expect(said('97001003')).toEqual([expect.stringMatching(/^Wealthfolio already holds/), undefined]);
    expect(said('97001005')).toEqual([expect.stringMatching(/if the bank still gives it/), 'import']);
    expect(said('97002000')).toEqual([
      expect.stringMatching(/only a sync can import this one\. Sync is paused/),
      undefined,
    ]);
    expect(said('97002001')).toEqual([expect.stringMatching(/^Sync is paused for this account/), 'import']);
    expect(said('94001001')).toEqual([expect.stringMatching(/^The last sync of this account failed/), 'import']);
    expect(said('DEMOCREDITUNION-97003000')).toEqual([
      expect.stringMatching(/^The consent for Demo Credit Union/),
      'import',
    ]);
    expect(said('DEMOCREDITUNION-97201000')).toEqual([
      expect.stringMatching(/^This account has not been synced yet/),
      'import',
    ]);
    expect(said('96001000')).toEqual([expect.stringMatching(/not linked to any Wealthfolio account/), 'link']);
    expect(told.some((n) => /before the start date/.test(n.said) && !n.action)).toBe(true);
    expect(items.filter((i) => changedSince(i).length).map((i) => i.remittance)).toEqual([
      'CARD PAYMENT 1234 CITY TRANSIT',
    ]);
  });

  it('refuses the import that fails there, and takes the others', async () => {
    const { api, items } = await notes();
    const row = (reference: string) => {
      const item = items.find((i) => i.reference === reference)!;
      return mapEntry('wf-checking', item, [], 'CASH');
    };
    await expect(api.activities.import(row('97001004'))).rejects.toThrow('Database is locked');
    expect((await api.activities.import(row('97001000'))).summary).toMatchObject({ imported: 1 });
    expect((await api.activities.import(row('97001003'))).summary).toMatchObject({ imported: 0, duplicates: 1 });
    expect((await api.activities.import(row('97001002'))).summary).toMatchObject({ imported: 0, skipped: 1 });
  });
});

describe('the scenario of amounts to set back to the bank', () => {
  const restore = async (api: Awaited<ReturnType<typeof open>>, reference: string) => {
    const all: HostActivity[] = await api.activities.getAll();
    const activity = all.find((a) => a.sourceRecordId?.endsWith(`:${reference}`))!;
    const link = linkOf(activity, all, 60);
    const agreed = link.state === 'linked' ? link.other : undefined;
    const outcome = correctAlone({ accountId: activity.accountId, activity, amount: -60, currency: 'EUR' }, agreed, {
      account: () => ({ uid: 'uid-checking', name: 'JANE DOE', currency: 'EUR', accountId: activity.accountId }),
      hostAccount: async () => ({}),
      getActivities: (id) => api.activities.getAll(id),
      update: (patch) => api.activities.update(patch),
    });
    return { activity, link, outcome: await outcome };
  };

  it('restores one, and both sides of a linked transfer, as announced', async () => {
    const api = await open('entries-changed');
    const amountOf = async (id: string) => (await api.activities.getAll()).find((a) => a.id === id)!.amount;
    const plain = await restore(api, '98001000');
    expect(plain.outcome).toEqual({ state: 'corrected' });
    expect(await amountOf(plain.activity.id)).toBe('60');
    for (const [reference, account, after] of [
      ['98001002', 'Household budget', 60],
      ['98001003', 'Travel in dollars', 66],
    ] as const) {
      const { link, outcome } = await restore(api, reference);
      expect(link).toMatchObject({ state: 'linked', other: { accountName: account, after } });
      expect(outcome).toEqual({ state: 'corrected' });
      expect(Number(await amountOf(link.state === 'linked' ? link.other.id : ''))).toBe(after);
    }
  });

  it('sets the currency back with the amount', async () => {
    const api = await open('entries-changed');
    const { activity, outcome } = await restore(api, '98001005');
    expect([activity.currency, outcome]).toEqual(['USD', { state: 'corrected' }]);
    const now = (await api.activities.getAll()).find((a) => a.id === activity.id);
    expect(now).toMatchObject({ amount: '60', currency: 'EUR', fxRate: null });
  });

  it('fails one, and does not give the other side of the last', async () => {
    const api = await open('entries-changed');
    await expect(restore(api, '98001001')).rejects.toThrow('Database is locked');
    expect(await restore(api, '98001004')).toMatchObject({ link: { state: 'unclear' }, outcome: { state: 'moved' } });
  });
});

describe('the scenario with transactions that may be twice', () => {
  it('tells each of them, and nothing of two purchases alike', async () => {
    const { items } = await linesOf('entries-doubles', () => 90);
    const told = items.filter((item) => item.doubles);
    expect(
      told.map((i) => [i.raw.remittance_information?.[0].split(' ').at(-1), maybeTwice(i), i.doubles!.length]),
    ).toEqual([
      ['AVENUE', false, 1],
      ['CENTER', true, 1],
      ['CINEMA', true, 1],
      ['RIVERSIDE', true, 2],
      ['LANE', true, 1],
    ]);
    expect(formatEnglish(twiceNote(told[4])!)).toMatch(/version 1 of the addon/);
    expect(changedSince(told[2])).toEqual(['amount']);
    expect(items.filter((i) => JSON.stringify(i.raw).includes('PARKING METER'))).toHaveLength(2);
  });
});

describe('the scenarios of a consent not closed', () => {
  const closes = async (id: string, sessionId: string) => {
    const client = await createClient(await open(id));
    return () =>
      client.deleteSession(sessionId).then(
        () => 'closed',
        (e: Error) => e.message,
      );
  };

  it('refuse the first closing, then let it go', async () => {
    const close = await closes('consent-not-closed', 'any');
    expect(await close()).toContain('503');
    expect(await close()).toBe('closed');
  });

  it('never know the session of another application', async () => {
    const close = await closes('consent-unknown', 'demo-open-1');
    expect([await close(), await close(), await close()].every((m) => m.includes('No session found'))).toBe(true);
  });
});
