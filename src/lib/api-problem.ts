import { ApiError, HostNotApprovedError, TransactionsPeriodError, UnreachableError } from './client';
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
const ENDED_SESSION_CODES = ['EXPIRED_SESSION', 'CLOSED_SESSION', 'REVOKED_SESSION'];
// Anchored, a final period and spaces aside: a longer sentence about a session may mean something else.
const ENDED_SESSION_TEXT = /^\s*session is (expired|closed|revoked)\.?\s*$/i;
const UNKNOWN_SESSION_CODES = ['SESSION_DOES_NOT_EXIST'];
const UNKNOWN_SESSION_TEXT = /no session found/i;
const RATE_LIMIT_CODES = ['ASPSP_RATE_LIMIT_EXCEEDED'];
const RATE_LIMIT_TEXT = /rate limit exceeded/i;

/**
 * Where the call was made: `account` reads a bank account (a sync, the Entries view), where a bank that did not
 * answer may also mean its consent was replaced; `other` is any other call, such as the bank list or a sign-in.
 */
export type ApiContext = 'account' | 'banks' | 'other';

const matches = (error: ApiError, codes: string[], text: RegExp) =>
  (error.apiCode !== undefined && codes.includes(error.apiCode)) || text.test(error.apiMessage);

/**
 * An answer saying the session is expired, closed or revoked, whatever its status: Enable Banking answers 401 for
 * a session closed by `DELETE /sessions/{id}`, and 400 when that session is closed again. Not an unknown session,
 * which may belong to the application saved before, its consent still open.
 */
export function sessionEnded(error: unknown): boolean {
  return error instanceof ApiError && matches(error, ENDED_SESSION_CODES, ENDED_SESSION_TEXT);
}

/** An answer saying Enable Banking does not know the session: it may belong to another application. */
export function sessionUnknown(error: unknown): boolean {
  return error instanceof ApiError && matches(error, UNKNOWN_SESSION_CODES, UNKNOWN_SESSION_TEXT);
}

/** An answer saying the session has ended or is unknown, whatever its status: the consent no longer works. */
export const sessionGone = (error: unknown): boolean => sessionEnded(error) || sessionUnknown(error);

/**
 * A refusal of the application id and key themselves, as Settings words it, else undefined. A 401 that names
 * the session is about the consent, not the credentials.
 */
export function credentialsProblem(error: ApiError): Message | undefined {
  if (sessionGone(error)) return undefined;
  if (error.status === 401) return msg('settings.checkError.refused');
  if (error.status === 403 && UNKNOWN_APPLICATION.test(error.apiMessage)) {
    return msg('settings.checkError.unknownApplication');
  }
  return undefined;
}

/**
 * Why a sync failed, as a code stored with the account's last result, never a sentence: an answer of Enable
 * Banking read by `apiCause`, a history period the bank refused even at its default, a host the user has not
 * approved, Enable Banking not reached, a consent the sync found expired, or anything else. A version that does not
 * know a code reads it as `other`.
 */
export const FAILURE_CAUSES = [
  'credentials',
  'consent',
  'bank',
  'rateLimit',
  'unavailable',
  'period',
  // Not an answer of Enable Banking: Wealthfolio refused what the bank sent (`RejectedImportError`, `sync.ts`).
  'rejected',
  'hostNotApproved',
  'unreachable',
  'other',
] as const;

export type FailureCause = (typeof FAILURE_CAUSES)[number];

/** What an answer of Enable Banking means, in this order, or undefined for an answer it does not explain. */
export function apiCause(error: ApiError): FailureCause | undefined {
  if (credentialsProblem(error)) return 'credentials';
  // By its type: the client tells a refused period apart when the answer comes.
  if (error instanceof TransactionsPeriodError) return 'period';
  if (sessionGone(error)) return 'consent';
  if (matches(error, BANK_CODES, BANK_TEXT)) return 'bank';
  if (error.status === 429 || matches(error, RATE_LIMIT_CODES, RATE_LIMIT_TEXT)) return 'rateLimit';
  if (error.status >= 500) return 'unavailable';
  return undefined;
}

/**
 * A rate limit of the bank rather than of Enable Banking, which another bank would not meet: by its code or its text,
 * or under another status than the 429 of Enable Banking's own.
 */
export function bankRateLimited(error: unknown): boolean {
  if (!(error instanceof ApiError) || apiCause(error) !== 'rateLimit') return false;
  return error.status !== 429 || matches(error, RATE_LIMIT_CODES, /aspsp/i);
}

/** The cause of a failed call, known by the error's type and fields, never by the key of its message. */
export function problemCause(error: unknown): FailureCause {
  if (error instanceof ApiError) return apiCause(error) ?? 'other';
  if (error instanceof HostNotApprovedError) return 'hostNotApproved';
  if (error instanceof UnreachableError) return 'unreachable';
  return 'other';
}

function explanation(error: ApiError, context: ApiContext): Message | undefined {
  switch (apiCause(error)) {
    case 'credentials':
      return msg('errors.apiProblem.credentials', { problem: credentialsProblem(error)! });
    case 'consent':
      return context === 'banks' ? msg('errors.apiProblem.sessionOfABank') : msg('errors.apiProblem.session');
    case 'bank':
      return context === 'account' ? msg('errors.apiProblem.bankAccount') : msg('errors.apiProblem.bank');
    case 'rateLimit':
      return msg('errors.apiProblem.rateLimit');
    case 'unavailable':
      return msg('errors.apiProblem.unavailable');
    default:
      return undefined;
  }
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
