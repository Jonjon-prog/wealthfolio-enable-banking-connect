import { describe, expect, it, vi } from 'vitest';
import { autoSyncClaim } from './auto-sync-claim';

const KEY = 'eb-auto-sync-claim';
const NOW = Date.parse('2026-12-29T12:00:00Z');
const MINUTE = 60_000;

function shared(held?: unknown) {
  const data = new Map<string, string>();
  if (held !== undefined) data.set(KEY, typeof held === 'string' ? held : JSON.stringify(held));
  const storage = {
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => void data.set(key, value)),
    delete: vi.fn(async (key: string) => void data.delete(key)),
  };
  const clock = { now: NOW };
  const tab = (id: string, wait: (ms: number) => Promise<void> = async () => {}) =>
    autoSyncClaim({ storage, now: () => clock.now, id, wait });
  return { data, storage, clock, tab, held: () => JSON.parse(data.get(KEY) ?? 'null') as unknown };
}

describe('autoSyncClaim', () => {
  it('writes who runs and since when, and nothing else, then waits before it reads it again', async () => {
    const { tab, held, storage } = shared();
    const wait = vi.fn(async () => {
      expect(held()).toEqual({ by: 'a', at: NOW });
      expect(storage.get).toHaveBeenCalledTimes(1);
    });
    expect(await tab('a', wait).take()).toBe(true);
    expect(wait).toHaveBeenCalledExactlyOnceWith(2_000);
    expect(storage.get).toHaveBeenCalledTimes(2);
  });

  it('gives way to another tab without writing nor waiting', async () => {
    const { tab, held, storage } = shared({ by: 'b', at: NOW - 9 * MINUTE });
    const wait = vi.fn(async () => {});
    expect(await tab('a', wait).take()).toBe(false);
    expect(wait).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
    expect(held()).toEqual({ by: 'b', at: NOW - 9 * MINUTE });
  });

  it.each([
    ['left ten minutes ago', { by: 'b', at: NOW - 10 * MINUTE }],
    ['dated ten minutes ahead', { by: 'b', at: NOW + 10 * MINUTE }],
    ['its own, which it could not take back', { by: 'a', at: NOW - MINUTE }],
    ['cut short', '{"by":"b"'],
    ['without a date', { by: 'b' }],
    ['whose date is no number', { by: 'b', at: 'soon' }],
    ['that is null', 'null'],
  ])('takes the place of one %s', async (_name, left) => {
    const { tab, held } = shared(left);
    expect(await tab('a').take()).toBe(true);
    expect(held()).toEqual({ by: 'a', at: NOW });
  });

  it('lets one tab alone go on when two start at the same moment', async () => {
    const { tab, held } = shared();
    let release!: () => void;
    const waited = new Promise<void>((r) => (release = r));
    const both = Promise.all([tab('a', () => waited).take(), tab('b', () => waited).take()]);
    release();
    expect(await both).toEqual([false, true]);
    expect(held()).toEqual({ by: 'b', at: NOW });
  });

  it.each(['get', 'set'] as const)('goes on without a claim when storage refuses its first %s', async (method) => {
    const { tab, storage } = shared();
    storage[method].mockRejectedValueOnce(new Error('locked'));
    expect(await tab('a').take()).toBe(true);
  });

  it('goes on, and takes its claim back, when it cannot read it again', async () => {
    const { tab, storage, held } = shared();
    storage.get.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('locked'));
    const claim = tab('a');
    expect(await claim.take()).toBe(true);
    await claim.release();
    expect(held()).toBeNull();
  });

  it('dates its claim again on a long pass, at most once a minute', async () => {
    const { tab, held, storage, clock } = shared();
    const claim = tab('a');
    await claim.take();
    clock.now = NOW + MINUTE - 1;
    await claim.renew();
    expect(storage.set).toHaveBeenCalledTimes(1);
    clock.now = NOW + 9 * MINUTE;
    await claim.renew();
    expect(held()).toEqual({ by: 'a', at: NOW + 9 * MINUTE });
    clock.now = NOW + 18 * MINUTE;
    expect(await tab('b').take()).toBe(false);
  });

  it('leaves the claim of a tab that took over while the computer slept', async () => {
    const { tab, held, clock } = shared();
    const claim = tab('a');
    await claim.take();
    clock.now = NOW + 60 * MINUTE;
    expect(await tab('b').take()).toBe(true);
    await claim.renew();
    await claim.release();
    expect(held()).toEqual({ by: 'b', at: NOW + 60 * MINUTE });
  });

  it('does not write its claim again once taken back while it was read', async () => {
    const { tab, data, storage, clock, held } = shared();
    const claim = tab('a');
    await claim.take();
    clock.now = NOW + 5 * MINUTE;
    let answer!: () => void;
    const slow = new Promise<void>((r) => (answer = r));
    storage.get.mockImplementationOnce(async (key) => {
      const value = data.get(key) ?? null;
      await slow;
      return value;
    });
    const renewed = claim.renew();
    try {
      await claim.release();
    } finally {
      answer();
    }
    await renewed;
    expect(held()).toBeNull();
  });

  it('never fails for a claim it cannot date again nor take back', async () => {
    const { tab, storage, clock } = shared();
    const claim = tab('a');
    await claim.take();
    clock.now = NOW + 5 * MINUTE;
    storage.get.mockRejectedValue(new Error('locked'));
    await expect(claim.renew()).resolves.toBeUndefined();
    await expect(claim.release()).resolves.toBeUndefined();
  });

  it('reads nothing to take back when it claimed nothing', async () => {
    const { tab, storage } = shared({ by: 'b', at: NOW });
    const claim = tab('a');
    await claim.renew();
    await claim.release();
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('claims nothing once Wealthfolio stopped the addon, even while it read whether another tab runs', async () => {
    const { tab, data, storage } = shared();
    let answer!: () => void;
    const slow = new Promise<void>((r) => (answer = r));
    storage.get.mockImplementationOnce(async (key) => {
      await slow;
      return data.get(key) ?? null;
    });
    const claim = tab('a');
    const taking = claim.take();
    try {
      await claim.stop();
    } finally {
      answer();
    }
    expect(await taking).toBe(false);
    expect(await claim.take()).toBe(false);
    expect(storage.set).not.toHaveBeenCalled();
  });

  it.each(['take', 'renew'] as const)('takes back a claim still being written by %s', async (step) => {
    const { tab, data, storage, clock, held } = shared();
    const claim = tab('a');
    if (step === 'renew') {
      await claim.take();
      clock.now = NOW + 5 * MINUTE;
    }
    let write!: () => void;
    const slow = new Promise<void>((r) => (write = r));
    storage.set.mockImplementationOnce(async (key, value) => {
      await slow;
      data.set(key, value);
    });
    const writes = storage.set.mock.calls.length;
    const writing = claim[step]();
    let released: Promise<void>;
    try {
      await vi.waitFor(() => expect(storage.set).toHaveBeenCalledTimes(writes + 1));
      released = claim.stop();
    } finally {
      write();
    }
    await released;
    expect(await writing).not.toBe(true);
    expect(held()).toBeNull();
  });
});
