import { describe, expect, it } from 'vitest';
import { DONT_IMPORT, NEW_ACCOUNT } from './account-draft';
import { importStartSuggestion as suggestionIn, ownStart, readsStart, startRead } from './import-start';

const importStartSuggestion = (activities: Parameters<typeof suggestionIn>[0]) => suggestionIn(activities, 'UTC');

const other = (date: string | Date, sourceRecordId?: string) => ({ date, sourceRecordId });
const ours = (date: string) => ({ date, sourceRecordId: 'addon:enable-banking-connect:ref-1' });
const former = (date: string) => ({ date, sourceRecordId: 'addon:enable-banking-sync:ref-2' });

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

  describe.each([
    ['this addon', ours],
    ['this addon under its former id', former],
  ])('once %s imported some', (_name, imported) => {
    const IMPORTED = [imported('2026-11-26T10:00:00+00:00'), imported('2026-10-03T10:00:00+00:00')];

    it('skips no day for one typed by hand since', () => {
      expect(importStartSuggestion([other('2026-12-20T00:00:00+00:00'), ...IMPORTED])).toBeUndefined();
    });

    it('skips none for one typed between two of them', () => {
      expect(importStartSuggestion([other('2026-11-10T00:00:00+00:00'), ...IMPORTED])).toBeUndefined();
    });

    it('proposes the day after a CSV imported before them, whatever was typed since', () => {
      const csv = [other('2026-09-29T00:00:00+00:00'), other('2026-09-30T00:00:00+00:00')];
      const before = { count: 2, last: '2026-09-30', suggested: '2026-10-01' };
      expect(importStartSuggestion([...csv, ...IMPORTED])).toEqual(before);
      expect(importStartSuggestion([other('2026-12-20T00:00:00+00:00'), ...csv, ...IMPORTED])).toEqual(before);
    });

    it('does not count one of the day of the first of them, which would leave out the rest of that day', () => {
      expect(importStartSuggestion([other('2026-10-03T00:00:00+00:00'), ...IMPORTED])).toBeUndefined();
      expect(
        importStartSuggestion([other('2026-10-03T00:00:00+00:00'), other('2026-10-02T23:59:59Z'), ...IMPORTED]),
      ).toEqual({ count: 1, last: '2026-10-02', suggested: '2026-10-03' });
    });

    // The price of the rule: what the CSV holds comes in again where Wealthfolio does not know it by its text.
    it('proposes nothing for a CSV imported since, which may not hold every day', () => {
      const csv = ['2026-12-01', '2026-12-10', '2026-12-20'].map((day) => ({
        ...other(`${day}T00:00:00+00:00`),
        sourceSystem: 'CSV',
      }));
      expect(importStartSuggestion([...csv, ...IMPORTED])).toBeUndefined();
    });

    it('proposes nothing either for the CSV of a second bank account, once the first one feeds the same account', () => {
      const first = [imported('2026-06-01T10:00:00+00:00'), imported('2026-12-15T10:00:00+00:00')];
      const csvOfSecond = [other('2026-06-15T00:00:00+00:00'), other('2026-11-30T00:00:00+00:00')];
      expect(importStartSuggestion([...first, ...csvOfSecond])).toBeUndefined();
    });
  });

  describe('the first day of the addon', () => {
    const CSV = [other('2026-11-29T00:00:00+00:00'), other('2026-11-30T00:00:00+00:00')];
    const AFTER_CSV = { count: 2, last: '2026-11-30', suggested: '2026-12-01' };
    const kept = (addonId: string, date: string, booking_date: string) => ({
      date,
      sourceRecordId: `addon:${addonId}:R`,
      metadata: {
        addons: {
          [addonId]: {
            raw: {
              entry_reference: 'R',
              transaction_amount: { amount: '5.00', currency: 'EUR' },
              credit_debit_indicator: 'DBIT',
              booking_date,
            },
          },
        },
      },
    });

    it.each(['enable-banking-connect', 'enable-banking-sync'])('is the one the bank gave, under %s', (addonId) => {
      const moved = kept(addonId, '2026-03-01T00:00:00+00:00', '2026-12-01');
      expect(importStartSuggestion([moved, ...CSV])).toEqual(AFTER_CSV);
      // Midnight of the bank, still the day before in UTC.
      const local = kept(addonId, '2026-11-30T23:00:00+00:00', '2026-12-01T00:00:00+01:00');
      expect(importStartSuggestion([local, ...CSV])).toEqual(AFTER_CSV);
    });

    it('skips no day when the user moved the first one later', () => {
      const moved = kept('enable-banking-connect', '2026-12-25T00:00:00+00:00', '2026-11-01');
      expect(importStartSuggestion([moved, other('2026-12-20')])).toBeUndefined();
    });

    it('is the one of the activity when what it kept cannot be read', () => {
      const unreadable = kept('enable-banking-connect', '2026-12-01T10:00:00+00:00', 'soon');
      expect(importStartSuggestion([unreadable, ...CSV])).toEqual(AFTER_CSV);
    });
  });

  it('reads the first day of the addon whatever the order, and past a date that cannot be read', () => {
    expect(
      importStartSuggestion([
        ours('not a date'),
        ours('2026-12-05'),
        other('2026-11-30'),
        ours('2026-12-01'),
        other('2026-12-03'),
      ]),
    ).toEqual({ count: 1, last: '2026-11-30', suggested: '2026-12-01' });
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

  describe('the day of an activity from elsewhere, the one Wealthfolio shows', () => {
    const LAST = { count: 1, last: '2026-11-30', suggested: '2026-12-01' };

    it.each([
      // Wealthfolio's own import page: the midnight of the user, so the day before in UTC east of it.
      ['a CSV in Paris', 'Europe/Paris', '2026-11-29T23:00:00+00:00'],
      ['a CSV in Tokyo', 'Asia/Tokyo', '2026-11-29T15:00:00+00:00'],
      ['a CSV in Auckland, in summer', 'Pacific/Auckland', '2026-11-29T11:00:00+00:00'],
      ['a CSV in Kiritimati', 'Pacific/Kiritimati', '2026-11-29T10:00:00+00:00'],
      ['a CSV in London', 'Europe/London', '2026-11-30T00:00:00+00:00'],
      ['a CSV in New York', 'America/New_York', '2026-11-30T05:00:00+00:00'],
      // A day without a time (`calendar_day_instant`).
      ['a bare day in Paris', 'Europe/Paris', '2026-11-30T00:00:00+00:00'],
      ['a bare day in Kiritimati', 'Pacific/Kiritimati', '2026-11-30T00:00:00+00:00'],
      ['a bare day in Pago Pago', 'Pacific/Pago_Pago', '2026-11-30T11:00:00+00:00'],
      ['a bare day stored before Wealthfolio moved it, in New York', 'America/New_York', '2026-11-30T00:00:00Z'],
      ['a date the host did not turn into a time', 'America/New_York', '2026-11-30'],
      ['an evening in New York', 'America/New_York', '2026-12-01T01:30:00+00:00'],
      ['the last moment of a day in Paris', 'Europe/Paris', '2026-11-30T22:59:59.999Z'],
      ['a moment told in another offset', 'Europe/Paris', '2026-11-29T18:00:00-05:00'],
    ])('is right for %s', (_, timeZone, date) => {
      expect(suggestionIn([other(date)], timeZone, timeZone)).toEqual(LAST);
      expect(suggestionIn([other(date.length > 10 ? new Date(date) : date)], timeZone, timeZone)).toEqual(LAST);
    });

    // Wealthfolio's import page takes the midnight of the device, whatever its settings say.
    it.each([
      ['Europe/Paris', 'UTC', '2026-11-29T23:00:00+00:00'],
      ['America/New_York', 'America/Los_Angeles', '2026-11-30T05:00:00+00:00'],
      ['Asia/Tokyo', 'Europe/Paris', '2026-11-29T15:00:00+00:00'],
    ])('is right for a CSV read on a device in %s, with Wealthfolio in %s', (device, timeZone, date) => {
      expect(suggestionIn([other(date)], timeZone, device)).toEqual(LAST);
    });

    // A day skipped shows nowhere, a double shows.
    it.each([
      ['noon UTC in Auckland, already the day after there', 'Pacific/Auckland', '2026-11-30T12:00:00+00:00'],
      ['11:30 UTC in Tongatapu', 'Pacific/Tongatapu', '2026-11-30T11:30:00+00:00'],
      ['a morning in Auckland, still the day before in UTC', 'Pacific/Auckland', '2026-11-30T19:00:00+00:00'],
    ])('is the earlier one when the time does not tell: %s', (_, timeZone, date) => {
      expect(suggestionIn([other(date)], timeZone, timeZone)).toEqual(LAST);
    });

    it('trusts the midnight of the device alone: 16:00 in London is no day of Singapore', () => {
      expect(suggestionIn([other('2026-11-30T16:00:00+00:00')], 'Asia/Singapore', 'Europe/London')).toEqual(LAST);
    });

    it('is a day early at worst once the time zone moved west, which skips nothing', () => {
      // The midnight of New York, read in Los Angeles.
      expect(suggestionIn([other('2026-12-01T05:00:00+00:00')], 'America/Los_Angeles', 'America/Los_Angeles')).toEqual(
        LAST,
      );
    });

    it('follows the summer time of the zone', () => {
      const summer = { count: 1, last: '2026-07-14', suggested: '2026-07-15' };
      expect(suggestionIn([other('2026-07-13T22:00:00+00:00')], 'Europe/Paris', 'Europe/Paris')).toEqual(summer);
    });

    it('is the one of the device while Wealthfolio has no time zone', () => {
      const midnight = new Date(2026, 10, 30).toISOString();
      expect(suggestionIn([other(midnight)], undefined)).toEqual(LAST);
    });

    it('counts a CSV that ends the day before the addon began, not one of its first day', () => {
      const began = ours('2026-12-01T10:00:00+00:00');
      expect(suggestionIn([other('2026-11-29T23:00:00+00:00'), began], 'Europe/Paris', 'Europe/Paris')).toEqual(LAST);
      expect(suggestionIn([other('2026-11-30T23:00:00+00:00'), began], 'Europe/Paris', 'Europe/Paris')).toBeUndefined();
    });

    it('never moves the first day of the addon, stored at an hour of its UTC day', () => {
      const began = ours('2026-12-01T10:00:00+00:00');
      // 1 December in Kiritimati, where 10:00 UTC is already the 2nd.
      expect(
        suggestionIn([other('2026-11-30T10:00:00+00:00'), began], 'Pacific/Kiritimati', 'Pacific/Kiritimati'),
      ).toBeUndefined();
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
