import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import {
  answerSpent,
  cancelPending,
  consumePending,
  dropPending,
  listPending,
  peekPending,
  refusedFor,
  saveConnected,
  savePending,
  saveRefused,
  settlePending,
  SIGN_IN_STOPPED,
  wasCanceled,
  wasConnected,
} from './pending';

const memory = () => {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    set: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
    keys: () => [...m.keys()],
  };
};

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-14T12:00:00Z');
const BANK = { name: 'Bank A', country: 'FR' };
const index = async (s: { get(k: string): Promise<string | null> }) =>
  JSON.parse((await s.get('eb-pending-index')) ?? '[]') as Array<{ state: string; at: number }>;
const pendingKeys = (s: { keys(): string[] }) =>
  s
    .keys()
    .filter((k) => k.startsWith('eb-pending:'))
    .sort();

/** A store whose `get` answers only when told, so two calls overlap as they would on a slow host. */
const slow = () => {
  const s = memory();
  return {
    ...s,
    get: async (k: string) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return s.get(k);
    },
  };
};

describe('pending authorizations', () => {
  it('keeps several banks pending at once, keyed by state', async () => {
    const s = memory();
    await savePending(s, 'st-1', { name: 'Bank A', country: 'FR' });
    await savePending(s, 'st-2', { name: 'Bank B', country: 'DE' });

    expect(await consumePending(s, 'st-1')).toEqual({ name: 'Bank A', country: 'FR' });
    expect(await consumePending(s, 'st-2')).toEqual({ name: 'Bank B', country: 'DE' });
  });

  it('returns null for an unknown state and removes a consumed one', async () => {
    const s = memory();
    await savePending(s, 'st-1', { name: 'Bank A', country: 'FR' });
    await consumePending(s, 'st-1');

    expect(await consumePending(s, 'st-1')).toBeNull();
    expect(await consumePending(s, 'nope')).toBeNull();
    expect(s.keys()).toEqual([]);
  });

  it('survives corrupt stored data', async () => {
    const s = memory();
    await s.set('eb-pending:bad', '{oops');
    expect(await consumePending(s, 'bad')).toBeNull();
  });

  it('reads a sign-in without consuming it, consent length included', async () => {
    const s = memory();
    const bank = { name: 'Bank A', country: 'FR', maximum_consent_validity: 15_552_000 };
    await savePending(s, 'st-1', bank);

    expect(await peekPending(s, 'st-1')).toEqual(bank);
    expect(await peekPending(s, 'st-1')).toEqual(bank);
    expect(await peekPending(s, 'nope')).toBeNull();
    await s.set('eb-pending:bad', '{oops');
    expect(await peekPending(s, 'bad')).toBeNull();
  });

  it('remembers the last sign-ins that connected, a later one not hiding an earlier one', async () => {
    const s = memory();
    expect(await wasConnected(s, 'st-1')).toBe(false);

    await saveConnected(s, 'st-1');
    await saveConnected(s, 'st-2');

    expect(await wasConnected(s, 'st-1')).toBe(true);
    expect(await wasConnected(s, 'st-2')).toBe(true);
    expect(await wasConnected(s, 'st-3')).toBe(false);
    expect(s.keys()).toEqual(['eb-connected']);
  });

  it('keeps only the last ten, and survives corrupt stored data', async () => {
    const s = memory();
    for (let i = 1; i <= 11; i++) await saveConnected(s, `st-${i}`);

    expect(await wasConnected(s, 'st-1')).toBe(false);
    expect(await wasConnected(s, 'st-2')).toBe(true);
    expect(await wasConnected(s, 'st-11')).toBe(true);
    await s.set('eb-connected', '{oops');
    expect(await wasConnected(s, 'st-11')).toBe(false);
    await saveConnected(s, 'st-12');
    expect(await wasConnected(s, 'st-12')).toBe(true);
  });

  it('remembers the last refusals by state, with the bank text, a later one not hiding an earlier one', async () => {
    const s = memory();
    expect(await refusedFor(s, 'st-1')).toBeNull();

    await saveRefused(s, { state: 'st-1', error: 'access_denied', description: 'User canceled' });
    await saveRefused(s, { state: 'st-2', error: 'invalid_request' });

    expect(await refusedFor(s, 'st-1')).toEqual({
      state: 'st-1',
      error: 'access_denied',
      description: 'User canceled',
    });
    expect(await refusedFor(s, 'st-2')).toEqual({ state: 'st-2', error: 'invalid_request' });
    expect(await refusedFor(s, 'st-3')).toBeNull();
    expect(s.keys()).toEqual(['eb-refused']);
  });

  it('keeps only the last ten refusals, the latest first, one per state', async () => {
    const s = memory();
    for (let i = 1; i <= 11; i++) await saveRefused(s, { state: `st-${i}`, error: 'access_denied' });
    await saveRefused(s, { state: 'st-5', error: 'server_error' });

    const list = JSON.parse((await s.get('eb-refused'))!) as Array<{ state: string; error: string }>;
    expect(list).toHaveLength(10);
    expect(list[0]).toEqual({ state: 'st-5', error: 'server_error' });
    expect(list.filter((r) => r.state === 'st-5')).toHaveLength(1);
    expect(list.map((r) => r.state)).not.toContain('st-1');
    expect(await refusedFor(s, 'st-1')).toBeNull();
    expect(await refusedFor(s, 'st-2')).toEqual({ state: 'st-2', error: 'access_denied' });
    expect(await refusedFor(s, 'st-11')).toEqual({ state: 'st-11', error: 'access_denied' });
  });

  it('reads refusals tolerantly: corrupt data and malformed entries are skipped', async () => {
    const s = memory();
    await s.set('eb-refused', '{oops');
    expect(await refusedFor(s, 'st-1')).toBeNull();
    await s.set('eb-refused', JSON.stringify({ state: 'st-1', error: 'access_denied' }));
    expect(await refusedFor(s, 'st-1')).toBeNull();
    await s.set(
      'eb-refused',
      JSON.stringify([
        null,
        'st-1',
        { state: 'st-1' },
        { state: 2, error: 'access_denied' },
        { state: 'st-2', error: 'access_denied', description: 42 },
      ]),
    );
    expect(await refusedFor(s, 'st-1')).toBeNull();
    expect(await refusedFor(s, 'st-2')).toEqual({ state: 'st-2', error: 'access_denied' });

    await saveRefused(s, { state: 'st-3', error: 'access_denied' });
    expect(JSON.parse((await s.get('eb-refused'))!)).toEqual([
      { state: 'st-3', error: 'access_denied' },
      { state: 'st-2', error: 'access_denied' },
    ]);
  });
});

