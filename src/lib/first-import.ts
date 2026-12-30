import { accountTitle, accountWithCurrency } from './accounts';
import type { FailureCause } from './api-problem';
import { renewalMatches, sameBank, successor } from './bank';
import type { HostStatus } from './host-approval';
import { isEarlier } from './import-start';
import { andList, msg, type ListParam, type Message, type Wording } from './message';
import {
  apiAnswer,
  CAUSE_ORDER,
  everyBank,
  everyBankFailure,
  leftOutNote,
  LINE_REASONS,
  sentences,
  type BandCause,
  type EveryBankCause,
  type FailureAction,
} from './overview';
import { isSynced } from './setup';
import { linkedBanks } from './setup-guide';
import { spendingCanTrack, type SpendingContextLike } from './spending-check';
import {
  accountState,
  takesImports,
  type Connection,
  type LeftOut,
  type LinkedAccount,
  type StoredFailure,
} from './state';
import { syncable } from './sync';

/*
 * The setup guide's import, account by account, and what its step says before, while and after it runs. It is kept in
 * memory until the user leaves the guide: the stored list says that an account synced, not what this import brought.
 */

/** Why an account was not imported: a sync's failure, or credentials missing before any sync. */
export type ImportFailure = StoredFailure | { cause: 'noCredentials' };

export type ImportProgress =
  | { state: 'waiting' }
  | { state: 'running' }
  /** `limited`: the bank gave less than the whole history, and what is missing would have been imported. */
  | ({ state: 'done'; imported: number; duplicates: number; limited?: true } & LeftOut)
  | { state: 'failed'; failure: ImportFailure };

export interface ImportLine {
  sessionId: string;
  /** Its bank when the import read it, to know the account again on the session of a renewal. */
  connection: Connection;
  uid: string;
  /** The Wealthfolio account it feeds. */
  accountId: string;
  bank: string;
  /** The bank account, as its bank gives it. */
  account: Wording;
  importFrom?: string;
  progress: ImportProgress;
}

/** `ready`: not started, or left by Back after a failure, which keeps what was imported. */
export interface FirstImport {
  stage: 'ready' | 'running' | 'over';
  lines: ImportLine[];
  /** When the last try ended. */
  endedAt?: number;
}

/**
 * The import start each linked account was last imported from, for all a guide reopened knows: the one it had when the
 * guide opened, or the latest one before its first sync, then the one the guide's own import used. A sync that ends
 * meanwhile changes nothing, as it may have started before the start moved: at worst, the guide asks the bank once
 * more.
 */
export type ImportedStarts = ReadonlyMap<string, string | undefined>;
export const NO_STARTS: ImportedStarts = new Map();

const startKey = (sessionId: string, uid: string) => `${sessionId}:${uid}`;

/** What they become as the bank list goes from `before` to `after`, on the session of a renewal included. */
export function importedStarts(
  held: ImportedStarts,
  before: readonly Connection[],
  after: readonly Connection[],
): ImportedStarts {
  const next = new Map<string, string | undefined>();
  for (const c of after) {
    const old =
      before.find((b) => b.sessionId === c.sessionId) ??
      before.find((b) => sameBank(b.aspsp, c.aspsp) && !after.some((a) => a.sessionId === b.sessionId));
    const renewed = old && old.sessionId !== c.sessionId ? renewalMatches(old.accounts, c.accounts) : undefined;
    for (const a of c.accounts) {
      if (accountState(a) !== 'linked') continue;
      const prior = renewed ? renewed.get(a) : old?.accounts.find(({ uid }) => uid === a.uid);
      const key = old && prior && prior.accountId === a.accountId && startKey(old.sessionId, prior.uid);
      const from = key && held.has(key) ? held.get(key) : a.importFrom;
      // Until it synced, whichever start its first sync used is unknown: the latest one misses the most.
      const moved =
        prior && !isSynced(prior) && a.importFrom !== undefined && (from === undefined || a.importFrom > from);
      next.set(startKey(c.sessionId, a.uid), moved ? a.importFrom : from);
    }
  }
  return next;
}

/** The guide's import brought the account of `line`, from the start it had then. */
export const startImported = (held: ImportedStarts, line: ImportLine): ImportedStarts =>
  new Map(held).set(startKey(line.sessionId, line.uid), line.importFrom);

