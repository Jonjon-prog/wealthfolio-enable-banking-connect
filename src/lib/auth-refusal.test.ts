import { describe, expect, it } from 'vitest';
import { bankRefusal, refusalDetail } from './auth-refusal';
import { formatEnglish } from './message';

const PRODUCTION = { sandbox: false };
const english = (error: string, options = PRODUCTION) => formatEnglish(bankRefusal({ error }, options).message);

describe('bankRefusal', () => {
  it('says the user declined at the bank and can open it again', () => {
    expect(english('access_denied')).toBe(
      'Access was declined at your bank, so no account was connected. Open your bank again when you are ready to authorize.',
    );
  });

  it('asks to try later when the bank or Enable Banking does not answer', () => {
    const later = 'Your bank or Enable Banking did not answer the sign-in, so nothing was connected. Try again later.';
    expect(english('server_error')).toBe(later);
    expect(english('temporarily_unavailable')).toBe(later);
  });

  it('says the bank refused the request, with the Sandbox cause only for a Sandbox application', () => {
    expect(english('invalid_request')).toBe(
      'Your bank refused the sign-in request, so nothing was connected. Open your bank again; if it refuses again, try later.',
    );
    expect(english('invalid_request', { sandbox: true })).toBe(
      'The Sandbox bank refused the sign-in request. Mock ASPSP does this when no test account was added: add one before you authorize, then open your bank again.',
    );
  });

  it('gives a sentence for any other code, without inserting it', () => {
    for (const code of ['unauthorized_client', 'invalid_scope', 'something_new', 'ACCESS_DENIED']) {
      const sentence = english(code);
      expect(sentence).toBe(
        'Enable Banking or your bank stopped the sign-in, so nothing was connected. Open your bank again; if it stops again, try later.',
      );
      expect(sentence).not.toContain(code);
    }
  });

  it('keeps the bank text apart, as sent', () => {
    const refusal = { error: 'access_denied', description: 'Denied data sharing consent', state: 's' };
    const note = bankRefusal(refusal, PRODUCTION);
    expect(note.detail).toBe('access_denied: Denied data sharing consent');
    expect(formatEnglish(note.message)).not.toContain('Denied data sharing consent');
  });
});

describe('refusalDetail', () => {
  it('gives the code alone when the bank sent no description', () => {
    expect(refusalDetail({ error: 'server_error' })).toBe('server_error');
  });
});
