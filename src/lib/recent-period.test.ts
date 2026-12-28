import { describe, expect, it } from 'vitest';
import { recentStart } from './recent-period';
import type { AccountResult, LinkedAccount } from './state';

const TODAY = '2026-11-27';
const AT = Date.parse('2026-11-27T02:00:00Z');

const read = { on: '2026-11-25', at: AT, since: '2025-12-01' };
const account = (more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u',
  name: 'A',
  currency: 'EUR',
  accountId: 'wf',
  lastSyncedOn: '2026-11-26',
  lastSyncedAt: AT,
  lastResult: { at: AT, accountId: 'wf', imported: 0 },
  wholeRead: read,
  ...more,
});
const start = (more?: Partial<LinkedAccount>, today = TODAY) => recentStart(account(more), today);

describe('the first day the next auto sync asks the bank for', () => {
  it('is sixty days before the last sync, once the whole history was read', () => {
    expect(start()).toBe('2026-09-27');
  });

  it('is the whole history for an account no sync of this version read whole', () => {
    expect(start({ wholeRead: undefined })).toBeUndefined();
    const never = { lastSyncedOn: undefined, lastSyncedAt: undefined, lastResult: undefined };
    expect(start({ ...never, wholeRead: undefined })).toBeUndefined();
    expect(start({ ...never, wholeRead: { on: TODAY } as never })).toBeUndefined();
  });

  it('is the whole history once an older version synced, as it may have lost some', () => {
    expect(start({ lastSyncedAt: AT + 1 })).toBeUndefined();
  });

  it('is the whole history once an older version changed the link', () => {
    expect(start({ accountId: 'other' })).toBeUndefined();
  });

  it('is the whole history a week after the last time it was read', () => {
    expect(start({}, '2026-12-01')).toBe('2026-09-27');
    expect(start({}, '2026-12-02')).toBeUndefined();
    expect(start({}, '2027-02-01')).toBeUndefined();
  });

  it('is the whole history when a date is ahead, as the clock was or is wrong', () => {
    expect(start({ wholeRead: { ...read, on: '2026-11-28' } })).toBeUndefined();
    expect(start({ lastSyncedOn: '2026-11-28' })).toBeUndefined();
  });

  it('is the whole history when a date cannot be read', () => {
    expect(start({ wholeRead: { ...read, on: 'soon' } })).toBeUndefined();
    expect(start({ lastSyncedOn: 'soon' })).toBeUndefined();
    expect(start({ lastSyncedOn: undefined })).toBeUndefined();
  });

  it('is the whole history when the bank gave less than that, as for an account just opened', () => {
    expect(start({ wholeRead: { ...read, since: '2026-09-28' } })).toBeUndefined();
    expect(start({ wholeRead: { ...read, since: '2026-09-27' } })).toBe('2026-09-27');
    expect(start({ wholeRead: { ...read, since: undefined } })).toBeUndefined();
  });

  describe('with a start date', () => {
    const from = { ...read, from: '2026-10-10' };

    it('does not follow it, as the transactions alike of a day are numbered together', () => {
      expect(start({ importFrom: '2026-10-10', wholeRead: from })).toBe('2026-09-27');
      expect(start({ importFrom: '2026-11-20', wholeRead: from })).toBe('2026-09-27');
      expect(start({ importFrom: '2026-11-20' })).toBe('2026-09-27');
    });

    it('is the whole history once it moved back or was removed', () => {
      expect(start({ importFrom: '2026-10-09', wholeRead: from })).toBeUndefined();
      expect(start({ wholeRead: from })).toBeUndefined();
    });
  });

  it('is the whole history for a week after a shorter request in vain, or the bank would be asked twice each time', () => {
    const vain = (day: string) => start({ wholeRead: { ...read, vain: day } });
    expect(vain('2026-11-27')).toBeUndefined();
    expect(vain('2026-11-21')).toBeUndefined();
    expect(vain('2026-11-20')).toBe('2026-09-27');
    // The clock was ahead then: it must not hold for months.
    expect(vain('2027-05-01')).toBe('2026-09-27');
  });

  it('stays short after a failure that says nothing of it, which keeps the proof', () => {
    const failure: AccountResult = { at: AT + 1, accountId: 'wf', failure: { cause: 'rateLimit' } };
    expect(start({ lastResult: failure })).toBe('2026-09-27');
  });
});
