import type { Aspsp, SessionDetails } from './client';
import type { Connection } from './state';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const DEFAULT_DAYS = 90;

/**
 * Consent end date: the bank's stated maximum (seconds), else 90 days. Enable Banking refuses a date past "now" +
 * maximum on its clock (422) rather than shortening it, so the date stays an hour under, in case this clock is
 * ahead. Less than a day short, it still counts as the whole maximum in days.
 */
export function consentValidUntil(bankMaxSeconds: number | undefined, now: number): Date {
  if (!bankMaxSeconds || bankMaxSeconds < 0) return new Date(now + DEFAULT_DAYS * DAY_MS);
  const maximum = bankMaxSeconds * 1000;
  return new Date(now + maximum - Math.min(HOUR_MS, maximum / 24));
}

/** The days of consent a sign-in asks the bank, as `consentValidUntil` asks them, for the user to read. */
export const consentDays = (bankMaxSeconds: number | undefined) =>
  !bankMaxSeconds || bankMaxSeconds < 0 ? DEFAULT_DAYS : Math.round(bankMaxSeconds / 86_400);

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

// A date and a time: `Date.parse` alone takes a bare number or a day without a time zone.
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function isoDateTime(value: unknown): string | undefined {
  if (typeof value !== 'string' || !DATE_TIME.test(value)) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

/** When a consent started: when the user authorized its session, else when the session was created. */
export function sessionStart({ authorized, created }: SessionDetails): string | undefined {
  return isoDateTime(authorized) ?? isoDateTime(created);
}

/** Whether to ask Enable Banking when a listed consent started: its start is unknown and it has not ended. */
export const awaitsConsentStart = (connection: Connection, now: number) =>
  !connection.consentStart && Date.parse(connection.validUntil) > now;

/**
 * Records when the consent of `sessionId` started, if the list still holds it and nobody recorded it meanwhile;
 * else returns the list as it is.
 */
export function withConsentStart(connections: Connection[], sessionId: string, start: string): Connection[] {
  if (!connections.some((c) => c.sessionId === sessionId && !c.consentStart)) return connections;
  return connections.map((c) => (c.sessionId === sessionId ? { ...c, consentStart: start } : c));
}
