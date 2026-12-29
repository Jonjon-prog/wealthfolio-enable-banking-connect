import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountState,
  linkAccount,
  loadConnections,
  refreshConnections,
  updateConnections,
  watchConnections,
  type Connection,
  type LinkedAccount,
} from './state';

const memory = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v) };
};

/** A store that answers after a turn of the event loop, as the host does, so two changes can interleave. */
const slow = () => {
  const m = new Map<string, string>();
  const later = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    get: async (k: string) => {
      await later();
      return m.get(k) ?? null;
    },
    set: async (k: string, v: string) => {
      await later();
      m.set(k, v);
    },
  };
};

/** Reads of `s` that wait until `release()`, answering with what it held when they started, as a slow host does. */
const holding = (s: ReturnType<typeof memory>) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const get = async (k: string) => {
    const value = await s.get(k);
    await gate;
    return value;
  };
  return { store: { ...s, get }, release };
};

const conn: Connection = {
  sessionId: 's',
  aspsp: { name: 'B', country: 'FR' },
  validUntil: '2027-01-01T00:00:00Z',
  accounts: [{ uid: 'u1', name: 'A', currency: 'EUR' }],
};

const bank = (sessionId: string): Connection => ({ ...conn, sessionId, aspsp: { name: sessionId, country: 'FR' } });
const add = (connection: Connection) => (list: Connection[]) => [...list, connection];
const ids = (list: Connection[]) => list.map((c) => c.sessionId);

const stops: Array<() => void> = [];
const watch = (watcher: (list: Connection[], stored: Connection[]) => void) => stops.push(watchConnections(watcher));
afterEach(() => stops.splice(0).forEach((stop) => stop()));

describe('connection state', () => {
  it('round-trips connections and defaults to empty', async () => {
    const s = memory();
    expect(await loadConnections(s)).toEqual([]);
    await updateConnections(s, () => [conn]);
    expect(await loadConnections(s)).toEqual([conn]);
  });

  it('survives corrupt stored data', async () => {
    const s = memory();
    await s.set('eb-connections', '{not json');
    expect(await loadConnections(s)).toEqual([]);
  });

  it('links a bank account to a Wealthfolio account immutably', () => {
    const next = linkAccount(conn, 'u1', 'wf-9');
    expect(next.accounts[0].accountId).toBe('wf-9');
    expect(conn.accounts[0].accountId).toBeUndefined();
  });
});

describe('accountState', () => {
  const account = { uid: 'u1', name: 'A', currency: 'EUR' };

  it('tells a linked account, one left out of imports, and one still to link', () => {
    expect(accountState({ ...account, accountId: 'wf-1' })).toBe('linked');
    expect(accountState({ ...account, ignored: true })).toBe('ignored');
    expect(accountState(account)).toBe('toLink');
  });

  it('reads a list an older version wrote, without the field, as accounts to link', () => {
    expect(accountState({ ...account, accountId: '' })).toBe('toLink');
  });

  it('reads a value it does not know as an account to link, so the user is asked', () => {
    for (const ignored of ['true', 1, false, null, {}]) {
      expect(accountState({ ...account, ignored } as unknown as LinkedAccount)).toBe('toLink');
    }
  });

  it('reads an account an older version linked after it was left out as linked: the newer choice wins', () => {
    expect(accountState({ ...account, ignored: true, accountId: 'wf-1' })).toBe('linked');
  });
});

