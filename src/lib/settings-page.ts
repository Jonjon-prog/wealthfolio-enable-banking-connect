import type { CheckedApplication } from './credentials';
import { calendarDate, dayAt, timeAt } from './formatting';
import { msg, type Message } from './message';
import { isWebAddress } from './navigation';
import { redirectUndeclared } from './setup';

/** Where the saved credentials stand; `loading` until they are read. */
export type CredentialsState = 'loading' | 'unread' | 'empty' | 'unchecked' | 'refused' | 'inactive' | 'ok';

export function credentialsState({
  configured,
  credentialsUnread,
  application,
  refusedAt,
}: {
  configured: boolean | undefined;
  /** The saved credentials could not be read. */
  credentialsUnread?: boolean;
  application: CheckedApplication | undefined;
  refusedAt?: number;
}): CredentialsState {
  if (configured === undefined) return credentialsUnread ? 'unread' : 'loading';
  if (!configured) return 'empty';
  if (refusedAt !== undefined) return 'refused';
  if (!application) return 'unchecked';
  return application.active ? 'ok' : 'inactive';
}

export interface ReturnAddressState {
  /** Wealthfolio's own address on the web, a page the user hosts for an app, or a host that does not say (3.13.1). */
  variant: 'web' | 'relay' | 'unknown';
  /** The saved address: none, the web host's own, or another, which a web install may hold from before. */
  saved: 'none' | 'host' | 'other';
  /** Whether the saved address was declared on the application at the last check, or why that is not known. */
  declared: 'notSaved' | 'unchecked' | 'refused' | 'declared' | 'missing';
}

export function returnAddressState({
  redirectUrl,
  hostRedirectUri,
  credentials,
  application,
}: {
  redirectUrl: string;
  hostRedirectUri: string | undefined;
  credentials: CredentialsState;
  application: CheckedApplication | undefined;
}): ReturnAddressState {
  const declared = !redirectUrl
    ? 'notSaved'
    : credentials === 'refused'
      ? 'refused'
      : !application
        ? 'unchecked'
        : redirectUndeclared(application, redirectUrl)
          ? 'missing'
          : 'declared';
  return {
    variant: !hostRedirectUri ? 'unknown' : isWebAddress(hostRedirectUri) ? 'web' : 'relay',
    saved: !redirectUrl ? 'none' : redirectUrl === hostRedirectUri ? 'host' : 'other',
    declared,
  };
}

/**
 * Whether the saved address may be the mistake when it is not declared: anything but the one Wealthfolio gives, which
 * is only wrong without https, as Enable Banking asks for it.
 */
export const addressCorrectable = (redirectUrl: string, hostRedirectUri: string | undefined) =>
  redirectUrl !== hostRedirectUri || !/^https:/i.test(redirectUrl);

/** When Enable Banking last accepted the saved credentials. An older version kept the day of the check alone. */
export const checkedNote = ({ checkedAt, checkedOn }: CheckedApplication): Message =>
  checkedAt === undefined
    ? msg('settings.checkedOn', { date: calendarDate(checkedOn) })
    : msg('settings.checkedAt', { date: dayAt(checkedAt), time: timeAt(checkedAt) });

export const refusedNote = (at: number): Message => msg('settings.refusedAt', { date: dayAt(at), time: timeAt(at) });
