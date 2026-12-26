import { describe, expect, it } from 'vitest';
import { DONT_IMPORT, NEW_ACCOUNT } from './account-draft';
import { importStartSuggestion, ownStart, readsStart, startRead } from './import-start';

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

const linked = { target: 'wf-1', syncEnabled: true, importFrom: '2026-10-15' };
const toLink = { target: '', syncEnabled: true, importFrom: '' };

describe('ownStart', () => {
  it('gives the account linked its saved start, none included, and no other account', () => {
    expect(ownStart(linked, {}, 'wf-1')).toBe('2026-10-15');
    expect(ownStart({ ...linked, importFrom: '' }, {}, 'wf-1')).toBe('');
    expect(ownStart(linked, {}, 'wf-2')).toBeUndefined();
    expect(ownStart(linked, {}, NEW_ACCOUNT)).toBeUndefined();
  });

  it('gives each account the start set for it, an emptied one included', () => {
    const own = { 'wf-1': '', 'wf-2': '2026-08-01' };
    expect(ownStart(linked, own, 'wf-1')).toBe('');
    expect(ownStart(linked, own, 'wf-2')).toBe('2026-08-01');
    expect(ownStart(linked, own, 'wf-3')).toBeUndefined();
  });

  it.each(['', DONT_IMPORT])('gives a start held without a link (%j) to any account chosen', (target) => {
    const saved = { ...toLink, target, importFrom: '2026-09-01' };
    expect(ownStart(saved, {}, 'wf-2')).toBe('2026-09-01');
    expect(ownStart(saved, {}, NEW_ACCOUNT)).toBe('2026-09-01');
    expect(ownStart(saved, { 'wf-2': '2026-08-01' }, 'wf-2')).toBe('2026-08-01');
  });

  it('counts a start typed before any account was chosen, unless it was emptied', () => {
    expect(ownStart(toLink, { '': '2026-08-01' }, 'wf-2')).toBe('2026-08-01');
    expect(ownStart({ ...toLink, importFrom: '2026-09-01' }, { '': '' }, 'wf-2')).toBeUndefined();
    expect(ownStart(toLink, {}, 'wf-2')).toBeUndefined();
  });
});

describe('readsStart', () => {
  it('reads an existing account without a start of its own', () => {
    expect(readsStart(linked, {}, 'wf-2')).toBe(true);
    expect(readsStart(toLink, {}, 'wf-2')).toBe(true);
  });

  it('reads nothing for an account with its own, a new one, one left out or none', () => {
    expect(readsStart(linked, {}, 'wf-1')).toBe(false);
    expect(readsStart(linked, { 'wf-2': '' }, 'wf-2')).toBe(false);
    for (const target of [NEW_ACCOUNT, DONT_IMPORT, '']) expect(readsStart(linked, {}, target)).toBe(false);
  });
});

describe('startRead', () => {
  const found = { count: 2, last: '2026-11-30', suggested: '2026-12-01' };

  it('takes the start proposed, or none', () => {
    expect(startRead(found, '2026-10-15')).toEqual({ date: '2026-12-01', proposal: found });
    expect(startRead(undefined, '2026-10-15')).toEqual({ date: '' });
  });

  it('keeps the start shown last when the account could not be read, as none would import everything', () => {
    expect(startRead('unread', '2026-10-15')).toEqual({ date: '2026-10-15' });
  });
});
