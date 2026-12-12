/**
 * The bank's answer: a code to exchange, or a refusal. A refusal keeps the OAuth code apart from
 * the bank's own words, so the code can be explained in the user's language and the words shown as sent.
 */
export type Callback = Grant | Refusal;

/** The bank agreed: a code to exchange for a session, for the sign-in `state` names. */
export interface Grant {
  code: string;
  state: string;
}

export interface Refusal {
  /** The OAuth error code (RFC 6749 §4.1.2.1), such as `access_denied`. */
  error: string;
  /** The bank's `error_description`, in its own words. */
  description?: string;
  /** The sign-in it answers, when the bank sent it back. */
  state?: string;
}

export function parseCallback(search: string): Callback | null {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    const description = params.get('error_description');
    const state = params.get('state');
    return { error, ...(description && { description }), ...(state && { state }) };
  }
  const code = params.get('code');
  const state = params.get('state');
  return code && state ? { code, state } : null;
}

/** Turns the return address the user pasted, when the app has no address of its own, into a query string. */
export function searchFromPasted(input: string): string {
  const text = input.trim();
  const start = text.indexOf('?');
  return (start >= 0 ? text.slice(start) : `?${text}`).split('#')[0];
}
