import { createDateFormatting } from '@wealthfolio/ui';
import { describe, expect, it } from 'vitest';
import type { Translate } from '../i18n';
import { ar } from '../i18n/ar';
import { withIsolatedValues } from '../i18n/bidi';
import { en } from '../i18n/en';
import { translate } from '../i18n/format';
import { fr } from '../i18n/fr';
import { ja } from '../i18n/ja';
import { calendarDate, ENGLISH_FORMAT, relativeTime, type FormatSettings } from './formatting';
import {
  AddonError,
  andList,
  formatEnglish,
  inLines,
  isKnown,
  msg,
  render,
  sentenceBlocks,
  wordingOf,
  type Message,
  type Wording,
} from './message';

/** The settings a moment takes, where the test shows none. */
const MOMENTS = { formatDate: String, formatTime: String };

// Stands in for another language: proves a message goes through `t`, not through its English text.
const marked: Translate = (key, options) =>
  `[${key}${options && Object.keys(options).length ? ` ${JSON.stringify(options)}` : ''}]`;

describe('formatEnglish', () => {
  it('fills the parameters of an en message', () => {
    expect(formatEnglish(msg('addBank.choice.authorizations', { bank: 'Example Bank' }))).toBe(
      'Two authorizations await you: Enable Banking, then Example Bank.',
    );
  });

  it('shows a raw string as is', () => {
    expect(formatEnglish('Error interacting with ASPSP')).toBe('Error interacting with ASPSP');
  });

  it('words a message passed as a parameter, and keeps a raw one inside our sentence', () => {
    expect(formatEnglish(msg('auth.stopped', { reason: msg('auth.noAnswer') }))).toBe(
      'The bank sent no answer back. You can still paste the address your bank returned to.',
    );
    expect(formatEnglish(msg('auth.stopped', { reason: 'Another sign-in replaced this one' }))).toBe(
      'Another sign-in replaced this one. You can still paste the address your bank returned to.',
    );
  });

  it('joins a list parameter with "; "', () => {
    const errors = [msg('errors.forBank', { bank: 'A', error: 'boom' }), 'rate limited'];
    expect(formatEnglish(msg('sync.errors', { errors }))).toBe('A: boom; rate limited');
  });

  it('picks the plural form from count', () => {
    expect(formatEnglish(msg('sync.imported', { count: 1 }))).toBe('Imported 1 new transaction');
    expect(formatEnglish(msg('sync.imported', { count: 3 }))).toBe('Imported 3 new transactions');
  });

  it('keeps a calendar date in ISO, as the log and older versions read it', () => {
    const expired = msg('errors.consentExpired', { bank: 'Example Bank', date: calendarDate('2026-12-06') });
    expect(formatEnglish(expired)).toBe('Bank consent for Example Bank expired on 2026-12-06; reconnect it');
  });
});

describe('render', () => {
  it('translates through t, nested messages and lists included', () => {
    const message = msg('errors.forBank', { bank: 'A', error: msg('errors.notConfigured') });
    expect(render(message, marked, ENGLISH_FORMAT)).toBe(
      '[errors.forBank {"bank":"A","error":"[errors.notConfigured]"}]',
    );
  });

  it('formats typed values with the given settings, as parameters, in lists or alone', () => {
    const format: FormatSettings = { uiLocale: 'fr', formatCalendarDate: (value) => `<${value}>`, ...MOMENTS };
    const expired = msg('errors.consentExpired', { bank: 'A', date: calendarDate('2026-12-06') });
    expect(render(expired, marked, format)).toBe('[errors.consentExpired {"bank":"A","date":"<2026-12-06>"}]');
    expect(render(msg('sync.errors', { errors: [calendarDate('2026-12-06'), 'raw'] }), marked, format)).toBe(
      '[sync.errors {"errors":"<2026-12-06>; raw"}]',
    );
    expect(render(relativeTime(-5, 'minute'), marked, format)).toBe('il y a 5 minutes');
  });
});

