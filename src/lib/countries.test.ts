import { describe, expect, it } from 'vitest';
import { banksIn, countryOptions, initialCountry, regionOf } from './countries';
import type { Aspsp } from './client';
import type { Connection } from './state';

const aspsp = (name: string, country: string, more: Partial<Aspsp> = {}): Aspsp => ({ name, country, ...more });
const connection = (country: string, sessionId = country): Connection => ({
  sessionId,
  aspsp: { name: `Bank ${country}`, country },
  validUntil: '2099-01-01T00:00:00Z',
  accounts: [],
});

describe('countryOptions', () => {
  it('lists each country of the application once, by its name in the interface language, sorted', () => {
    const codes = ['FR', 'DE', 'FR', 'ES', 'AT'];
    expect(countryOptions(codes, 'fr').map((c) => c.name)).toEqual(['Allemagne', 'Autriche', 'Espagne', 'France']);
    expect(countryOptions(codes, 'en').map((c) => c.code)).toEqual(['AT', 'FR', 'DE', 'ES']);
  });

  it('sorts as the language does, an accented first letter among the others', () => {
    expect(countryOptions(['EE', 'ES', 'US'], 'fr').map((c) => c.name)).toEqual(['Espagne', 'Estonie', 'États-Unis']);
  });

  it('keeps no country without a valid code', () => {
    expect(countryOptions(['', 'fr', 'XYZ', 'FI'], 'en')).toEqual([{ code: 'FI', name: 'Finland' }]);
  });
});

describe('regionOf', () => {
  it('reads the region the formats name, and only one they name', () => {
    expect(regionOf('fr-FR')).toBe('FR');
    expect(regionOf('de-AT')).toBe('AT');
    expect(regionOf('fr')).toBeUndefined();
    expect(regionOf('en-150')).toBeUndefined();
    expect(regionOf('not a locale')).toBeUndefined();
    expect(regionOf(undefined)).toBeUndefined();
  });
});

describe('initialCountry', () => {
  const available = ['AT', 'DE', 'FR'];

  it('takes the country of the bank added last', () => {
    expect(initialCountry([connection('FR'), connection('DE')], 'fr-FR', available)).toBe('DE');
  });

  it('else the region of the formats in Wealthfolio', () => {
    expect(initialCountry([], 'de-AT', available)).toBe('AT');
  });

  it('skips a country Enable Banking does not list, and then gives none', () => {
    expect(initialCountry([connection('US')], 'fr-FR', available)).toBe('FR');
    expect(initialCountry([], 'en-US', available)).toBeUndefined();
    expect(initialCountry([], 'fr', available)).toBeUndefined();
  });
});

describe('banksIn', () => {
  it('lists the banks of a country once each, by name, with the consent their personal sign-in allows', () => {
    const list = [
      aspsp('Zeta Bank', 'FR', { psu_types: ['business'], maximum_consent_validity: 90 * 86_400 }),
      aspsp('Zeta Bank', 'FR', { psu_types: ['personal'], maximum_consent_validity: 180 * 86_400 }),
      aspsp('Ålandsbanken', 'FR'),
      aspsp('Alpha', 'FR'),
      aspsp('Other', 'DE'),
    ];
    expect(banksIn(list, 'FR', 'en')).toEqual([
      aspsp('Ålandsbanken', 'FR'),
      aspsp('Alpha', 'FR'),
      { name: 'Zeta Bank', country: 'FR', maximum_consent_validity: 180 * 86_400 },
    ]);
  });
});
