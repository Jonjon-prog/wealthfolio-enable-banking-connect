import { consentEnded } from './bank';
import { isSyncing, type Connection, type LinkedAccount, type StoredFailure } from './state';
import { syncable, type AccountOutcome } from './sync';

/*
 * How each account stands while a sync the user asked for runs, for the overview alone. It is held in memory until the
 * sync ends, and never stored: the list gets every result at once, once the sync is over.
 */

export type AccountProgress =
  | { state: 'waiting' }
  | { state: 'running' }
  | { state: 'done'; imported: number }
  | { state: 'failed'; failure: StoredFailure };

/** `run`: the sync it belongs to, as the accounts of a bank just linked may sync while another sync goes on. */
interface ProgressLine {
  run: number;
  sessionId: string;
  uid: string;
  accountId: string;
  progress: AccountProgress;
}
export type SyncProgress = readonly ProgressLine[];

export const NO_PROGRESS: SyncProgress = [];

export const withoutRun = (lines: SyncProgress, run: number): SyncProgress => lines.filter((l) => l.run !== run);

/**
 * The accounts the sync `run` asks for, each waiting for its turn, in place of those it had. Not those of a consent
 * that has ended: the sync fails them all at once, and their bank tells it.
 */
export function startedRun(
  lines: SyncProgress,
  run: number,
  connections: readonly Connection[],
  now: number,
  only?: string,
): SyncProgress {
  const started = connections
    .filter((c) => !consentEnded(c, now))
    .flatMap((c) =>
      syncable(c, only).map(({ uid, accountId }): ProgressLine => ({
        run,
        sessionId: c.sessionId,
        uid,
        accountId,
        progress: { state: 'waiting' },
      })),
    );
  return [...withoutRun(lines, run), ...started];
}

/** How an account of the sync `run` stands now; nothing for one whose Wealthfolio account went meanwhile. */
export const marked = (
  lines: SyncProgress,
  run: number,
  uid: string,
  progress: AccountProgress | undefined,
): SyncProgress => lines.flatMap((l) => (l.run !== run || l.uid !== uid ? [l] : progress ? [{ ...l, progress }] : []));

export const outcomeProgress = ({ result }: AccountOutcome): AccountProgress =>
  'failure' in result ? { state: 'failed', failure: result.failure } : { state: 'done', imported: result.imported };

/**
 * How the account stands in a sync under way, if it is part of one; in the one started last when two ask for it. The
 * list may have changed since the sync started: an account paused, archived or linked elsewhere meanwhile shows what it
 * is now.
 */
export function progressOf(
  lines: SyncProgress,
  { sessionId }: Connection,
  account: LinkedAccount,
): AccountProgress | undefined {
  if (!isSyncing(account)) return undefined;
  const { uid, accountId } = account;
  return lines
    .filter((l) => l.sessionId === sessionId && l.uid === uid && l.accountId === accountId)
    .reduce<ProgressLine | undefined>((last, l) => (last && last.run > l.run ? last : l), undefined)?.progress;
}

/** How many of the accounts syncing are done, a failure included, among those the list still holds. */
export function progressCount(
  lines: SyncProgress,
  connections: readonly Connection[],
): { done: number; total: number } {
  const shown = connections.flatMap((c) => c.accounts.flatMap((a) => progressOf(lines, c, a) ?? []));
  return { done: shown.filter((p) => p.state === 'done' || p.state === 'failed').length, total: shown.length };
}
