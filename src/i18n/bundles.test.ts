import type { AddonTranslationBundle } from '@wealthfolio/addon-sdk';
import { describe, expect, it } from 'vitest';
import manifest from '../../manifest.json';
import { en } from './en';
import { translate } from './format';
import { resources } from '.';

// Wealthfolio's languages (apps/frontend/src/i18n/locales.ts, SUPPORTED_LOCALES), with the exact
// codes its settings hand over: the sandbox looks a bundle up by that code.
const WEALTHFOLIO_LANGUAGES = ['en', 'fr', 'de', 'es', 'pt', 'zh', 'zh-Hant', 'ja', 'ko', 'it', 'ar'];

const PLURAL = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

function leaves(bundle: AddonTranslationBundle, prefix = ''): Map<string, string> {
  const found = new Map<string, string>();
  for (const [key, value] of Object.entries(bundle)) {
    if (typeof value === 'string') found.set(`${prefix}${key}`, value);
    else for (const [k, v] of leaves(value, `${prefix}${key}.`)) found.set(k, v);
  }
  return found;
}

const english = leaves(en);
const base = (key: string) => key.replace(PLURAL, '');
const pluralBases = new Set([...english.keys()].filter((key) => PLURAL.test(key)).map(base));
const placeholders = (text: string) => new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]));
const sorted = (set: Set<string>) => [...set].sort();

/** The placeholders of an English key, every plural form taken together. */
function englishPlaceholders(key: string): Set<string> {
  const forms = [...english].filter(([k]) => base(k) === key && (k === key || PLURAL.test(k)));
  return new Set(forms.flatMap(([, text]) => [...placeholders(text)]));
}

/** The keys a language must hold: every key of `en`, each plural in the forms the language uses. */
function expectedKeys(language: string): string[] {
  const categories = new Intl.PluralRules(language).resolvedOptions().pluralCategories;
  const singles = [...english.keys()].filter((key) => !PLURAL.test(key));
  const plurals = [...pluralBases].flatMap((key) => categories.map((form) => `${key}_${form}`));
  return [...singles, ...plurals].sort();
}

const translations = Object.entries(resources).filter(([language]) => language !== 'en');

describe('the language bundles', () => {
  it('cover every Wealthfolio language, under the code Wealthfolio uses', () => {
    expect(Object.keys(resources).sort()).toEqual([...WEALTHFOLIO_LANGUAGES].sort());
  });

  it('name the page as the sidebar does, untranslated: the host shows the manifest label as is', () => {
    const sidebar = manifest.contributes.links.sidebar[0].label;
    const titles = Object.entries(resources).map(([language, bundle]) => [
      language,
      leaves(bundle).get('overview.title'),
    ]);
    expect(titles.filter(([, title]) => title !== sidebar)).toEqual([]);
  });

  describe.each(translations)('%s', (language, bundle) => {
    const own = leaves(bundle);

    it('holds every key of en, each plural in the forms the language uses, and nothing else', () => {
      expect([...own.keys()].sort()).toEqual(expectedKeys(language));
    });

    it('keeps the placeholders of en', () => {
      const changed = [...own].flatMap(([key, text]) => {
        const expected = englishPlaceholders(base(key));
        const found = placeholders(text);
        // A plural form may leave the number out, as "every hour" does in English.
        if (PLURAL.test(key)) found.add('count');
        if (pluralBases.has(base(key))) expected.add('count');
        return sorted(found).join() === sorted(expected).join()
          ? []
          : [`${key}: ${sorted(found).join(', ')} instead of ${sorted(expected).join(', ')}`];
      });
      expect(changed).toEqual([]);
    });

    it('keeps the list of errors as it comes', () => {
      expect(own.get('sync.errors')).toBe('{{errors}}');
    });

    it('leaves no text empty', () => {
      expect([...own].filter(([, text]) => !text.trim()).map(([key]) => key)).toEqual([]);
    });
  });
});

describe('a count of zero', () => {
  // French and Brazilian Portuguese take the `one` form for 0 as well as 1, and a bank can have no
  // account and no imported transaction: the sentence must not claim there is one.
  it.each(['fr', 'pt'])('is said as such in %s', (language) => {
    expect(new Intl.PluralRules(language).select(0)).toBe('one');
    for (const key of ['manageBank.removeKept', 'manageBank.appliesTo']) {
      expect(translate(resources, language, key, { count: 0 })).toMatch(/\b0\b/);
      expect(translate(resources, language, key, { count: 1 })).toMatch(/\b1\b/);
    }
  });
});

describe('the French bundle', () => {
  // Wealthfolio says "transactions" in French, and mockups for the addon say "opérations".
  it('says transaction, never opération', () => {
    const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const found = [...leaves(resources.fr)].filter(([, text]) => /\boperations?\b/.test(plain(text)));
    expect(found.map(([key]) => key)).toEqual([]);
  });
});
