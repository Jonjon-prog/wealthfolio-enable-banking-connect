import { createAmountFormatting, createDateFormatting, isolateFormatting } from '@wealthfolio/ui';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calendarDate,
  ENGLISH_FORMAT,
  formatValue,
  isFormatted,
  isStorable,
  relativeTime,
  signedAmount,
  span,
} from './formatting';

const settings = (locale: string, uiLocale = locale) => ({
  uiLocale,
  formatCalendarDate: createDateFormatting(locale).formatCalendarDate,
});

describe('formatValue', () => {
  it('words a relative time in the interface language, with its plural', () => {
    expect(formatValue(relativeTime(-1, 'minute'), settings('en-US', 'en'))).toBe('1 minute ago');
    expect(formatValue(relativeTime(-5, 'minute'), settings('en-US', 'en'))).toBe('5 minutes ago');
    expect(formatValue(relativeTime(-3, 'hour'), settings('en-US', 'en'))).toBe('3 hours ago');
    expect(formatValue(relativeTime(12, 'minute'), settings('en-US', 'en'))).toBe('in 12 minutes');
    expect(formatValue(relativeTime(-1, 'minute'), settings('fr-FR', 'fr'))).toBe('il y a 1 minute');
    expect(formatValue(relativeTime(-5, 'minute'), settings('fr-FR', 'fr'))).toBe('il y a 5 minutes');
    expect(formatValue(relativeTime(-2, 'day'), settings('de-DE', 'de'))).toBe('vorgestern');
  });

  it('says yesterday rather than 1 day ago', () => {
    expect(formatValue(relativeTime(-1, 'day'), settings('en-US', 'en'))).toBe('yesterday');
    expect(formatValue(relativeTime(-1, 'day'), settings('fr-FR', 'fr'))).toBe('hier');
  });

  it('formats a calendar date in the region of the formats, not the interface language', () => {
    expect(formatValue(calendarDate('2026-12-06'), settings('en-US', 'en'))).toBe('Dec 6, 2026');
    expect(formatValue(calendarDate('2026-12-06'), settings('fr-FR', 'en'))).toBe('6 déc. 2026');
    expect(formatValue(calendarDate('2026-12-06'), settings('de-DE', 'en'))).toBe('06.12.2026');
  });

  it('shows a value that is not a calendar date as is', () => {
    expect(formatValue(calendarDate('soon'), settings('en-US'))).toBe('soon');
  });

  it('keeps the ISO date in English, for the log', () => {
    expect(formatValue(calendarDate('2026-12-06'), ENGLISH_FORMAT)).toBe('2026-12-06');
    expect(formatValue(relativeTime(-2, 'hour'), ENGLISH_FORMAT)).toBe('2 hours ago');
  });
});

describe('calendarDate', () => {
  it('keeps the date part of an API timestamp, whatever its offset', () => {
    expect(calendarDate('2027-03-06T00:30:00+02:00')).toEqual({ calendarDate: '2027-03-06' });
    expect(calendarDate('2026-12-06')).toEqual({ calendarDate: '2026-12-06' });
  });

  it('reads a Date in UTC, as activities are stored at noon UTC', () => {
    expect(calendarDate(new Date('2026-12-06T12:00:00Z'))).toEqual({ calendarDate: '2026-12-06' });
  });

  describe('in a time zone behind UTC', () => {
    const saved = process.env.TZ;
    beforeEach(() => {
      process.env.TZ = 'America/Los_Angeles';
    });
    afterEach(() => {
      process.env.TZ = saved;
    });

    it('never shows the day before', () => {
      expect(new Date('2026-12-06').getDate()).toBe(5);
      const format = settings('en-US');
      expect(formatValue(calendarDate('2026-12-06T00:00:00Z'), format)).toBe('Dec 6, 2026');
      expect(formatValue(calendarDate(new Date('2026-12-06T12:00:00Z')), format)).toBe('Dec 6, 2026');
      expect(formatValue(calendarDate('2026-12-06'), format)).toBe('Dec 6, 2026');
    });
  });
});

describe('span', () => {
  it('picks the largest whole unit', () => {
    expect(span(-5 * 60_000)).toEqual(relativeTime(-5, 'minute'));
    expect(span(-(3 * 3_600_000 + 59 * 60_000))).toEqual(relativeTime(-3, 'hour'));
    expect(span(-2 * 86_400_000)).toEqual(relativeTime(-2, 'day'));
    expect(span(90 * 60_000)).toEqual(relativeTime(1, 'hour'));
    expect(span(12 * 60_000)).toEqual(relativeTime(12, 'minute'));
  });
});

describe('isFormatted and isStorable', () => {
  it('accepts well-formed values only', () => {
    expect(isFormatted(calendarDate('2026-12-06'))).toBe(true);
    expect(isFormatted(relativeTime(-3, 'hour'))).toBe(true);
    for (const value of [
      null,
      'x',
      {},
      { calendarDate: '2026-12-6' },
      { calendarDate: '2026-13-01' },
      { calendarDate: '2026-02-30' },
      { calendarDate: '06/12/2026' },
      { calendarDate: 20261206 },
      { relativeTime: Number.NaN, unit: 'hour' },
      { relativeTime: Number.POSITIVE_INFINITY, unit: 'hour' },
      { relativeTime: '3', unit: 'hour' },
      { relativeTime: 3, unit: 'week' },
      { relativeTime: 3 },
    ]) {
      expect(isFormatted(value)).toBe(false);
    }
  });

  it('stores a calendar date, never a relative time that would go stale', () => {
    expect(isStorable(calendarDate('2026-12-06'))).toBe(true);
    expect(isStorable(relativeTime(-3, 'hour'))).toBe(false);
    expect(isStorable({ calendarDate: 'soon' })).toBe(false);
  });
});

describe('signedAmount', () => {
  const LOCALES = ['en-US', 'de-DE', 'de-CH', 'ar'];
  const native = (locale: string, value: number, currency: string) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      signDisplay: 'exceptZero',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);

  it.each(LOCALES)('signs credits and debits where %s puts the sign', (locale) => {
    const { formatAmount } = createAmountFormatting(locale);
    expect(signedAmount(2.1, 'EUR', formatAmount)).toBe(native(locale, 2.1, 'EUR'));
    expect(signedAmount(-2.1, 'EUR', formatAmount)).toBe(native(locale, -2.1, 'EUR'));
    expect(signedAmount(2.1, 'EUR', formatAmount)).toContain('+');
  });

  it('keeps the bidi marks of a right-to-left page around the sign', () => {
    const { formatAmount } = isolateFormatting(createAmountFormatting('ar'));
    const credit = signedAmount(2.1, 'EUR', formatAmount);
    expect(credit).toBe(`\u2068${native('ar', 2.1, 'EUR')}\u2069`);
    expect(credit).toMatch(/^\u2068\u200f\u200e\+/);
  });

  it('shows zero without a sign', () => {
    const { formatAmount } = createAmountFormatting('en-US');
    expect(signedAmount(0, 'EUR', formatAmount)).toBe('€0.00');
    expect(signedAmount(0.001, 'EUR', formatAmount)).toBe('€0.00');
  });
});
