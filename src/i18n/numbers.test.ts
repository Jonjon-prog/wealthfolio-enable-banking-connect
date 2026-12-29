import { createNumberFormatting, isolateFormatting } from '@wealthfolio/ui';
import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import { calendarDate, ENGLISH_FORMAT, type FormatSettings } from '../lib/formatting';
import { appendLog, loadLog, logWording, type LogEntry } from '../lib/log';
import { formatEnglish, msg, render, sentenceBlocks } from '../lib/message';
import { withIsolatedValues } from './bidi';
import { translate } from './format';
import { withFormattedNumbers } from './numbers';
import { resources, type Translate } from '.';

const NNBSP = '\u202f';

/** `t` as `useI18n` builds it: the interface in `language`, the formats of the region `locale`. */
function inRegion(language: string, locale: string, raw?: Translate): Translate {
  const rtl = language === 'ar';
  const formatting = createNumberFormatting(locale);
  // Wealthfolio isolates what it formats on a right-to-left page.
  const { formatDecimal } = rtl ? isolateFormatting(formatting) : formatting;
  const t = raw ?? ((key, options) => translate(resources, language, key, options));
  return withIsolatedValues(withFormattedNumbers(t, formatDecimal), rtl ? 'rtl' : 'ltr');
}

describe('withFormattedNumbers', () => {
  it.each([
    ['fr-FR', `Nouvelles 1${NNBSP}234 / 1${NNBSP}234${NNBSP}567`],
    ['en-US', 'Nouvelles 1,234 / 1,234,567'],
    ['de-CH', 'Nouvelles 1’234 / 1’234’567'],
    ['en-IN', 'Nouvelles 1,234 / 12,34,567'],
    ['ar-EG', 'Nouvelles ١٬٢٣٤ / ١٬٢٣٤٬٥٦٧'],
  ])('formats every number of a sentence as in %s', (locale, expected) => {
    const bundle = { fr: { counts: 'Nouvelles {{imported}} / {{duplicates}}' } };
    const t = inRegion('fr', locale, (key, options) => translate(bundle, 'fr', key, options));
    const shown = t('counts' as Parameters<Translate>[0], { imported: 1234, duplicates: 1_234_567 });
    // Swiss numbers take a straight or a curly apostrophe, depending on the version of the runtime's locale data.
    expect(shown.replaceAll("'", '’')).toBe(expected);
  });

  it('formats a small number too, where the region writes other digits', () => {
    expect(inRegion('en', 'ar-EG')('sync.imported', { count: 5 })).toBe('Imported ٥ new transactions');
  });

  it('keeps the plural form of the number, in the six forms of Arabic', () => {
    const t = inRegion('ar', 'ar-EG');
    const plain: Translate = (key, options) => translate(resources, 'ar', key, options);
    const arabicDigits = (text: string) => text.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
    for (const count of [0, 1, 2, 3, 11, 100]) {
      expect(t('sync.imported', { count })).toBe(arabicDigits(plain('sync.imported', { count })));
    }
  });

  it('leaves a number bare in Arabic, without the isolates of the host, and still isolates a name', () => {
    const shown = inRegion('ar', 'en-US')('log.bankNew', { bank: 'Example Bank', count: 1234 });
    expect(shown).toContain('1,234');
    expect(shown).not.toMatch(/\u2068[\d,]+\u2069/);
    expect(shown).toContain('\u2068Example Bank\u2069');
  });

  it('leaves a text as it is, a number formatted by a component included', () => {
    const t = inRegion('fr', 'fr-FR');
    expect(t('overview.account.transactions', { count: 1234, number: '1.234' })).toBe('1.234 transactions');
    expect(t('overview.account.justImported', { number: '1234' })).toBe('+1234 · importé à l’instant');
  });

  it('leaves an error code, a step and the rank of an account as they are', () => {
    const t = inRegion('en', 'ar-EG');
    expect(t('errors.apiNoDetail', { status: 1404 })).toBe('Enable Banking answered with error 1404.');
    expect(t('guide.step', { number: 2, step: 'Key', state: 'Done' })).toBe('Step 2 of 4: Key, Done');
    expect(t('overview.setup.title', { done: 2 })).toBe('Getting started · 2 of 4');
    expect(t('common.unnamedAccountNumbered', { number: 2 })).toBe('Unnamed account 2');
    expect(t('common.accountNumbered', { account: 'Checking', number: 2 })).toBe('Checking 2');
  });

  it('gives the same text through the i18next of Wealthfolio', async () => {
    const instance = i18next.createInstance();
    for (const [language, locale] of [
      ['fr', 'fr-FR'],
      ['ar', 'ar-EG'],
      ['de', 'de-CH'],
      ['ja', 'en-IN'],
    ]) {
      await instance.init({ lng: language, fallbackLng: 'en', resources: {}, interpolation: { escapeValue: false } });
      instance.addResourceBundle(language, 'translation', resources[language]);
      const host: Translate = (key, options) =>
        instance.t(key, { ...options, nsSeparator: false, nest: false, lng: undefined });
      for (const count of [0, 1, 2, 5, 11, 1234]) {
        const params = { bank: 'Example Bank', count, accounts: 'A', problem: 'P' };
        for (const key of ['errors.syncFailed', 'log.bankNew'] as const) {
          expect(inRegion(language, locale, host)(key, params)).toBe(inRegion(language, locale)(key, params));
        }
      }
    }
  });
});

