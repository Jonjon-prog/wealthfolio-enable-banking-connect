import { describe, expect, it } from 'vitest';
import type { Translate } from '../i18n';
import { calendarDate, ENGLISH_FORMAT, relativeTime, type FormatSettings } from './formatting';
import {
  AddonError,
  andList,
  distinctWordings,
  formatEnglish,
  inLines,
  isKnown,
  msg,
  render,
  wordingOf,
} from './message';

// Stands in for another language: proves a message goes through `t`, not through its English text.
const marked: Translate = (key, options) =>
  `[${key}${options && Object.keys(options).length ? ` ${JSON.stringify(options)}` : ''}]`;

describe('formatEnglish', () => {
  it('fills the parameters of an en message', () => {
    expect(formatEnglish(msg('auth.connected', { bank: 'Example Bank' }))).toBe(
      'Connected Example Bank. Link its accounts below.',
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
    const format: FormatSettings = { uiLocale: 'fr', formatCalendarDate: (value) => `<${value}>` };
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
    const format: FormatSettings = { uiLocale: 'fr', formatCalendarDate: (value) => value };
    const accounts = andList(['Compte courant', msg('common.unnamedAccount')]);
    expect(render(msg('errors.bankAccounts', { bank: 'B', accounts }), marked, format)).toBe(
      '[errors.bankAccounts {"bank":"B","accounts":"Compte courant et [common.unnamedAccount]"}]',
    );
  });

  it('isolates each item where the screen asks for it, as a right-to-left language does', () => {
    const format: FormatSettings = { uiLocale: 'ar', formatCalendarDate: (value) => value, isolate: (v) => `<${v}>` };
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

describe('distinctWordings', () => {
  it('keeps one of each identical wording, in order, so one cause is not told once per account', () => {
    const blocked = msg('hostApproval.request', { host: 'api.enablebanking.com' });
    expect(
      distinctWordings([blocked, 'offline', { ...blocked, params: { host: 'api.enablebanking.com' } }, 'offline']),
    ).toEqual([blocked, 'offline']);
  });

  it('keeps wordings that differ by a parameter', () => {
    const a = msg('errors.forBank', { bank: 'A', error: 'x' });
    const b = msg('errors.forBank', { bank: 'B', error: 'x' });
    expect(distinctWordings([a, b])).toEqual([a, b]);
  });
});
