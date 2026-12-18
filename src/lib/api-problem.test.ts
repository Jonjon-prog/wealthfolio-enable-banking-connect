import { describe, expect, it } from 'vitest';
import {
  apiCause,
  apiProblem,
  credentialsProblem,
  problemCause,
  sessionEnded,
  sessionGone,
  type FailureCause,
} from './api-problem';
import { ApiError, HostNotApprovedError, TransactionsPeriodError, UnreachableError, type ApiFailure } from './client';
import { AddonError, formatEnglish, msg } from './message';

const failure = (status: number, apiMessage: string, apiCode?: string) =>
  new ApiError({
    status,
    method: 'GET',
    path: '/accounts/acc-secret/transactions?transaction_status=BOOK&continuation_key=cursor-secret',
    apiMessage,
    ...(apiCode && { apiCode }),
  } satisfies ApiFailure);

const explained = (explanation: ReturnType<typeof msg>, error: ApiError) =>
  msg('errors.apiExplained', { explanation, status: error.status, detail: error.apiMessage });

describe('apiProblem', () => {
  it('sends a 401 to the saved credentials, with the words Settings uses', () => {
    const error = failure(401, 'Unauthorized access', 'UNAUTHORIZED_ACCESS');
    const credentials = msg('errors.apiProblem.credentials', { problem: msg('settings.checkError.refused') });
    expect(apiProblem(error, 'account')).toEqual(explained(credentials, error));
    expect(apiProblem(error, 'other')).toEqual(explained(credentials, error));
  });

  it('sends an unknown application to the saved credentials, whatever the case of the text', () => {
    const error = failure(403, 'APPLICATION does not exist');
    expect(apiProblem(error, 'account')).toEqual(
      explained(
        msg('errors.apiProblem.credentials', { problem: msg('settings.checkError.unknownApplication') }),
        error,
      ),
    );
  });

  it('keeps the generic sentence for another 403', () => {
    const error = failure(403, 'Access to this resource is denied', 'ACCESS_DENIED');
    expect(apiProblem(error, 'account')).toEqual(error.wording);
  });

  it.each([
    ['its code', 'Bank said no', 'ASPSP_ERROR'],
    ['its text, whatever the case', 'error interacting with aspsp', undefined],
    ['a timeout code', 'Timeout interacting with ASPSP', 'ASPSP_TIMEOUT'],
  ])('explains a bank that did not answer Enable Banking, known by %s', (_, text, code) => {
    const error = failure(400, text, code);
    expect(apiProblem(error, 'account')).toEqual(explained(msg('errors.apiProblem.bankAccount'), error));
    expect(apiProblem(error, 'other')).toEqual(explained(msg('errors.apiProblem.bank'), error));
  });

  it.each([
    ['EXPIRED_SESSION', 'Session is expired'],
    ['CLOSED_SESSION', 'Session is closed'],
    ['REVOKED_SESSION', 'Session is revoked'],
    ['SESSION_DOES_NOT_EXIST', 'No session found matching provided id'],
  ])('asks to renew the consent on %s', (code, text) => {
    const byCode = failure(422, 'whatever', code);
    const byText = failure(422, text.toUpperCase());
    expect(apiProblem(byCode, 'account')).toEqual(explained(msg('errors.apiProblem.session'), byCode));
    expect(apiProblem(byText, 'account')).toEqual(explained(msg('errors.apiProblem.session'), byText));
  });

  it.each([
    ['a 429', failure(429, 'Too Many Requests')],
    ['the bank rate limit', failure(400, 'ASPSP Rate limit exceeded', 'ASPSP_RATE_LIMIT_EXCEEDED')],
  ])('asks to try later on %s', (_, error) => {
    expect(apiProblem(error, 'account')).toEqual(explained(msg('errors.apiProblem.rateLimit'), error));
  });

  it.each([500, 502, 503, 504])('says Enable Banking is unavailable on a %i', (status) => {
    const error = failure(status, 'Internal Server Error');
    expect(apiProblem(error, 'account')).toEqual(explained(msg('errors.apiProblem.unavailable'), error));
  });

  it('keeps the generic sentence, with the code and the API text, for an unknown answer', () => {
    const error = failure(418, "I'm a teapot");
    expect(apiProblem(error, 'account')).toEqual(msg('errors.api', { status: 418, detail: "I'm a teapot" }));
  });

  it('does not tell which consent to renew when the call covers every bank', () => {
    const error = failure(400, 'Session is expired', 'EXPIRED_SESSION');
    expect(apiProblem(error, 'banks')).toEqual(explained(msg('errors.apiProblem.sessionOfABank'), error));
    const bank = failure(400, 'Error interacting with ASPSP', 'ASPSP_ERROR');
    expect(apiProblem(bank, 'banks')).toEqual(explained(msg('errors.apiProblem.bank'), bank));
  });

  it.each(['', '  \n'])('leaves out the details of an answer with no text (%j)', (body) => {
    const known = failure(503, body);
    expect(apiProblem(known, 'account')).toEqual(
      msg('errors.apiExplainedNoDetail', { explanation: msg('errors.apiProblem.unavailable'), status: 503 }),
    );
    const unknown = failure(418, body);
    expect(apiProblem(unknown, 'account')).toEqual(msg('errors.apiNoDetail', { status: 418 }));
    expect(formatEnglish(apiProblem(unknown, 'account'))).toBe('Enable Banking answered with error 418.');
    expect(formatEnglish(apiProblem(known, 'account'))).not.toMatch(/Details: *$|, *$/);
  });

  it('gives an error that is not an answer of Enable Banking as it is', () => {
    expect(apiProblem(new AddonError(msg('errors.unreachable')), 'account')).toEqual(msg('errors.unreachable'));
    expect(apiProblem(new Error('boom'), 'other')).toBe('boom');
  });

  it('never words the path, the account id or the pagination cursor', () => {
    for (const error of [failure(400, 'Error interacting with ASPSP'), failure(418, 'x')]) {
      const shown = JSON.stringify(apiProblem(error, 'account')) + formatEnglish(apiProblem(error, 'account'));
      expect(shown).not.toMatch(/acc-secret|cursor-secret|\/accounts|GET/);
    }
  });
});