/** Whether an account that synced starts earlier now: what lies between was never imported. */
export function startsEarlier(starts: ImportedStarts, c: Connection, a: LinkedAccount): boolean {
  return isSynced(a) && isEarlier(a.importFrom, starts.get(startKey(c.sessionId, a.uid)));
}

/**
 * The accounts to import, bank by bank. One an earlier try imported (`before`) keeps its count, with the start it was
 * imported from, and is not asked for again, so the totals add up, even on the session of a renewal, unless it feeds
 * another account or starts earlier since. `reopened`: the guide is gone through again, and what synced before is not
 * asked for either, unless its start moved back since (`starts`).
 */
export function importLines(
  connections: readonly Connection[],
  before: readonly ImportLine[] = [],
  { reopened = false, starts = NO_STARTS }: { reopened?: boolean; starts?: ImportedStarts } = {},
): ImportLine[] {
  const imported = before
    .filter((l) => l.progress.state === 'done')
    .map((line) => {
      if (connections.some((c) => c.sessionId === line.sessionId)) {
        return { line, sessionId: line.sessionId, uid: line.uid };
      }
      const { connection, account } = successor([...connections], line.connection, line.uid);
      return { line, sessionId: connection?.sessionId, uid: account?.uid };
    });
  return connections.flatMap((c) =>
    syncable(c).flatMap((a) => {
      const line = imported.find(({ sessionId, uid }) => sessionId === c.sessionId && uid === a.uid)?.line;
      const kept = line?.accountId === a.accountId && !isEarlier(a.importFrom, line.importFrom) ? line : undefined;
      if (reopened && !kept && isSynced(a) && !startsEarlier(starts, c, a)) return [];
      const { importFrom } = kept ?? a;
      return {
        sessionId: c.sessionId,
        connection: c,
        uid: a.uid,
        accountId: a.accountId,
        bank: c.aspsp.name,
        account: accountWithCurrency(a, c.accounts),
        ...(importFrom !== undefined && { importFrom }),
        progress: kept?.progress ?? { state: 'waiting' },
      };
    }),
  );
}

/** Whether an import asked for every account a sync would. */
export const coversEvery = (lines: readonly ImportLine[], connections: readonly Connection[]): boolean =>
  connections.every((c) => syncable(c).every((a) => lines.some((l) => l.sessionId === c.sessionId && l.uid === a.uid)));

/**
 * The linked accounts that never synced: the ones an import would ask for, with their banks, and the paused ones. One
 * whose start moved back is to import too, but paused, it is left alone.
 */
export interface LeftToImport {
  ready: number;
  paused: number;
  banks: string[];
}

const neverSynced = ({ accounts }: Connection) => accounts.filter((a) => takesImports(a) && !isSynced(a));

/** The linked accounts whose Wealthfolio account is archived or not found, which no import goes into, if any. */
export function outNote(connections: readonly Connection[]): Message | undefined {
  const count = connections.flatMap((c) => c.accounts).filter((a) => a.accountId && !takesImports(a)).length;
  return count ? msg('guide.import.out', { count }) : undefined;
}

export function leftToImport(connections: readonly Connection[], starts: ImportedStarts = NO_STARTS): LeftToImport {
  const ready = connections.map((c) => syncable(c).filter((a) => !isSynced(a) || startsEarlier(starts, c, a)).length);
  const paused = connections.flatMap(neverSynced).filter((a) => a.syncEnabled === false).length;
  const count = ready.reduce((sum, n) => sum + n, 0);
  return { ready: count, paused, banks: connections.flatMap((c, i) => (ready[i] ? [c.aspsp.name] : [])) };
}

/**
 * Step 4 of a guide reopened, before any import: the accounts to import (`ready`), only paused ones (`paused`), which
 * the user may have wanted so, or none (`none`), with nothing to ask of a bank.
 */
export function reopenedImport(
  connections: readonly Connection[],
  starts?: ImportedStarts,
): {
  kind: 'ready' | 'paused' | 'none';
  title: Message;
  intro: Message;
} {
  const { ready, paused, banks } = leftToImport(connections, starts);
  const waiting = paused ? msg('guide.import.neverSynced', { count: paused }) : undefined;
  const out = outNote(connections);
  if (ready) {
    const intro = sentences(msg('guide.import.left', { count: ready, banks: andList(banks) }), waiting, out);
    return { kind: 'ready', title: msg('guide.titles.import'), intro };
  }
  if (waiting) return { kind: 'paused', title: msg('guide.import.nothingNow'), intro: sentences(waiting, out) };
  const count = connections.flatMap((c) => c.accounts).filter(takesImports).length;
  if (!count && out) return { kind: 'none', title: msg('guide.import.nothingNow'), intro: out };
  return {
    kind: 'none',
    title: msg('guide.import.allDone'),
    intro: sentences(msg('guide.import.allSynced', { count }), out),
  };
}

