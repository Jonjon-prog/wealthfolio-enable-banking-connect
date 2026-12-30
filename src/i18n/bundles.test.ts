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
        // A plural form may leave the number out, as "every hour" does in English. `number`, the count as the user
        // formats numbers, only where the form itself says how many, as Arabic does for none, one or two.
        if (PLURAL.test(key)) found.add('count');
        if (/_(zero|one|two)$/.test(key) && expected.has('number')) found.add('number');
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
  // French and Brazilian Portuguese take the `one` form for 0 as well as 1: a sentence with a count
  // must not claim there is one, even one the screen hides at 0.
  it.each(['fr', 'pt'])('is said as such in %s', (language) => {
    expect(new Intl.PluralRules(language).select(0)).toBe('one');
    for (const key of ['removeBank.keptTransactions']) {
      expect(translate(resources, language, key, { count: 0 })).toMatch(/\b0\b/);
      expect(translate(resources, language, key, { count: 1 })).toMatch(/\b1\b/);
    }
  });
});

const frenchKeys = (pattern: RegExp) =>
  [...leaves(resources.fr)].filter(([, text]) => pattern.test(text)).map(([key]) => key);

describe('the punctuation of French', () => {
  // Else the sign may start a line on its own.
  it('never follows a plain space, nor does one open a quotation', () => {
    expect(frenchKeys(/ [:;?!»]|« /)).toEqual([]);
  });

  it('takes a no-break space before a colon and inside quotation marks, a narrow one before the others', () => {
    expect(frenchKeys(/\u202f[:»]|«\u202f|\u00a0[;?!]/)).toEqual([]);
    expect(frenchKeys(/«(?!\u00a0)|(?<!\u00a0)»/)).toEqual([]);
  });
});

describe('the words of French', () => {
  // Wealthfolio's French says "extension".
  it('calls the addon an extension', () => {
    expect(frenchKeys(/\badd-?ons?\b/i)).toEqual([]);
  });

  it('cuts "synchronisation" short on the label of the auto sync alone', () => {
    expect(frenchKeys(/\bsynchros?\b/i).filter((key) => !key.startsWith('overview.auto.'))).toEqual([]);
  });

  // "Vous êtes prêt" would take the user for a man.
  it('says that all is ready, not that the user is', () => {
    expect(frenchKeys(/vous êtes prête?\b/i)).toEqual([]);
  });
});

describe('the word for a bank transaction', () => {
  // Each language says the word of Wealthfolio's spending.json, where imported transactions land,
  // even where a mockup or an earlier version of the addon said another. Matched without accents
  // or Arabic vowel marks; each pattern leaves out the other meanings of the former word.
  const FORMER_WORDS: Record<string, RegExp> = {
    en: /\bentr(?:y|ies)\b/,
    fr: /\boperations?\b/,
    // A booking date (Buchungsdatum, Buchungstag) is still a booking.
    de: /\bbuchung(?!sdatum|stag)/,
    es: /\bmovimientos?\b/,
    pt: /\blancamentos?\b/,
    it: /\boperazion[ei]\b/,
    // 明細書 is a statement, 取引明細 the statement of transactions.
    ja: /(?<!取引)明細(?!書)/,
    // 거래 내역 is a transaction history.
    ko: /(?<!거래\s?)내역/,
    zh: /(?<!交易)明细/,
    'zh-Hant': /(?<!交易)明細/,
    // قيد alone stays, as in قيد الانتظار (pending), and so does مقيد (restricted).
    ar: /(?<!\p{L})[وفبكل]?(?:(?:ال|ل)(?:قيد|قيود)|قيود)(?!\p{L})/u,
  };
  const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();

  it('has a pattern for every language', () => {
    expect(Object.keys(FORMER_WORDS).sort()).toEqual([...WEALTHFOLIO_LANGUAGES].sort());
  });

  it.each(Object.entries(FORMER_WORDS))('in %s is never the former one', (language, former) => {
    const found = [...leaves(resources[language])].filter(([, text]) => former.test(plain(text)));
    expect(found.map(([key]) => key)).toEqual([]);
  });
});
