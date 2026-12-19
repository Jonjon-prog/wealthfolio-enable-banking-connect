import type { Aspsp } from './client';
import { bankConsentMaximum } from './consent';
import { countryName } from './overview';
import type { Connection } from './state';

const COUNTRY = /^[A-Z]{2}$/;

export interface CountryOption {
  code: string;
  name: string;
}

/**
 * The countries of the application as Enable Banking gives them (`GET /application`), by their names in the interface
 * language and sorted as it sorts them: the list is Enable Banking's, never one made here.
 */
export function countryOptions(countries: readonly string[], language: string): CountryOption[] {
  const codes = [...new Set(countries)].filter((code) => COUNTRY.test(code));
  const collator = new Intl.Collator(language);
  return codes
    .map((code) => ({ code, name: countryName(code, language) }))
    .sort((a, b) => collator.compare(a.name, b.name));
}

/** The region a locale names, `FR` for `fr-FR`; none for a language alone, which would only be a guess. */
export function regionOf(locale: string | undefined): string | undefined {
  if (!locale) return undefined;
  try {
    const region = new Intl.Locale(locale).region;
    return region && COUNTRY.test(region) ? region : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The country chosen before the user picks one: the one of the bank added last, else the region of the user's
 * formats in Wealthfolio, each only where Enable Banking lists banks, else none.
 */
export function initialCountry(
  connections: readonly Pick<Connection, 'aspsp'>[],
  formatLocale: string | undefined,
  available: readonly string[],
): string | undefined {
  const last = connections.at(-1)?.aspsp.country;
  if (last && available.includes(last)) return last;
  const region = regionOf(formatLocale);
  return region && available.includes(region) ? region : undefined;
}

/**
 * The banks of a country, one per name though Enable Banking lists one per kind of sign-in, sorted as the language
 * sorts names, each with the consent length its personal sign-in allows: a new sign-in asks the same length as its
 * renewal will.
 */
export function banksIn(banks: readonly Aspsp[], country: string, language: string): Aspsp[] {
  const ofCountry = banks.filter((b) => b.country === country);
  const names = [...new Set(ofCountry.map((b) => b.name))];
  const collator = new Intl.Collator(language);
  return names
    .sort((a, b) => collator.compare(a, b))
    .map((name) => {
      const maximum = bankConsentMaximum(ofCountry, { name, country });
      return { name, country, ...(maximum !== undefined && { maximum_consent_validity: maximum }) };
    });
}
