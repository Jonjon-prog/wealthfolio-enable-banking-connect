/*
 * Values a message carries unformatted, so that `text` from `useI18n` formats them with the
 * user's Wealthfolio settings where they are shown. A calendar date may be stored, in the log
 * for instance; a relative time may not, as it is only true at the moment it is computed.
 */

export const RELATIVE_UNITS = ['second', 'minute', 'hour', 'day'] as const;
export type RelativeUnit = (typeof RELATIVE_UNITS)[number];

/** A day with no time and no time zone, as `YYYY-MM-DD`. */
export interface CalendarDate {
  calendarDate: string;
}

/** A signed amount of time from now: negative in the past. */
export interface RelativeTime {
  relativeTime: number;
  unit: RelativeUnit;
  /** The language's short words, "7 h" for "7 heures", where room is short. */
  style?: 'short';
}

/** A moment, in milliseconds since the epoch, shown as its day or its time in the user's time zone. */
export interface Moment {
  moment: number;
  part: 'day' | 'time';
}

export type Formatted = CalendarDate | RelativeTime | Moment;

export interface FormatSettings {
  /** The interface language, for words. */
  uiLocale: string;
  /** The region of the formats, for dates. */
  formatCalendarDate: (value: string) => string;
  /** The day and the time of a moment, in the user's region and time zone. */
  formatDate: (value: number) => string;
  formatTime: (value: number) => string;
  /** How the screen isolates an inserted value, in a right-to-left language: each item of a list on its own. */
  isolate?: (value: string) => string;
}

/** Dates stay ISO, moments in UTC, and words English: what the log stores and `logger.warn` writes. */
export const ENGLISH_FORMAT: FormatSettings = {
  uiLocale: 'en',
  formatCalendarDate: (value) => value,
  formatDate: (value) => new Date(value).toISOString().slice(0, 10),
  formatTime: (value) => new Date(value).toISOString().slice(11, 16),
};

const CALENDAR_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DATE_PART = /^\d{4}-\d{2}-\d{2}/;
const MINUS = /[-\u2212]/;
const UNIT_MS: ReadonlyArray<[RelativeUnit, number]> = [
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
  ['second', 1000],
];

/** `YYYY-MM-DD`, and a day that exists. */
function isCalendarDate(value: string): boolean {
  return CALENDAR_DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

/** The calendar day of an API date or timestamp, or of a Date read in UTC, never shifted by a time zone. */
export function calendarDate(value: string | Date): CalendarDate {
  if (value instanceof Date) return { calendarDate: value.toISOString().slice(0, 10) };
  return { calendarDate: DATE_PART.exec(value)?.[0] ?? value };
}

const ZONED = /T.*(?:Z|[+-]\d\d:?\d\d)$/i;

/** The day of a moment in a time zone, the device's when undefined, and whether it is the midnight that starts it. */
function zoneReader(timeZone: string | undefined) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return (moment: Date) => {
    const part = Object.fromEntries(format.formatToParts(moment).map(({ type, value }) => [type, value]));
    return {
      day: `${part.year}-${part.month}-${part.day}`,
      midnight: `${part.hour}:${part.minute}:${part.second}` === '00:00:00',
    };
  };
}

/**
 * Reads the calendar day an activity was given. Wealthfolio's import page stores a day of a file at the midnight of the
 * device (`deviceZone`, its own when undefined), the day before in UTC east of it, whatever zone its settings say
 * (`timeZone`). Midnight UTC is a day given without a time. Any other time does not tell the day it was given for, so
 * the earlier of the two counts, in UTC or in Wealthfolio: an import that starts too early shows a double, one that
 * starts too late skips a day without a word.
 */
export function dayReader(
  timeZone: string | undefined,
  deviceZone?: string,
): (date: string | Date) => CalendarDate | undefined {
  const inSettings = zoneReader(timeZone);
  const onDevice = zoneReader(deviceZone);
  return (date) => {
    if (typeof date === 'string' && !ZONED.test(date)) return storable(calendarDate(date));
    const moment = new Date(date);
    if (Number.isNaN(moment.getTime())) return undefined;
    const utc = calendarDate(moment);
    if (moment.getTime() % 86_400_000 === 0) return storable(utc);
    const device = onDevice(moment);
    if (device.midnight) return storable(calendarDate(device.day));
    const { day } = inSettings(moment);
    return storable(day < utc.calendarDate ? calendarDate(day) : utc);
  };
}

/**
 * The days an activity may have been given for, where `dayReader` picks the earlier of two: one typed by hand is stored
 * at the moment the device showed, so the morning of Auckland is the day before in UTC. Its day on the device and the one
 * Wealthfolio shows both count, and the UTC one at midnight UTC, where a day given without a time is stored. The likeliest
 * comes first.
 */