describe('credentialsProblem', () => {
  it('knows only a refused pair and an unknown application', () => {
    expect(credentialsProblem(failure(401, 'x'))).toEqual(msg('settings.checkError.refused'));
    expect(credentialsProblem(failure(403, 'Application does not exist'))).toEqual(
      msg('settings.checkError.unknownApplication'),
    );
    expect(credentialsProblem(failure(403, 'Access denied'))).toBeUndefined();
    expect(credentialsProblem(failure(400, 'Application does not exist'))).toBeUndefined();
  });
});

describe('apiCause', () => {
  it.each<[string, ApiError, FailureCause | undefined]>([
    ['a 401', failure(401, 'Unauthorized access'), 'credentials'],
    ['an unknown application', failure(403, 'application does not exist'), 'credentials'],
    ['a session code', failure(422, 'whatever', 'CLOSED_SESSION'), 'consent'],
    ['a session text', failure(400, 'SESSION IS REVOKED'), 'consent'],
    ['a bank code', failure(400, 'whatever', 'ASPSP_TIMEOUT'), 'bank'],
    ['a bank text', failure(400, 'error interacting with ASPSP'), 'bank'],
    ['a 429', failure(429, 'Too Many Requests'), 'rateLimit'],
    ['a rate limit code', failure(400, 'whatever', 'ASPSP_RATE_LIMIT_EXCEEDED'), 'rateLimit'],
    ['a rate limit text', failure(400, 'ASPSP rate limit exceeded'), 'rateLimit'],
    ['a 5xx', failure(503, 'Service Unavailable'), 'unavailable'],
    ['another 403', failure(403, 'Access denied', 'ACCESS_DENIED'), undefined],
    ['an unknown answer', failure(418, "I'm a teapot"), undefined],
  ])('reads %s', (_, error, cause) => {
    expect(apiCause(error)).toBe(cause);
  });

  it.each<[string, ApiError, FailureCause]>([
    ['a closed session before a 401', failure(401, 'Session is closed'), 'consent'],
    ['a session code before a 401', failure(401, 'Unauthorized', 'EXPIRED_SESSION'), 'consent'],
    ['a session text with a final period before a 401', failure(401, ' Session is revoked. '), 'consent'],
    ['a 401 without a sign of a session as credentials', failure(401, 'Session token is invalid'), 'credentials'],
    [
      'an expired session before a bank error',
      failure(400, 'Error interacting with ASPSP', 'EXPIRED_SESSION'),
      'consent',
    ],
    ['a bank error before a 429', failure(429, 'Error interacting with ASPSP'), 'bank'],
    ['a rate limit before a 5xx', failure(503, 'whatever', 'ASPSP_RATE_LIMIT_EXCEEDED'), 'rateLimit'],
    ['a session before a 5xx', failure(500, 'No session found matching provided id'), 'consent'],
  ])('puts %s', (_, error, cause) => {
    expect(apiCause(error)).toBe(cause);
  });

  // One classification: each cause words the same explanation as before it had a code.
  it.each<[FailureCause, ApiError, ReturnType<typeof msg>]>([
    [
      'credentials',
      failure(401, 'x'),
      msg('errors.apiProblem.credentials', { problem: msg('settings.checkError.refused') }),
    ],
    [
      'credentials',
      failure(403, 'Application does not exist'),
      msg('errors.apiProblem.credentials', { problem: msg('settings.checkError.unknownApplication') }),
    ],
    ['consent', failure(400, 'x', 'REVOKED_SESSION'), msg('errors.apiProblem.session')],
    ['bank', failure(400, 'x', 'ASPSP_ERROR'), msg('errors.apiProblem.bankAccount')],
    ['rateLimit', failure(429, 'x'), msg('errors.apiProblem.rateLimit')],
    ['unavailable', failure(502, 'x'), msg('errors.apiProblem.unavailable')],
  ])('gives %s the explanation it had', (cause, error, explanation) => {
    expect(apiCause(error)).toBe(cause);
    expect(apiProblem(error, 'account')).toEqual(explained(explanation, error));
  });
});

