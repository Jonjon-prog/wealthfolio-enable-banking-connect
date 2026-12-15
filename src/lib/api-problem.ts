import { ApiError } from './client';
import { msg, wordingOf, type Message, type Wording } from './message';

/*
 * What an answer of Enable Banking means for the user, read from its status, its text code and its message,
 * never from the sentence it was worded in. The codes are those of the API reference (ErrorCode,
 * https://enablebanking.com/docs/api/reference/); the reference does not say which status goes with which code,
 * and an answer may come without a code, so the message is read too, case-insensitive.
 */

const UNKNOWN_APPLICATION = /application does not exist/i;
const BANK_CODES = ['ASPSP_ERROR', 'ASPSP_TIMEOUT'];
const BANK_TEXT = /(error|timeout) interacting with aspsp/i;
const SESSION_CODES = ['EXPIRED_SESSION', 'CLOSED_SESSION', 'REVOKED_SESSION', 'SESSION_DOES_NOT_EXIST'];
const SESSION_TEXT = /^session is (expired|closed|revoked)$|no session found/i;
const RATE_LIMIT_CODES = ['ASPSP_RATE_LIMIT_EXCEEDED'];
const RATE_LIMIT_TEXT = /rate limit exceeded/i;

/**
 * Where the call was made: `account` reads a bank account (a sync, the Entries view), where a bank that did not
 * answer may also mean its consent was replaced; `other` is any other call, such as the bank list or a sign-in.
 */
export type ApiContext = 'account' | 'banks' | 'other';

const matches = (error: ApiError, codes: string[], text: RegExp) =>
  (error.apiCode !== undefined && codes.includes(error.apiCode)) || text.test(error.apiMessage);

/** A refusal of the application id and key themselves, as Settings words it, else undefined. */
export function credentialsProblem(error: ApiError): Message | undefined {
  if (error.status === 401) return msg('settings.checkError.refused');
  if (error.status === 403 && UNKNOWN_APPLICATION.test(error.apiMessage)) {
    return msg('settings.checkError.unknownApplication');
  }
  return undefined;
}

function explanation(error: ApiError, context: ApiContext): Message | undefined {
  const credentials = credentialsProblem(error);
  if (credentials) return msg('errors.apiProblem.credentials', { problem: credentials });
  if (matches(error, SESSION_CODES, SESSION_TEXT)) {
    return context === 'banks' ? msg('errors.apiProblem.sessionOfABank') : msg('errors.apiProblem.session');
  }
  if (matches(error, BANK_CODES, BANK_TEXT)) {
    return context === 'account' ? msg('errors.apiProblem.bankAccount') : msg('errors.apiProblem.bank');
  }
  if (error.status === 429 || matches(error, RATE_LIMIT_CODES, RATE_LIMIT_TEXT)) {
    return msg('errors.apiProblem.rateLimit');
  }
  if (error.status >= 500) return msg('errors.apiProblem.unavailable');
  return undefined;
}

/**
 * What to show for a failed call: for a known answer of Enable Banking, what it means and what to do, followed by
 * its status and its text as it came; for another answer, the generic sentence; any other error as it is.
 */
export function apiProblem(error: unknown, context: ApiContext): Wording {
  if (!(error instanceof ApiError)) return wordingOf(error);
  const known = explanation(error, context);
  if (!known) return error.wording;
  return error.apiMessage.trim()
    ? msg('errors.apiExplained', { explanation: known, status: error.status, detail: error.apiMessage })
    : msg('errors.apiExplainedNoDetail', { explanation: known, status: error.status });
}
