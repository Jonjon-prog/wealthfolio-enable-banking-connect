import { describe, expect, it } from 'vitest';
import { apiProblem, credentialsProblem } from './api-problem';
import { ApiError, type ApiFailure } from './client';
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