describe('problemCause', () => {
  it('reads an answer of Enable Banking, and an unknown one as other', () => {
    expect(problemCause(failure(400, 'x', 'ASPSP_ERROR'))).toBe('bank');
    expect(problemCause(failure(418, "I'm a teapot"))).toBe('other');
  });

  it('knows Enable Banking unreached and an unapproved host by their type, never by their message', () => {
    expect(problemCause(new UnreachableError(msg('errors.unreachable')))).toBe('unreachable');
    expect(problemCause(new UnreachableError(msg('hostApproval.request', { host: 'api.enablebanking.com' })))).toBe(
      'unreachable',
    );
    expect(problemCause(new HostNotApprovedError('api.enablebanking.com'))).toBe('hostNotApproved');
  });

  it('knows a period the bank refused by its type, whatever the status and the text say', () => {
    const refused = {
      status: 422,
      method: 'GET',
      path: '/accounts/u/transactions',
      apiMessage: 'Wrong transactions period requested',
    } as const;
    expect(problemCause(new TransactionsPeriodError(refused))).toBe('period');
    expect(apiCause(new TransactionsPeriodError(refused))).toBe('period');
    expect(problemCause(new ApiError(refused))).toBe('other');
  });

  it('never reads the key of a message', () => {
    expect(problemCause(new AddonError(msg('errors.unreachable')))).toBe('other');
  });

  it('gives any other error, such as Wealthfolio refusing an import, as other', () => {
    expect(problemCause(new Error('Import rejected'))).toBe('other');
    expect(problemCause('boom')).toBe('other');
    expect(problemCause(new AddonError(msg('errors.tooManyPages', { pages: 50 })))).toBe('other');
  });
});

describe('credentialsProblem', () => {
  it('leaves a session Enable Banking closed to the consent, even in a 401', () => {
    expect(credentialsProblem(failure(401, 'Session is closed'))).toBeUndefined();
    expect(credentialsProblem(failure(401, 'whatever', 'CLOSED_SESSION'))).toBeUndefined();
    expect(credentialsProblem(failure(401, 'Unauthorized access'))).toEqual(msg('settings.checkError.refused'));
  });

  it('explains a closed session in a 401 as a consent to renew, with what Enable Banking answered', () => {
    const error = failure(401, 'Session is closed');
    expect(apiProblem(error, 'account')).toEqual(explained(msg('errors.apiProblem.session'), error));
  });
});

describe('sessionGone', () => {
  const answer = (status: number, apiMessage: string, apiCode?: string) =>
    new ApiError({ status, method: 'DELETE', path: '/sessions/session-secret', apiMessage, apiCode });

  it.each<[string, ApiError]>([
    ['a closed session in a 400', answer(400, 'Session is closed')],
    ['a closed session in a 401', answer(401, 'Session is closed')],
    ['an expired session', answer(422, 'session is expired')],
    ['a revoked session with a final period', answer(400, 'Session is revoked.')],
    ['a session that does not exist', answer(404, 'No session found matching provided id')],
    ['a session code', answer(400, 'whatever', 'SESSION_DOES_NOT_EXIST')],
  ])('says %s is gone', (_, error) => {
    expect(sessionGone(error)).toBe(true);
  });

  it.each<[string, unknown]>([
    ['refused credentials', answer(401, 'Unauthorized access')],
    ['Enable Banking down', answer(503, 'Service Unavailable')],
    ['a bank error', answer(400, 'Error interacting with ASPSP', 'ASPSP_ERROR')],
    ['a longer sentence about a session', answer(400, 'Session is closed for this account, try another one')],
    ['no answer', new UnreachableError(msg('errors.unreachable'))],
    ['a host not approved', new HostNotApprovedError('api.enablebanking.com')],
    ['another error', new Error('Session is closed')],
  ])('does not say %s is gone', (_, error) => {
    expect(sessionGone(error)).toBe(false);
  });
});

describe('sessionEnded', () => {
  const answer = (status: number, apiMessage: string, apiCode?: string) =>
    new ApiError({ status, method: 'DELETE', path: '/sessions/session-secret', apiMessage, apiCode });

  it.each<[string, ApiError]>([
    ['a closed session', answer(400, 'Session is closed')],
    ['an expired session code', answer(422, 'whatever', 'EXPIRED_SESSION')],
    ['a revoked session with a final period', answer(401, 'Session is revoked.')],
  ])('says %s has ended', (_, error) => {
    expect(sessionEnded(error)).toBe(true);
  });

  // Unknown to this application may mean opened by another one, the consent still open there.
  it.each<[string, unknown]>([
    ['a session that does not exist', answer(404, 'No session found matching provided id')],
    ['a session code for an unknown session', answer(400, 'whatever', 'SESSION_DOES_NOT_EXIST')],
    ['refused credentials', answer(401, 'Unauthorized access')],
    ['Enable Banking down', answer(503, 'Service Unavailable')],
    ['no answer', new UnreachableError(msg('errors.unreachable'))],
  ])('does not say %s has ended', (_, error) => {
    expect(sessionEnded(error)).toBe(false);
  });
});