export function daysReader(timeZone: string | undefined, deviceZone?: string): (date: string | Date) => string[] {
  const inSettings = zoneReader(timeZone);
  const onDevice = zoneReader(deviceZone);
  return (date) => {
    if (typeof date === 'string' && !ZONED.test(date)) return [calendarDate(date).calendarDate];
    const moment = new Date(date);
    if (Number.isNaN(moment.getTime())) return [];
    const utc = moment.getTime() % 86_400_000 === 0 ? [calendarDate(moment).calendarDate] : [];
    return [...new Set([...utc, onDevice(moment).day, inSettings(moment).day])];
  };
}

/** The day a date picker means, read in local time: it gives the local midnight of the day picked. */
export function isoDay(date: Date): string {
  const pad = (n: number, size = 2) => String(n).padStart(size, '0');
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day of a moment, for a sentence that gives its time apart (`timeAt`). */
export const dayAt = (moment: number): Moment => ({ moment, part: 'day' });
export const timeAt = (moment: number): Moment => ({ moment, part: 'time' });

export const relativeTime = (value: number, unit: RelativeUnit): RelativeTime => ({ relativeTime: value, unit });

/** A duration in milliseconds as a whole number of its largest unit, rounded toward zero. */
export function span(ms: number): RelativeTime {
  const [unit, size] = UNIT_MS.find(([, size]) => Math.abs(ms) >= size) ?? UNIT_MS[UNIT_MS.length - 1];
  return relativeTime(Math.trunc(ms / size), unit);
}

/** `span` in the language's short words: "il y a 7 h", "vor 7 Std.". */
export const shortSpan = (ms: number): RelativeTime => ({ ...span(ms), style: 'short' });

/**
 * A duration still to wait, rounded to the nearest unit, never shown in seconds: minutes under an hour
 * (one at least), hours up to 47, days after. The unit comes from the rounded value, so 59.6 minutes
 * are 1 hour, not 60 minutes. A past duration goes through `span`, which does not count the unit begun.
 */
export function spanAhead(ms: number): RelativeTime {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return relativeTime(minutes, 'minute');
  const hours = Math.round(ms / 3_600_000);
  if (hours < 48) return relativeTime(hours, 'hour');
  return relativeTime(Math.round(ms / 86_400_000), 'day');
}

/** Whether a value, possibly read back from storage, is a well-formed formatted value. */
export function isFormatted(value: unknown): value is Formatted {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if ('calendarDate' in v) return typeof v.calendarDate === 'string' && isCalendarDate(v.calendarDate);
  if ('moment' in v) return Number.isFinite(v.moment) && (v.part === 'day' || v.part === 'time');
  return (
    typeof v.relativeTime === 'number' &&
    Number.isFinite(v.relativeTime) &&
    (RELATIVE_UNITS as readonly unknown[]).includes(v.unit) &&
    (v.style === undefined || v.style === 'short')
  );
}

/** Whether a formatted value may be stored: only a calendar date, which stays true. */
export const isStorable = (value: unknown): value is CalendarDate => isFormatted(value) && 'calendarDate' in value;

const storable = (day: CalendarDate): CalendarDate | undefined => (isStorable(day) ? day : undefined);

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

function relativeFormat(locale: string, style: Intl.RelativeTimeFormatStyle) {
  const key = `${locale} ${style}`;
  let format = relativeFormats.get(key);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style });
    relativeFormats.set(key, format);
  }
  return format;
}

const listFormats = new Map<string, Intl.ListFormat>();

/** Items joined as the language joins a list: "A, B, and C" in English, "A, B et C" in French. */
export function joinAnd(items: readonly string[], locale: string): string {
  let format = listFormats.get(locale);
  if (!format) {
    format = new Intl.ListFormat(locale, { type: 'conjunction' });
    listFormats.set(locale, format);
  }
  return format.format(items);
}

export function formatValue(value: Formatted, settings: FormatSettings): string {
  if ('calendarDate' in value) {
    return isCalendarDate(value.calendarDate) ? settings.formatCalendarDate(value.calendarDate) : value.calendarDate;
  }
  if ('moment' in value) {
    return value.part === 'day' ? settings.formatDate(value.moment) : settings.formatTime(value.moment);
  }
  return relativeFormat(settings.uiLocale, value.style ?? 'long').format(value.relativeTime, value.unit);
}

/**
 * An amount with its sign shown for credits too, where the locale puts it. The credit is
 * formatted as a debit, then its minus becomes a plus: the host's bidi marks and its region
 * per currency stay as they are.
 */
export function signedAmount(
  value: number,
  currency: string,
  formatAmount: (value: number, currency: string) => string,
): string {
  if (!(value > 0)) return formatAmount(value, currency);
  return formatAmount(-value, currency).replace(MINUS, '+');
}
