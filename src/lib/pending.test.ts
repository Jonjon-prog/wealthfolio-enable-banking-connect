import { describe, expect, it } from 'vitest';
import {
  consumePending,
  peekPending,
  refusedFor,
  saveConnected,
  savePending,
  saveRefused,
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