describe('a list parameter', () => {
  const bankAccounts = (...accounts: string[]) =>
    msg('errors.bankAccounts', { bank: 'Example Bank', accounts: andList(accounts) });

  it('joins its items as English does, for the log and logger.warn', () => {
    expect(formatEnglish(bankAccounts('Checking'))).toBe('Example Bank (Checking)');
    expect(formatEnglish(bankAccounts('Checking', 'Joint'))).toBe('Example Bank (Checking and Joint)');
    expect(formatEnglish(bankAccounts('Checking', 'Joint', 'Card'))).toBe('Example Bank (Checking, Joint, and Card)');
  });

  it('joins its items as the interface language does, each one rendered first', () => {
    const format: FormatSettings = { uiLocale: 'fr', formatCalendarDate: (value) => value, ...MOMENTS };
    const accounts = andList(['Compte courant', msg('common.unnamedAccount')]);
    expect(render(msg('errors.bankAccounts', { bank: 'B', accounts }), marked, format)).toBe(
      '[errors.bankAccounts {"bank":"B","accounts":"Compte courant et [common.unnamedAccount]"}]',
    );
  });

  it('isolates each item where the screen asks for it, as a right-to-left language does', () => {
    const format: FormatSettings = {
      uiLocale: 'ar',
      formatCalendarDate: (value) => value,
      ...MOMENTS,
      isolate: (v) => `<${v}>`,
    };
    expect(render(msg('sync.errors', { errors: andList(['A', 'B']) }), marked, format)).toBe(
      '[sync.errors {"errors":"<A> و<B>"}]',
    );
  });

  it('puts each line of a list in lines on its own', () => {
    expect(formatEnglish(msg('sync.errors', { errors: inLines(['First.', bankAccounts('Card')]) }))).toBe(
      'First.\nExample Bank (Card)',
    );
  });
});

describe('isKnown', () => {
  it('accepts a message whose keys all exist, nested ones and lists included', () => {
    const errors = [msg('errors.forBank', { bank: 'A', error: msg('errors.notConfigured') }), 'raw'];
    expect(isKnown(msg('sync.errors', { errors }))).toBe(true);
    expect(isKnown(msg('sync.imported', { count: 2 }))).toBe(true);
  });

  it('accepts a list parameter of known items, and refuses one with an item gone or of another shape', () => {
    expect(isKnown(msg('sync.errors', { errors: andList(['A', msg('common.unnamedAccount')]) }))).toBe(true);
    expect(isKnown(msg('sync.errors', { errors: inLines([msg('errors.notConfigured')]) }))).toBe(true);
    expect(
      isKnown({ key: 'sync.errors', params: { errors: { list: [{ key: 'errors.removedSince' }], join: 'and' } } }),
    ).toBe(false);
    expect(isKnown({ key: 'sync.errors', params: { errors: { list: ['A'], join: 'or' } } })).toBe(false);
    expect(isKnown({ key: 'sync.errors', params: { errors: { list: 'A', join: 'and' } } })).toBe(false);
    expect(isKnown(msg('sync.errors', { errors: andList([relativeTime(-5, 'minute')]) }))).toBe(false);
  });

  it('refuses a message with a key gone, even nested', () => {
    expect(isKnown({ key: 'log.removedSince' })).toBe(false);
    expect(isKnown({ key: 'errors.forBank', params: { bank: 'A', error: { key: 'errors.removedSince' } } })).toBe(
      false,
    );
    expect(isKnown({ key: 'sync.errors', params: { errors: ['raw', { key: 'errors.removedSince' }] } })).toBe(false);
  });

  it('accepts a stored calendar date, strictly formed', () => {
    expect(isKnown(msg('errors.consentExpired', { bank: 'A', date: calendarDate('2026-12-06') }))).toBe(true);
    expect(isKnown(msg('sync.errors', { errors: [calendarDate('2026-12-06')] }))).toBe(true);
    for (const date of [{ calendarDate: '2026-12-6' }, { calendarDate: '2026-02-30' }, { calendarDate: 7 }]) {
      expect(isKnown({ key: 'errors.consentExpired', params: { bank: 'A', date } })).toBe(false);
    }
  });

  it('refuses a relative time read back from storage, as it went stale', () => {
    expect(isKnown(msg('overview.band.syncedAgo', { when: relativeTime(-5, 'minute') }))).toBe(false);
    expect(isKnown(msg('sync.errors', { errors: [relativeTime(-5, 'minute')] }))).toBe(false);
    expect(isKnown(relativeTime(-5, 'minute'))).toBe(false);
  });

  it('refuses anything that is not a message, as storage may hold', () => {
    for (const value of [undefined, null, 'Manual sync', 3, {}, { key: 7 }, { key: 'log.autoSync', params: 'x' }]) {
      expect(isKnown(value)).toBe(false);
    }
  });
});

describe('AddonError', () => {
  it('carries its message and the English text as Error.message', () => {
    const error = new AddonError(msg('errors.notConfigured'));
    expect(error).toBeInstanceOf(Error);
    expect(error.wording).toEqual({ key: 'errors.notConfigured' });
    expect(error.message).toBe('Enable Banking credentials are not configured');
  });
});

describe('wordingOf', () => {
  it('keeps our own wording and the raw message of any other error', () => {
    expect(wordingOf(new AddonError(msg('auth.unknownState')))).toEqual({ key: 'auth.unknownState' });
    expect(wordingOf(new Error('Unknown addon host API method'))).toBe('Unknown addon host API method');
    expect(wordingOf('offline')).toBe('offline');
  });
});

