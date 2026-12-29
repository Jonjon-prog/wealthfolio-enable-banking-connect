import { describe, expect, it, vi } from 'vitest';
import { ApiError, HostNotApprovedError, UnreachableError } from './client';
import { formatEnglish, msg } from './message';
import {
  closeUnclosed,
  closingProblem,
  dropUnclosed,
  keepUnclosed,
  listUnclosed,
  shownUnclosed,
  type UnclosedConsent,
} from './unclosed-consents';
import { MissingCredentialsError } from './token';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const KEY = 'eb-unclosed-consents';
const A: UnclosedConsent = {
  sessionId: 'sess-a',
  bank: { name: 'Bank A', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
};
const B: UnclosedConsent = {
  sessionId: 'sess-b',
  bank: { name: 'Bank B', country: 'DE' },
  validUntil: '2027-04-01T00:00:00Z',
};
const C: UnclosedConsent = { ...A, sessionId: 'sess-c', validUntil: '2027-05-01T00:00:00Z' };

function makeStore(kept?: unknown, listed?: unknown) {
  const data = new Map<string, string>();
  if (kept !== undefined) data.set(KEY, typeof kept === 'string' ? kept : JSON.stringify(kept));
  if (listed !== undefined) data.set('eb-connections', typeof listed === 'string' ? listed : JSON.stringify(listed));
  const store = {
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => void data.set(key, value)),
    delete: vi.fn(async (key: string) => void data.delete(key)),
  };
  return { store, data, kept: () => JSON.parse(data.get(KEY) ?? '[]') as UnclosedConsent[] };
}

const refusal = (status: number, apiMessage: string, apiCode?: string) =>
  new ApiError({ status, method: 'DELETE', path: '/sessions/sess-a', apiMessage, ...(apiCode && { apiCode }) });
const unknownSession = () => refusal(404, 'No session found matching provided id');

describe('keepUnclosed', () => {
  it('keeps the session, its bank and its end date, and nothing else', async () => {
    const { store, kept } = makeStore();
    const connection = { ...A, bank: { ...A.bank, maximum_consent_validity: 3 }, accounts: [{ iban: 'FR76' }] };

    expect(await keepUnclosed(store, connection, NOW)).toBe(true);

    expect(kept()).toEqual([A]);
  });

  it('keeps one entry for each session, as it was told last', async () => {
    const { store, kept } = makeStore([A, B]);
    await keepUnclosed(store, { ...A, unknown: true }, NOW);
    expect(kept()).toEqual([B, { ...A, unknown: true }]);
  });

  it('loses none of two kept at the same time', async () => {
    const { store, kept } = makeStore();
    await Promise.all([keepUnclosed(store, A, NOW), keepUnclosed(store, B, NOW)]);
    expect(kept()).toEqual([A, B]);
  });

  it('stays bounded, dropping the consent that ends first', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...B,
      sessionId: `s-${i}`,
      validUntil: i === 7 ? '2027-01-02T00:00:00Z' : B.validUntil,
    }));
    const { store, kept } = makeStore(many);
    await keepUnclosed(store, A, NOW);
    expect(kept()).toHaveLength(20);
    expect(kept().map((c) => c.sessionId)).not.toContain('s-7');
    expect(kept().at(-1)).toEqual(A);
  });

  it('drops the consents that ended since', async () => {
    const { store, kept } = makeStore([{ ...B, validUntil: '2026-12-01T00:00:00Z' }]);
    await keepUnclosed(store, A, NOW);
    expect(kept()).toEqual([A]);
  });

  it('keeps nothing without an end date it can read, as it could never be let go', async () => {
    const { store } = makeStore();
    expect(await keepUnclosed(store, { ...A, validUntil: 'soon' }, NOW)).toBe(false);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('says so when storage refuses it', async () => {
    const { store } = makeStore();
    store.set.mockRejectedValueOnce(new Error('Storage unavailable'));
    expect(await keepUnclosed(store, A, NOW)).toBe(false);
  });
});