describe('updateConnections', () => {
  it('applies the change to what storage holds, and says what it found and wrote', async () => {
    const s = memory();
    // Another tab connected a bank since this one last read the list.
    await s.set('eb-connections', JSON.stringify([bank('a')]));

    const result = await updateConnections(s, add(bank('b')));

    expect(result).toEqual({ previous: [bank('a')], list: [bank('a'), bank('b')] });
    expect(await loadConnections(s)).toEqual([bank('a'), bank('b')]);
  });

  it('runs changes one at a time, so two made at once both land', async () => {
    const s = slow();

    await Promise.all([updateConnections(s, add(bank('a'))), updateConnections(s, add(bank('b')))]);

    expect(ids(await loadConnections(s))).toEqual(['a', 'b']);
  });

  it('tells each watcher what was written, until it stops watching', async () => {
    const s = memory();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = watchConnections(first);
    watch(second);

    await updateConnections(s, add(bank('a')));
    stopFirst();
    await updateConnections(s, add(bank('b')));

    expect(first.mock.calls).toEqual([[[bank('a')], []]]);
    expect(second.mock.calls).toEqual([
      [[bank('a')], []],
      [[bank('a'), bank('b')], [bank('a')]],
    ]);
  });

  it('tells with the list what storage held before the change, so a watcher knows what the change removed', async () => {
    const s = memory();
    // Another tab renewed bank a: this module removes bank b.
    await s.set('eb-connections', JSON.stringify([bank('a2'), bank('b')]));
    const watcher = vi.fn();
    watch(watcher);

    await updateConnections(s, (list) => list.filter((c) => c.sessionId !== 'b'));

    expect(watcher).toHaveBeenCalledWith([bank('a2')], [bank('a2'), bank('b')]);
  });

  it('tells nothing when the write fails, and still runs the next change', async () => {
    const s = memory();
    const set = s.set;
    s.set = vi.fn().mockRejectedValueOnce(new Error('Storage is full')).mockImplementation(set);
    const watcher = vi.fn();
    watch(watcher);

    await expect(updateConnections(s, add(bank('a')))).rejects.toThrow('Storage is full');
    expect(watcher).not.toHaveBeenCalled();
    await updateConnections(s, add(bank('b')));

    expect(watcher.mock.calls).toEqual([[[bank('b')], []]]);
    expect(ids(await loadConnections(s))).toEqual(['b']);
  });

  it('writes nothing when the change throws, and still runs the next change', async () => {
    const s = memory();
    const watcher = vi.fn();
    watch(watcher);

    await expect(
      updateConnections(s, () => {
        throw new Error('Broken change');
      }),
    ).rejects.toThrow('Broken change');
    expect(await s.get('eb-connections')).toBeNull();
    await updateConnections(s, add(bank('b')));

    expect(watcher.mock.calls).toEqual([[[bank('b')], []]]);
  });

  it('writes nothing for a change that leaves the list as it is, and tells what it read', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    s.set = vi.fn(s.set);
    const watcher = vi.fn();
    watch(watcher);

    await expect(updateConnections(s, (list) => list)).resolves.toEqual({ previous: [bank('a')], list: [bank('a')] });

    expect(s.set).not.toHaveBeenCalled();
    expect(watcher.mock.calls).toEqual([[[bank('a')], [bank('a')]]]);
  });

  it('tells no list it left as it is once a later read told a newer one', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    const get = s.get;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    // The change reads first, and ends last.
    s.get = vi.fn(get).mockImplementationOnce(async (key) => {
      const old = await get(key);
      await held;
      return old;
    });
    const watcher = vi.fn();
    watch(watcher);

    const change = updateConnections(s, (list) => list);
    try {
      await vi.waitFor(() => expect(s.get).toHaveBeenCalledTimes(1));
      // Another tab writes, then this one reads the list again.
      await s.set('eb-connections', JSON.stringify([bank('a'), bank('b')]));
      await refreshConnections(s);
    } finally {
      release();
    }
    await change;

    expect(watcher.mock.calls.map(([list]) => ids(list))).toEqual([['a', 'b']]);
  });

  it('writes the list and runs the next change even when a watcher throws', async () => {
    const s = memory();
    const after = vi.fn();
    watch(() => {
      throw new Error('Watcher failed');
    });
    watch(after);

    await expect(updateConnections(s, add(bank('a')))).resolves.toEqual({ previous: [], list: [bank('a')] });
    await updateConnections(s, add(bank('b')));

    expect(ids(await loadConnections(s))).toEqual(['a', 'b']);
    expect(after).toHaveBeenCalledTimes(2);
  });
});

describe('refreshConnections', () => {
  it('tells the watchers what storage holds', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    const watcher = vi.fn();
    watch(watcher);

    await expect(refreshConnections(s)).resolves.toEqual([bank('a')]);

    expect(watcher).toHaveBeenCalledWith([bank('a')], [bank('a')]);
  });

  it('drops a read that a change made here overtook, since the watchers already have the newer list', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    const slow = holding(s);
    const watcher = vi.fn();
    watch(watcher);

    const read = refreshConnections(slow.store);
    await updateConnections(s, add(bank('b')));
    slow.release();

    await expect(read).resolves.toBeUndefined();
    expect(watcher.mock.calls).toEqual([[[bank('a'), bank('b')], [bank('a')]]]);
  });

  it('drops a read that a later read overtook, so a bank removed elsewhere does not come back', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    const slow = holding(s);
    const watcher = vi.fn();
    watch(watcher);

    const older = refreshConnections(slow.store);
    // Another tab removed the bank, and a later read saw it.
    await s.set('eb-connections', '[]');
    await expect(refreshConnections(s)).resolves.toEqual([]);
    slow.release();

    await expect(older).resolves.toBeUndefined();
    expect(watcher.mock.calls).toEqual([[[], []]]);
  });

  it('still tells a read when only an earlier read was told meanwhile', async () => {
    const s = memory();
    await s.set('eb-connections', JSON.stringify([bank('a')]));
    const first = holding(s);
    const second = holding(s);
    const watcher = vi.fn();
    watch(watcher);

    const earlier = refreshConnections(first.store);
    const later = refreshConnections(second.store);
    first.release();
    await expect(earlier).resolves.toEqual([bank('a')]);
    second.release();

    await expect(later).resolves.toEqual([bank('a')]);
    expect(watcher).toHaveBeenCalledTimes(2);
  });
});