describe('one write at a time', () => {
  it('keeps both states when two sign-ins connect at once', async () => {
    const s = slow();
    await Promise.all([saveConnected(s, 'st-1'), saveConnected(s, 'st-2')]);

    expect(await wasConnected(s, 'st-1')).toBe(true);
    expect(await wasConnected(s, 'st-2')).toBe(true);
  });

  it('keeps both refusals when two are recorded at once', async () => {
    const s = slow();
    await Promise.all([
      saveRefused(s, { state: 'st-1', error: 'access_denied' }),
      saveRefused(s, { state: 'st-2', error: 'access_denied' }),
    ]);

    expect(await refusedFor(s, 'st-1')).not.toBeNull();
    expect(await refusedFor(s, 'st-2')).not.toBeNull();
  });

  it('shares the queue between both lists and the pending sign-ins', async () => {
    const s = slow();
    await Promise.all([
      savePending(s, 'st-1', BANK, NOW),
      saveConnected(s, 'st-1'),
      saveRefused(s, { state: 'st-2', error: 'access_denied' }),
      savePending(s, 'st-2', BANK, NOW),
    ]);

    expect((await index(s)).map((e) => e.state).sort()).toEqual(['st-1', 'st-2']);
    expect(await wasConnected(s, 'st-1')).toBe(true);
    expect(await refusedFor(s, 'st-2')).not.toBeNull();
  });

  it('goes on after a failed write', async () => {
    const s = memory();
    let fail = true;
    const flaky = {
      ...s,
      set: async (k: string, v: string) => {
        if (fail) {
          fail = false;
          throw new Error('disk full');
        }
        return s.set(k, v);
      },
    };

    const first = saveConnected(flaky, 'st-1');
    const second = saveConnected(flaky, 'st-2');

    await expect(first).rejects.toThrow('disk full');
    await second;
    expect(await wasConnected(s, 'st-2')).toBe(true);
  });
});

