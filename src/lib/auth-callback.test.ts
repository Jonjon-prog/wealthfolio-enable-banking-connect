import { describe, expect, it } from 'vitest';
import { parseCallback, searchFromPasted } from './auth-callback';

describe('parseCallback', () => {
  it('extracts code and state from a query string', () => {
    expect(parseCallback('?code=abc&state=xyz')).toEqual({ code: 'abc', state: 'xyz' });
  });

  it('keeps the error code, the bank description and the state apart', () => {
    expect(parseCallback('?error=access_denied&error_description=User%20declined&state=xyz')).toEqual({
      error: 'access_denied',
      description: 'User declined',
      state: 'xyz',
    });
  });

  it('reads an error without a description or a state', () => {
    expect(parseCallback('?error=server_error')).toEqual({ error: 'server_error' });
    expect(parseCallback('?error=server_error&error_description=&state=')).toEqual({ error: 'server_error' });
  });

  it('takes an error over a code sent next to it', () => {
    expect(parseCallback('?code=abc&state=xyz&error=access_denied')).toEqual({ error: 'access_denied', state: 'xyz' });
  });

  it('returns null when the page was not opened from a redirect', () => {
    expect(parseCallback('')).toBeNull();
    expect(parseCallback('?foo=bar')).toBeNull();
  });
});

describe('searchFromPasted', () => {
  it('reads the query of a full return address', () => {
    expect(parseCallback(searchFromPasted(' https://example.com/wf-callback/?code=abc&state=xyz '))).toEqual({
      code: 'abc',
      state: 'xyz',
    });
  });

  it('accepts a bare query, with or without the question mark, and ignores a fragment', () => {
    expect(parseCallback(searchFromPasted('?code=abc&state=xyz'))).toEqual({ code: 'abc', state: 'xyz' });
    expect(parseCallback(searchFromPasted('code=abc&state=xyz#top'))).toEqual({ code: 'abc', state: 'xyz' });
  });

  it('gives nothing usable for text without a code', () => {
    expect(parseCallback(searchFromPasted('https://example.com/wf-callback/'))).toBeNull();
    expect(parseCallback(searchFromPasted('hello'))).toBeNull();
  });
});
