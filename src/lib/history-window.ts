import { isSynced } from './setup';
import type { Connection, LinkedAccount } from './state';
import { syncable } from './sync';

/*
 * Many banks give the whole history only for about an hour after the user signed in to them, then the last 90 days
 * (Enable Banking's FAQ, "Why is only 90 days of transactions history available?"). The API tells neither when that
 * hour ends nor that a history was cut that way, so it can only be said before the first import.
 */

const FULL_HISTORY_MS = 3_600_000;
const ALWAYS_GIVEN_MS = 90 * 86_400_000;

const reachesBack = ({ importFrom }: LinkedAccount, now: number) =>
  importFrom === undefined || Date.parse(importFrom) < now - ALWAYS_GIVEN_MS;

/**
 * Whether an account still to import for the first time would lose the transactions older than 90 days. `again`: one
 * that synced is to import too.
 */
export const historyAtStake = (
  connections: readonly Connection[],
  now: number,
  again: (connection: Connection, account: LinkedAccount) => boolean = () => false,
): boolean => connections.some((c) => syncable(c).some((a) => (!isSynced(a) || again(c, a)) && reachesBack(a, now)));

/** Whether one of them was connected less than an hour ago, so that its whole history can still come. */
export const fullHistoryOpen = (connections: readonly Connection[], now: number): boolean =>
  historyAtStake(
    connections.filter((c) => now - Date.parse(c.consentStart ?? '') < FULL_HISTORY_MS),
    now,
  );
