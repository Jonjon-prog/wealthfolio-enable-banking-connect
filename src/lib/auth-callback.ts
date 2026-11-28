export type Callback = { code: string; state: string } | { error: string };

export function parseCallback(search: string): Callback | null {
  const params = new URLSearchParams(search);
  const error = params.get('error');
  if (error) {
    const description = params.get('error_description');
    return { error: description ? `${error}: ${description}` : error };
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
