import { describe, expect, it } from 'vitest';
import { parseCallback, searchFromPasted } from './auth-callback';

describe('parseCallback', () => {
  it('extracts code and state from a query string', () => {
    expect(parseCallback('?code=abc&state=xyz')).toEqual({ code: 'abc', state: 'xyz' });
  });

  it('surfaces bank-side authorization errors', () => {
    expect(parseCallback('?error=access_denied&error_description=User%20declined')).toEqual({
      error: 'access_denied: User declined',
    });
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
