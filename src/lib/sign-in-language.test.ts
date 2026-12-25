import { describe, expect, it } from 'vitest';
import { resources } from '../i18n';
import { signInLanguage } from './sign-in-language';

describe('signInLanguage', () => {
  it.each(['de', 'en', 'es', 'fr', 'it'])('asks for %s, which the sign-in page is translated into', (code) => {
    expect(signInLanguage(code)).toBe(code);
  });

  it('sends the two letters of a code that names a region', () => {
    expect(signInLanguage('fr-CA')).toBe('fr');
    expect(signInLanguage('en_US')).toBe('en');
  });

  it('asks for nothing in the other languages of Wealthfolio, as Enable Banking then chooses', () => {
    const left = Object.keys(resources).filter((code) => !signInLanguage(code));
    expect(left.sort()).toEqual(['ar', 'ja', 'ko', 'pt', 'zh', 'zh-Hant']);
    expect(signInLanguage('')).toBeUndefined();
  });
});
