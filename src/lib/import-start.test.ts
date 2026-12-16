import { describe, expect, it } from 'vitest';
import { importStartSuggestion } from './import-start';

const other = (date: string | Date, sourceRecordId?: string) => ({ date, sourceRecordId });
const ours = (date: string) => ({ date, sourceRecordId: 'addon:enable-banking-connect:ref-1' });

describe('importStartSuggestion', () => {
  it('proposes nothing for an account with no activity', () => {
    expect(importStartSuggestion([])).toBeUndefined();
  });

  it('proposes nothing when every activity came from this addon, under its id or its former one', () => {
    expect(
      importStartSuggestion([
        ours('2026-11-30T00:00:00+00:00'),
        { date: '2026-11-29T00:00:00+00:00', sourceRecordId: 'addon:enable-banking-sync:ref-2' },
        { date: '2026-11-28T00:00:00+00:00', sourceRecordId: 'addon:enable-banking-sync:ref:abc|2026-11-28|-5.00' },
      ]),
    ).toBeUndefined();
  });

  it('counts only the activities from elsewhere, and proposes the day after the last of them', () => {
    expect(
      importStartSuggestion([
        ours('2026-12-05T00:00:00+00:00'),
        other('2026-11-02T00:00:00+00:00'),
        other('2026-11-30T00:00:00+00:00', 'csv-42'),
        other('2026-11-15T00:00:00+00:00', 'addon:other-addon:7'),
      ]),
    ).toEqual({ count: 3, last: '2026-11-30', suggested: '2026-12-01' });
  });

  it('counts every activity of the last day', () => {
    expect(
      importStartSuggestion([
        other('2026-11-30T00:00:00+00:00'),
        other('2026-11-30T00:00:00+00:00'),
        other('2026-11-29T00:00:00+00:00'),
      ]),
    ).toEqual({ count: 3, last: '2026-11-30', suggested: '2026-12-01' });
  });

  it.each([
    ['a bare date', '2026-11-30'],
    ['a day stored at UTC midnight, east of UTC', '2026-11-30T00:00:00+00:00'],
    ['a day stored at local midnight, west of UTC', '2026-11-30T05:00:00+00:00'],
    ['a time just before midnight UTC', '2026-11-30T23:59:59Z'],
    ['a time with milliseconds', '2026-11-30T23:59:59.999Z'],
  ])('reads the calendar day of %s, never shifted by the time zone', (_, date) => {
    expect(importStartSuggestion([other(date)])).toEqual({ count: 1, last: '2026-11-30', suggested: '2026-12-01' });
  });

  it('reads a Date in UTC', () => {
    expect(importStartSuggestion([other(new Date('2026-11-30T23:30:00Z'))])).toEqual({
      count: 1,
      last: '2026-11-30',
      suggested: '2026-12-01',
    });
  });

  it.each([
    ['2027-01-31', '2027-02-01'],
    ['2027-02-28', '2027-03-01'],
    ['2028-02-28', '2028-02-29'],
    ['2028-02-29', '2028-03-01'],
    ['2026-12-31', '2027-01-01'],
  ])('proposes the next calendar day after %s', (last, suggested) => {
    expect(importStartSuggestion([other(`${last}T00:00:00+00:00`)])?.suggested).toBe(suggested);
  });

  it('leaves out an activity whose date cannot be read', () => {
    expect(importStartSuggestion([other('not a date'), other('2026-11-30')])).toEqual({
      count: 1,
      last: '2026-11-30',
      suggested: '2026-12-01',
    });
    expect(importStartSuggestion([other('2026-13-45'), other(new Date(Number.NaN))])).toBeUndefined();
  });
});