describe('a message with numbers', () => {
  const settings: FormatSettings = { ...ENGLISH_FORMAT, uiLocale: 'fr' };
  const counts = msg('log.counts', { imported: 1234, duplicates: 5678 });
  const store = (log: unknown[]) => {
    const kept = new Map([['eb-sync-log', JSON.stringify(log)]]);
    return {
      kept,
      get: async (key: string) => kept.get(key) ?? null,
      set: async (key: string, value: string) => void kept.set(key, value),
    };
  };

  it('stays raw in English, for the log and logger.warn', () => {
    expect(formatEnglish(counts)).toBe('New: 1234, already in Wealthfolio: 5678');
  });

  it('shows an entry stored by an earlier version with its numbers formatted', async () => {
    const stored: LogEntry = {
      at: 1,
      kind: 'manual',
      ok: true,
      title: 'Manual sync',
      detail: 'New: 1234, already in Wealthfolio: 5678',
      wording: { detail: { key: 'log.counts', params: { imported: 1234, duplicates: 5678 } } },
    };
    const [entry] = await loadLog(store([stored]));
    const shown = render(logWording(entry, 'detail'), inRegion('fr', 'fr-FR'), settings);
    expect(shown).toContain(`1${NNBSP}234`);
    expect(shown).toContain(`5${NNBSP}678`);
  });

  it('is stored as an earlier version reads it: raw numbers, under the same names', async () => {
    const log = store([]);
    await appendLog(log, { at: 1, kind: 'manual', ok: true, title: msg('log.manualSync'), detail: counts });
    const [entry] = JSON.parse(log.kept.get('eb-sync-log')!);
    expect(entry.detail).toBe('New: 1234, already in Wealthfolio: 5678');
    expect(entry.wording.detail).toEqual({ key: 'log.counts', params: { imported: 1234, duplicates: 5678 } });
  });

  it('is cut into the same sentences, whatever separates the thousands', () => {
    const wording = msg('common.twoSentences', {
      first: msg('sync.refused', { count: 1234 }),
      next: msg('common.twoSentences', {
        first: msg('sync.unreadable', { count: 1234 }),
        next: msg('overview.band.syncedOn', { date: calendarDate('2026-12-24') }),
      }),
    });
    for (const language of Object.keys(resources)) {
      const own = { ...ENGLISH_FORMAT, uiLocale: language };
      for (const locale of ['fr-FR', 'en-US', 'de-DE', 'de-CH', 'en-IN', 'ar-EG']) {
        const t = inRegion(language, locale);
        const blocks = sentenceBlocks(wording, t, own);
        expect(blocks).toHaveLength(3);
        expect(blocks.map((b) => b.text + b.after).join('')).toBe(render(wording, t, own));
      }
    }
  });
});
