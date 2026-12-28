import { describe, expect, it } from 'vitest';
import { appendLog, loadLog } from '../lib/log';
import { calendarDate, ENGLISH_FORMAT } from '../lib/formatting';
import { formatEnglish, msg, render } from '../lib/message';
import { isolateValue, withIsolatedValues } from './bidi';
import { en } from './en';
import { translate } from './format';
import type { Translate } from '.';

const FSI = '\u2068';
const PDI = '\u2069';
const resources = {
  en: {
    renew: 'Renew {{bank}} now',
    forBank: '{{bank}}: {{error}}',
    count_one: '{{count}} day',
    count_other: '{{count}} days',
  },
  ar: { renew: 'جدّد {{bank}} الآن', forBank: '{{bank}}: {{error}}', count_few: '{{count}} أيام' },
};
const arabic: Translate = (key, options) => translate(resources, 'ar', key, options);
const english: Translate = (key, options) => translate(resources, 'en', key, options);
const anyKey = (key: string) => key as Parameters<Translate>[0];

describe('withIsolatedValues', () => {
  it('isolates a left-to-right value in a right-to-left sentence', () => {
    const t = withIsolatedValues(arabic, 'rtl');
    expect(t(anyKey('renew'), { bank: 'Example Bank' })).toBe(`جدّد ${FSI}Example Bank${PDI} الآن`);
  });

  it('leaves values written in the sentence direction, and numbers, as they are', () => {
    const t = withIsolatedValues(arabic, 'rtl');
    expect(t(anyKey('renew'), { bank: 'مصرف' })).toBe('جدّد مصرف الآن');
    expect(t(anyKey('count'), { count: 3 })).toBe('3 أيام');
  });

  it('leaves a value holding right-to-left words alone, such as a translated message', () => {
    const t = withIsolatedValues(arabic, 'rtl');
    const inner = t(anyKey('renew'), { bank: 'Example Bank' });
    expect(t(anyKey('forBank'), { bank: 'مصرف', error: inner })).toBe(`مصرف: ${inner}`);
  });

  it('changes nothing in a left-to-right language', () => {
    const t = withIsolatedValues(english, 'ltr');
    expect(t(anyKey('renew'), { bank: 'Example Bank' })).toBe('Renew Example Bank now');
  });
});

describe('isolateValue', () => {
  it('isolates a value written left to right only, as a list item needs on its own', () => {
    expect(isolateValue('Compte courant')).toBe(`${FSI}Compte courant${PDI}`);
    expect(isolateValue('حساب جار')).toBe('حساب جار');
    expect(isolateValue('42')).toBe('42');
  });

  it('isolates the masked end of a number, whose dots would else go after its digits', () => {
    expect(isolateValue('•••• 4821')).toBe(`${FSI}•••• 4821${PDI}`);
  });
});

describe('text that leaves the screen', () => {
  const expired = msg('errors.consentExpired', { bank: 'Example Bank', date: calendarDate('2026-12-06') });

  it('stays free of isolates in English, for logger.warn and Error.message', () => {
    expect(formatEnglish(expired)).toBe('Bank consent for Example Bank expired on 2026-12-06; reconnect it');
    expect(formatEnglish(expired)).not.toMatch(/[\u2066-\u2069]/);
  });

  it('stays free of isolates in the stored log, which v2.0.0 reads', async () => {
    const store = new Map<string, string>();
    const s = {
      get: async (k: string) => store.get(k) ?? null,
      set: async (k: string, v: string) => void store.set(k, v),
    };
    await appendLog(s, { at: 1, kind: 'auto', ok: false, title: msg('log.autoSync'), detail: expired });
    expect(store.get('eb-sync-log')).not.toMatch(/[\u2066-\u2069]/);
    const [entry] = await loadLog(s);
    expect(entry.detail).toBe('Bank consent for Example Bank expired on 2026-12-06; reconnect it');
  });

  it('is isolated only on screen, in a right-to-left language', () => {
    const t = withIsolatedValues((key, options) => translate({ en }, 'ar', key, options), 'rtl');
    expect(render(expired, t, ENGLISH_FORMAT)).toContain(`${FSI}Example Bank${PDI}`);
  });
});