describe('listUnclosed', () => {
  it.each(['not json', '{"sessionId":"sess-a"}', 'null'])('reads %s as nothing', async (raw) => {
    expect(await listUnclosed(makeStore(raw).store, NOW)).toEqual([]);
  });

  it('leaves out what it cannot read and the consents that ended', async () => {
    const { store } = makeStore([
      null,
      'sess-a',
      { ...A, sessionId: '' },
      { ...A, sessionId: 4 },
      { ...A, bank: 'Bank A' },
      { ...A, bank: { name: 'Bank A' } },
      { ...A, validUntil: 12 },
      { ...A, validUntil: '2026-12-29T12:00:00Z' },
      { ...B, unknown: 'yes', more: 1 },
    ]);
    expect(await listUnclosed(store, NOW)).toEqual([B]);
  });
});

describe('dropUnclosed', () => {
  it('tells which it dropped, and removes the key with the last one', async () => {
    const { store, data, kept } = makeStore([A, B]);
    expect(await dropUnclosed(store, ['sess-a', 'sess-x'])).toEqual([A]);
    expect(kept()).toEqual([B]);
    expect(await dropUnclosed(store, ['sess-b'])).toEqual([B]);
    expect(data.has(KEY)).toBe(false);
  });

  it('writes nothing when it drops nothing', async () => {
    const { store } = makeStore([A]);
    expect(await dropUnclosed(store, ['sess-x'])).toEqual([]);
    expect(store.set).not.toHaveBeenCalled();
    expect(store.delete).not.toHaveBeenCalled();
  });
});

describe('shownUnclosed', () => {
  it('leaves out a consent being closed, here or in another tab, until that took too long to be under way', () => {
    const closing = { ...A, closing: NOW };
    // The clock of the screen moves every 30 seconds: it may be behind the one that dated the entry.
    for (const now of [NOW - 30_000, NOW, NOW + 60_000]) expect(shownUnclosed([closing, B], [], now)).toEqual([B]);
    expect(shownUnclosed([closing], [], NOW + 121_000)).toEqual([closing]);
    // Dated by a clock that was wrong: never hidden for long.
    expect(shownUnclosed([{ ...A, closing: NOW + 3_600_000 }], [], NOW)).toHaveLength(1);
  });

  it('leaves out a consent of the bank list and one that ended since it was read', () => {
    const listed = [{ sessionId: 'sess-a' }];
    expect(shownUnclosed([A, B, C], listed, NOW)).toEqual([B, C]);
    expect(shownUnclosed([A, B, C], listed, Date.parse('2027-04-02T00:00:00Z'))).toEqual([C]);
  });
});

