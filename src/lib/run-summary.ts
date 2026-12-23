import { accountTitle } from './accounts';
import type { FailureCause } from './api-problem';
import type { NewLogEntry } from './log';
import { andList, inLines, msg, type Message } from './message';
import { sentences } from './overview';
import { accountState, type AccountResult, type Connection, type LinkedAccount } from './state';
import { refusedCount, type AccountOutcome } from './sync';

export interface RunTotals {
  imported: number;
  duplicates: number;
  limited: boolean;
}

/** A sync that ended: what it did for each account it tried, on the banks as it read them. */
export interface Run {
  kind: 'auto' | 'manual';
  totals: RunTotals;
  connections: Connection[];
  outcomes: AccountOutcome[];
  /** Wealthfolio account names by id, to name an account as its line on the overview does. */
  names: ReadonlyMap<string, string>;
}

const failedFor = (result: AccountResult): FailureCause | undefined =>
  'failure' in result ? result.failure.cause : undefined;

/** One cause that stopped every account it tried, when that cause stops every bank: told once, not per bank. */
function everyBankStopped(outcomes: AccountOutcome[]): Message | undefined {
  const causes = new Set(outcomes.map((o) => failedFor(o.result)));
  if (causes.size !== 1) return undefined;
  if (causes.has('credentials')) return msg('log.credentialsRefused');
  if (causes.has('hostNotApproved')) return msg('log.hostNotApproved');
  if (causes.has('unreachable')) return msg('log.unreachable');
  return undefined;
}

/** What Wealthfolio refused of those accounts, if anything. */
function refusedNote(outcomes: readonly AccountOutcome[]): Message | undefined {
  const count = refusedCount(outcomes);
  return count ? msg('sync.refused', { count }) : undefined;
}

/** One line for each bank the sync tried: the accounts it could not sync, and what each other one brought. */
function bankLine(connection: Connection, outcomes: AccountOutcome[], names: ReadonlyMap<string, string>) {
  const tried = connection.accounts.flatMap((account) => {
    const outcome = outcomes.find((o) => o.sessionId === connection.sessionId && o.uid === account.uid);
    return outcome ? [{ account, result: outcome.result, outcome }] : [];
  });
  if (!tried.length) return [];
  const bank = connection.aspsp.name;
  const name = (account: LinkedAccount) => accountTitle(account, connection.accounts, names);
  const failed = tried.filter(({ result }) => 'failure' in result);
  const synced = tried.flatMap(({ account, result, outcome }) =>
    'imported' in result ? [{ account, imported: result.imported, refused: refusedNote([outcome]) }] : [],
  );
  if (!failed.length) {
    const count = synced.reduce((sum, s) => sum + s.imported, 0);
    return [sentences(msg('log.bankNew', { bank, count }), refusedNote(tried.map((t) => t.outcome)))];
  }
  const notSynced = msg('log.bankNotSynced', {
    bank,
    count: failed.length,
    accounts: andList(failed.map((f) => name(f.account))),
  });
  if (synced.length) {
    return [
      sentences(
        notSynced,
        ...synced.flatMap((s) => [msg('log.accountNew', { account: name(s.account), count: s.imported }), s.refused]),
      ),
    ];
  }
  // Said of the whole bank only when the sync tried each account it syncs: a sync of one account names it.
  const syncing = connection.accounts.filter((a) => accountState(a) === 'linked' && a.syncEnabled !== false);
  return [failed.length >= syncing.length ? msg('log.bankNoneSynced', { bank }) : notSynced];
}

/**
 * The log entry of a sync: its counts when every account it tried synced, after what Wealthfolio refused; else, under
 * a title that says it failed, each bank on its own line, naming the accounts it could not sync and what the others
 * brought.
 */
export function summarizeRun({
  kind,
  totals,
  connections,
  outcomes,
  names,
}: Run): Pick<NewLogEntry, 'ok'> & { title: Message; detail: Message } {
  const ok = outcomes.every((o) => !failedFor(o.result));
  if (!ok) {
    return {
      ok,
      title: kind === 'auto' ? msg('log.autoSyncFailed') : msg('log.manualSyncFailed'),
      detail:
        everyBankStopped(outcomes) ??
        msg('log.byBank', { banks: inLines(connections.flatMap((c) => bankLine(c, outcomes, names))) }),
    };
  }
  const counts = { imported: totals.imported, duplicates: totals.duplicates };
  const detail = totals.limited ? msg('log.countsLimited', counts) : msg('log.counts', counts);
  const refused = refusedNote(outcomes);
  return {
    ok,
    title: kind === 'auto' ? msg('log.autoSync') : msg('log.manualSync'),
    // The refusal first: the counts end without a period.
    detail: refused ? sentences(refused, detail) : detail,
  };
}