/**
 * Lifts the pause of the linked accounts that never synced, only while none is ready to import: another tab may have
 * resumed the one the user wants. An account that synced keeps its pause.
 */
export function resumeLeft(connections: Connection[], starts?: ImportedStarts): Connection[] {
  const { ready, paused } = leftToImport(connections, starts);
  if (ready || !paused) return connections;
  return connections.map((c) => {
    const left = neverSynced(c);
    return { ...c, accounts: c.accounts.map((a) => (left.includes(a) ? { ...a, syncEnabled: true } : a)) };
  });
}

export const importedTotal = (lines: readonly ImportLine[]): number =>
  lines.reduce((sum, { progress }) => sum + (progress.state === 'done' ? progress.imported : 0), 0);

/** Every account is imported: the step is done. */
export const importOver = (lines: readonly ImportLine[]): boolean => lines.every((l) => l.progress.state === 'done');

/** Whether the bank kept back transactions that one of the accounts imported would have brought. */
export const historyLimited = (lines: readonly ImportLine[]): boolean =>
  lines.some(({ progress }) => progress.state === 'done' && progress.limited === true);

const limitedNote = (lines: readonly ImportLine[]) => (historyLimited(lines) ? msg('guide.import.limited') : undefined);

/** What the import left out of the accounts imported, if anything. */
export const importLeftOut = (lines: readonly ImportLine[]): Message | undefined =>
  leftOutNote(lines.flatMap(({ progress }) => (progress.state === 'done' ? [progress] : [])));

const bankNames = (lines: readonly ImportLine[]) => andList([...new Set(lines.map((l) => l.bank))]);

/** Why an import that went well brought nothing, and what comes next. */
export function nothingImported(lines: readonly ImportLine[]): Message {
  const known = lines.some(({ progress }) => progress.state === 'done' && progress.duplicates > 0);
  const since = lines.some((l) => l.importFrom !== undefined);
  return sentences(
    importLeftOut(lines) ??
      (known
        ? msg('guide.import.allKnown')
        : since
          ? msg('guide.import.nothingSince', { banks: bankNames(lines) })
          : msg('guide.import.nothing', { banks: bankNames(lines) })),
    limitedNote(lines),
    msg('guide.import.next', { count: lines.length }),
  );
}

const CAUSE_SENTENCES: Record<Exclude<FailureCause, EveryBankCause>, (accounts: ListParam) => Message> = {
  bank: (accounts) => msg('guide.import.failed.bank', { accounts }),
  consent: (accounts) => msg('guide.import.failed.consent', { accounts }),
  rateLimit: (accounts) => msg('guide.import.failed.rateLimit', { accounts }),
  unavailable: (accounts) => msg('guide.import.failed.unavailable', { accounts }),
  period: (accounts) => msg('guide.import.failed.period', { accounts }),
  rejected: (accounts) => msg('guide.import.failed.rejected', { accounts }),
  other: (accounts) => msg('guide.import.failed.other', { accounts }),
};

type FailedLine = ImportLine & { progress: { state: 'failed' } };
const isFailed = (line: ImportLine): line is FailedLine => line.progress.state === 'failed';

/** The accounts of one cause, by bank: "Demo Bank (JANE DOE · EUR)". */
function byBank(lines: readonly FailedLine[]) {
  const banks = new Map<string, FailedLine[]>();
  for (const line of lines) banks.set(line.sessionId, [...(banks.get(line.sessionId) ?? []), line]);
  return andList(
    [...banks.values()].map((ofBank) =>
      msg('errors.bankAccounts', { bank: ofBank[0].bank, accounts: andList(ofBank.map((l) => l.account)) }),
    ),
  );
}

export interface ImportFailureView {
  title: Message;
  sentence: Message;
  /** Each different answer of Enable Banking. */
  details: Message[];
  /** Whether trying again may be enough for one of the accounts. */
  retry: boolean;
  /** What to do first, where trying again is not enough; with `retry`, only where it may not be. */
  fix?: Exclude<FailureAction, { kind: 'retry' }>;
}