describe('sentenceBlocks', () => {
  const resources = { en, fr, ja, ar };
  const translated =
    (language: keyof typeof resources): Translate =>
    (key, options) =>
      translate(resources, language, key, options);
  const settings = (language: string): FormatSettings => ({
    uiLocale: language,
    formatCalendarDate: createDateFormatting(language === 'fr' ? 'fr-FR' : language).formatCalendarDate,
    ...MOMENTS,
  });
  const blocks = (wording: Wording, language: keyof typeof resources = 'en', format = settings(language)) =>
    sentenceBlocks(wording, translated(language), format);
  const twoSentences = (first: Message, next: Message) => msg('common.twoSentences', { first, next });

  it('gives each sentence its own block, with the space after it outside', () => {
    expect(blocks(msg('overview.failure.sentence.rateLimit'))).toEqual([
      { text: 'The bank received too many requests.', after: ' ' },
      { text: 'Try again later.', after: '' },
    ]);
  });

  it('keeps a text of one sentence whole', () => {
    expect(blocks(msg('overview.failure.sentence.bank'))).toEqual([
      { text: 'The bank did not answer, or refused the request.', after: '' },
    ]);
  });

  it('never cuts inside an inserted value, such as a date with an abbreviated month', () => {
    const synced = msg('overview.band.syncedOn', { date: calendarDate('2026-12-24') });
    expect(blocks(synced, 'fr')).toEqual([{ text: 'Synchronisé le 24 déc. 2026', after: '' }]);
    const suggested = msg('editAccount.importFromSuggested', {
      account: 'Compte joint',
      count: 3,
      date: calendarDate('2026-12-24'),
    });
    const result = blocks(suggested, 'fr');
    expect(result).toHaveLength(2);
    expect(result[0].text).toBe(
      'Jusqu’au 24 déc. 2026, Compte joint contient déjà 3 transactions importées autrement.',
    );
    expect(result[0].after).toBe(' ');
  });

  it('never cuts inside a text from the API or a list of names', () => {
    const answer = msg('overview.failure.apiAnswer', { status: 400, text: 'Error at ASPSP. Try later' });
    expect(blocks(answer)).toEqual([{ text: 'error 400, Error at ASPSP. Try later', after: '' }]);
    const names = msg('errors.bankAccounts', { bank: 'Bank S.A. Paris', accounts: andList(['A. Smith', 'B. Jones']) });
    expect(blocks(names)).toHaveLength(1);
  });

  it('cuts sentences written without spaces, in Japanese', () => {
    const result = blocks(msg('overview.failure.sentence.rateLimit'), 'ja');
    expect(result.length).toBe(2);
    expect(result.map((b) => b.after)).toEqual(['', '']);
    expect(result.map((b) => b.text).join('')).toBe(translate(resources, 'ja', 'overview.failure.sentence.rateLimit'));
  });

  it('cuts between two whole sentences put together, even one that starts with a number', () => {
    const leftOut = (first: Message) => twoSentences(first, msg('sync.unreadable', { count: 1 }));
    const refused = msg('sync.refused', { count: 2 });
    expect(blocks(leftOut(refused))).toEqual([
      { text: 'Wealthfolio refused 2 transactions.', after: ' ' },
      { text: '1 unreadable transaction was not imported.', after: '' },
    ]);
    expect(blocks(leftOut(leftOut(refused)), 'fr')).toHaveLength(3);
    expect(blocks(leftOut(refused), 'ja').map((b) => b.after)).toEqual(['', '']);

    const rtl: FormatSettings = { ...settings('ar'), isolate: (value) => `⁨${value}⁩` };
    const t = withIsolatedValues(translated('ar'), 'rtl');
    const parts = sentenceBlocks(leftOut(refused), t, rtl);
    expect(parts).toHaveLength(2);
    expect(parts.map((b) => b.text + b.after).join('')).toBe(render(leftOut(refused), t, rtl));
  });

  it('gives back the rendered text, isolates included, when its blocks are put together', () => {
    const isolate = (value: string) => `⁨${value}⁩`;
    const rtl: FormatSettings = { ...settings('ar'), isolate };
    const t = withIsolatedValues(translated('ar'), 'rtl');
    const wording = twoSentences(
      twoSentences(
        msg('overview.band.syncedOn', { date: calendarDate('2026-12-24') }),
        msg('errors.bankAccounts', { bank: 'Example Bank', accounts: andList(['Checking. Main', 'Joint']) }),
      ),
      msg('overview.failure.sentence.rateLimit'),
    );
    const parts = sentenceBlocks(wording, t, rtl);
    expect(parts.map((b) => b.text + b.after).join('')).toBe(render(wording, t, rtl));
  });

  it('keeps an isolated value that starts a sentence in Arabic together with its isolate', () => {
    const rtl: FormatSettings = { ...settings('ar'), isolate: (value) => `⁨${value}⁩` };
    const t = withIsolatedValues(translated('ar'), 'rtl');
    const wording = msg('errors.syncFailed', { count: 1, accounts: 'X', problem: 'Bank is down.' });
    const parts = sentenceBlocks(wording, t, rtl);
    expect(parts.map((b) => b.text + b.after).join('')).toBe(render(wording, t, rtl));
    expect(parts).toHaveLength(2);
    expect(parts[0].text).not.toMatch(/[⁦-⁨]$/);
    expect(parts[1].text).toMatch(/^⁨Bank is down\.⁩/);
  });

  it('cuts before a list that starts a sentence in Arabic, its isolates inside its mark', () => {
    const rtl: FormatSettings = { ...settings('ar'), isolate: (value) => `⁨${value}⁩` };
    const t = withIsolatedValues(translated('ar'), 'rtl');
    const first = msg('overview.failure.sentence.rateLimit');
    const wording = twoSentences(first, msg('log.byBank', { banks: andList(['Bank A', 'Bank B']) }));
    const parts = sentenceBlocks(wording, t, rtl);
    expect(parts.map((b) => b.text + b.after).join('')).toBe(render(wording, t, rtl));
    expect(parts).toHaveLength(sentenceBlocks(first, t, rtl).length + 1);
    expect(parts.at(-1)!.text).toMatch(/^⁨Bank A⁩/);
  });

  it('never cuts right after a value that ends with a period, but still after the period of the sentence', () => {
    const santander = 'Banco Santander S.A.';
    const expired = blocks(msg('errors.consentExpired', { bank: santander, date: calendarDate('2026-12-24') }), 'ja');
    expect(expired).toHaveLength(2);
    expect(expired[0].text).toMatch(/^Banco Santander S\.A\. の/);
    expect(blocks(msg('log.renewedLost', { bank: santander, count: 1, accounts: 'JANE DOE' }))).toEqual([
      { text: 'Banco Santander S.A..', after: ' ' },
      { text: 'JANE DOE is no longer provided by the bank.', after: '' },
    ]);
  });

  it('puts each line of a list in its own block, the line break after it', () => {
    const lines = msg('sync.errors', { errors: inLines(['Bank A. Retry', 'Bank B']) });
    expect(blocks(lines)).toEqual([
      { text: 'Bank A. Retry', after: '\n' },
      { text: 'Bank B', after: '' },
    ]);
  });

  it('keeps the sentences of a message given as a line, the names in it whole', () => {
    const line = msg('common.twoSentences', {
      first: msg('log.bankNotSynced', { bank: 'Bank S.A. Paris', count: 1, accounts: andList(['A. Smith']) }),
      next: msg('log.accountNew', { account: 'Joint', count: 2 }),
    });
    const result = blocks(msg('log.byBank', { banks: inLines([line, 'Other Bank: all synced']) }));
    expect(result.map((b) => b.text)).toEqual([
      'Bank S.A. Paris: A. Smith not synced.',
      expect.stringContaining('Joint'),
      'Other Bank: all synced',
    ]);
  });

  it('keeps the text in one block on a browser without Intl.Segmenter', () => {
    const segmenter = Intl.Segmenter;
    Reflect.deleteProperty(Intl, 'Segmenter');
    try {
      expect(blocks('Bank down. Try later.')).toEqual([{ text: 'Bank down. Try later.', after: '' }]);
    } finally {
      Reflect.set(Intl, 'Segmenter', segmenter);
    }
    expect(blocks('Bank down. Try later.')).toHaveLength(2);
  });

  it('keeps the characters it marks values with when a text holds them', () => {
    for (const raw of [
      'Bank\uE000 notice. Next one.',
      'Bank\uE001. \uE002 too',
      '\uE002\uE000\uE001',
      'Bank\uE003. Next',
    ]) {
      const wording = msg('errors.bankAccounts', { bank: raw, accounts: andList(['A\uE000']) });
      expect(
        blocks(raw)
          .map((b) => b.text + b.after)
          .join(''),
      ).toBe(raw);
      expect(
        blocks(wording)
          .map((b) => b.text + b.after)
          .join(''),
      ).toBe(formatEnglish(wording));
    }
  });

  it('cuts a raw text of several sentences, and keeps a date alone whole', () => {
    expect(blocks('Bank down. Try later.')).toHaveLength(2);
    expect(blocks(calendarDate('2026-12-24'), 'fr')).toEqual([{ text: '24 déc. 2026', after: '' }]);
  });
});
