import { describe, expect, it } from 'vitest';
import type { Aspsp } from './client';
import { bankConsentMaximum, consentValidUntil } from './consent';

const now = Date.parse('2026-11-27T00:00:00Z');
const DAY = 86_400;

describe('consentValidUntil', () => {
  it('defaults to 90 days when the bank states no maximum', () => {
    expect(consentValidUntil(undefined, now).toISOString()).toBe('2027-02-25T00:00:00.000Z');
  });

  it('caps at the bank maximum when it is shorter than 90 days', () => {
    expect(consentValidUntil(30 * DAY, now).toISOString()).toBe('2026-12-27T00:00:00.000Z');
  });

  it('never exceeds the preferred 90 days even when the bank allows more', () => {
    expect(consentValidUntil(180 * DAY, now).toISOString()).toBe('2027-02-25T00:00:00.000Z');
  });

  it('honors a custom preference up to the bank maximum', () => {
    expect(consentValidUntil(180 * DAY, now, 150).toISOString()).toBe('2027-04-26T00:00:00.000Z');
  });

  it('ignores nonsensical maximums', () => {
    expect(consentValidUntil(0, now).toISOString()).toBe('2027-02-25T00:00:00.000Z');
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
