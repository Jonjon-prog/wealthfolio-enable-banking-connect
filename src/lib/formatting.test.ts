import { createAmountFormatting, createDateFormatting, isolateFormatting } from '@wealthfolio/ui';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calendarDate,
  dayAt,
  ENGLISH_FORMAT,
  formatValue,
  isFormatted,
  isoDay,
  isStorable,
  relativeTime,
  shortSpan,
  signedAmount,
  span,
  spanAhead,
  timeAt,
} from './formatting';

const settings = (locale: string, uiLocale = locale, timezone?: string) => {
  const { formatCalendarDate, formatDate, formatTime } = createDateFormatting(locale, timezone);
  return { uiLocale, formatCalendarDate, formatDate, formatTime };
};

describe('a moment', () => {
  const at = Date.UTC(2026, 11, 14, 23, 10);

  it("shows its day and its time in the user's time zone, each on its own", () => {
    const paris = settings('fr-FR', 'fr', 'Europe/Paris');
    expect(formatValue(dayAt(at), paris)).toBe('15 déc. 2026');
    expect(formatValue(timeAt(at), paris)).toBe('00:10');
    const newYork = settings('en-US', 'en', 'America/New_York');
    expect(formatValue(dayAt(at), newYork)).toBe('Dec 14, 2026');
    expect(formatValue(timeAt(at), newYork)).toMatch(/^6:10\sPM$/);
  });

  it('stays ISO, in UTC, in English texts', () => {
    expect(formatValue(dayAt(at), ENGLISH_FORMAT)).toBe('2026-12-14');
    expect(formatValue(timeAt(at), ENGLISH_FORMAT)).toBe('23:10');
  });

  it('is a formatted value, never stored: an older version could not read it', () => {
    expect(isFormatted(dayAt(at))).toBe(true);
    expect(isFormatted({ moment: 'x', part: 'day' })).toBe(false);
    expect(isFormatted({ moment: at, part: 'week' })).toBe(false);
    expect(isStorable(timeAt(at))).toBe(false);
  });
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

  it('reads a Date in UTC, as activities are stored at an hour of the UTC day', () => {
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

describe('shortSpan', () => {
  it('rounds as span does, and asks for the short words', () => {
    expect(shortSpan(-(7 * 3_600_000 + 59 * 60_000))).toEqual({ ...relativeTime(-7, 'hour'), style: 'short' });
    expect(shortSpan(-(12 * 86_400_000 + 23 * 3_600_000))).toEqual({ ...relativeTime(-12, 'day'), style: 'short' });
  });

  it('words a short relative time in the interface language', () => {
    // ICU may put a no-break space between the number and its unit.
    const words = (value: Parameters<typeof formatValue>[0], locale: string, uiLocale: string) =>
      formatValue(value, settings(locale, uiLocale)).replace(/\s/g, ' ');
    expect(words(shortSpan(-7 * 3_600_000), 'fr-FR', 'fr')).toBe('il y a 7 h');
    expect(words(shortSpan(-12 * 86_400_000), 'fr-FR', 'fr')).toBe('il y a 12 j');
    expect(words(shortSpan(-7 * 3_600_000), 'de-DE', 'de')).toBe('vor 7 Std.');
    expect(words(shortSpan(-86_400_000), 'fr-FR', 'fr')).toBe('hier');
    expect(words(relativeTime(-7, 'hour'), 'fr-FR', 'fr')).toBe('il y a 7 heures');
  });
});

describe('spanAhead', () => {
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const hours = (n: number) => relativeTime(n, 'hour');
  const minutes = (n: number) => relativeTime(n, 'minute');

  it('rounds to the nearest hour, so 6 hours right after a 6 hour sync stay 6', () => {
    expect(spanAhead(6 * HOUR)).toEqual(hours(6));
    expect(spanAhead(6 * HOUR - 1000)).toEqual(hours(6));
    expect(spanAhead(5 * HOUR + 31 * MIN)).toEqual(hours(6));
    expect(spanAhead(5 * HOUR + 29 * MIN)).toEqual(hours(5));
    expect(spanAhead(HOUR + 20 * MIN)).toEqual(hours(1));
  });

  it('counts minutes under an hour, one at least, never seconds', () => {
    expect(spanAhead(12 * MIN)).toEqual(minutes(12));
    expect(spanAhead(12 * MIN + 40_000)).toEqual(minutes(13));
    expect(spanAhead(MIN)).toEqual(minutes(1));
    expect(spanAhead(30_000)).toEqual(minutes(1));
    expect(spanAhead(0)).toEqual(minutes(1));
    expect(spanAhead(-5000)).toEqual(minutes(1));
  });

  it('picks the unit after the rounding: 59.6 minutes are 1 hour, not 60 minutes', () => {
    expect(spanAhead(59.6 * MIN)).toEqual(hours(1));
    expect(spanAhead(59.4 * MIN)).toEqual(minutes(59));
    expect(spanAhead(59 * MIN)).toEqual(minutes(59));
  });

  it('keeps hours up to 47 and starts days at 48 hours, so a daily sync says 24 hours', () => {
    expect(spanAhead(24 * HOUR)).toEqual(hours(24));
    expect(spanAhead(DAY - MIN)).toEqual(hours(24));
    expect(spanAhead(DAY - 31 * MIN)).toEqual(hours(23));
    expect(spanAhead(47 * HOUR + 29 * MIN)).toEqual(hours(47));
    expect(spanAhead(47 * HOUR + 31 * MIN)).toEqual(relativeTime(2, 'day'));
    expect(spanAhead(48 * HOUR)).toEqual(relativeTime(2, 'day'));
    expect(spanAhead(3 * DAY + 5 * HOUR)).toEqual(relativeTime(3, 'day'));
  });

  it('does not depend on a minute the clock gained: 361 minutes read as 6 hours', () => {
    expect(spanAhead(361 * MIN)).toEqual(hours(6));
    expect(spanAhead(360 * MIN)).toEqual(hours(6));
  });

  it('words the future in the interface language', () => {
    expect(formatValue(spanAhead(6 * HOUR - 1000), settings('en-US'))).toBe('in 6 hours');
    expect(formatValue(spanAhead(6 * HOUR - 1000), settings('fr-FR'))).toBe('dans 6 heures');
    expect(formatValue(spanAhead(30_000), settings('fr-FR'))).toBe('dans 1 minute');
    expect(formatValue(spanAhead(DAY - MIN), settings('fr-FR'))).toBe('dans 24 heures');
  });

  it('leaves the past as it was: the part of a unit begun is not counted', () => {
    expect(span(-(5 * HOUR + 59 * MIN))).toEqual(hours(-5));
    expect(span(-(59 * MIN + 59_000))).toEqual(minutes(-59));
    expect(span(-HOUR)).toEqual(hours(-1));
    expect(span(-(DAY - MIN))).toEqual(hours(-23));
  });
});

describe('isFormatted and isStorable', () => {
  it('accepts well-formed values only', () => {
    expect(isFormatted(calendarDate('2026-12-06'))).toBe(true);
    expect(isFormatted(relativeTime(-3, 'hour'))).toBe(true);
    expect(isFormatted(shortSpan(-3 * 3_600_000))).toBe(true);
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
      { relativeTime: 3, unit: 'hour', style: 'narrow' },
    ]) {
      expect(isFormatted(value)).toBe(false);
    }
  });

  it('stores a calendar date, never a relative time that would go stale', () => {
    expect(isStorable(calendarDate('2026-12-06'))).toBe(true);
    expect(isStorable(relativeTime(-3, 'hour'))).toBe(false);
    expect(isStorable(shortSpan(-3 * 3_600_000))).toBe(false);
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

describe('isoDay', () => {
  it('gives the day a date picker means, read in local time, never shifted through UTC', () => {
    expect(isoDay(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(isoDay(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
    expect(isoDay(new Date(987, 2, 9))).toBe('0987-03-09');
  });
});
