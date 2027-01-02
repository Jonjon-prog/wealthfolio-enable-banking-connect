import { describe, expect, it, vi } from 'vitest';
import type { BankTransaction } from './bank-transaction';
import {
  ApiError,
  EnableBankingClient,
  HostNotApprovedError,
  TransactionsPeriodError,
  UnreachableError,
  type NetworkLike,
} from './client';
import { AddonError, msg } from './message';
import { MissingCredentialsError } from './token';

const json = (body: unknown, status = 200) => ({ status, headers: {}, body: JSON.stringify(body) });

function setup(responses: Array<ReturnType<typeof json>>) {
  const request = vi.fn<NetworkLike['request']>();
  responses.forEach((r) => request.mockResolvedValueOnce(r));
  return { request, client: new EnableBankingClient({ request }, 'jwt-secret') };
}

describe('EnableBankingClient', () => {
  it('reads the application behind the token with GET /application', async () => {
    const application = { name: 'My app', kid: 'k', environment: 'SANDBOX', redirect_urls: [], active: true };
    const { client, request } = setup([json(application)]);

    await expect(client.getApplication()).resolves.toEqual(application);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.enablebanking.com/application',
        method: 'GET',
        auth: { type: 'bearer', secretKey: 'jwt-secret' },
      }),
    );
  });

  it('lists ASPSPs for a country with bearer auth from the secret store', async () => {
    const { client, request } = setup([json({ aspsps: [{ name: 'Boursorama', country: 'FR' }] })]);

    const result = await client.listAspsps('FR');

    expect(result).toEqual([{ name: 'Boursorama', country: 'FR' }]);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.enablebanking.com/aspsps?country=FR',
        method: 'GET',
        auth: { type: 'bearer', secretKey: 'jwt-secret' },
      }),
    );
  });

  it('starts an authorization with access validity, state and redirect url', async () => {
    const { client, request } = setup([json({ url: 'https://bank/auth', authorization_id: 'az' })]);

    const out = await client.startAuth({
      aspsp: { name: 'Boursorama', country: 'FR' },
      redirectUrl: 'https://wf.example.com/addons/enable-banking-connect',
      state: 'st-1',
      validUntil: new Date('2027-01-01T00:00:00Z'),
    });

    expect(out.url).toBe('https://bank/auth');
    const call = request.mock.calls[0][0];
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://api.enablebanking.com/auth');
    expect(JSON.parse(call.body!)).toEqual({
      access: { valid_until: '2027-01-01T00:00:00.000Z' },
      aspsp: { name: 'Boursorama', country: 'FR' },
      state: 'st-1',
      redirect_url: 'https://wf.example.com/addons/enable-banking-connect',
      psu_type: 'personal',
    });
  });

  it('asks for the sign-in in a language only when one is given', async () => {
    const { client, request } = setup([json({ url: 'https://bank/auth' }), json({ url: 'https://bank/auth' })]);
    const options = {
      aspsp: { name: 'Boursorama', country: 'FR' },
      redirectUrl: 'https://example.com/wf-callback',
      state: 'st-1',
      validUntil: new Date('2027-01-01T00:00:00Z'),
    };

    await client.startAuth({ ...options, language: 'fr' });
    await client.startAuth(options);

    const [french, unset] = request.mock.calls.map(([call]) => JSON.parse(call.body!));
    expect(french.language).toBe('fr');
    expect(unset).not.toHaveProperty('language');
  });

  it('creates a session from an authorization code', async () => {
    const session = { session_id: 's1', accounts: [{ uid: 'u1' }], access: { valid_until: '2027-01-01T00:00:00Z' } };
    const { client, request } = setup([json(session)]);

    expect(await client.createSession('code-1')).toEqual(session);
    expect(JSON.parse(request.mock.calls[0][0].body!)).toEqual({ code: 'code-1' });
  });

  it('reads a session, with when it was created and authorized, by its encoded id', async () => {
    const session = {
      session_id: 's 1',
      status: 'AUTHORIZED',
      created: '2026-12-01T10:00:00.000000+00:00',
      authorized: '2026-12-01T10:01:30.000000+00:00',
      access: { valid_until: '2027-03-01T00:00:00Z' },
    };
    const { client, request } = setup([json(session)]);

    expect(await client.getSession('s 1')).toEqual(session);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://api.enablebanking.com/sessions/s%201', method: 'GET' }),
    );
  });

  it('deletes a session to close the bank consent', async () => {
    const { client, request } = setup([json({ message: 'OK' })]);

    await client.deleteSession('s 1');

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://api.enablebanking.com/sessions/s%201', method: 'DELETE' }),
    );
  });

  it('accepts an empty body on success', async () => {
    const { client } = setup([{ status: 204, headers: {}, body: '' }]);
    await expect(client.deleteSession('s1')).resolves.toBeUndefined();
  });

  it('follows continuation keys and only asks for booked transactions', async () => {
    const { client, request } = setup([
      json({ transactions: [{ entry_reference: 'a' }], continuation_key: 'k1' }),
      json({ transactions: [{ entry_reference: 'b' }], continuation_key: null }),
    ]);

    const txs = await client.getTransactions('acc-1', { dateFrom: '2026-11-01' });

    expect(txs.map((t) => (t as BankTransaction).entry_reference)).toEqual(['a', 'b']);
    expect(request.mock.calls[0][0].url).toBe(
      'https://api.enablebanking.com/accounts/acc-1/transactions?transaction_status=BOOK&date_from=2026-11-01',
    );
    expect(request.mock.calls[1][0].url).toContain('continuation_key=k1');
  });

  it('encodes the account id in the transactions path, on every page', async () => {
    const { client, request } = setup([
      json({ transactions: [{ entry_reference: 'a' }], continuation_key: 'k1' }),
      json({ transactions: [{ entry_reference: 'b' }], continuation_key: null }),
    ]);

    await client.getTransactions('acc/1?x#y%z', {});

    const path = 'https://api.enablebanking.com/accounts/acc%2F1%3Fx%23y%25z/transactions';
    expect(request.mock.calls[0][0].url).toBe(`${path}?transaction_status=BOOK`);
    expect(request.mock.calls[1][0].url).toBe(`${path}?transaction_status=BOOK&continuation_key=k1`);
  });

  it('keeps the encoded account id in the path of an API error', async () => {
    const { client } = setup([json({ message: 'Error interacting with ASPSP' }, 400)]);
    const error = await client.getTransactions('acc/1?x', {}).catch((e) => e);
    expect(error.path).toBe('/accounts/acc%2F1%3Fx/transactions?transaction_status=BOOK');
  });

  it('passes the fetch strategy when requested', async () => {
    const { client, request } = setup([json({ transactions: [], continuation_key: null })]);
    await client.getTransactions('acc-1', { strategy: 'longest' });
    expect(request.mock.calls[0][0].url).toContain('strategy=longest');
  });

  it('throws an error that tells the status and the API text, without the call', async () => {
    const { client } = setup([json({ message: 'Unauthorized', error: 'UNAUTHORIZED' }, 401)]);
    const error = await client.listAspsps('FR').catch((e) => e);
    expect(error.message).toBe('Enable Banking answered with error 401. Details: Unauthorized');
    expect(error.wording).toEqual(msg('errors.api', { status: 401, detail: 'Unauthorized' }));
  });

  it('keeps the text error code of the answer apart from its message', async () => {
    const { client } = setup([json({ message: 'Session is expired', code: 422, error: 'EXPIRED_SESSION' }, 422)]);
    const error = await client.getTransactions('acc-1', {}).catch((e) => e);
    expect(error).toMatchObject({ status: 422, apiMessage: 'Session is expired', apiCode: 'EXPIRED_SESSION' });
  });

  it('keeps no code when the answer has none, or one that is not text', async () => {
    const { client } = setup([json({ message: 'x' }, 400), json({ message: 'x', error: { a: 1 } }, 400)]);
    expect((await client.listAspsps('FR').catch((e) => e)).apiCode).toBeUndefined();
    expect((await client.listAspsps('FR').catch((e) => e)).apiCode).toBeUndefined();
  });

  it('keeps the message as the API text when the answer has only a code', async () => {
    const { client } = setup([json({ error: 'ASPSP_ERROR' }, 400)]);
    expect(await client.listAspsps('FR').catch((e) => e)).toMatchObject({
      apiMessage: 'ASPSP_ERROR',
      apiCode: 'ASPSP_ERROR',
    });
  });

  it.each([
    [
      '/accounts/acc-secret/transactions?transaction_status=BOOK&continuation_key=cursor',
      '/accounts/{id}/transactions',
    ],
    ['/sessions/sess-secret', '/sessions/{id}'],
    ['/aspsps?country=FR', '/aspsps'],
    ['/application', '/application'],
  ])('reduces the call %s to its route, for a log', (path, route) => {
    expect(new ApiError({ status: 400, method: 'GET', path, apiMessage: 'x' }).route).toBe(route);
  });

  it('keeps the status, method, path and raw API message apart from the wording', async () => {
    const { client } = setup([json({ message: 'Error interacting with ASPSP' }, 400)]);
    const error = await client.getTransactions('acc-1', {}).catch((e) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(AddonError);
    expect(error).toMatchObject({
      status: 400,
      method: 'GET',
      path: '/accounts/acc-1/transactions?transaction_status=BOOK',
      apiMessage: 'Error interacting with ASPSP',
    });
    expect(error.wording.key).toBe('errors.api');
  });

  it('words an answer with an empty body without details', async () => {
    const { client } = setup([{ status: 502, headers: {}, body: '' }]);
    const error = await client.listAspsps('FR').catch((e) => e);
    expect(error.apiMessage).toBe('');
    expect(error.wording).toEqual(msg('errors.apiNoDetail', { status: 502 }));
    expect(error.message).toBe('Enable Banking answered with error 502.');
  });

  it('falls back to the raw body when the API sends no message', async () => {
    const { client } = setup([{ status: 502, headers: {}, body: 'Bad Gateway' }]);
    const error = await client.listAspsps('FR').catch((e) => e);
    expect(error).toMatchObject({ status: 502, apiMessage: 'Bad Gateway' });
  });

  it('keeps the API message as text whatever its shape', async () => {
    const { client } = setup([json({ message: { field: 'invalid' } }, 400)]);
    const error = await client.listAspsps('FR').catch((e) => e);
    expect(typeof error.apiMessage).toBe('string');
  });

  it.each([
    [
      'with its code, in a text that names no host',
      Object.assign(new Error("This add-on's network host is not approved."), { code: 'ADDON_HOST_NOT_APPROVED' }),
    ],
    ['by the text of an older Wealthfolio', new Error("Addon network host 'api.enablebanking.com' is not approved")],
  ])('words a host the user has not approved, refused %s, naming it', async (_, refusal) => {
    const request = vi.fn().mockRejectedValue(refusal);
    const error = await new EnableBankingClient({ request }, 's').getApplication().catch((e) => e);
    expect(error).toBeInstanceOf(HostNotApprovedError);
    expect(error).toBeInstanceOf(UnreachableError);
    expect(error.host).toBe('api.enablebanking.com');
    expect(error.wording).toEqual(msg('hostApproval.request', { host: 'api.enablebanking.com' }));
    expect(error.cause).toBe(refusal);
  });

  it('logs the exact refusal too, without the sentence', async () => {
    const log = vi.fn();
    const request = vi.fn().mockRejectedValue(new Error("Addon network host 'api.enablebanking.com' is not approved"));
    await new EnableBankingClient({ request }, 's', log).getApplication().catch(() => {});
    expect(log).toHaveBeenCalledWith(
      "Enable Banking GET /application got no answer: Addon network host 'api.enablebanking.com' is not approved",
    );
  });

  it('logs the code of a refusal before its translated text', async () => {
    const log = vi.fn();
    const refusal = Object.assign(new Error('Hôte non autorisé.'), { code: 'ADDON_HOST_NOT_APPROVED' });
    const request = vi.fn().mockRejectedValue(refusal);
    await new EnableBankingClient({ request }, 's', log).getApplication().catch(() => {});
    expect(log).toHaveBeenCalledWith(
      'Enable Banking GET /application got no answer: ADDON_HOST_NOT_APPROVED, Hôte non autorisé.',
    );
  });

  // Wealthfolio keeps its own text from the addon: the web server answers `invalid_input`, the desktop app a code.
  it.each([
    ['the generic text of the web server', new Error('Check your input and try again.')],
    ['a network failure', new Error('Failed to fetch')],
    ['a local-host refusal', new Error('Addon network host is not allowed')],
    ['a bare string', 'invalid_input'],
  ])('words a call refused without an answer, for %s, naming the host to tick', async (_, failure) => {
    const request = vi.fn().mockRejectedValue(failure);
    const error = await new EnableBankingClient({ request }, 's').listAspsps('FR').catch((e) => e);
    expect(error).toBeInstanceOf(UnreachableError);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(HostNotApprovedError);
    expect(error.wording).toEqual(msg('errors.unreachable'));
    expect(error.message).toContain('api.enablebanking.com');
    expect(error.message).not.toContain(String(failure));
    expect(error.cause).toBe(failure);
  });

  it('logs the host text of a refused call, with the method and route, and keeps it out of the sentence', async () => {
    const log = vi.fn();
    const request = vi.fn().mockRejectedValue(new Error('Check your input and try again.'));
    const error = await new EnableBankingClient({ request }, 's', log).listAspsps('FR').catch((e) => e);
    expect(log).toHaveBeenCalledWith('Enable Banking GET /aspsps got no answer: Check your input and try again.');
    expect(error.message).not.toContain('Check your input');
  });

  it.each([
    [
      'an account',
      (c: EnableBankingClient) => c.getTransactions('acc-secret-uid', { dateFrom: '2026-01-01' }),
      'GET /accounts/{id}/transactions',
    ],
    ['a session', (c: EnableBankingClient) => c.deleteSession('sess-secret-id'), 'DELETE /sessions/{id}'],
  ])('logs a refused call on %s without its id or query', async (_, run, route) => {
    const log = vi.fn();
    const request = vi.fn().mockRejectedValue(new Error('invalid_input'));
    await run(new EnableBankingClient({ request }, 's', log)).catch(() => {});
    const [line] = log.mock.calls[0];
    expect(line).toBe(`Enable Banking ${route} got no answer: invalid_input`);
  });

  it('bounds the host text it logs', async () => {
    const log = vi.fn();
    const request = vi.fn().mockRejectedValue(new Error('x'.repeat(5000)));
    await new EnableBankingClient({ request }, 's', log).getApplication().catch(() => {});
    expect(log.mock.calls[0][0].length).toBeLessThan(400);
  });

  describe('reading page after page', () => {
    const tx = (n: number) => ({ entry_reference: `REF-${n}` });
    /** Answers each request by its continuation key and by how many requests came before. */
    const paged = (answer: (key: string | null, call: number) => { transactions: unknown[]; next: string | null }) => {
      let calls = 0;
      const request = vi.fn(async ({ url }: { url: string }) => {
        const { transactions, next } = answer(new URL(url).searchParams.get('continuation_key'), calls++);
        return json({ transactions, continuation_key: next });
      });
      return { request, read: () => new EnableBankingClient({ request }, 's').getTransactions('acc-secret', {}) };
    };

    it.each([51, 1000])('reads %i pages, empty ones included', async (pages) => {
      const { request, read } = paged((_key, n) => ({
        transactions: n % 2 && n < pages - 1 ? [] : [tx(n)],
        next: n < pages - 1 ? `k${n}` : null,
      }));
      const given = await read();
      expect(given[0]).toEqual(tx(0));
      expect(given.at(-1)).toEqual(tx(pages - 1));
      expect(request).toHaveBeenCalledTimes(pages);
    });

    it('stops after a maximum number of pages, as an error and never as a list cut short', async () => {
      const { request, read } = paged((_key, n) => ({ transactions: [tx(n)], next: `k${n}` }));
      const error = await read().catch((e) => e);
      expect(error.wording).toEqual(msg('errors.tooManyPages', { pages: 1000 }));
      expect(error.message).not.toContain('acc-secret');
      expect(request).toHaveBeenCalledTimes(1000);
    });

    it.each([
      ['the same page again', ['a', 'a', 'a'], 3],
      ['the same pages in turn', ['a', 'b', 'a', 'b'], 4],
    ])('stops as an error once the bank gives %s under a key it gave before', async (_what, keys, calls) => {
      const { request, read } = paged((key, n) => ({
        transactions: [{ page: key }],
        next: keys[n % keys.length],
      }));
      const error = await read().catch((e) => e);
      expect(error.wording).toEqual(msg('errors.pagesRepeat'));
      expect(error.message).not.toContain('acc-secret');
      expect(request).toHaveBeenCalledTimes(calls);
    });

    it('goes on under the same key while the pages are empty, as the bank may not be ready', async () => {
      const { read } = paged((_key, n) =>
        n < 30 ? { transactions: [], next: 'k' } : { transactions: [tx(1)], next: null },
      );
      expect(await read()).toEqual([tx(1)]);
    });

    it('goes on under the same key while the pages differ, as for a bank that keeps its place itself', async () => {
      const { read } = paged((_key, n) => ({ transactions: [tx(n)], next: n < 60 ? 'k' : null }));
      expect(await read()).toHaveLength(61);
    });

    it.each([
      ['one key for all', () => 'k'],
      ['a key for each page', (n: number) => `k${Math.floor(n / 2)}`],
    ])('goes on when each page comes empty first, however many there are, under %s', async (_what, keyAt) => {
      const { read } = paged((_key, n) => ({
        transactions: n % 2 ? [] : [tx(n)],
        next: n < 120 ? keyAt(n + 1) : null,
      }));
      expect(await read()).toHaveLength(61);
    });

    it('goes on when each key is given twice and its pages are empty, as the next key is a step forward', async () => {
      const { read } = paged((_key, n) => ({
        transactions: n < 120 ? [] : [tx(n)],
        next: n < 120 ? `k${Math.floor(n / 2)}` : null,
      }));
      expect(await read()).toEqual([tx(120)]);
    });

    it('stops as an error once pages come round again under the same key', async () => {
      const { request, read } = paged((_key, n) => ({ transactions: [tx(n % 3)], next: 'k' }));
      const error = await read().catch((e) => e);
      expect(error.wording).toEqual(msg('errors.pagesRepeat'));
      expect(request).toHaveBeenCalledTimes(5);
    });

    it('stops as an error when empty pages never end under the same key', async () => {
      const { request, read } = paged(() => ({ transactions: [], next: 'k' }));
      const error = await read().catch((e) => e);
      expect(error.wording).toEqual(msg('errors.pagesRepeat'));
      expect(request.mock.calls.length).toBeLessThan(60);
    });
  });

  it.each([
    ['the vault fails', () => new Error('keychain locked, eb-jwt=secret-token'), UnreachableError],
    ['the credentials are gone', () => new MissingCredentialsError(), MissingCredentialsError],
  ])('asks which token to send before each call, and gives the call up when %s', async (_what, failure, type) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(json({ transactions: [], continuation_key: 'k1' }))
      .mockResolvedValueOnce(json({ transactions: [], continuation_key: 'k2' }));
    const token = vi.fn().mockResolvedValueOnce('one').mockResolvedValueOnce('two').mockRejectedValueOnce(failure());
    const log = vi.fn();
    const client = new EnableBankingClient({ request }, token, log);

    await expect(client.getTransactions('acc-1', {})).rejects.toBeInstanceOf(type);
    expect(request.mock.calls.map(([r]) => r.auth)).toEqual([
      { type: 'bearer', secretKey: 'one' },
      { type: 'bearer', secretKey: 'two' },
    ]);
    // The host's text stays out, as it may tell what the vault was given.
    expect(log.mock.calls.flat()).toEqual(
      type === UnreachableError
        ? ['Enable Banking GET /accounts/{id}/transactions was not sent: the vault gave no token']
        : [],
    );
  });

  it('raises a dedicated error when the bank refuses the requested period', async () => {
    const { client } = setup([
      json({ message: 'Wrong transactions period requested', error: 'WRONG_TRANSACTIONS_PERIOD' }, 422),
    ]);

    const error = await client.getTransactions('acc-1', { dateFrom: '2026-07-01' }).catch((e) => e);
    expect(error).toBeInstanceOf(TransactionsPeriodError);
    expect(error).toMatchObject({ status: 422, apiMessage: 'Wrong transactions period requested' });
  });

  it('keeps a generic error for other 422 responses', async () => {
    const { client } = setup([json({ message: 'Invalid account', error: 'INVALID_ACCOUNT' }, 422)]);

    const error = await client.getTransactions('acc-1', {}).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TransactionsPeriodError);
  });
});