describe('the index of pending sign-ins', () => {
  it('lists each sign-in with when it started, the latest first, and drops it once consumed', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW - 2000);
    await savePending(s, 'st-2', BANK, NOW - 1000);

    expect(await index(s)).toEqual([
      { state: 'st-2', at: NOW - 1000 },
      { state: 'st-1', at: NOW - 2000 },
    ]);

    await consumePending(s, 'st-2');
    expect(await index(s)).toEqual([{ state: 'st-1', at: NOW - 2000 }]);
    await consumePending(s, 'st-1');
    expect(s.keys()).toEqual([]);
  });

  it('keeps one entry per state, the latest start winning', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW - 1000);
    await savePending(s, 'st-1', BANK, NOW);

    expect(await index(s)).toEqual([{ state: 'st-1', at: NOW }]);
  });

  it('keeps the last ten sign-ins older than a day, and deletes the others with their keys', async () => {
    const s = memory();
    for (let i = 1; i <= 11; i++) await savePending(s, `st-${i}`, BANK, NOW - 3 * DAY + i);
    await savePending(s, 'st-12', BANK, NOW);

    const states = (await index(s)).map((e) => e.state);
    expect(states).toHaveLength(10);
    expect(states).not.toContain('st-1');
    expect(states).not.toContain('st-2');
    expect(pendingKeys(s)).toHaveLength(10);
    expect(await peekPending(s, 'st-1')).toBeNull();
    expect(await peekPending(s, 'st-12')).toEqual(BANK);
  });

  it('never drops a sign-in started within a day to keep the count: another tab may still wait for it', async () => {
    const s = memory();
    for (let i = 1; i <= 11; i++) await savePending(s, `st-${i}`, BANK, NOW - DAY + 60_000 + i);
    await savePending(s, 'st-12', BANK, NOW);

    expect(await index(s)).toHaveLength(12);
    expect(await peekPending(s, 'st-1')).toEqual(BANK);
  });

  it('drops a sign-in older than seven days, however few are kept', async () => {
    const s = memory();
    await savePending(s, 'old', BANK, NOW - 7 * DAY - 1);
    await savePending(s, 'week', BANK, NOW - 7 * DAY + 1000);
    await savePending(s, 'new', BANK, NOW);

    expect((await index(s)).map((e) => e.state)).toEqual(['new', 'week']);
    expect(await peekPending(s, 'old')).toBeNull();
    expect(await peekPending(s, 'week')).toEqual(BANK);
  });

  it('keeps in the index a key it could not delete, to try again next time', async () => {
    const s = memory();
    await savePending(s, 'old', BANK, NOW - 8 * DAY);
    const stuck = { ...s, delete: async () => Promise.reject(new Error('locked')) };

    await savePending(stuck, 'new', BANK, NOW);
    expect((await index(s)).map((e) => e.state)).toEqual(['new', 'old']);

    await savePending(s, 'newer', BANK, NOW + 1);
    expect((await index(s)).map((e) => e.state)).toEqual(['newer', 'new']);
    expect(await peekPending(s, 'old')).toBeNull();
  });

  it('saves the sign-in even when the index cannot be written', async () => {
    const s = memory();
    const noIndex = {
      ...s,
      set: async (k: string, v: string) => {
        if (k === 'eb-pending-index') throw new Error('quota');
        return s.set(k, v);
      },
    };

    await savePending(noIndex, 'st-1', BANK, NOW);
    expect(await peekPending(s, 'st-1')).toEqual(BANK);
  });

  it('reads a corrupt or malformed index as empty, and skips bad entries', async () => {
    const s = memory();
    await s.set('eb-pending-index', '{oops');
    await savePending(s, 'st-1', BANK, NOW);
    expect(await index(s)).toEqual([{ state: 'st-1', at: NOW }]);

    await s.set('eb-pending-index', JSON.stringify([null, 'st-2', { state: 3, at: NOW }, { state: 'st-1', at: NOW }]));
    await savePending(s, 'st-3', BANK, NOW);
    expect(await index(s)).toEqual([
      { state: 'st-3', at: NOW },
      { state: 'st-1', at: NOW },
    ]);
    await s.set('eb-pending-index', JSON.stringify({ state: 'st-1' }));
    expect(await consumePending(s, 'st-1')).toEqual(BANK);
  });

  it('consumes a state the index does not hold, such as one saved before the index', async () => {
    const s = memory();
    await s.set('eb-pending:legacy', JSON.stringify(BANK));

    expect(await consumePending(s, 'legacy')).toEqual(BANK);
    expect(s.keys()).toEqual([]);
  });

  it('drops a sign-in and its entry, and does nothing for an unknown one', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW);
    await savePending(s, 'st-2', BANK, NOW);

    await dropPending(s, 'st-1');
    await dropPending(s, 'nope');

    expect(await peekPending(s, 'st-1')).toBeNull();
    expect(await index(s)).toEqual([{ state: 'st-2', at: NOW }]);
  });

  it('consumes a state once when two answers for it arrive together', async () => {
    const s = slow();
    await savePending(s, 'st-1', BANK, NOW);

    const answers = await Promise.all([consumePending(s, 'st-1'), consumePending(s, 'st-1')]);

    expect(answers.filter(Boolean)).toEqual([BANK]);
  });
});

