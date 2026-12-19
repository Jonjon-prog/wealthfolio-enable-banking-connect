import { describe, expect, it } from 'vitest';
import type { Aspsp } from './client';
import { daysLeft } from './bank';
import {
  awaitsConsentStart,
  bankConsentMaximum,
  consentDays,
  consentValidUntil,
  sessionStart,
  withConsentStart,
} from './consent';
import type { Connection } from './state';

const now = Date.parse('2026-11-27T00:00:00Z');
const DAY = 86_400;

describe('consentDays', () => {
  it('tells the days a sign-in asks: the bank maximum, else the 90 days asked by default', () => {
    expect(consentDays(30 * 86_400)).toBe(30);
    expect(consentDays(180 * 86_400)).toBe(180);
    expect(consentDays(undefined)).toBe(90);
    expect(consentDays(0)).toBe(90);
    expect(consentDays(-5)).toBe(90);
  });
});

describe('consentValidUntil', () => {
  it.each([
    ['180 days', 180 * DAY, '2027-05-25T23:00:00.000Z'],
    ['90 days', 90 * DAY, '2027-02-24T23:00:00.000Z'],
    ['30 days', 30 * DAY, '2026-12-26T23:00:00.000Z'],
    ['one day', DAY, '2026-11-27T23:00:00.000Z'],
  ])('asks a bank that allows %s for an hour less', (_label, maximum, expected) => {
    expect(consentValidUntil(maximum, now).toISOString()).toBe(expected);
  });

  it('keeps a smaller margin under a maximum shorter than a day', () => {
    expect(consentValidUntil(3600, now).toISOString()).toBe('2026-11-27T00:57:30.000Z');
  });

  it('still counts as the whole maximum in days', () => {
    expect(daysLeft(consentValidUntil(180 * DAY, now).toISOString(), now)).toBe(180);
  });

  it.each([undefined, 0, -5])('asks for 90 days when the maximum is %s', (maximum) => {
    expect(consentValidUntil(maximum, now).toISOString()).toBe('2027-02-25T00:00:00.000Z');
  });
});

describe('bankConsentMaximum', () => {
  const bank = { name: 'Demo Credit Union', country: 'FR' };
  const listed = (over: Partial<Aspsp> = {}): Aspsp => ({ ...bank, maximum_consent_validity: 30 * DAY, ...over });

  it('reads the maximum of the bank in the list, by its exact name and country', () => {
    const list = [listed({ name: 'Example Bank', maximum_consent_validity: 90 * DAY }), listed()];
    expect(bankConsentMaximum(list, bank)).toBe(30 * DAY);
  });

  it('ignores a bank with the same name in another country', () => {
    expect(bankConsentMaximum([listed({ country: 'DE' })], bank)).toBeUndefined();
  });

  it('does not match a name that only looks alike', () => {
    expect(
      bankConsentMaximum([listed({ name: 'demo credit union' }), listed({ name: 'Demo Credit Union 2' })], bank),
    ).toBeUndefined();
  });

  it('knows nothing of a bank the list does not hold', () => {
    expect(bankConsentMaximum([], bank)).toBeUndefined();
  });

  it('knows nothing when the list states no maximum, or a nonsensical one', () => {
    expect(bankConsentMaximum([listed({ maximum_consent_validity: undefined })], bank)).toBeUndefined();
    expect(bankConsentMaximum([listed({ maximum_consent_validity: 0 })], bank)).toBeUndefined();
    expect(bankConsentMaximum([listed({ maximum_consent_validity: -5 })], bank)).toBeUndefined();
  });

  it('takes the entry for a personal sign-in, the type the addon asks for', () => {
    const list = [
      listed({ psu_types: ['business'], maximum_consent_validity: 10 * DAY }),
      listed({ psu_types: ['personal', 'business'], maximum_consent_validity: 60 * DAY }),
    ];
    expect(bankConsentMaximum(list, bank)).toBe(60 * DAY);
  });

  it('knows nothing when the bank has no personal entry', () => {
    expect(bankConsentMaximum([listed({ psu_types: ['business'] })], bank)).toBeUndefined();
  });

  it('takes the shortest maximum when several entries still match, so the request never exceeds one', () => {
    const list = [
      listed({ maximum_consent_validity: 90 * DAY }),
      listed({ maximum_consent_validity: 45 * DAY }),
      listed(),
    ];
    expect(bankConsentMaximum(list, bank)).toBe(30 * DAY);
  });

  it('skips a matching entry without a maximum when another one has it', () => {
    const list = [listed({ maximum_consent_validity: undefined }), listed({ maximum_consent_validity: 45 * DAY })];
    expect(bankConsentMaximum(list, bank)).toBe(45 * DAY);
  });
});

describe('sessionStart', () => {
  it('takes when the user authorized the session, as an ISO date', () => {
    expect(
      sessionStart({ created: '2026-12-01T10:00:00.000000+00:00', authorized: '2026-12-01T12:01:30.5+02:00' }),
    ).toBe('2026-12-01T10:01:30.500Z');
  });

  it('takes when the session was created, when it was not authorized or the date is not valid', () => {
    const created = '2026-12-01T10:00:00Z';
    expect(sessionStart({ created })).toBe('2026-12-01T10:00:00.000Z');
    expect(sessionStart({ created, authorized: null })).toBe('2026-12-01T10:00:00.000Z');
    expect(sessionStart({ created, authorized: 'soon' })).toBe('2026-12-01T10:00:00.000Z');
  });

  it('gives nothing without a valid date and time', () => {
    expect(sessionStart({ created: '' })).toBeUndefined();
    expect(sessionStart({ created: '1' })).toBeUndefined();
    expect(sessionStart({ created: '2026-12-01' })).toBeUndefined();
    expect(sessionStart({ created: '2026-13-45T10:00:00Z' })).toBeUndefined();
    expect(sessionStart({ created: 42 } as unknown as { created: string })).toBeUndefined();
  });
});

describe('when a consent started', () => {
  const bank = (sessionId: string, more: Partial<Connection> = {}): Connection => ({
    sessionId,
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [],
    ...more,
  });

  it('is asked for a listed consent without one, until it ends', () => {
    expect(awaitsConsentStart(bank('s1'), now)).toBe(true);
    expect(awaitsConsentStart(bank('s1', { consentStart: '2026-12-01T10:00:00.000Z' }), now)).toBe(false);
    expect(awaitsConsentStart(bank('s1', { validUntil: '2026-11-26T00:00:00Z' }), now)).toBe(false);
  });

  it('is written on its session alone', () => {
    const list = [bank('s1'), bank('s2', { aspsp: { name: 'Other', country: 'FR' } })];
    expect(withConsentStart(list, 's2', '2026-12-01T10:00:00.000Z')).toEqual([
      list[0],
      { ...list[1], consentStart: '2026-12-01T10:00:00.000Z' },
    ]);
  });

  it('changes nothing once the session left the list, or already has one', () => {
    const list = [bank('s1', { consentStart: '2026-11-01T00:00:00.000Z' })];
    expect(withConsentStart(list, 's1', '2026-12-01T10:00:00.000Z')).toBe(list);
    expect(withConsentStart(list, 'gone', '2026-12-01T10:00:00.000Z')).toBe(list);
  });
});
