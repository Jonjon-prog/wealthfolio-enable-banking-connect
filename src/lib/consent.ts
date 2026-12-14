import type { Aspsp } from './client';

const DAY_MS = 86_400_000;

/** Consent end date: the preferred length, capped at the bank's stated maximum (seconds). */
export function consentValidUntil(bankMaxSeconds: number | undefined, now: number, preferredDays = 90): Date {
  const maxDays = bankMaxSeconds && bankMaxSeconds > 0 ? bankMaxSeconds / 86_400 : Infinity;
  return new Date(now + Math.min(preferredDays, maxDays) * DAY_MS);
}

/**
 * The maximum consent length (seconds) Enable Banking lists for a bank, found by its exact name and country,
 * which identify a bank there. Only an entry for a personal sign-in counts, since that is what the addon asks
 * for. Should several entries still match, the shortest wins: a request never exceeds any of them.
 */
export function bankConsentMaximum(banks: readonly Aspsp[], bank: Pick<Aspsp, 'name' | 'country'>): number | undefined {
  const maximums = banks
    .filter((b) => b.name === bank.name && b.country === bank.country)
    .filter((b) => !b.psu_types || b.psu_types.includes('personal'))
    .map((b) => b.maximum_consent_validity)
    .filter((seconds): seconds is number => seconds !== undefined && seconds > 0);
  return maximums.length > 0 ? Math.min(...maximums) : undefined;
}