describe('an answer Enable Banking itself refused', () => {
  const failure = (status: number) => new ApiError({ status, method: 'POST', path: '/sessions', apiMessage: 'x' });

  it.each([400, 404, 409, 410, 422])('is spent on %i: trying it again fails the same way', (status) => {
    expect(answerSpent(failure(status))).toBe(true);
  });

  it.each([401, 403, 408, 429, 500, 503])('may work again after %i', (status) => {
    expect(answerSpent(failure(status))).toBe(false);
  });

  it('may work again when Enable Banking was not reached', () => {
    expect(answerSpent(new Error('offline'))).toBe(false);
  });
});

describe('sign-ins a removal ended', () => {
  it('records the state and drops its sign-in, and knows it from any module that reads storage', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW);
    await savePending(s, 'st-2', BANK, NOW);
    expect(await wasCanceled(s, 'st-1')).toBe(false);

    await cancelPending(s, 'st-1');

    expect(await wasCanceled(s, 'st-1')).toBe(true);
    expect(await wasCanceled(s, 'st-2')).toBe(false);
    expect(await peekPending(s, 'st-1')).toBeNull();
    expect(await index(s)).toEqual([{ state: 'st-2', at: NOW }]);
  });

  it('keeps the record when the sign-in cannot be deleted, and says so', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW);
    const stuck = { ...s, delete: async () => Promise.reject(new Error('locked')) };

    await expect(cancelPending(stuck, 'st-1')).rejects.toThrow('locked');

    expect(await wasCanceled(s, 'st-1')).toBe(true);
    expect(await peekPending(s, 'st-1')).toEqual(BANK);
  });

  it('still drops the sign-in when the record cannot be written, and says so', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW);
    const full = {
      ...s,
      set: async (k: string, v: string) => {
        if (k === 'eb-canceled') throw new Error('quota');
        return s.set(k, v);
      },
    };

    await expect(cancelPending(full, 'st-1')).rejects.toThrow('quota');

    expect(await peekPending(s, 'st-1')).toBeNull();
    expect(await index(s)).toEqual([]);
  });

  it('keeps only the last ten, once each, and survives corrupt stored data', async () => {
    const s = memory();
    for (let i = 1; i <= 11; i++) await cancelPending(s, `st-${i}`);
    await cancelPending(s, 'st-5');

    const list = JSON.parse((await s.get('eb-canceled'))!) as string[];
    expect(list).toHaveLength(10);
    expect(list[0]).toBe('st-5');
    expect(list.filter((x) => x === 'st-5')).toHaveLength(1);
    expect(await wasCanceled(s, 'st-1')).toBe(false);
    expect(await wasCanceled(s, 'st-2')).toBe(true);

    await s.set('eb-canceled', JSON.stringify(['st-3', 4, null]));
    expect(await wasCanceled(s, 'st-3')).toBe(true);
    await s.set('eb-canceled', '{oops');
    expect(await wasCanceled(s, 'st-3')).toBe(false);
  });

  it('records cancellations made at once in the same module', async () => {
    const s = slow();
    await Promise.all([cancelPending(s, 'st-1'), cancelPending(s, 'st-2')]);

    expect(await wasCanceled(s, 'st-1')).toBe(true);
    expect(await wasCanceled(s, 'st-2')).toBe(true);
  });
});

