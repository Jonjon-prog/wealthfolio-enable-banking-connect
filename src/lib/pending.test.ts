import { describe, expect, it } from 'vitest';
import { consumePending, peekPending, saveConnected, savePending, wasConnected } from './pending';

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
});