describe('closeUnclosed', () => {
  const pass = (
    store: ReturnType<typeof makeStore>['store'],
    deleteSession: (id: string) => Promise<void>,
    options: { unknown?: boolean } = {},
  ) => closeUnclosed({ store, client: async () => ({ deleteSession }), now: () => NOW, ...options });

  it('closes each consent and forgets it', async () => {
    const { store, data } = makeStore([A, B]);
    const deleteSession = vi.fn(async () => {});
    expect(await pass(store, deleteSession)).toEqual({ closed: [A, B], failures: [] });
    expect(deleteSession.mock.calls).toEqual([['sess-a'], ['sess-b']]);
    expect(data.has(KEY)).toBe(false);
  });

  it('asks nothing, not even the credentials, when nothing is left open', async () => {
    const { store } = makeStore();
    const client = vi.fn();
    expect(await closeUnclosed({ store, client, now: () => NOW })).toEqual({
      closed: [],
      failures: [],
    });
    expect(client).not.toHaveBeenCalled();
  });

  it('never closes a consent of the bank list, read again before each call', async () => {
    const { store, data, kept } = makeStore([A, B], []);
    const deleteSession = vi.fn(async () => {
      // Another device puts the second bank back in the list while the first consent closes.
      data.set('eb-connections', JSON.stringify([{ sessionId: 'sess-b' }]));
    });
    expect((await pass(store, deleteSession)).closed).toEqual([A]);
    expect(deleteSession.mock.calls).toEqual([['sess-a']]);
    expect(kept()).toEqual([B]);
  });

  it('reads the bank list after the credentials, which may take a while', async () => {
    const { store, data } = makeStore([A], []);
    const deleteSession = vi.fn(async () => {});
    const client = async () => {
      data.set('eb-connections', JSON.stringify([{ sessionId: 'sess-a' }]));
      return { deleteSession };
    };
    await closeUnclosed({ store, client, now: () => NOW });
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it.each(['not json', '{}', '[null]'])('closes nothing over a bank list it cannot read: %s', async (raw) => {
    const { store, kept } = makeStore([A], raw);
    const deleteSession = vi.fn(async () => {});
    const { error } = await pass(store, deleteSession);
    expect((error as Error).message).toContain('The list of your banks could not be read');
    expect(deleteSession).not.toHaveBeenCalled();
    expect(kept()).toEqual([A]);
  });

  it('counts a consent Enable Banking says is over as closed', async () => {
    const { store, data } = makeStore([A]);
    const result = await pass(store, async () => Promise.reject(refusal(401, 'Session is closed')));
    expect(result).toEqual({ closed: [A], failures: [] });
    expect(data.has(KEY)).toBe(false);
  });

  it('leaves alone one given up meanwhile, and does not tell one another tab closed', async () => {
    const { store, data } = makeStore([A, B, C]);
    const deleteSession = vi.fn(async (id: string) => {
      if (id === 'sess-a') data.set(KEY, JSON.stringify([C]));
    });
    expect((await pass(store, deleteSession)).closed).toEqual([C]);
    expect(deleteSession.mock.calls).toEqual([['sess-a'], ['sess-c']]);
  });

  it('leaves alone one another tab is closing for the first time, but not for good', async () => {
    const { store } = makeStore([
      { ...A, closing: NOW - 60_000 },
      { ...B, closing: NOW - 121_000 },
    ]);
    const deleteSession = vi.fn(async () => {});
    await pass(store, deleteSession);
    expect(deleteSession.mock.calls).toEqual([['sess-b']]);
  });

  it('marks an unknown session, then tries it again only when asked', async () => {
    const { store, kept } = makeStore([A, B]);
    const deleteSession = vi.fn(async (id: string) => {
      if (id === 'sess-a') throw unknownSession();
    });
    const { closed, failures } = await pass(store, deleteSession);
    expect(closed).toEqual([B]);
    expect(failures).toMatchObject([{ consent: { sessionId: 'sess-a' }, unknown: true }]);
    expect(kept()).toEqual([{ ...A, unknown: true }]);

    deleteSession.mockClear();
    expect(await pass(store, deleteSession)).toEqual({ closed: [], failures: [] });
    expect(deleteSession).not.toHaveBeenCalled();

    deleteSession.mockImplementation(async () => {});
    expect((await pass(store, deleteSession, { unknown: true })).closed).toEqual([{ ...A, unknown: true }]);
    expect(kept()).toEqual([]);
  });

  it('takes the mark off once Enable Banking answers something else of the session', async () => {
    const { store, kept } = makeStore([{ ...A, unknown: true }]);
    await pass(store, async () => Promise.reject(refusal(400, '', 'ASPSP_ERROR')), { unknown: true });
    expect(kept()).toEqual([A]);
  });

  it.each([
    ['no answer', new UnreachableError(msg('errors.unreachable'))],
    ['a host not approved', new HostNotApprovedError('api.enablebanking.com')],
    ['credentials refused', refusal(401, 'Unauthorized')],
    ['too many requests', refusal(429, 'Slow down')],
  ])('stops at %s, which every other call would get too', async (_what, error) => {
    const { store, kept } = makeStore([{ ...A, unknown: true }, B]);
    const deleteSession = vi.fn(async () => Promise.reject(error));
    const { closed, failures } = await pass(store, deleteSession, { unknown: true });
    expect(closed).toEqual([]);
    expect(failures).toHaveLength(1);
    expect(deleteSession).toHaveBeenCalledTimes(1);
    // It says nothing of the session: the mark stays.
    expect(kept()).toEqual([{ ...A, unknown: true }, B]);
  });

  it.each([
    ['the bank', refusal(400, '', 'ASPSP_ERROR')],
    ['a server error', refusal(500, 'Internal error')],
    ['the rate limit of that bank', refusal(429, 'Slow down', 'ASPSP_RATE_LIMIT_EXCEEDED')],
    ['the rate limit of that bank without its code', refusal(429, 'ASPSP rate limit exceeded')],
    ['a rate limit under another status', refusal(400, 'Rate limit exceeded')],
  ])('goes on after %s, which may come from that session alone', async (_what, error) => {
    const { store, kept } = makeStore([A, B]);
    const { closed } = await pass(store, async (id) => {
      if (id === 'sess-a') throw error;
    });
    expect(closed).toEqual([B]);
    expect(kept()).toEqual([A]);
  });

  it('gives back missing credentials, without a call', async () => {
    const { store, kept } = makeStore([A]);
    const missing = new MissingCredentialsError();
    const outcome = await closeUnclosed({ store, client: async () => Promise.reject(missing), now: () => NOW });
    expect(outcome).toEqual({ closed: [], failures: [], error: missing });
    expect(kept()).toEqual([A]);
  });

  it('tells what it closed before it had to stop', async () => {
    const { store, data, kept } = makeStore([A, B], []);
    const { closed, error } = await pass(store, async () => void data.set('eb-connections', 'not json'));
    expect(closed).toEqual([A]);
    expect(error).toBeInstanceOf(Error);
    expect(kept()).toEqual([B]);
  });

  it('still counts as closed one it could not take out of storage, which the next try finds closed', async () => {
    const { store } = makeStore([A]);
    store.delete.mockRejectedValueOnce(new Error('Storage unavailable'));
    expect((await pass(store, async () => {})).closed).toEqual([A]);
  });
});

describe('closingProblem', () => {
  const failure = (consent: UnclosedConsent, error: unknown, unknown = false) => ({ consent, error, unknown });

  it('says nothing of an unknown session, which its line tells', () => {
    expect(closingProblem({ failures: [failure(A, unknownSession(), true)] })).toBeUndefined();
  });

  it('tells a cause that stops every call without a bank', () => {
    const told = closingProblem({ failures: [failure(A, new UnreachableError(msg('errors.unreachable')))] });
    expect(told).toEqual(msg('errors.unreachable'));
  });

  it('names the bank whose own rate limit was reached, and none for that of Enable Banking', () => {
    const told = (error: unknown) => formatEnglish(closingProblem({ failures: [failure(A, error)] }) ?? '');
    expect(told(refusal(429, '', 'ASPSP_RATE_LIMIT_EXCEEDED'))).toMatch(/^Bank A: Too many requests/);
    expect(told(refusal(429, 'Slow down'))).toMatch(/^Too many requests/);
  });

  it('names each bank whose consent failed for its own reason', () => {
    const told = formatEnglish(
      closingProblem({ failures: [failure(A, refusal(500, 'Boom')), failure(B, refusal(400, 'Nope'))] }) ?? '',
    );
    expect(told).toContain('Bank A: ');
    expect(told).toContain('\nBank B: ');
  });

  it('tells what stopped the pass after the failures, but not missing credentials, which the band tells', () => {
    const failures = [failure(A, refusal(500, 'Boom'))];
    const stopped = closingProblem({ failures, error: new Error('Storage unavailable') });
    expect(formatEnglish(stopped ?? '')).toMatch(/^Bank A: .*\nStorage unavailable$/);
    expect(closingProblem({ failures: [], error: new MissingCredentialsError() })).toBeUndefined();
  });

  it('never shows an answer that names the session', () => {
    const told = formatEnglish(
      closingProblem({ failures: [failure(A, refusal(400, 'Cannot close SESS-A now'))] }) ?? '',
    );
    expect(told).toBe('Bank A: Enable Banking answered with error 400.');
  });
});