describe('the sign-ins still waiting for the bank', () => {
  it('lists each sign-in of the index with its bank, the newest first', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW - 2 * 60_000);
    await savePending(s, 'st-2', { name: 'Bank B', country: 'DE', maximum_consent_validity: 7_776_000 }, NOW);

    expect(await listPending(s)).toEqual([
      { state: 'st-2', at: NOW, bank: { name: 'Bank B', country: 'DE', maximum_consent_validity: 7_776_000 } },
      { state: 'st-1', at: NOW - 2 * 60_000, bank: BANK },
    ]);
  });

  it('leaves out the sign-ins a removal or a cancel ended, those that connected their bank, and those refused or stopped', async () => {
    const s = memory();
    for (const state of ['canceled', 'connected', 'refused', 'stopped', 'waiting'])
      await savePending(s, state, BANK, NOW);
    await s.set('eb-canceled', JSON.stringify(['canceled']));
    await saveConnected(s, 'connected');
    await saveRefused(s, { state: 'refused', error: 'access_denied' });
    await saveRefused(s, { state: 'stopped', error: SIGN_IN_STOPPED.notSaved });

    expect((await listPending(s)).map((p) => p.state)).toEqual(['waiting']);
  });

  it('leaves out a sign-in its bank answered for good, whose bank still tells what to open again', async () => {
    const s = memory();
    await savePending(s, 'refused', BANK, NOW - 60_000);
    await savePending(s, 'waiting', BANK, NOW - 30_000);

    await settlePending(s, 'refused');
    // A later sign-in tidies the index and keeps the mark.
    await savePending(s, 'later', BANK, NOW);

    expect((await listPending(s)).map((p) => p.state)).toEqual(['later', 'waiting']);
    expect(await peekPending(s, 'refused')).toEqual(BANK);
    // Nothing to mark: no write.
    const before = await s.get('eb-pending-index');
    await settlePending(s, 'unknown');
    expect(await s.get('eb-pending-index')).toBe(before);
  });

  it('still drops a sign-in answered for good with the others, once too old', async () => {
    const s = memory();
    await savePending(s, 'refused', BANK, NOW - 8 * 86_400_000);
    await settlePending(s, 'refused');

    await savePending(s, 'next', BANK, NOW);

    expect(await peekPending(s, 'refused')).toBeNull();
  });

  it('leaves out a sign-in whose bank is gone or unreadable, and reads a corrupt index as none', async () => {
    const s = memory();
    await savePending(s, 'consumed', BANK, NOW);
    await savePending(s, 'corrupt', BANK, NOW);
    await savePending(s, 'nameless', BANK, NOW);
    await savePending(s, 'kept', BANK, NOW);
    await s.delete('eb-pending:consumed');
    await s.set('eb-pending:corrupt', '{oops');
    await s.set('eb-pending:nameless', JSON.stringify({ country: 'FR' }));

    expect((await listPending(s)).map((p) => p.state)).toEqual(['kept']);
    await s.set('eb-pending-index', '{oops');
    expect(await listPending(s)).toEqual([]);
  });

  it('only reads: nothing is written or deleted, whatever it leaves out', async () => {
    const s = memory();
    await savePending(s, 'st-1', BANK, NOW);
    await saveConnected(s, 'st-1');
    const readOnly = {
      get: s.get,
      set: async () => Promise.reject(new Error('written')),
      delete: async () => Promise.reject(new Error('deleted')),
    };

    await expect(listPending(readOnly)).resolves.toEqual([]);
    expect(await peekPending(s, 'st-1')).toEqual(BANK);
  });
});
