import type { ActivityImport } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { foreign, former, wealthfolio } from '../test-utils/wealthfolio';
import { SOURCE_PREFIX } from './addon-id';
import type { BankTransaction } from './bank-transaction';
import { checkAlone, importAlone, type AloneDeps } from './entry-import';
import type { Connection, LinkedAccount } from './state';
import { syncConnection } from './sync';

const tx = (ref: string | null, amount: string, day: string, text = 'TEXT'): BankTransaction => ({
  entry_reference: ref,
  transaction_amount: { amount, currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: day,
  remittance_information: [text],
});
const LINKED: LinkedAccount = { uid: 'u1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' };

function start(account: LinkedAccount | undefined = LINKED) {
  const host = wealthfolio();
  const now: { account?: LinkedAccount } = { account };
  const deps: AloneDeps = {
    account: () => now.account,
    hostAccount: vi.fn(async () => ({ type: 'CASH' })),
    getActivities: vi.fn(host.getActivities),
    checkImport: vi.fn(async (rows: ActivityImport[]) => rows),
    importActivities: vi.fn(host.importActivities),
    rewrites: [],
  };
  const alone = (
    raw: BankTransaction,
    given: readonly BankTransaction[] = [raw],
    accountId: string | undefined = 'wf-1',
  ) => importAlone({ raw, given, accountId }, deps);
  const connection: Connection = {
    sessionId: 's1',
    aspsp: { name: 'Example Bank', country: 'FR' },
    validUntil: '2027-06-01T00:00:00Z',
    accounts: [LINKED],
  };
  const sync = async (answer: BankTransaction[], more: Partial<Parameters<typeof syncConnection>[1]> = {}) => {
    const { reports } = await syncConnection(connection, {
      getTransactions: async () => answer,
      getActivities: host.getActivities,
      checkImport: async (rows) => rows,
      importActivities: host.importActivities,
      today: () => '2026-12-15',
      now: () => Date.parse('2026-12-15T12:00:00Z'),
      ...more,
    });
    return [reports[0].imported, reports[0].duplicates];
  };
  const ids = () => host.held.map((h) => h.sourceRecordId.replace(SOURCE_PREFIX, ''));
  const texts = () =>
    host.held.map(
      (h) =>
        (h.metadata as { addons: Record<string, { raw: BankTransaction }> }).addons['enable-banking-connect'].raw
          .remittance_information![0],
    );
  return { ...host, now, deps, alone, sync, ids, texts };
}

/** A promise let go by hand. */
function gate() {
  let open = () => {};
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { open, passed };
}

describe('a transaction imported alone', () => {
  it('goes in once, and a sync knows it', async () => {
    const { alone, sync, ids } = start();
    const [a, b] = [tx('A', '1.00', '2026-12-10'), tx('B', '2.00', '2026-12-11')];
    expect(await alone(a, [b, a])).toEqual({ state: 'imported', id: 'A' });
    expect(await alone(a, [b, a])).toEqual({ state: 'held' });
    expect(await sync([b, a])).toEqual([1, 1]);
    expect(ids()).toEqual(['A', 'B']);
  });

  it('is told apart from the others of a reference the bank repeats, whichever goes in first', async () => {
    const one = tx('R', '10.00', '2026-12-05', 'ONE');
    const two = tx('R', '20.00', '2026-12-08', 'TWO');
    const three = tx('R', '10.00', '2026-12-05', 'THREE');
    for (const first of [one, two, three]) {
      for (const list of [
        [one, two, three],
        [three, two, one],
      ]) {
        const { alone, sync, texts } = start();
        expect(await alone(first, list)).toMatchObject({ state: 'imported' });
        expect(await sync(list)).toEqual([2, 1]);
        expect(await sync([...list].reverse())).toEqual([0, 3]);
        expect(texts().sort()).toEqual(['ONE', 'THREE', 'TWO']);
      }
    }
  });

  it('goes in beside an activity of the other addon for another payment of its reference, and is held once it is one', async () => {
    const [before, now] = [tx('RENT', '800.00', '2026-09-05'), tx('RENT', '800.00', '2026-12-05')];
    const { alone, held, ids, sync } = start();
    held.push(foreign(before, 'wf-1'));
    expect(await alone(now)).toEqual({ state: 'imported', id: 'RENT#1' });
    expect(await alone(before, [now, before])).toEqual({ state: 'held' });
    expect(ids()[1]).toBe('RENT#1');
    expect(await sync([now, before])).toEqual([0, 2]);
  });

  it('is refused when it may be one the other addon imported, its day corrected since', async () => {
    const [before, now] = [tx('R', '10.00', '2026-12-01'), tx('R', '10.00', '2026-12-07')];
    const { alone, held, deps } = start();
    held.push(foreign(before, 'wf-1'));
    expect(await alone(now, [now, tx('R', '20.00', '2026-12-08')])).toEqual({ state: 'doubt' });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it('takes the id left free by what Wealthfolio holds now, not when the list was read', async () => {
    const [a, b, c] = ['1.00', '2.00', '3.00'].map((amount, i) => tx('R', amount, `2026-12-0${i + 1}`));
    const { alone, sync, ids } = start();
    await sync([a]);
    await sync([b, a]);
    expect(await alone(c, [c, b, a])).toEqual({ state: 'imported', id: 'R#2' });
    expect(ids()).toEqual(['R', 'R#1', 'R#2']);
  });

  it('keeps the second of two alike in everything apart from the first', async () => {
    const [first, second] = [tx(null, '2.10', '2026-12-10'), tx(null, '2.10', '2026-12-10')];
    const { alone, sync, ids } = start();
    expect(await alone(second, [first, second])).toMatchObject({ state: 'imported' });
    expect(ids()).toEqual(['h:2026-12-10|DBIT|2.10|EUR||TEXT#1']);
    expect(await sync([first, second])).toEqual([1, 1]);
  });

  it('is held when 1.x imported it under its transaction_id, and goes in beside one alike it did', async () => {
    const bare = (id: string) => ({ ...tx(null, '3.80', '2026-12-05'), transaction_id: id });
    const [known, twin] = [bare('T1'), bare('T2')];
    for (const list of [
      [known, twin],
      [twin, known],
    ]) {
      const { alone, sync, held, ids } = start();
      held.push(former(known, 'wf-1'));
      expect(await alone(known, list)).toEqual({ state: 'held' });
      expect(await alone(twin, list)).toEqual({ state: 'imported', id: 'h:2026-12-05|DBIT|3.80|EUR||TEXT#1' });
      expect(await alone(twin, list)).toEqual({ state: 'held' });
      expect(await sync([bare('X1'), bare('X2')])).toEqual([0, 2]);
      expect(ids()).toHaveLength(2);
    }
  });

  it('is left to a sync when it may be one imported before the list starts', async () => {
    const { alone, sync, held } = start();
    await sync([tx('R', '5.00', '2026-11-26'), tx('R', '7.00', '2026-11-20')]);
    expect(await alone(tx('R', '5.00', '2026-12-02'))).toEqual({ state: 'doubt' });
    expect(held).toHaveLength(2);
  });

  it('sends nothing Wealthfolio refuses at the check, and says why', async () => {
    const { alone, deps } = start();
    vi.mocked(deps.checkImport).mockImplementation(async (rows) =>
      rows.map((r) => ({ ...r, isValid: false, errors: { currency: ['Unknown currency'], date: ['Too old'] } })),
    );
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual({
      state: 'refused',
      errors: ['Unknown currency', 'Too old'],
    });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it.each([
    [
      { imported: 0, duplicates: 0, skipped: 1, success: false },
      { state: 'refused', errors: [] },
    ],
    [
      { imported: 0, duplicates: 0, skipped: 1, success: true },
      { state: 'refused', errors: [] },
    ],
    // Another tab brought it in, or an activity that came without an id is the same.
    [{ imported: 0, duplicates: 1, skipped: 1, success: true }, { state: 'held' }],
  ])('tells what Wealthfolio made of it: %o', async (summary, outcome) => {
    const { alone, deps } = start();
    vi.mocked(deps.importActivities).mockResolvedValue({ summary });
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual(outcome);
  });

  it('is no refusal when the check itself failed, as on a locked database: nothing is known of it', async () => {
    const { alone, deps } = start();
    vi.mocked(deps.checkImport).mockImplementation(async (rows) =>
      rows.map((r) => ({ ...r, isValid: false, errors: { general: ['Validation failed: database is locked'] } })),
    );
    const a = tx('A', '1.00', '2026-12-10');
    await expect(alone(a)).rejects.toThrow('Validation failed: database is locked');
    await expect(checkAlone({ raw: a, ref: 'A' }, 'wf-1', [], deps.checkImport)).rejects.toThrow('database is locked');
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it('gives the words of a refusal at the import, and a failure to write for what it is', async () => {
    const { alone, deps } = start();
    const summary = { imported: 0, duplicates: 0, skipped: 1, success: false };
    const answering = (errors: Record<string, string[]>) =>
      vi.mocked(deps.importActivities).mockImplementation(async (rows) => ({
        summary,
        activities: rows.map((r) => ({ ...r, isValid: false, errors })),
      }));
    answering({ date: ['Too old'] });
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual({ state: 'refused', errors: ['Too old'] });
    answering({ general: ['Preparation failed: database is locked'] });
    await expect(alone(tx('A', '1.00', '2026-12-10'))).rejects.toThrow('Preparation failed: database is locked');
  });

  it('is not sent once the check knows the same activity from another import', async () => {
    const { alone, deps } = start();
    vi.mocked(deps.checkImport).mockImplementation(async (rows) =>
      rows.map((r) => ({ ...r, duplicateOfId: 'csv-1', isValid: false })),
    );
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual({ state: 'held' });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it.each([
    ['gone', undefined],
    ['no longer linked', { ...LINKED, accountId: undefined }],
    ['linked to another Wealthfolio account', { ...LINKED, accountId: 'wf-2' }],
    ['one that starts later', { ...LINKED, importFrom: '2026-12-11' }],
  ])('goes nowhere once its bank account is %s, even just before the import', async (_what, changed) => {
    const a = tx('A', '1.00', '2026-12-10');
    const { alone, deps, now } = start();
    vi.mocked(deps.checkImport).mockImplementation(async (rows) => {
      now.account = changed;
      return rows;
    });
    expect(await alone(a)).toEqual({ state: 'changed' });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it('goes nowhere but into the Wealthfolio account its line was shown with', async () => {
    const { alone, deps, now } = start();
    now.account = { ...LINKED, accountId: 'wf-2' };
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual({ state: 'changed' });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it('went in when Wealthfolio wrote it before it failed to answer', async () => {
    const { alone, deps, importActivities } = start();
    vi.mocked(deps.importActivities).mockImplementation(async (rows) => {
      await importActivities(rows);
      throw new Error('Timed out');
    });
    expect(await alone(tx('A', '1.00', '2026-12-10'))).toEqual({ state: 'imported', id: 'A' });
  });

  it('fails with the error of the import when Wealthfolio wrote nothing, or cannot say', async () => {
    const { alone, deps, getActivities } = start();
    vi.mocked(deps.importActivities).mockRejectedValue(new Error('Timed out'));
    await expect(alone(tx('A', '1.00', '2026-12-10'))).rejects.toThrow('Timed out');
    vi.mocked(deps.getActivities).mockImplementationOnce(getActivities).mockRejectedValueOnce(new Error('Unread'));
    await expect(alone(tx('A', '1.00', '2026-12-10'))).rejects.toThrow('Timed out');
  });

  it('goes nowhere before the start of its account, nor without a link', async () => {
    const a = tx('A', '1.00', '2026-12-10');
    expect(await start({ ...LINKED, importFrom: '2026-12-11' }).alone(a)).toEqual({ state: 'changed' });
    expect(await start({ ...LINKED, accountId: undefined }).alone(a)).toEqual({ state: 'changed' });
    expect(await start({ ...LINKED, importFrom: '2026-12-10' }).alone(a)).toMatchObject({ state: 'imported' });
  });
});

describe('a transaction imported alone into a Wealthfolio account that takes no import', () => {
  const one = tx('A', '1.00', '2026-12-10');

  it.each(['archived', 'unknown'] as const)('is refused when the account is %s, before any import', async (absent) => {
    const { alone, deps, held } = start();
    deps.hostAccount = async () => ({ type: 'CASH', absent });
    expect(await alone(one)).toEqual({ state: 'absent', absent });
    expect(deps.checkImport).not.toHaveBeenCalled();
    expect(held).toEqual([]);
  });

  it('has lost its link when the account was deleted', async () => {
    const { alone, deps } = start();
    deps.hostAccount = async () => ({ absent: 'deleted' });
    expect(await alone(one)).toEqual({ state: 'changed' });
    expect(deps.importActivities).not.toHaveBeenCalled();
  });

  it('asks for the account after its activities, which Wealthfolio hides once it is archived', async () => {
    const { alone, deps } = start();
    const { open, passed } = gate();
    let archived = false;
    const getActivities = vi.fn(async () => {
      await passed;
      archived = true;
      return [];
    });
    deps.getActivities = getActivities;
    deps.hostAccount = async () => ({ type: 'CASH', ...(archived && { absent: 'archived' as const }) });
    const outcome = alone(one);
    await vi.waitFor(() => expect(getActivities).toHaveBeenCalled());
    open();
    expect(await outcome).toEqual({ state: 'absent', absent: 'archived' });
  });

  it('fails without an import when Wealthfolio cannot give its accounts', async () => {
    const { alone, deps } = start();
    deps.hostAccount = async () => Promise.reject(new Error('Database is locked'));
    await expect(alone(one)).rejects.toThrow('Database is locked');
    expect(deps.importActivities).not.toHaveBeenCalled();
  });
});

describe('a transaction imported alone while its account syncs', () => {
  const [a, b, c] = ['1.00', '2.00', '3.00'].map((amount, i) => tx('R', amount, `2026-12-0${i + 1}`));

  it('waits for the import of the sync, and finds itself there', async () => {
    const { alone, sync, getActivities, ids } = start();
    const { open, passed } = gate();
    const reading = vi.fn(async (id: string) => {
      const read = await getActivities(id);
      await passed;
      return read;
    });
    const syncing = sync([a, b, c], { getActivities: reading });
    await vi.waitFor(() => expect(reading).toHaveBeenCalled());
    const importing = alone(c, [c]);
    // Long enough for it to be over, if nothing held it.
    await new Promise((resolve) => setTimeout(resolve, 5));
    open();
    expect(await syncing).toEqual([3, 0]);
    expect(await importing).toEqual({ state: 'held' });
    expect(ids()).toEqual(['R', 'R#1', 'R#2']);
  });

  it('is not held up by a bank slow to answer', async () => {
    const { alone, sync } = start();
    const { open, passed } = gate();
    const syncing = sync([], { getTransactions: () => passed.then(() => [a, b, c]) });
    try {
      expect(await alone(c, [c])).toMatchObject({ state: 'imported' });
    } finally {
      open();
    }
    expect(await syncing).toEqual([2, 1]);
  });

  it('lets the next one go after a failure', async () => {
    const { alone, deps } = start();
    vi.mocked(deps.checkImport).mockRejectedValueOnce(new Error('Database is locked'));
    await expect(alone(a)).rejects.toThrow('Database is locked');
    expect(await alone(a)).toMatchObject({ state: 'imported' });
  });

  it('goes in once for two imports at once', async () => {
    const { alone, held } = start();
    expect(await Promise.all([alone(a), alone(a)])).toEqual([{ state: 'imported', id: 'R' }, { state: 'held' }]);
    expect(held).toHaveLength(1);
  });
});

describe('the check of a transaction before its import', () => {
  const item = { raw: tx('A', '1.00', '2026-12-10'), ref: 'A', accountType: 'CASH' };
  const check = (answer: (row: ActivityImport) => object, more: object = {}) =>
    checkAlone({ ...item, ...more }, 'wf-1', [], async (rows) =>
      rows.map((r) => ({ ...r, ...answer(r) }) as ActivityImport),
    );

  it('tells one Wealthfolio would take, and its type', async () => {
    expect(await check(() => ({}))).toEqual({ state: 'ready', activityType: 'WITHDRAWAL' });
  });

  it('tells the type of a credit on a card whose type could not be read', async () => {
    const credit = { ...item.raw, credit_debit_indicator: 'CRDT' as const };
    const refusesDeposit = (r: ActivityImport) =>
      r.activityType === 'DEPOSIT' ? { isValid: false, errors: { activityType: ['No'] } } : {};
    expect(await check(refusesDeposit, { raw: credit, accountType: undefined })).toEqual({
      state: 'ready',
      activityType: 'TRANSFER_IN',
    });
  });

  it('tells one Wealthfolio refuses, with its words', async () => {
    expect(await check(() => ({ isValid: false, errors: { amount: ['Too large'] } }))).toEqual({
      state: 'refused',
      errors: ['Too large'],
    });
  });

  it('tells one Wealthfolio already holds, whether or not it calls it invalid', async () => {
    expect(await check(() => ({ duplicateOfId: 'x', warnings: { _duplicate: ['Duplicate'] } }))).toEqual({
      state: 'held',
    });
  });
});