const ORDER: readonly BandCause[] = ['noCredentials', ...CAUSE_ORDER];
/** Causes a new try cannot get past before the user acts. */
const TO_FIX: readonly BandCause[] = ['noCredentials', 'credentials', 'hostNotApproved'];

/**
 * What the step says of the accounts not imported, if any. A cause that stops every bank takes the title, as on the
 * overview's band; the others are told one sentence each, with their accounts. Then what became of the rest.
 * `listed`: the sessions the list holds, as a consent renewed or removed in another tab meanwhile is no longer one to
 * renew: a new try reads the list again.
 */
export function importFailure(
  lines: readonly ImportLine[],
  apiHost: HostStatus | undefined,
  listed: readonly string[],
): ImportFailureView | undefined {
  const failed = lines.filter(isFailed);
  if (!failed.length) return undefined;
  const causeOf = (line: FailedLine): BandCause => line.progress.failure.cause;
  const causes = ORDER.filter((cause) => failed.some((l) => causeOf(l) === cause));
  const [first] = causes;
  const everywhere = everyBank(first) ? everyBankFailure(first, apiHost) : undefined;

  const told = causes.flatMap((cause) =>
    everyBank(cause) ? [] : [CAUSE_SENTENCES[cause](byBank(failed.filter((l) => causeOf(l) === cause)))],
  );
  const imported = lines.length - failed.length;
  const rest = imported
    ? msg('guide.import.failed.othersImported', { count: imported })
    : msg('guide.import.failed.stillLinked', { count: lines.length });
  const [opening, ...others] = [...(everywhere ? [everywhere.sentence] : []), ...told, rest];

  const answers = failed.flatMap(({ progress: { failure } }) =>
    failure.cause === 'noCredentials' ? [] : (apiAnswer(failure) ?? []),
  );
  const toRenew = (l: FailedLine) => causeOf(l) === 'consent' && listed.includes(l.sessionId);
  const consent = failed.find(toRenew);
  const action: FailureAction | undefined =
    everywhere?.action ?? (consent ? { kind: 'renew', sessionId: consent.sessionId } : undefined);
  return {
    title: everywhere?.title ?? msg('guide.import.failed.title', { count: failed.length }),
    sentence: sentences(opening, ...others, importLeftOut(lines), limitedNote(lines)),
    details: [...new Map(answers.map((m) => [JSON.stringify(m), m])).values()],
    retry: failed.some((l) => !TO_FIX.includes(causeOf(l)) && !toRenew(l)),
    ...(action && action.kind !== 'retry' && { fix: action }),
  };
}

/** Why an account was not imported, on its line; only that it was not when the title tells the cause. */
export const lineReason = ({ cause }: ImportFailure): Message =>
  everyBank(cause) ? msg('guide.import.failed.line') : LINE_REASONS[cause];

export interface SpendingRow {
  accountId: string;
  title: Wording;
  tracked: boolean;
}

/**
 * Whether Wealthfolio's Spending tracks each linked account it can track, by the name Spending lists it under, and what
 * to know of those it does not. Nothing while its settings are unknown.
 */
export function spendingRows(
  context: SpendingContextLike | null | undefined,
  connections: readonly Connection[],
  names: ReadonlyMap<string, string>,
  wealthfolio: ReadonlyArray<{ id: string; accountType: string }>,
): { rows: SpendingRow[]; note?: Message } | undefined {
  if (!context) return undefined;
  const types = new Map(wealthfolio.map((a) => [a.id, a.accountType]));
  const rows = new Map<string, SpendingRow>();
  for (const { accounts } of linkedBanks(connections)) {
    for (const a of accounts) {
      if (!takesImports(a) || !a.accountId || rows.has(a.accountId)) continue;
      if (!spendingCanTrack(types.get(a.accountId))) continue;
      const tracked = context.enabled && context.accountIds.includes(a.accountId);
      rows.set(a.accountId, { accountId: a.accountId, title: accountTitle(a, accounts, names), tracked });
    }
  }
  if (!rows.size) return undefined;
  const list = [...rows.values()];
  if (list.every((r) => r.tracked)) return { rows: list };
  return { rows: list, note: context.enabled ? msg('guide.import.spendingNote') : msg('spending.disabledHere') };
}
