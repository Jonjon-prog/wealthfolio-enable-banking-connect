import { describe, expect, it } from 'vitest';
import type { Translate } from '../i18n';
import { AddonError, formatEnglish, msg, record, render, wordingOf, type Message } from './message';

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
});

describe('render', () => {
  it('translates through t, nested messages and lists included', () => {
    const message = msg('errors.forBank', { bank: 'A', error: msg('errors.notConfigured') });
    expect(render(message, marked)).toBe('[errors.forBank {"bank":"A","error":"[errors.notConfigured]"}]');
  });

  it('translates a recorded message whose keys still exist', () => {
    expect(render(record(msg('log.autoSync')), marked)).toBe('[log.autoSync]');
  });

  it('shows the recorded English text when a key is gone, never the key', () => {
    const gone = { key: 'log.removedSince', en: 'Manual sync' } as unknown as Message;
    expect(render(gone, marked)).toBe('Manual sync');
    const nestedGone = {
      key: 'errors.forBank',
      params: { bank: 'A', error: { key: 'errors.removedSince' } },
      en: 'A: boom',
    } as unknown as Message;
    expect(render(nestedGone, marked)).toBe('A: boom');
  });
});

describe('record', () => {
  it('keeps the key, the parameters and the English text of the moment', () => {
    expect(record(msg('log.consentOpen', { bank: 'A', error: 'boom' }))).toEqual({
      key: 'log.consentOpen',
      params: { bank: 'A', error: 'boom' },
      en: 'A; consent not closed: boom',
    });
  });

  it('keeps a raw string as is', () => {
    expect(record('Example Bank')).toBe('Example Bank');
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
