import { describe, expect, it } from 'vitest';
import { translate } from './format';

const resources = {
  en: {
    title: 'Bank Sync',
    nested: { greeting: 'Hello {{name}}' },
    rules_one: '{{count}} rule',
    rules_other: '{{count}} rules',
    onlyEn: 'English only',
  },
  fr: {
    title: 'Synchro bancaire',
    rules_one: '{{count}} règle',
    rules_other: '{{count}} règles',
  },
};

describe('translate', () => {
  it('reads nested keys and fills placeholders', () => {
    expect(translate(resources, 'en', 'title')).toBe('Bank Sync');
    expect(translate(resources, 'en', 'nested.greeting', { name: 'Ada' })).toBe('Hello Ada');
  });

  it('picks the plural form of the language from count', () => {
    expect(translate(resources, 'en', 'rules', { count: 1 })).toBe('1 rule');
    expect(translate(resources, 'en', 'rules', { count: 0 })).toBe('0 rules');
    expect(translate(resources, 'en', 'rules', { count: 2 })).toBe('2 rules');
    // French uses the singular for 0.
    expect(translate(resources, 'fr', 'rules', { count: 0 })).toBe('0 règle');
  });

  it('shows the values of `replace`, and still picks the plural form from count, as i18next does', () => {
    expect(translate(resources, 'en', 'rules', { count: 1, replace: { count: 'one' } })).toBe('one rule');
    expect(translate(resources, 'fr', 'rules', { count: 1234, replace: { count: '1 234' } })).toBe('1 234 règles');
  });

  it('falls back to en for a missing key or language', () => {
    expect(translate(resources, 'fr', 'onlyEn')).toBe('English only');
    expect(translate(resources, 'fr', 'nested.greeting', { name: 'Ada' })).toBe('Hello Ada');
    expect(translate(resources, 'de', 'title')).toBe('Bank Sync');
  });

  it('renders an unknown key as the key and a missing value as nothing', () => {
    expect(translate(resources, 'en', 'nope.missing')).toBe('nope.missing');
    expect(translate(resources, 'en', 'nested')).toBe('nested');
    expect(translate(resources, 'en', 'nested.greeting')).toBe('Hello ');
  });

  it('leaves values unescaped, as the host does', () => {
    expect(translate(resources, 'en', 'nested.greeting', { name: 'A & B <b>' })).toBe('Hello A & B <b>');
  });
});
