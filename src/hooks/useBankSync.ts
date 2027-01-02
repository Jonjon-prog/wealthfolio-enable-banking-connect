import type { Account, AddonContext } from '@wealthfolio/addon-sdk';
import { useLocalizationSettings } from '@wealthfolio/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { NEW_ACCOUNT, type AccountSettings, type ShownSettings } from '../lib/account-draft';
import { saveOver, type AccountPatch } from '../lib/account-save';
import { accountTitle, buildAccountPayload } from '../lib/accounts';
import { apiProblem, sessionUnknown } from '../lib/api-problem';
import { createClient, createSyncDeps } from '../lib/api-deps';
import { parseCallback, searchFromPasted, type Grant, type Refusal } from '../lib/auth-callback';
import { bankRefusal, type AuthNote } from '../lib/auth-refusal';
import {
  answerLanding,
  arrivalNote,
  arrivalNow,
  arrivalOf,
  initialFlow,
  linkedArrival,
  stopTitle,
  waitingSignIns,
  type Arrival,
  type AuthStatus,
  type Flow,
  type SignInArrival,
  type FlowBank,
  type Landing,
  type Screen,
  type StopFlow,
  type View,
} from '../lib/bank-flow';
import {
  defaultBankColor,
  goneNotice,
  removeConnection,
  renewConnection,
  sameBank,
  setBankColor,
  successor,
  resumeAll,
  updateAccount,
} from '../lib/bank';
import { closedAll, closedTo, dialogOn, sameDialog, type Dialog } from '../lib/dialog';
import { ApiError, type Aspsp, type Session } from '../lib/client';
import {
  awaitsConsentStart,
  bankConsentMaximum,
  consentValidUntil,
  sessionStart,
  withConsentStart,
} from '../lib/consent';
import {
  checkCredentials,
  clearRefusal,
  credentialsRefusedAt,
  loadApplication,
  loadRefusal,
  ReplacedMeanwhileError,
  replacedApplication,
  saveApplication,
  saveRefusal,
  storeCredentials,
  type CheckedApplication,
  type CredentialDeps,
  type CredentialsRefusal,
  type NewCredentials,
  type SavedApplication,
} from '../lib/credentials';
import { importedRef } from '../lib/record-id';
import { correctAlone, linkOf, type Link, type OtherSide, type RestoreOutcome } from '../lib/entry-correct';
import type { AloneOutcome } from '../lib/entry-detail';
import { checkAlone, importAlone, type EntryCheck } from '../lib/entry-import';
import type { EntryItem } from '../lib/entry-list';
import { importStartSuggestion, type ImportStart } from '../lib/import-start';
import {
  hostAccountsApi,
  linkedAccountIds,
  readHostAccounts,
  resumed,
  sameAbsent,
  unseen,
  withAbsent,
  type HostAccounts,
} from '../lib/host-accounts';
import { API_HOST, approvedHostsOnce, hostStatus, type HostApprovals } from '../lib/host-approval';
import { signJwt } from '../lib/jwt';
import { countAsAutoRun, watchAutoSync } from '../lib/auto-sync';
import { appendLog, loadLog, watchLog, type LogEntry, type NewLogEntry } from '../lib/log';
import { summarizeRun, type Run } from '../lib/run-summary';
import { AddonError, andList, msg, wordingOf, type Message, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { hostNavigation, openAuthPage, readHostRedirectUri, returnMode, type ReturnMode } from '../lib/navigation';
import {
  answerSpent,
  cancelPending,
  consumePending,
  dropPending,
  listPending,
  peekPending,
  refusedFor,
  saveConnected,
  savePending,
  saveRefused,
  settlePending,
  SignInEndedError,
  SIGN_IN_STOPPED,
  wasCanceled,
  wasConnected,
  type PendingAspsp,
  type PendingSignIn,
} from '../lib/pending';
import {
  closeSession,
  closeUnclosed,
  closingError,
  closingProblem,
  consentOver,
  dropUnclosed,
  keepUnclosed,
  listUnclosed,
  shownUnclosed,
  type UnclosedConsent,
} from '../lib/unclosed-consents';
import {
  coversEvery,
  importedStarts,
  importLines,
  NO_STARTS,
  resumeLeft,
  type FirstImport,
  type ImportFailure,
  type ImportProgress,
  startImported,
  type ImportedStarts,
} from '../lib/first-import';
import { hasSynced } from '../lib/setup';
import { signInLanguage } from '../lib/sign-in-language';
import {
  guideNext,
  guideOver,
  guideScreen,
  keepSetupDone,
  linkedBanks,
  loadSetupDone,
  type GuideScreen,
} from '../lib/setup-guide';
import { guideEnding } from '../lib/setup-end';
import { awaitsHashes, HASHES_WAIT_MS, isReadable, sessionAccounts, withAccountHashes } from '../lib/session-accounts';
import { DEFAULT_SETTINGS, loadSettings, patchSettings, type Settings } from '../lib/settings';
import { spendingWarning, type SpendingContextLike } from '../lib/spending-check';
import {
  loadConnections,
  refreshConnections,
  updateConnections,
  watchConnections,
  type Connection,
} from '../lib/state';
import { recentBankTexts } from '../lib/rewrite-preview';
import {
  failureLine,
  failureMessages,
  leftOutLine,
  recordSyncs,
  refusedBank,
  storedFailure,
  syncConnection,
  unexplained,
  type AccountFailure,
  type AccountOutcome,
  type SyncDeps,
  type SyncResult,
} from '../lib/sync';
import {
  marked,
  NO_PROGRESS,
  outcomeProgress,
  startedRun,
  withoutRun,
  type AccountProgress,
  type SyncProgress,
} from '../lib/sync-progress';
import { APP_ID_SECRET, MissingCredentialsError, PRIVATE_KEY_SECRET } from '../lib/token';
import { useEntryList } from './useEntryList';

const REDIRECT_KEY = 'eb-redirect-url';
const LAST_AUTO_KEY = 'eb-last-auto-sync';
const RECENT_DAYS = 30;
const DAY_MS = 86_400_000;
// Once the user is back, how long a tab still showing a sign-in watches for another tab to finish it.
const RECHECK_MS = 2_000;
const RECHECKS = 15;
// The last request about each listed session since the addon loaded: one, whatever came of it, so a list read again or
// a reopened addon does not ask again, then one more for each try of a renewal that still misses a hash.
const sessionReads = new Map<string, Promise<void>>();

export type { Arrival, AuthStatus, Dialog, Flow, FlowBank, View };
/** The two pages of a bank sign-in: a sign-in belongs to the one it started on. */
type FlowPage = 'add' | 'renew';
const NONE = new Set<string>();
const NO_HOST: HostAccounts<Account> = { accounts: [], absent: new Map() };
/**
 * What became of a change: made, not made since another tab renewed or removed the bank first (`gone`) or since the
 * account changed after the screen showed it (`changed`), or failed.
 */
export type ChangeOutcome = 'saved' | 'gone' | 'changed' | 'failed';
/** A choice on a bank account: what to save, and the settings the screen showed when the user made it. */
export interface AccountChoice {
  uid: string;
  /** `name`: of the Wealthfolio account to create, for `NEW_ACCOUNT`. */
  patch: AccountPatch & { name?: string };
  shown: ShownSettings;
}
/** What saving several choices came to: where it stopped, and what each account written now holds. */
export interface LinkOutcome {
  outcome: ChangeOutcome;
  /** The account it stopped at. */
  uid?: string;
  /** Once `changed`: the other accounts whose choice was not saved either. */
  others?: readonly string[];
  written: Readonly<Record<string, AccountSettings>>;
}
/** An application Enable Banking accepted, and the saved one it would replace, for the user to confirm. */
export interface OtherApplication {
  application: CheckedApplication;
  replaces: SavedApplication;
}
/** What saving new credentials came to: nothing is written for a problem, nor before another application is confirmed. */
export type SaveOutcome = 'saved' | { problem: Wording } | { other: OtherApplication };
export interface AccountStats {
  imported: number;
  recent: number;
}
/** A sign-in started here. Its attempt is counted once the return address is known. */
interface StartedSignIn {
  bank: { name: string; country: string };
  attempt?: number;
  /** The page it started on, until it shows there. */
  startingOn?: FlowPage;
  /** The answer of another bank took it off the screen: no page shows it any more, so the overview tells it. */
  offScreen?: boolean;
}

/** Whether the latest sign-in started on `page` is still starting: once ready, it shows there. */
const startingOn = (page: View, started: Map<string, StartedSignIn>, latest: number) =>
  [...started.values()].some((s) => s.startingOn === page && (s.attempt === undefined || s.attempt === latest));

/** Focus and visibility come together on a return: the second finds the read of the first under way. */
const once = <A extends unknown[]>(read: (...args: A) => Promise<void>) => {
  let reading = false;
  return async (...args: A) => {
    if (reading) return;
    reading = true;
    try {
      await read(...args);
    } finally {
      reading = false;
    }
  };
};

const ended = (held: FirstImport): FirstImport => ({ ...held, stage: 'over', endedAt: Date.now() });

/** Whether other bank accounts than the one of `key` (session and account) feed this Wealthfolio account, and not it. */
const takenFrom = (list: readonly Connection[], key: string, id: string): boolean => {
  const feeding = list.flatMap((c) =>
    c.accounts.filter((a) => a.accountId === id).map((a) => `${c.sessionId}:${a.uid}`),
  );
  return feeding.length > 0 && !feeding.includes(key);
};

/**
 * `visit` is any value that changes each time Wealthfolio shows the page again: the iframe stays mounted while
 * the user is elsewhere, so the tab gets no focus or visibility event when they come back by the menu.
 */
export function useBankSync(ctx: AddonContext, search: string, visit?: unknown) {
  const { api } = ctx;
  const { text: wordedNow, language } = useI18n();
  // Only the toasts use it, in callbacks: always the same function, so another language or format in Wealthfolio loads
  // nothing again.
  const wordedRef = useRef(wordedNow);
  useEffect(() => {
    wordedRef.current = wordedNow;
  }, [wordedNow]);
  const text = useCallback((wording: Wording) => wordedRef.current(wording), []);
  const { timezone } = useLocalizationSettings();
  const timezoneRef = useRef(timezone);
  useEffect(() => {
    timezoneRef.current = timezone;
  }, [timezone]);
  // The bank's answer in the address shows at once, before its session opens, on Add a bank until its sign-in tells
  // whether it renews a bank.
  const [view, showView] = useState<View>(() => (parseCallback(search) ? 'add' : 'opening'));
  // Read where a sign-in starts and ends, outside React's renders.
  const viewRef = useRef<View>(view);
  const [flow, showFlow] = useState<Flow>(() => initialFlow(search));
  // Read by the bank list's watcher, which runs outside React's renders.
  const flowRef = useRef<Flow>(flow);
  const setFlow = useCallback((next: Flow) => {
    flowRef.current = next;
    showFlow(next);
  }, []);
  /**
   * What the last sign-in brought, told once by the overview's band: until the next sync, but the one that follows
   * a new bank's linking, or until the user leaves the overview, for another page of the addon or of Wealthfolio.
   */
  const [arrival, showArrival] = useState<Arrival>();
  const arrivalRef = useRef<Arrival>(undefined);
  const setArrival = useCallback((next: Arrival | undefined) => {
    arrivalRef.current = next;
    showArrival(next);
  }, []);
  /**
   * Whether the setup guide is open: on its own page and on those of a bank sign-in, which it shows under its header.
   * Any other page closes it. Unknown until the load tells whether the setup is over, and nothing shows until then.
   */
  const [guideOpen, showGuideOpen] = useState<boolean>();
  const guideOpenRef = useRef<boolean>(undefined);
  /**
   * The guide is gone through again, from Settings, once the setup is over: what synced then neither closes it nor is
   * asked for again. In memory alone, and only until the guide closes.
   */
  const [reopened, showReopened] = useState(false);
  const reopenedRef = useRef(false);
  /**
   * The guide was opened from Settings, on its welcome, the setup over (`reopened`) or not: that welcome has a way out,
   * and step 1 leads back to it. In memory alone, and only until the guide closes.
   */
  const [fromSettings, setFromSettings] = useState(false);
  /** The start each account was imported from: one moved back since is asked for again, although it synced. */
  const [starts, showStarts] = useState(NO_STARTS);
  const startsRef = useRef(NO_STARTS);
  const setStarts = useCallback((next: ImportedStarts) => {
    startsRef.current = next;
    showStarts(next);
  }, []);
  const setReopened = useCallback(
    (next: boolean) => {
      reopenedRef.current = next;
      showReopened(next);
      if (!next) setStarts(NO_STARTS);
    },
    [setStarts],
  );
  const setGuideOpen = useCallback(
    (next: boolean) => {
      guideOpenRef.current = next;
      showGuideOpen(next);
      if (next) return;
      setReopened(false);
      setFromSettings(false);
    },
    [setReopened],
  );
  /**
   * Whether the setup was read and is not over: the overview then offers to resume it. Never true again once it was
   * over, as the bank that synced may be removed since.
   */
  const [setupUnfinished, setSetupUnfinished] = useState(false);
  /** A linked account synced while this page is open, which its bank removed since does not undo. */
  const setupDoneRef = useRef(false);
  /** The setup guide's import, held from its start until the user leaves the guide. */
  const [firstImport, showFirstImport] = useState<FirstImport>();
  // Read by the bank list's watcher and between the accounts of the import, outside React's renders.
  const firstImportRef = useRef<FirstImport>(undefined);
  const setFirstImport = useCallback((next: FirstImport | undefined) => {
    firstImportRef.current = next;
    showFirstImport(next);
  }, []);
  /** Another step opens, or Back: a failure no longer shows, but what was imported is not asked for again. */
  const settleImport = useCallback(() => {
    const held = firstImportRef.current;
    if (held?.stage === 'over') setFirstImport({ ...held, stage: 'ready' });
  }, [setFirstImport]);
  const setView = useCallback(
    (next: View) => {
      viewRef.current = next;
      showView(next);
      if (next !== 'overview') setArrival(undefined);
      if (next === 'add' || next === 'renew' || next === 'guide') {
        if (guideOpenRef.current !== undefined && next === 'guide') setGuideOpen(true);
        if (next !== 'guide') settleImport();
        return;
      }
      if (guideOpenRef.current !== undefined) setGuideOpen(false);
      setFirstImport(undefined);
    },
    [setArrival, setGuideOpen, setFirstImport, settleImport],
  );
  /** What the setup guide shows on its own page. */
  const [guide, showGuide] = useState<GuideScreen>('welcome');
  const guideRef = useRef<GuideScreen>(guide);
  /** The bank whose found accounts are being saved: leaving Add a bank waits until they are. */
  const [linking, setLinking] = useState<string>();
  /** The pauses of the linked accounts are being lifted, for the guide's import: leaving waits until they are. */
  const [resuming, setResuming] = useState(false);
  const resumingRef = useRef(false);
  const [dialog, showDialog] = useState<Dialog>(null);
  // Read by the bank list's watcher, which runs outside React's renders.
  const dialogRef = useRef<Dialog>(null);
  const setDialog = useCallback((next: Dialog) => {
    dialogRef.current = next;
    showDialog(next);
  }, []);
  /** A sign-in to `bank` stopped on Add a bank: a dialog on that bank closes, any other stays with its changes. */
  const closeDialogOf = useCallback(
    (bank: { name: string; country: string }) => {
      const open = dialogRef.current;
      const shown = open && connectionsRef.current.find((c) => c.sessionId === open.sessionId);
      if (shown && sameBank(shown.aspsp, bank)) setDialog(null);
    },
    [setDialog],
  );
  // Closes a dialog only while it is still the one shown: a change that ends after the dialog moved to a renewed
  // consent must not close the new one. Compared on the ref, which is current before React renders. A dialog
  // opened from Manage bank goes back there.
  const closeDialog = useCallback(
    (expected: Exclude<Dialog, null>) => {
      const open = dialogRef.current;
      if (sameDialog(open, expected)) setDialog(closedTo(open, expected));
    },
    [setDialog],
  );
  // Closes a dialog and Manage bank behind it as the user leaves for another page of Wealthfolio, only while it is
  // still the one shown.
  const leaveDialog = useCallback(
    (expected: Exclude<Dialog, null>) => setDialog(closedAll(dialogRef.current, expected)),
    [setDialog],
  );
  /** The bank list as storage holds it. */
  const [savedList, setSavedList] = useState<Connection[]>([]);
  /** The accounts of Wealthfolio, the archived ones included, and the linked ones that are gone, once read. */
  const [host, showHost] = useState<HostAccounts<Account>>(NO_HOST);
  const hostRef = useRef(host);
  const { accounts, absent } = host;
  /** That list as the screens read it: what became of the Wealthfolio accounts linked, never written. */
  const connections = useMemo(() => withAbsent(savedList, absent), [savedList, absent]);
  /** A bank list just read, as the screens read it, outside React's renders. */
  const seen = useCallback((list: Connection[]) => withAbsent(list, hostRef.current.absent), []);
  /** The names of the Wealthfolio accounts by id: an account linked to one is named after it. */
  const accountNames = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  /** The saved settings were read: until then, writing them would replace them with the defaults. */
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  /** The saved settings could not be read: Settings says so and offers Retry (`rereadSettings`). */
  const [settingsUnread, setSettingsUnread] = useState(false);
  /** The saved credentials could not be read, and nothing is known of them. */
  const [credentialsUnread, setCredentialsUnread] = useState(false);
  /** The settings storage holds, as last read or written here. */
  const storedSettingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  /** The changes shown and not written yet, oldest first: each goes once its write ends, made or not. */
  const settingsPendingRef = useRef<Array<Partial<Settings>>>([]);
  // A read or a write takes a tick, a write as it ends: a read shows only if nothing newer was kept since it started.
  const settingsTickRef = useRef(0);
  const settingsKeptRef = useRef(0);
  const keepSettings = useCallback((stored: Settings, tick: number) => {
    if (tick >= settingsKeptRef.current) {
      settingsKeptRef.current = tick;
      storedSettingsRef.current = stored;
    }
    setSettings(
      settingsPendingRef.current.reduce<Settings>((all, patch) => ({ ...all, ...patch }), storedSettingsRef.current),
    );
  }, []);
  // One settings write at a time: a later write that failed first would roll back to a baseline an earlier one moves.
  const settingsQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const [spending, setSpending] = useState<SpendingContextLike | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [lastAutoRun, setLastAutoRun] = useState<number>();
  /** The same, or null until it is read. */
  const lastAutoRunRef = useRef<number | null | undefined>(null);
  const showLastAutoRun = useCallback((at: number | undefined) => {
    lastAutoRunRef.current = at;
    setLastAutoRun(at);
  }, []);
  /** Whether both credentials are saved; unknown until they are read. */
  const [configured, setConfigured] = useState<boolean>();
  /** The saved application id: not a secret, Enable Banking puts it in the key's file name. */
  const [savedAppId, setSavedAppId] = useState<string>();
  /** What the last successful check learned about the saved application. */
  const [application, setApplication] = useState<CheckedApplication>();
  /** The last time a check of Settings was refused with the saved credentials. */
  const [refusal, setRefusal] = useState<CredentialsRefusal>();
  const [redirectUrl, setRedirectUrl] = useState('');
  /** The saved return address could not be read: the setup guide says so and offers Retry (`rereadRedirectUrl`). */
  const [redirectUnread, setRedirectUnread] = useState(false);
  /** Whether the address and the credentials are still to read, a first time: nothing is known of steps 1 and 2. */
  const [savedUnread, setSavedUnread] = useState(true);
  /** The address the host expects the bank to return to; none on a host without `getRedirectUri`. */
  const [hostRedirectUri, setHostRedirectUri] = useState<string>();
  /** The hosts the user approved, read once the module loaded; unknown on an older host. */
  const [approvals, setApprovals] = useState<HostApprovals>();
  const [stats, setStats] = useState<Record<string, AccountStats>>({});
  const [busy, setBusy] = useState<string | null>(null);
  /** How each account stands in the syncs under way, the guide's import apart, which has its own lines. */
  const [progress, setProgress] = useState<SyncProgress>(NO_PROGRESS);
  const syncRun = useRef(0);
  // The accounts of a bank just linked sync at once, whatever sync is under way: `busy` lasts until both ended.
  const syncsRunning = useRef(0);
  const [authUrl, setAuthUrl] = useState<string>();
  const [authStatus, setAuthStatus] = useState<AuthStatus>();
  /** How the latest sign-in's answer comes back, which decides whether pasting is offered. */
  const [authMode, setAuthMode] = useState<ReturnMode>();
  /** Why the latest sign-in fell back to pasting or ended, kept on screen since a toast is gone when the user returns. */
  const [authNote, setAuthNote] = useState<AuthNote>();
  /** Whether the bank of the sign-in on screen is known, so it can be opened again. */
  const [canReopen, setCanReopen] = useState(false);
  /** The bank of the sign-in on screen, or of the one starting: only its own bank shows it. */
  const [authBank, setAuthBank] = useState<FlowBank>();
  /** The bank of the sign-in whose link and status show, which a sign-in still starting has not replaced yet. */
  const [authShown, setAuthShown] = useState<FlowBank>();
  const [now, setNow] = useState(() => Date.now());
  /** The list as storage holds it: what a sync, a change or a renewal starts from. `seen` for what the user is shown. */
  const connectionsRef = useRef<Connection[]>([]);
  const attemptRef = useRef(0);
  const authAspspRef = useRef<FlowBank>(undefined);
  // Whether the sign-in on screen renews a bank already listed, as known when it started: another tab may finish it,
  // and a read may already have shown its new session here.
  const authRenewalRef = useRef(false);
  // The bank as the list held it when that renewal started: a read of the list may replace it before the sign-in
  // is told finished, and the accounts it no longer brings are told from it.
  const authBeforeRef = useRef<Connection>(undefined);
  // The page the sign-in on screen belongs to: Add a bank for one started there or for a bank not listed yet,
  // Renew for a renewal started from it or from the overview. Each page shows only its own.
  const authPageRef = useRef<FlowPage>(undefined);
  /** Opens the setup guide on a screen. The bank's step is Add a bank, or Renew while it holds a renewal. */
  const openGuide = useCallback(
    (next: GuideScreen) => {
      setGuideOpen(true);
      if (next !== 4) settleImport();
      if (next !== 3) {
        guideRef.current = next;
        showGuide(next);
        setView('guide');
        return;
      }
      const current = flowRef.current;
      const renewal = 'renewal' in current ? current.renewal : authPageRef.current === 'renew';
      setView(current.step !== 'choose' && current.step !== 'accounts' && renewal ? 'renew' : 'add');
    },
    [setGuideOpen, setView, settleImport],
  );
  /** From Settings: the guide again from its welcome, or the setup itself while it is not over. */
  const reopenGuide = () => {
    if (!setupUnfinished) {
      setReopened(true);
      setStarts(importedStarts(NO_STARTS, [], connectionsRef.current));
    }
    setFromSettings(true);
    openGuide('welcome');
  };
  /** Where the guide goes on from `from`: back to its own import, even once an account of it synced. */
  const nextInGuide = useCallback(
    (from: GuideScreen) =>
      guideNext(from, seen(connectionsRef.current), {
        importing: firstImportRef.current !== undefined,
        reopened: reopenedRef.current,
      }),
    [seen],
  );
  /** Renew has nothing left to show: back to the overview, or to the choice of a bank in the setup guide. */
  const leaveRenew = useCallback(() => setView(guideOpenRef.current ? 'add' : 'overview'), [setView]);
  // Sign-ins started here that may still be answered, by state: removing their bank ends them.
  const startedRef = useRef(new Map<string, StartedSignIn>());
  // Sign-ins a removal here ended, known at once: storage also records them (`cancelPending`) for other tabs and
  // for a reload, but only once written.
  const canceledRef = useRef(new Set<string>());
  // Those of them the user gave up on the overview's card, or whose bank they removed: an answer still opening then
  // has nothing left to tell, while one left by the arrow still tells its stop, on its page.
  const silentRef = useRef(new Set<string>());
  // The banks of the answers opening their session, wherever the sign-in started: removing the bank ends them too, or
  // the answer would bring it back. By answer, not by state: a second one to the same sign-in ends before the first.
  const openingRef = useRef(new Map<Grant, FlowBank>());
  // The latest sign-in request, the only one allowed to open the bank, and the one whose link is on screen,
  // the only one allowed to change it. They differ while a replacement waits for Enable Banking.
  const shownRef = useRef<number>(undefined);
  /** The state of the sign-in on screen, which tells whether an answer is for it. */
  const shownStateRef = useRef<string>(undefined);
  // Kept once known: the host derives it from where Wealthfolio runs, which does not change while the addon is
  // open. Without an answer, from an older host or a passing failure, the next sign-in asks again.
  const hostRedirectUriRef = useRef<Promise<string | undefined>>(undefined);
  const hostRedirectUriOnce = useCallback(
    () =>
      (hostRedirectUriRef.current ??= readHostRedirectUri(hostNavigation(api.navigation)).then((uri) => {
        if (uri === undefined) hostRedirectUriRef.current = undefined;
        else setHostRedirectUri(uri);
        return uri;
      })),
    [api],
  );

  /** Where the user is, as an answer that lands now finds it. */
  const screen = useCallback(
    (): Screen => ({
      view: viewRef.current,
      flow: flowRef.current,
      starting: startingOn(viewRef.current, startedRef.current, attemptRef.current),
      ...(guideOpenRef.current && { guide: nextInGuide(3) }),
    }),
    [nextInGuide],
  );
  /**
   * `bank` connected, or its renewal landed: a new sign-in to it still starting on its page, Add a bank or Renew,
   * such as one reopened while the bank answered, is over before it opens the bank again.
   */
  const endStarting = useCallback((bank: FlowBank, page: FlowPage) => {
    const started = startedRef.current;
    for (const [state, signIn] of started) {
      if (signIn.startingOn === page && sameBank(signIn.bank, bank)) started.delete(state);
    }
  }, []);
  /**
   * The sign-in of the page on screen is over with nothing to show: back to the choice of a bank, or from Renew, which
   * has none, to where `leaveRenew` goes. One still starting there keeps the page.
   */
  const leaveSignIn = useCallback(() => {
    if (screen().starting) return;
    if (flowRef.current.step === 'signIn') setFlow({ step: 'choose' });
    if (viewRef.current === 'renew') leaveRenew();
  }, [screen, setFlow, leaveRenew]);

  /**
   * Takes the user where an answer leads; says whether it moved them, or left what is on screen. On Settings and the
   * setup guide's own page, which an answer never leaves, the page of the sign-in starts afresh behind it.
   */
  const land = useCallback(
    (landing: Landing) => {
      if ('stay' in landing) {
        if (viewRef.current === 'settings' || viewRef.current === 'guide') {
          // Its found accounts, once the user went to Settings, wait on the overview to link.
          if (flowRef.current.step === 'connecting') setFlow({ step: 'choose' });
          leaveSignIn();
        }
        return false;
      }
      setFlow(landing.flow);
      if (landing.view === 'guide') openGuide(4);
      else setView(landing.view);
      return true;
    },
    [setView, setFlow, leaveSignIn, openGuide],
  );
  /**
   * A bank connected, or was renewed: a sign-in to it still starting ends, and the user goes where its answer leads.
   * The overview's band tells what it brought; in the setup guide, which has none, a toast does, unless the found
   * accounts show it.
   */
  const landArrival = useCallback(
    (bank: FlowBank, arrived: SignInArrival) => {
      const renewed = arrived.kind === 'renewed';
      landedRef.current = true;
      endStarting(bank, renewed ? 'renew' : 'add');
      const moved = land(
        answerLanding(renewed ? { kind: 'renewed' } : { kind: 'connected', sessionId: arrived.sessionId }, screen()),
      );
      // Counted again: an account linked or left out while the log was written changes what is left to link.
      const told = arrivalNow(arrived, seen(connectionsRef.current));
      if (!told) return;
      if (guideOpenRef.current && (renewed || !moved)) api.toast.success(text(arrivalNote(told)));
      if (renewed) setArrival(told);
    },
    [api, text, endStarting, land, screen, seen, setArrival],
  );

  // Our own errors show translated, an answer of Enable Banking explained; anything else, such as a host or
  // network error, shows its raw message.
  const fail = useCallback((e: unknown) => api.toast.error(text(apiProblem(e, 'other'))), [api, text]);

  // Reads of the totals can overlap, such as an auto sync's and a manual sync's: a read shows unless a later one
  // already did, so a later read that fails leaves the earlier one's totals.
  const statsRead = useRef(0);
  const statsShown = useRef(0);
  /** The last read of the totals that failed: until a later one shows, those on screen may be old, or missing. */
  const statsFailed = useRef(0);
  const loadStats = useCallback(
    async (list: Connection[]) => {
      const read = ++statsRead.current;
      const since = Date.now() - RECENT_DAYS * DAY_MS;
      const next: Record<string, AccountStats> = {};
      for (const c of list) {
        for (const a of c.accounts) {
          // Only a linked account has totals: one left out of imports has no link. Wealthfolio hides what an archived
          // one holds, and no total says more than a false zero.
          if (!a.accountId || hostRef.current.absent.has(a.accountId)) continue;
          const activities = await api.activities.getAll(a.accountId).catch((error: unknown) => {
            statsFailed.current = Math.max(statsFailed.current, read);
            throw error;
          });
          const imported = activities.filter((x) => importedRef(x.sourceRecordId) !== undefined);
          next[a.uid] = {
            imported: imported.length,
            recent: imported.filter((x) => new Date(x.date).getTime() >= since).length,
          };
        }
      }
      if (read < statsShown.current) return;
      statsShown.current = read;
      setStats(next);
    },
    [api],
  );

  /**
   * The import start to propose for a bank account about to feed this Wealthfolio account, if any, or `'unread'` when
   * its activities could not be read, which says nothing of a start proposed before.
   */
  const suggestImportStart = useCallback(
    async (accountId: string): Promise<ImportStart | 'unread' | undefined> => {
      try {
        return importStartSuggestion(await api.activities.getAll(accountId), timezoneRef.current);
      } catch {
        api.logger.warn('The activities of the chosen account could not be read');
        return 'unread';
      }
    },
    [api],
  );

  // A read of the stored log shows only if this module wrote no entry since it started: the list `watchLog` gave
  // then is newer.
  const logWrites = useRef(0);
  const readLog = useCallback(async () => {
    const writes = logWrites.current;
    const stored = await loadLog(api.storage);
    if (writes === logWrites.current) setLog(stored);
  }, [api]);

  /** What the guide and the arrival make of a change of the Wealthfolio accounts (`followSeen`). */
  const followHostRef = useRef(() => {});
  // A read shows unless a later one already did, so a later read that fails leaves the list read after a creation.
  const accountsRead = useRef(0);
  const accountsShown = useRef(0);
  const readAccounts = useCallback(async () => {
    const read = ++accountsRead.current;
    const next = await readHostAccounts(hostAccountsApi(api), linkedAccountIds(connectionsRef.current));
    if (read < accountsShown.current) return;
    const first = accountsShown.current === 0;
    accountsShown.current = read;
    const before = hostRef.current.absent;
    hostRef.current = next;
    showHost(next);
    // An account archived, restored or deleted since: its totals go or come back, and so does what is left to link.
    if (sameAbsent(before, next.absent)) return;
    if (!first) {
      void loadStats(connectionsRef.current).catch(() =>
        api.logger.warn('The totals could not be read again after a change of the Wealthfolio accounts'),
      );
    }
    followHostRef.current();
  }, [api, loadStats]);
  /** On a return, where a read that fails keeps what is shown. */
  const readAccountsBack = useCallback(
    () => readAccounts().catch(() => api.logger.warn('The Wealthfolio accounts could not be read again')),
    [api, readAccounts],
  );

  // Each read outdates the ones before it: only the last to start may show, whichever ends first.
  const spendingReads = useRef(0);
  const readSpending = useCallback(
    async (keepOnFailure = false) => {
      const mine = ++spendingReads.current;
      let context: SpendingContextLike | null;
      try {
        context = await api.spending.getContext();
      } catch {
        if (keepOnFailure) return;
        context = null;
      }
      if (mine === spendingReads.current) setSpending(context);
    },
    [api],
  );

  /**
   * The sign-ins waiting for their bank, here or in another tab, but those this module started or ended: their page
   * shows them, or they are over. The overview tells them, so one this tab lost track of can still finish, and so
   * can one started here that the answer of another bank took off the screen.
   */
  const [pending, setPending] = useState<PendingSignIn[]>([]);
  // Each read outdates the ones before it, as for the Spending context; one that fails keeps what is shown.
  const pendingReads = useRef(0);
  // Out of storage while its pasted answer opens the session: told all the same, or its card would go, with the
  // address to try again. A give-up still takes it out.
  const answeringRef = useRef(new Set<string>());
  const readPending = useCallback(async () => {
    const mine = ++pendingReads.current;
    let list: PendingSignIn[];
    try {
      list = await listPending(api.storage);
    } catch {
      api.logger.warn('The sign-ins waiting for their bank could not be read');
      return;
    }
    if (mine !== pendingReads.current) return;
    const here = new Set(canceledRef.current);
    for (const [state, signIn] of startedRef.current) if (!signIn.offScreen) here.add(state);
    // Its bank answered: only one pasted stays told, with the address to try again, until its session opens.
    for (const { state } of openingRef.current.keys()) if (!answeringRef.current.has(state)) here.add(state);
    const answering = new Set([...answeringRef.current].filter((state) => !list.some((p) => p.state === state)));
    setPending((before) =>
      [...list, ...before.filter((p) => answering.has(p.state))]
        .filter((p) => !here.has(p.state))
        .sort((a, b) => b.at - a.at),
    );
  }, [api]);

  /** The consents the addon no longer uses that Enable Banking did not close, for a new try. */
  const [unclosed, setUnclosed] = useState<UnclosedConsent[]>([]);
  // Each read outdates the ones before it, as for the sign-ins above.
  const unclosedReads = useRef(0);
  // Closed here, but storage may still hold them: never told as open, and only taken out of storage again.
  const closedRef = useRef(new Set<string>());
  /** Why the last try the user asked for left consents open. */
  const [unclosedProblem, setUnclosedProblem] = useState<Wording>();
  const readUnclosed = useCallback(async () => {
    const mine = ++unclosedReads.current;
    let list: UnclosedConsent[];
    try {
      list = await listUnclosed(api.storage, Date.now());
    } catch {
      api.logger.warn('The consents left open could not be read');
      return;
    }
    const over = list.filter((c) => closedRef.current.has(c.sessionId)).map((c) => c.sessionId);
    if (over.length) void dropUnclosed(api.storage, over).catch(() => undefined);
    if (mine !== unclosedReads.current) return;
    const open = list.filter((c) => !over.includes(c.sessionId));
    setUnclosed(open);
    if (!open.length) setUnclosedProblem(undefined);
  }, [api]);

  /** What is saved of the credentials, never the key itself. */
  const readCredentials = useCallback(async () => {
    let appId: string | null;
    let key: string | null;
    try {
      [appId, key] = await Promise.all([api.secrets.get(APP_ID_SECRET), api.secrets.get(PRIVATE_KEY_SECRET)]);
    } catch (e) {
      // Settings says so and offers to read them again, while nothing is known of them, rather than wait for good.
      setCredentialsUnread(true);
      throw e;
    }
    setCredentialsUnread(false);
    setSavedAppId(appId || undefined);
    const saved = Boolean(appId) && Boolean(key);
    setConfigured(saved);
    const checked = await loadApplication(api.storage, appId);
    setApplication(checked);
    const refused = await loadRefusal(api.storage, appId);
    setRefusal(refused);
    return { configured: saved, application: checked, refusal: refused };
  }, [api]);
  const readRedirectUrl = useCallback(async () => {
    try {
      const saved = (await api.storage.get(REDIRECT_KEY)) ?? '';
      setRedirectUrl(saved);
      setRedirectUnread(false);
      return saved;
    } catch (e) {
      setRedirectUnread(true);
      throw e;
    }
  }, [api]);
  const readSettings = useCallback(async () => {
    const tick = ++settingsTickRef.current;
    let stored: Settings;
    try {
      stored = await loadSettings(api.storage);
    } catch (e) {
      setSettingsUnread(true);
      throw e;
    }
    keepSettings(stored, tick);
    setSettingsLoaded(true);
    setSettingsUnread(false);
  }, [api, keepSettings]);
  /** Settings' Retry, once the saved settings could not be read. */
  const rereadSettings = useCallback(() => readSettings().catch(fail), [readSettings, fail]);
  /** Settings' Retry, once the credentials could not be read. */
  const rereadCredentials = useCallback(
    async () => void (await readCredentials().catch(fail)),
    [readCredentials, fail],
  );
  /** The setup guide's Retry, once the return address could not be read. */
  const rereadRedirectUrl = useCallback(
    async () => void (await readRedirectUrl().catch(fail)),
    [readRedirectUrl, fail],
  );

  /** On return, as another tab may have ended the setup and removed the bank since, which the list cannot tell. */
  const readSetupBack = useCallback(async () => {
    try {
      if (await loadSetupDone(api.storage)) setSetupUnfinished(false);
    } catch {
      api.logger.warn('Whether the setup is over could not be read again');
    }
  }, [api]);

  /**
   * What the auto sync of another tab did, read again when the user comes back: this one gave way to it, and nothing
   * tells it here. The totals ask for every activity: they are read only once a pass ran, on the bank list as it left
   * it, or when the last read of them failed. That pass ends the arrival, as any sync does, unless `keepArrival`: this
   * return just told it.
   */
  const readAutoSyncBack = useCallback(
    async (keepArrival: boolean) => {
      try {
        await readLog();
        const shown = lastAutoRunRef.current;
        const raw = await api.storage.get(LAST_AUTO_KEY);
        const last = raw ? Number(raw) : undefined;
        const ran = last !== shown;
        if (ran) await refreshConnections(api.storage);
        // A pass of this tab ended meanwhile, and reads all this again itself.
        if (lastAutoRunRef.current !== shown) return;
        if (ran) showLastAutoRun(last);
        if (ran && shown !== null && !keepArrival) setArrival(undefined);
        if (ran || statsFailed.current > statsShown.current) await loadStats(connectionsRef.current);
      } catch {
        api.logger.warn('What the auto sync did could not be read back');
      }
    },
    [api, loadStats, readLog, setArrival, showLastAutoRun],
  );

  /** Where the guide would have opened without the bank's answer read on load. */
  const guideStartRef = useRef<GuideScreen>(undefined);
  /** That answer opened no bank and left nothing to show. */
  const answerLostRef = useRef(false);
  /** Whether an answer connected or renewed a bank, wherever it led: it is not lost. */
  const landedRef = useRef(false);
  /** The guide then opens on the step left to do, which may be why the answer opened nothing. */
  const resumeGuide = useCallback(() => {
    const start = guideStartRef.current;
    if (!answerLostRef.current || !start || !guideOpenRef.current) return;
    answerLostRef.current = false;
    if (viewRef.current === 'add' && flowRef.current.step === 'choose') openGuide(start);
  }, [openGuide]);

  /**
   * Each read on its own: one that fails, such as the host's accounts, must not leave Settings without the
   * credentials it is there to fix. The first failure is thrown once all have run.
   * The first load also chooses the page to open: the overview as soon as the list tells the setup is done, else the
   * setup guide once all it shows is read, so neither ever shows for the other. Over the bank's answer read on load,
   * which has its own page, it only tells whether the guide is open there.
   */
  const reload = useCallback(async () => {
    let failure: { error: unknown } | undefined;
    const attempt = async <T>(read: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await read();
      } catch (error) {
        failure ??= { error };
        return undefined;
      }
    };
    const openOn = (screen: GuideScreen | undefined) => {
      if (viewRef.current !== 'opening') return;
      setGuideOpen(screen !== undefined);
      if (screen) openGuide(screen);
      else setView('overview');
    };
    const first = guideOpenRef.current === undefined;

    const listed = await attempt(async () => {
      await refreshConnections(api.storage);
      return true;
    });
    const known = listed ? connectionsRef.current : undefined;
    const setupDone = known && !hasSynced(known) ? await attempt(() => loadSetupDone(api.storage)) : true;
    const over = guideOver({ connections: known, setupDone });
    // An account may have synced since the list was read, and its bank been removed since.
    if (first) setSetupUnfinished(!over && !setupDoneRef.current && !hasSynced(connectionsRef.current));
    if (over) openOn(undefined);
    if (guideOpenRef.current === undefined && viewRef.current !== 'opening') {
      setGuideOpen(!over);
      if (!over && viewRef.current === 'overview') {
        // A renewal ended before the list was read: the guide goes on from it, or, when it opened nothing, on the
        // step left to do once the rest is read (`resumeGuide`).
        const told = arrivalRef.current;
        const next = guideNext(3, connectionsRef.current);
        if (next === 'overview') {
          // An account synced since the list was read: the setup is over, and the band tells the renewal.
          setGuideOpen(false);
        } else {
          if (told) api.toast.success(text(arrivalNote(told)));
          if (told) openGuide(next);
          else setView('add');
        }
      }
    }

    // The overview shows without them, and the vault may be slow to open.
    const guideFirst = !over && first;
    const readSaved = async () => {
      const saved = { address: await attempt(readRedirectUrl), credentials: await attempt(readCredentials) };
      setSavedUnread(false);
      return saved;
    };
    if (guideFirst) {
      const { address, credentials } = await readSaved();
      // Neither ever fails: unknown approvals say nothing, and step 1 asks the host for its address again.
      // The accounts tell a bank whose Wealthfolio account is gone, to link again.
      const [hosts] = await Promise.all([approvedHostsOnce(api.network), hostRedirectUriOnce(), attempt(readAccounts)]);
      const { application, refusal } = credentials ?? {};
      const start = guideScreen({
        configured: credentials?.configured,
        application,
        redirectUrl: address,
        connections: seen(connectionsRef.current),
        apiHost: hostStatus(hosts, API_HOST),
        refusedAt: credentialsRefusedAt({ application, refusal, connections: connectionsRef.current }),
      });
      openOn(start);
      guideStartRef.current = start;
      resumeGuide();
    }
    if (!guideFirst) await attempt(readAccounts);
    await attempt(readSettings);
    await attempt(readLog);
    await attempt(async () => {
      const last = await api.storage.get(LAST_AUTO_KEY);
      showLastAutoRun(last ? Number(last) : undefined);
    });
    if (!guideFirst) await readSaved();
    await attempt(readSpending);
    await attempt(() => loadStats(connectionsRef.current));
    await attempt(readPending);
    await attempt(readUnclosed);
    if (failure) throw failure.error;
  }, [
    api,
    text,
    openGuide,
    setGuideOpen,
    resumeGuide,
    hostRedirectUriOnce,
    loadStats,
    readLog,
    readAccounts,
    readSpending,
    readPending,
    readUnclosed,
    readCredentials,
    readRedirectUrl,
    readSettings,
    seen,
    setView,
    showLastAutoRun,
  ]);

  // Changes asked here and not over yet, by session, with the notice a move of their dialog left them. A change
  // that finds its bank renewed or removed in another tab tells it itself; one that ends without telling it gives
  // that notice then, or, once its change was written, says the bank changed just after.
  const changingRef = useRef(
    new Map<string, { count: number; notice?: { message: Message; bank: string }; written?: boolean }>(),
  );
  const changing = async <T>(sessionId: string, change: () => Promise<T>): Promise<T> => {
    const changes = changingRef.current;
    const entry = changes.get(sessionId) ?? { count: 0 };
    entry.count++;
    changes.set(sessionId, entry);
    try {
      return await change();
    } finally {
      if (--entry.count === 0) {
        changes.delete(sessionId);
        const { notice, written } = entry;
        if (notice) {
          api.toast.warning(text(written ? msg('changedElsewhere.afterSave', { bank: notice.bank }) : notice.message));
        }
      }
    }
  };
  /** The change on `sessionId` told the user what became of its bank: the notice it was left goes. */
  const told = (sessionId: string) => {
    const entry = changingRef.current.get(sessionId);
    if (entry) entry.notice = undefined;
  };
  /** The change on `sessionId` is in storage: a renewal read from now on may have carried it. */
  const markWritten = (sessionId: string) => {
    const entry = changingRef.current.get(sessionId);
    if (entry) entry.written = true;
  };
  // The bank of a sign-in another tab just finished: a dialog on the session it replaced closes without a word,
  // as when the sign-in finishes here.
  const finishedRef = useRef<{ name: string; country: string }>(undefined);

  /**
   * Keeps the open dialog on a session the list holds. A session this module removed or replaced, or the one a
   * sign-in finished in another tab replaced, closes it: that change has its own say. A session gone from storage
   * before, renewed or removed in another tab, moves it to what took over, or closes it, and the user is told why,
   * by the change under way on that session if there is one.
   */
  const follow = useCallback(
    (shown: Connection[], list: Connection[], stored: Connection[]) => {
      const open = dialogRef.current;
      if (!open || list.some((c) => c.sessionId === open.sessionId)) return;
      const gone = shown.find((c) => c.sessionId === open.sessionId);
      const finished = finishedRef.current;
      if (
        !gone ||
        stored.some((c) => c.sessionId === open.sessionId) ||
        (finished && gone.aspsp.name === finished.name && gone.aspsp.country === finished.country)
      ) {
        setDialog(null);
        return;
      }
      const uid = open.kind === 'account' ? open.uid : undefined;
      const next = successor(list, gone, uid);
      setDialog(dialogOn(open, next));
      const notice = goneNotice(gone, next, { uid, removing: open.kind === 'remove' });
      const change = changingRef.current.get(gone.sessionId);
      if (change) change.notice = { message: notice, bank: gone.aspsp.name };
      else api.toast.warning(text(notice));
    },
    [api, text, setDialog],
  );

  /**
   * Keeps the found accounts on a session the list holds, as `follow` keeps a dialog: on what took over when another
   * tab renewed the bank, else back to the choice of a bank, the user told why unless this module made the change.
   * What the last sign-in brought is no longer told once its session left the list.
   */
  const followFlow = useCallback(
    (shown: Connection[], list: Connection[], stored: Connection[]) => {
      const current = flowRef.current;
      if (current.step === 'accounts' && !list.some((c) => c.sessionId === current.sessionId)) {
        const gone = shown.find((c) => c.sessionId === current.sessionId);
        const next = gone ? successor(list, gone) : {};
        setFlow(next.connection ? { step: 'accounts', sessionId: next.connection.sessionId } : { step: 'choose' });
        if (gone && !stored.some((c) => c.sessionId === gone.sessionId)) {
          // A change under way on that session tells it itself, as `follow` leaves it to.
          const notice = goneNotice(gone, next);
          const change = changingRef.current.get(gone.sessionId);
          if (change) change.notice = { message: notice, bank: gone.aspsp.name };
          else api.toast.warning(text(notice));
        }
      }
    },
    [api, text, setFlow],
  );

  /**
   * Keeps what the last sign-in brought and the guide's import on the list as the user sees it, which changes with the
   * bank list and with the accounts of Wealthfolio.
   */
  const followSeen = useCallback(() => {
    const list = seen(connectionsRef.current);
    const told = arrivalRef.current;
    const now = told && arrivalNow(told, list);
    if (now !== told) setArrival(now);
    // The import has nothing left to bring: back to the bank, whose accounts are to link again. One under way, or
    // whose results show, stays until the user leaves it.
    const importing = firstImportRef.current;
    const held = importing !== undefined && importing.stage !== 'ready';
    if (viewRef.current === 'guide' && guideRef.current === 4 && !held && !linkedBanks(list).length) openGuide(3);
  }, [seen, setArrival, openGuide]);
  useEffect(() => {
    followHostRef.current = followSeen;
  }, [followSeen]);

  /**
   * Asks Enable Banking what the addon did not keep of a bank connected before: when its consent started, unless it
   * ended, and the hash of its accounts. Written only on a session the list still holds, where it is still missing. A
   * failure is only warned about, without the session id: the next load asks again.
   */
  const readSession = useCallback(
    (connection: Connection) => {
      const { sessionId } = connection;
      const startMissing = awaitsConsentStart(connection, Date.now());
      const read = async () => {
        try {
          const details = await (await createClient(api)).getSession(sessionId);
          const start = startMissing ? sessionStart(details) : undefined;
          if (startMissing && !start) {
            api.logger.warn('Enable Banking gave no valid date for when a consent started');
          }
          const learned = (list: Connection[]) =>
            withAccountHashes(
              start ? withConsentStart(list, sessionId, start) : list,
              sessionId,
              details.accounts_data,
            );
          const asked = [connection];
          if (learned(asked) !== asked) await updateConnections(api.storage, learned);
        } catch (e) {
          // The status alone, as for a refused answer: the API's text may name the session.
          api.logger.warn(
            e instanceof ApiError
              ? `Enable Banking ${e.method} ${e.route} refused to describe a consent (${e.status})`
              : 'Could not read or keep what Enable Banking says of a consent',
          );
        }
      };
      const reading = read();
      sessionReads.set(sessionId, reading);
      return reading;
    },
    [api],
  );
  const askSessions = useCallback(
    (list: Connection[]) => {
      for (const connection of list) {
        if (sessionReads.has(connection.sessionId)) continue;
        if (awaitsConsentStart(connection, Date.now()) || awaitsHashes(connection)) void readSession(connection);
      }
    },
    [readSession],
  );
  /**
   * Before `bank` is renewed, gives its listed accounts the time to get their hash: the request under way, else
   * another one. Without them, the renewal goes by the IBAN and the name.
   */
  const awaitListedHashes = useCallback(
    async (bank: Connection['aspsp']) => {
      const missing = async () => {
        const listed = (await loadConnections(api.storage)).find((c) => sameBank(c.aspsp, bank));
        return listed && awaitsHashes(listed) ? listed : undefined;
      };
      const complete = async () => {
        const found = await missing();
        if (!found) return;
        await sessionReads.get(found.sessionId);
        const left = await missing();
        if (left) await readSession(left);
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, HASHES_WAIT_MS)));
      // A list that cannot be read is told by the write that follows.
      await Promise.race([complete().catch(() => undefined), late]);
      clearTimeout(timer);
    },
    [api, readSession],
  );

  // Wealthfolio accounts "create and link" made whose link was not saved yet: a new try links that one, under the
  // name it was created with, whatever name the editor now holds. The manifest grants no `accounts.update` to
  // rename it, and creating another would leave a duplicate.
  const createdRef = useRef(new Map<string, Account>());
  // A creation under way, which a save starting meanwhile waits for rather than create a second account: the
  // dialog may have been closed and reopened, so its own guard is gone.
  const creatingRef = useRef(new Map<string, Promise<Account>>());
  // Wealthfolio accounts the found accounts' "create" made and linked, by session and bank account: only those
  // count as made by an earlier try, never a link to an existing account or one made elsewhere.
  const linkedNewRef = useRef(new Map<string, string>());
  /**
   * Forgets those that another bank account feeds: linked to theirs too, both would import into the same one. One its
   * own bank account still feeds stays, or a new try would move that link to another new account.
   */
  const forgetTaken = (list: readonly Connection[]) => {
    for (const [key, { id }] of createdRef.current) if (takenFrom(list, key, id)) createdRef.current.delete(key);
    for (const [key, id] of linkedNewRef.current) if (takenFrom(list, key, id)) linkedNewRef.current.delete(key);
  };

  // The screen shows only what the stored list became: every change written in this module, the auto sync's
  // included, and every read that no change overtook. The open dialog follows it.
  useEffect(
    () =>
      watchConnections((list, before) => {
        const shown = connectionsRef.current;
        connectionsRef.current = list;
        setSavedList(list);
        forgetTaken(list);
        if (reopenedRef.current) setStarts(importedStarts(startsRef.current, shown, list));
        // The tick can be far behind, after a sleep for instance, and a new consent is measured against now.
        setNow(Date.now());
        follow(shown, list, before);
        followFlow(shown, list, before);
        followSeen();
        askSessions(list);
      }),
    [follow, followFlow, followSeen, askSessions, setStarts],
  );

  // An account linked in another tab, or on another device, to one the last read did not look for.
  useEffect(() => {
    if (host !== NO_HOST && unseen(host, linkedAccountIds(savedList))) void readAccountsBack();
  }, [host, savedList, readAccountsBack]);

  // The guide never opens on its own again once a linked account synced, even with every bank removed since.
  useEffect(() => {
    if (setupDoneRef.current || !hasSynced(savedList)) return;
    setupDoneRef.current = true;
    setSetupUnfinished(false);
    keepSetupDone(api.storage).catch(() => {
      setupDoneRef.current = false;
      api.logger.warn('The end of the setup could not be recorded');
    });
  }, [api, savedList]);

  // The screen shows the log as this module wrote it last, the auto sync's entries included, without reading it
  // again.
  useEffect(
    () =>
      watchLog((written) => {
        logWrites.current++;
        setLog(written);
      }),
    [],
  );

  // Once an auto sync pass ends, its log entry written or not, when it ran and what it imported are read again,
  // each whatever becomes of the other.
  useEffect(() => {
    const readBack = async (read: () => Promise<void>) => {
      try {
        await read();
      } catch {
        api.logger.warn('What the auto sync did could not be read back');
      }
    };
    return watchAutoSync(() => {
      setArrival(undefined);
      void readBack(async () => {
        const last = await api.storage.get(LAST_AUTO_KEY);
        showLastAutoRun(last ? Number(last) : undefined);
      });
      void readBack(() => loadStats(connectionsRef.current));
      // The pass may have left out an account archived or deleted since.
      void readAccountsBack();
    });
  }, [api, loadStats, readAccountsBack, setArrival, showLastAutoRun]);

  useEffect(() => {
    void hostRedirectUriOnce();
  }, [hostRedirectUriOnce]);

  // Read once per loaded module, shared with the auto sync: Wealthfolio reloads the addon when approvals change.
  useEffect(() => {
    let live = true;
    void approvedHostsOnce(api.network).then((read) => {
      if (live && read) setApprovals(read);
    });
    return () => {
      live = false;
    };
  }, [api]);

  /** Wealthfolio's add-ons page, where the user ticks a host; a refusal to open it only goes to the log. */
  const openAddons = useCallback(async () => {
    try {
      await api.navigation.navigate('/settings/addons');
    } catch (e) {
      api.logger.warn(`Could not open the add-ons page: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [api]);

  /** Wealthfolio's Spending tracker settings, where the user enrolls accounts: the addon cannot. */
  const openSpending = useCallback(async () => {
    try {
      await api.navigation.navigate('/settings/spending');
    } catch (e) {
      api.logger.warn(`Could not open the Spending tracker settings: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [api]);

  /** Wealthfolio's accounts, where the user restores an archived one: the addon cannot. */
  const openAccounts = useCallback(async () => {
    try {
      await api.navigation.navigate('/settings/accounts');
    } catch (e) {
      api.logger.warn(`Could not open the accounts page: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [api]);

  /**
   * Writes a log entry and never rejects: the log only witnesses what is done, so its failure must not undo
   * or deny it. Says whether the entry is written.
   */
  const writeLog = useCallback(
    async (entry: NewLogEntry) => {
      try {
        await appendLog(api.storage, entry);
        return true;
      } catch {
        api.logger.warn('The log entry could not be written');
        return false;
      }
    },
    [api],
  );

  /**
   * Closes a consent the addon stops using, and keeps it for a new try when it cannot: null once nothing is left open,
   * else why, and whether it is kept. `first`: kept before the call too, as being closed, as nothing
   * else holds its session any more: a page closed meanwhile does not forget it, and no tab tells it or tries it beside.
   * A consent whose end has passed closed by itself, whatever the call came to. A session Enable Banking does not know
   * may belong to the application saved before, still open there: that stays a failure.
   */
  const closeConsent = useCallback(
    async (consent: UnclosedConsent, { first = false } = {}): Promise<{ error: Wording; kept: boolean } | null> => {
      const { sessionId, validUntil } = consent;
      setUnclosedProblem(undefined);
      try {
        const startedAt = Date.now();
        const before = first && !consentOver(validUntil, startedAt);
        const keptBefore = before && (await keepUnclosed(api.storage, { ...consent, closing: startedAt }, startedAt));
        let failure: { error: unknown } | undefined;
        try {
          await closeSession(await createClient(api), sessionId);
        } catch (error) {
          if (!consentOver(validUntil, Date.now())) failure = { error };
        }
        if (failure) {
          const { error } = failure;
          const unknown = sessionUnknown(error);
          const keptNow = await keepUnclosed(api.storage, { ...consent, ...(unknown && { unknown }) }, Date.now());
          return { error: closingError(error, sessionId), kept: keptNow || keptBefore };
        }
        closedRef.current.add(sessionId);
        // One left there goes at a later read.
        await dropUnclosed(api.storage, [sessionId]).catch(() => undefined);
        return null;
      } finally {
        void readUnclosed();
      }
    },
    [api, readUnclosed],
  );
  /** Told once, when the closing fails: the overview offers another try, unless the consent could not be kept. */
  const tellUnclosed = useCallback(
    (bank: string, kept: boolean) =>
      api.toast.error(
        text(kept ? msg('manageBank.revokeFailedKept', { bank }) : msg('manageBank.revokeFailed', { bank })),
      ),
    [api, text],
  );

  // One try at a time: a second one waits, and finds what the first left.
  const closingTail = useRef<Promise<unknown>>(Promise.resolve());
  /** Tries the consents left open once more, and logs those that closed. `asked`: by the user, an unknown one too. */
  const closeLeft = useCallback(
    (asked: boolean) => {
      const run = closingTail.current.then(async () => {
        const outcome = await closeUnclosed({
          store: api.storage,
          client: () => createClient(api),
          now: Date.now,
          unknown: asked,
          over: closedRef.current,
        });
        for (const { bank } of outcome.closed) {
          await writeLog({
            at: Date.now(),
            kind: 'bank',
            ok: true,
            title: msg('log.consentClosed'),
            detail: bank.name,
          });
        }
        await readUnclosed();
        return outcome;
      });
      closingTail.current = run.catch(() => undefined);
      return run;
    },
    [api, readUnclosed, writeLog],
  );
  /** On load, once: nothing is shown of a failure, as the overview still tells the consents left open. */
  const closeLeftOnLoad = useCallback(async () => {
    const hosts = await approvedHostsOnce(api.network);
    if (hostStatus(hosts, API_HOST)?.approved === false) return;
    const { failures, error: stopped } = await closeLeft(false);
    for (const { error } of failures) {
      // The status alone: the API's text may name the session. A call with no answer is already logged.
      if (error instanceof ApiError)
        api.logger.warn(`Enable Banking ${error.method} ${error.route} did not close a consent (${error.status})`);
    }
    if (stopped !== undefined && !(stopped instanceof MissingCredentialsError)) {
      api.logger.warn('The consents left open could not all be tried again');
    }
  }, [api, closeLeft]);
  const [retryingUnclosed, setRetryingUnclosed] = useState(false);
  const retryingRef = useRef(false);
  const retryUnclosed = async () => {
    if (retryingRef.current) return;
    retryingRef.current = true;
    setRetryingUnclosed(true);
    setUnclosedProblem(undefined);
    try {
      const outcome = await closeLeft(true);
      setUnclosedProblem(closingProblem(outcome));
      // A state the overview tells, with the way to Settings.
      if (outcome.error instanceof MissingCredentialsError) setConfigured(false);
      const count = outcome.closed.length;
      if (count) {
        const banks = andList([...new Set(outcome.closed.map((c) => c.bank.name))]);
        api.toast.success(text(msg('unclosed.closed', { count, banks })));
      }
    } finally {
      retryingRef.current = false;
      setRetryingUnclosed(false);
    }
  };

  const triedOnLoad = useRef(false);
  useEffect(() => {
    reload()
      .catch(fail)
      .finally(() => {
        if (triedOnLoad.current) return;
        triedOnLoad.current = true;
        void closeLeftOnLoad();
      });
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, [reload, fail, closeLeftOnLoad]);

  // Read from storage, not from the state: the answer read on load arrives before the state is loaded.
  const isSandbox = useCallback(async () => {
    try {
      const saved = await loadApplication(api.storage, await api.secrets.get(APP_ID_SECRET));
      return saved?.environment === 'SANDBOX';
    } catch {
      return false;
    }
  }, [api]);

  /** Shows why the sign-in stopped where it happened, since a toast is gone when the user comes back, and announces it. */
  const announce = useCallback(
    (note: AuthNote) => {
      setAuthNote(note);
      const sentence = text(note.message);
      if (note.tone === 'alert') api.toast.warning(sentence);
      else api.toast.info(sentence);
    },
    [api, text],
  );

  /**
   * The raw text of a stop, from the bank or the host, goes to the log: the screen only folds it away.
   * A failed write is told on its own and never undoes the stop already on screen.
   * Says whether the log holds the stop, or it had nothing to log.
   */
  const logStop = useCallback(
    async (note: AuthNote, bank: string | undefined) => {
      if (!note.detail) return true;
      let logged = false;
      try {
        await appendLog(api.storage, {
          at: Date.now(),
          kind: 'bank',
          ok: false,
          title: msg('log.signInFailed'),
          detail: bank ? msg('errors.forBank', { bank, error: note.detail }) : note.detail,
        });
        logged = true;
      } catch (e) {
        fail(e);
      }
      return logged;
    },
    [api, fail],
  );

  /** The sign-in on screen is over, and nothing is left to open again: its link, its status and its note go. */
  const clearSignIn = useCallback(() => {
    shownRef.current = undefined;
    authAspspRef.current = undefined;
    setAuthShown(undefined);
    setAuthUrl(undefined);
    setAuthStatus(undefined);
    setAuthMode(undefined);
    setAuthNote(undefined);
    setCanReopen(false);
  }, []);

  /**
   * Ends the sign-in on screen with the bank's refusal, a new sign-in to the same bank offered when it is known. Its
   * page shows it; `page` takes the user there when no sign-in was on screen.
   */
  const refuseOnScreen = useCallback(
    (note: AuthNote, page?: FlowPage) => {
      // Waiting sign-ins no longer speak for the screen. A sign-in still starting does, so the attempt stays.
      shownRef.current = undefined;
      setAuthUrl(undefined);
      setAuthStatus('refused');
      setCanReopen(authAspspRef.current !== undefined);
      setAuthBank(authAspspRef.current);
      if (page) {
        authPageRef.current = page;
        setView(page);
        setFlow({ step: 'signIn' });
      }
      announce(note);
    },
    [announce, setFlow, setView],
  );

  /**
   * The answer opened no bank: back to the sign-in on screen, on its page, or still starting there, or to the choice
   * of a bank when none is.
   * Renew has no choice of a bank: it gives way to the overview, which tells a sign-in still waiting (`leaveRenew`).
   */
  const leaveConnecting = useCallback(() => {
    if (flowRef.current.step !== 'connecting') return;
    const page = viewRef.current;
    const shownHere = (shownRef.current !== undefined || authAspspRef.current) && authPageRef.current === page;
    if (shownHere || screen().starting) {
      setFlow({ step: 'signIn' });
      return;
    }
    setFlow({ step: 'choose' });
    if (page === 'renew') leaveRenew();
  }, [screen, setFlow, leaveRenew]);

  /**
   * The bank refused: the sign-in is over, whether its answer came from the host, the address on load or a
   * paste. It stays on screen with a new sign-in to the same bank, which the pending state names even when
   * this tab did not start it. With no sign-in on screen, its page shows it: Renew for a bank already listed,
   * Add a bank otherwise, unless found accounts are on screen, which a toast leaves in place.
   * A refusal for another sign-in than the one on screen is told, and leaves the screen alone.
   * A refusal for a sign-in started here is recorded once logged, for a tab still showing that sign-in.
   */
  const showRefusal = useCallback(
    async (refusal: Refusal) => {
      const shown = shownRef.current;
      const canceled = () => refusal.state !== undefined && canceledRef.current.has(refusal.state);
      const canceledBefore = canceled();
      const note = bankRefusal(refusal, { sandbox: await isSandbox() });
      // Only the bank to open again depends on it: the refusal shows without it.
      const bank = refusal.state ? await peekPending(api.storage, refusal.state).catch(() => null) : null;
      // Read from storage, as an answer read on load comes before the list on screen.
      const stored = bank ? await loadConnections(api.storage).catch(() => connectionsRef.current) : [];
      const renewal = !!bank && [...stored, ...connectionsRef.current].some((c) => sameBank(c.aspsp, bank));
      // Says whether the log holds the refusal.
      const settle = async () => {
        // A newer sign-in took the screen meanwhile: it speaks for itself, and the refusal is only kept.
        if (shownRef.current !== shown) return bank !== null && (await logStop(note, bank.name));
        // Given up, or its bank removed, during the reads above: nothing is told of it. Read on load, it leaves the
        // wait it opened, unless another bank's answer is opening there.
        if (canceled() && !canceledBefore) {
          if (flowRef.current.step === 'connecting' && !flowRef.current.bank) leaveConnecting();
          return false;
        }
        const onScreen = shown !== undefined && refusal.state === shownStateRef.current;
        // Only a refusal for a sign-in started here is logged: anything else pasted or opened is told, not kept.
        const known = bank !== null || onScreen;
        const landing = onScreen
          ? undefined
          : answerLanding({ kind: 'stopped', flow: { step: 'signIn' }, renewal }, screen());
        if ((shown !== undefined && !onScreen) || (landing && 'stay' in landing)) {
          api.toast.warning(text(note.message));
          return known && (await logStop(note, bank?.name));
        }
        if (bank) {
          authAspspRef.current = bank;
          setAuthShown(bank);
        }
        refuseOnScreen(note, landing?.view === 'renew' ? 'renew' : landing ? 'add' : undefined);
        return known && (await logStop(note, authAspspRef.current?.name));
      };
      const logged = await settle();
      // Whatever this screen shows now, another tab may still show the sign-in: it reads the log entry once told.
      // Without that entry, or when this write fails, that tab keeps waiting.
      if (logged && bank && refusal.state) {
        await saveRefused(api.storage, { ...refusal, state: refusal.state }).catch(() => undefined);
      }
      // Over for good, even without that record, or once its cap drops it: the overview no longer tells it waiting.
      if (bank && refusal.state) await settlePending(api.storage, refusal.state).catch(() => undefined);
    },
    [api, isSandbox, leaveConnecting, logStop, refuseOnScreen, text, screen],
  );

  /**
   * The log's detail of a new consent: its bank, whether the one it replaced could not be closed, and the linked
   * accounts the bank no longer provides, named as the log names them.
   */
  const connectionDetail = useCallback(
    async (
      bank: string,
      revokeFailed: Wording | null,
      renewal: { replaced: Connection; lost: Connection['accounts'] } | null,
    ): Promise<Wording> => {
      const open = revokeFailed ? msg('log.previousConsentOpen', { bank, error: revokeFailed }) : null;
      if (!renewal) return open ?? bank;
      // The archived ones too, whose name the user knows.
      const names = await hostAccountsApi(api)
        .getAll(true)
        .then(
          (all) => new Map(all.map((a) => [a.id, a.name])),
          () => new Map<string, string>(),
        );
      const accounts = andList(renewal.lost.map((a) => accountTitle(a, renewal.replaced.accounts, names)));
      const count = renewal.lost.length;
      return open
        ? sentences(open, msg('log.lostAccounts', { count, accounts }))
        : msg('log.renewedLost', { bank, count, accounts });
    },
    [api],
  );

  const finishAuthorization = useCallback(
    async (callback: Grant) => {
      const { state } = callback;
      // Ended by a removal, here or in another tab: an answer for it never connects the bank.
      const endedHere = () => canceledRef.current.has(state);
      const givenUp = () => silentRef.current.has(state);
      const ended = async () => endedHere() || (await wasCanceled(api.storage, state).catch(() => false));
      const shownHere = () => shownRef.current !== undefined && state === shownStateRef.current;
      /** Another tab ended it: this one, if it still shows it, leaves it, and its user is told why by the error. */
      const leaveEnded = () => {
        if (shownHere()) {
          clearSignIn();
          leaveSignIn();
        }
        return new SignInEndedError();
      };
      const unknown = async () => ((await ended()) ? leaveEnded() : new AddonError(msg('auth.unknownState')));
      const pending = await peekPending(api.storage, state);
      // Known as opening before any other wait, so a removal of its bank ends it.
      if (pending) openingRef.current.set(callback, pending);
      if (!pending || (await ended())) {
        if (pending) await dropPending(api.storage, state).catch(() => undefined);
        throw await unknown();
      }
      // Read from storage too: an answer read on load comes before the list on screen.
      const listed = await loadConnections(api.storage).catch(() => connectionsRef.current);
      const holdsBank = (list: Connection[]) => list.some((c) => sameBank(c.aspsp, pending));
      /** Whether another tab removed the bank since: it no longer found this sign-in in storage, to end it. */
      const removedSince = (list: Connection[]) => holdsBank(listed) && !holdsBank(list);
      const renewal = holdsBank([...listed, ...connectionsRef.current]);
      // A new bank whose sign-in is on screen, or read on load, waits on Add a bank for its accounts, unless found
      // accounts are on screen. Any other answer stays where it was given, such as the overview's card, with the way
      // to try again still there, until its session opens. A renewal read on load shows on Renew then.
      const opening = flowRef.current;
      const onLoad = opening.step === 'connecting' && !opening.bank;
      if (viewRef.current === 'settings' || viewRef.current === 'guide') {
        // The user stays there, with what they typed: the overview or a toast tells the answer.
      } else if (!renewal && (onLoad || shownHere()) && !(viewRef.current === 'add' && opening.step === 'accounts')) {
        setView('add');
        setFlow({ step: 'connecting', bank: pending });
      } else if (renewal && onLoad) {
        setView('renew');
        setFlow({ step: 'connecting', bank: pending });
      }
      // Before the answer is spent, or a page closed during the wait would lose the renewal and leave its new session
      // open unseen.
      await awaitListedHashes(pending);
      if (await ended()) {
        if (endedHere()) return leaveConnecting();
        throw leaveEnded();
      }
      // Consumed before the session opens, so a second answer to it, from a paste or another tab, cannot open another.
      if (!(await consumePending(api.storage, state))) throw await unknown();
      // The answer is spent: the sign-in on screen is over whatever comes of it. Sign-ins still waiting, such as one
      // answered by pasting instead, no longer speak for the screen. A newer one still starting is not on screen yet
      // and keeps its attempt: it opens the bank once ready.
      const endShown = () => {
        const shown = shownRef.current === undefined ? undefined : authAspspRef.current;
        if (shown && !sameBank(shown, pending)) {
          for (const [other, signIn] of startedRef.current) {
            if (sameBank(signIn.bank, shown)) startedRef.current.set(other, { ...signIn, offScreen: true });
          }
        }
        if (shownRef.current === attemptRef.current) attemptRef.current++;
        clearSignIn();
      };
      /**
       * A stop after the answer, shown on the page of its sign-in, where the user starts again, over no dialog:
       * Renew for a bank already listed, Add a bank otherwise; told by a toast over found accounts on screen, or
       * while another sign-in is, which goes on.
       * Logged, then recorded for a tab still showing the sign-in, which shows the same stop.
       */
      const stop = async (step: StopFlow['step']) => {
        if (givenUp()) return leaveConnecting();
        const another = shownRef.current !== undefined && !shownHere();
        if (!another) endShown();
        closeDialogOf(pending);
        const flow: StopFlow = { step, bank: pending, renewal };
        if (another || !land(answerLanding({ kind: 'stopped', flow }, screen()))) {
          api.toast.warning(text(stopTitle(flow)));
          leaveConnecting();
        }
        if (step === 'noAccounts' || step === 'unreadable') {
          await writeLog({
            at: Date.now(),
            kind: 'bank',
            ok: false,
            title: msg('log.signInFailed'),
            detail: stopTitle(flow),
          });
        }
        // Even without its log entry: the answer is spent, and a tab still waiting could never finish it.
        await saveRefused(api.storage, { state, error: SIGN_IN_STOPPED[step] }).catch(() => undefined);
      };
      const started = startedRef.current;
      // The bank was removed while its new consent opened: close it rather than leave it open unseen.
      const closeEnded = async ({ session_id: sessionId, access }: Session) => {
        started.delete(state);
        const open = await closeConsent(
          { sessionId, bank: { name: pending.name, country: pending.country }, validUntil: access?.valid_until ?? '' },
          { first: true },
        );
        if (!open) return;
        tellUnclosed(pending.name, open.kept);
        await writeLog({
          at: Date.now(),
          kind: 'bank',
          ok: false,
          title: msg('log.signInFailed'),
          detail: msg('log.consentOpen', { bank: pending.name, error: open.error }),
        });
      };
      /** The sign-in ended while its session opened: nothing to tell when it was here, where the user just did it. */
      const endOpened = async (opened: Session) => {
        const told = endedHere() ? undefined : leaveEnded();
        leaveConnecting();
        // A third tab may still show it: nothing else would tell it that its wait is over.
        if (told) await cancelPending(api.storage, state).catch(() => undefined);
        await closeEnded(opened);
        if (told) throw told;
      };

      let session: Session;
      try {
        session = await (await createClient(api)).createSession(callback.code);
      } catch (e) {
        if (givenUp()) return leaveConnecting();
        if (answerSpent(e)) {
          started.delete(state);
          // The status alone: the API text may echo the code, which is never logged.
          api.logger.warn(`Enable Banking ${e.method} ${e.route} refused the bank's answer (${e.status})`);
          // The same answer would fail again: only a new sign-in can follow.
          return await stop('spent');
        }
        // Enable Banking was not reached or may answer later: the same answer can be tried again.
        if (!(await ended())) {
          if (removedSince(await loadConnections(api.storage).catch(() => listed))) {
            await cancelPending(api.storage, state).catch(() => undefined);
            throw leaveEnded();
          }
          await savePending(api.storage, state, pending).catch(() => undefined);
        }
        throw e;
      }
      // The consent starts once its session opens: Enable Banking's answer gives no date.
      const consentStart = new Date().toISOString();
      const accounts = sessionAccounts(session.accounts);
      if (await ended()) return endOpened(session);
      // A bank that sends no account to read is never listed: nothing could sync. A renewal keeps the consent it had.
      // One whose accounts are all blocked or closed did send them: linking them in the Control Panel would not help.
      if (!accounts.some(isReadable)) {
        await closeEnded(session);
        return await stop(accounts.length ? 'unreadable' : 'noAccounts');
      }
      const connection: Connection = {
        sessionId: session.session_id,
        // The consent length only served the sign-in.
        aspsp: { name: pending.name, country: pending.country },
        validUntil: session.access.valid_until,
        consentStart,
        accounts,
      };
      // Still listed while written: a removal here before the change applies ends it, and nothing is written. So does
      // one in another tab.
      let applied = false;
      let previous: Connection[];
      let list: Connection[];
      try {
        ({ previous, list } = await updateConnections(api.storage, (existing) => {
          if (endedHere() || removedSince(existing)) return existing;
          applied = true;
          return renewConnection(existing, { ...connection, color: defaultBankColor(existing.length) });
        }));
      } catch (e) {
        // The session is open at Enable Banking but not in the list: nothing could ever close it, and the
        // answer is spent, so a new sign-in is the only way on.
        // A log that cannot be written must not hide what the user has to do next.
        await closeEnded(session).catch(() => undefined);
        api.logger.warn(
          `The bank list could not be written after a sign-in: ${e instanceof Error ? e.message : String(e)}`,
        );
        return await stop('notSaved');
      }
      if (!applied) return endOpened(session);
      started.delete(state);
      const replaced = previous.find((c) => sameBank(c.aspsp, pending) && c.sessionId !== session.session_id);
      const arrived = arrivalOf(seen(previous), seen(list), session.session_id);
      // A renewal opens a new session; close the old one rather than leave it open until it expires.
      const open = replaced
        ? await closeConsent(
            { sessionId: replaced.sessionId, bank: replaced.aspsp, validUntil: replaced.validUntil },
            { first: true },
          )
        : null;
      const lost = arrived?.kind === 'renewed' ? arrived.lost : [];
      const logged = await writeLog({
        at: Date.now(),
        kind: 'bank',
        ok: open === null,
        title: replaced ? msg('log.consentRenewed') : msg('log.bankConnected'),
        detail: await connectionDetail(
          pending.name,
          open?.error ?? null,
          replaced && lost.length ? { replaced, lost } : null,
        ),
      });
      // Before the marker: a host store may show it before its write answers, and a return to this tab meanwhile
      // would take it for a sign-in done elsewhere.
      endShown();
      // For a tab still showing this sign-in, once the log tells how the old consent ended. A failed write
      // leaves that tab waiting; the bank stays connected.
      await saveConnected(api.storage, state).catch(() => undefined);
      // The log was the only place that told it: without it, the toast must.
      if (open && !logged) tellUnclosed(pending.name, open.kept);
      // A new bank removed meanwhile, here or in another tab: nothing is left to show of it.
      const gone = !connectionsRef.current.some((c) => c.sessionId === session.session_id);
      if (arrived && (arrived.kind === 'renewed' || !gone)) landArrival(pending, arrived);
      else leaveConnecting();
    },
    [
      api,
      writeLog,
      closeConsent,
      tellUnclosed,
      awaitListedHashes,
      text,
      clearSignIn,
      leaveConnecting,
      leaveSignIn,
      closeDialogOf,
      connectionDetail,
      land,
      landArrival,
      screen,
      seen,
      setFlow,
      setView,
    ],
  );

  const completeAuthorization = useCallback(
    (callback: Grant) =>
      finishAuthorization(callback)
        .catch((e: unknown) => {
          leaveConnecting();
          throw e;
        })
        .finally(() => {
          openingRef.current.delete(callback);
          // It may have taken a newer sign-in, to another bank, off the screen: the overview tells it from now on.
          void readPending();
        }),
    [finishAuthorization, leaveConnecting, readPending],
  );

  // A rerun must not consume the same answer twice.
  const handledSearchRef = useRef<string>(undefined);
  useEffect(() => {
    if (handledSearchRef.current === search) return;
    handledSearchRef.current = search;
    const callback = parseCallback(search);
    if (!callback) return;
    const onLoad = flowRef.current.step === 'connecting';
    ('error' in callback ? showRefusal(callback) : completeAuthorization(callback)).catch(fail).finally(() => {
      if (onLoad && !landedRef.current && flowRef.current.step === 'choose') {
        answerLostRef.current = true;
        resumeGuide();
      }
      void readPending();
    });
  }, [search, completeAuthorization, showRefusal, fail, readPending, resumeGuide]);

  /** Desktop has no address for the bank to return to, so the user pastes the one their redirect page shows. */
  const submitReturnUrl = async (pasted: string) => {
    const callback = parseCallback(searchFromPasted(pasted));
    if (!callback) {
      api.toast.error(text(msg('auth.noAnswerInAddress')));
      return false;
    }
    const { state } = callback;
    if (state) answeringRef.current.add(state);
    try {
      if ('error' in callback) await showRefusal(callback);
      else await completeAuthorization(callback);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      if (state) answeringRef.current.delete(state);
      // A sign-in waiting on the overview, answered or put back for a new try.
      void readPending();
    }
  };

  // What Enable Banking lists for the saved application: see `loadCountries`.
  const catalogRef = useRef<{ countries?: Promise<string[]>; banks: Map<string, Promise<Aspsp[]>> }>({
    banks: new Map(),
  });

  // One credentials operation at a time: they share the check token and the vault. The hook outlives Settings,
  // so leaving and reopening it while a check runs would otherwise start a second one.
  const credentialsQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const oneAtATime = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = credentialsQueueRef.current.then(operation, operation);
    credentialsQueueRef.current = next.catch(() => {});
    return next;
  };

  const credentialDeps = (): CredentialDeps => ({
    secrets: api.secrets,
    storage: api.storage,
    network: api.network,
    log: (message) => api.logger.warn(message),
    sign: signJwt,
    now: () => Math.floor(Date.now() / 1000),
    clock: () => Date.now(),
  });

  /** Enable Banking accepted the saved credentials: what refused them before is over. */
  const accepted = async (found: CheckedApplication) => {
    const acceptedAt = found.checkedAt ?? Date.now();
    setSavedAppId(found.kid);
    setApplication(found);
    setConfigured(true);
    setRefusal((shown) => (shown && shown.at > acceptedAt ? shown : undefined));
    // The application may list other countries and banks: Add a bank reads them again.
    catalogRef.current = { banks: new Map() };
    // Without it, the later time of this check already outdates the refusal; one kept since, by another tab, holds.
    await clearRefusal(api.storage, acceptedAt).catch(() => undefined);
  };

  /**
   * Checks the candidate with Enable Banking, then saves it; nothing saved changes when the check fails. Another
   * application than the one saved is not written: the answer names both, for the user to confirm by calling again
   * with it (`confirmed`), which checks the candidate again. Meanwhile no credentials operation waits, so the saved
   * application is read again then, and one the user was not shown is asked about in turn.
   */
  const saveCredentials = (candidate: NewCredentials, confirmed?: OtherApplication): Promise<SaveOutcome> =>
    oneAtATime(async () => {
      const deps = credentialDeps();
      // Checked again once confirmed: the time of the first check could predate a refusal of the saved
      // credentials while the user was thinking, which would then outdate the ones just accepted.
      const checked = await checkCredentials(deps, candidate);
      if ('problem' in checked) return { problem: checked.problem };
      const found = checked.application;
      let writing = false;
      // Dated once the new credentials are written, as a sync sent before still used the previous ones.
      let saved: CheckedApplication;
      try {
        const replaces = await replacedApplication(deps, found.kid);
        const asked = replaces?.kid === confirmed?.replaces.kid && found.kid === confirmed?.application.kid;
        if (replaces && !asked) return { other: { application: found, replaces } };
        writing = true;
        const store = (replacing: string | undefined) => storeCredentials(deps, candidate, found, { replacing });
        try {
          saved = await store(replaces?.kid);
        } catch (e) {
          // Another tab saved other credentials since: nothing was written, and the user is asked about them.
          if (!(e instanceof ReplacedMeanwhileError)) throw e;
          const now = await replacedApplication(deps, found.kid);
          // The screen shows what the vault holds now, whatever the user answers.
          await readCredentials().catch(() => undefined);
          if (now) return { other: { application: found, replaces: now } };
          saved = await store(undefined);
        }
      } catch (e) {
        // The vault may not hold what it did before: the screen shows what it holds now.
        if (writing) await readCredentials().catch(() => undefined);
        return { problem: wordingOf(e) };
      }
      await accepted(saved);
      api.toast.success(text(msg('settings.saved')));
      return 'saved';
    });

  /** Checks the saved credentials again and keeps what it learns, a refusal included, which `refusedAt` tells. */
  const checkSavedCredentials = (): Promise<'ok' | 'refused' | { problem: Wording }> =>
    oneAtATime(async () => {
      const deps = credentialDeps();
      try {
        // Read when the check runs, not when it was asked for: a save queued before it may have changed the id.
        const appId = await api.secrets.get(APP_ID_SECRET);
        if (!appId) return { problem: msg('errors.notConfigured') };
        const checked = await checkCredentials(deps, { appId });
        if ('problem' in checked) {
          if (!checked.refused) return { problem: checked.problem };
          const refused = { kid: appId, at: Date.now() };
          setRefusal(refused);
          await saveRefusal(api.storage, refused).catch(() =>
            api.logger.warn('The refusal of the credentials could not be kept'),
          );
          return 'refused';
        }
        await accepted(checked.application);
        // Only what Settings shows without a call: the verdict stands without it.
        await saveApplication(deps.storage, checked.application).catch(() =>
          api.logger.warn('The checked application could not be kept'),
        );
        return 'ok';
      } catch (e) {
        return { problem: wordingOf(e) };
      }
    });

  /**
   * The bank's texts of the last transactions imported, to try the rewrite rules on: read from Wealthfolio, never asked
   * of the bank. None when they cannot be read, as the preview has examples.
   */
  const readBankTexts = useCallback(async () => {
    try {
      const linked = new Set(connectionsRef.current.flatMap((c) => c.accounts.flatMap((a) => a.accountId ?? [])));
      return recentBankTexts((await Promise.all([...linked].map((id) => api.activities.getAll(id)))).flat());
    } catch {
      api.logger.warn('The last transactions could not be read for the preview');
      return [];
    }
  }, [api]);

  /**
   * Saves the return address as given: Settings and the setup guide check it first (`checkReturnAddress`). Never logs
   * it. `quiet`: the page says it itself. `ifNone`, for an address the user did not type: one that another tab saved
   * meanwhile stays, and shows. Says whether the address is saved.
   */
  const saveRedirectUrl = async (url: string, { quiet = false, ifNone = false } = {}) => {
    try {
      const other = ifNone && (await api.storage.get(REDIRECT_KEY));
      if (other && other !== url) {
        setRedirectUrl(other);
        return false;
      }
      await api.storage.set(REDIRECT_KEY, url);
      setRedirectUrl(url);
      setRedirectUnread(false);
      if (!quiet) api.toast.success(text(msg('settings.returnAddress.saved')));
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  /** The setup guide's screen is done: on to the next one, or out of the guide. */
  const continueGuide = () => {
    const next = nextInGuide(guide);
    if (next === 'overview') setView(next);
    else openGuide(next);
  };

  /** On from the bank of a guide reopened, as it is: nothing is saved. */
  const continueFromBank = () => {
    const next = nextInGuide(3);
    setFlow({ step: 'choose' });
    if (next === 'overview') setView(next);
    else openGuide(next);
  };

  /**
   * Says whether the settings were written; if not, the screen goes back to what is stored. `before`: what must be
   * stored first, done in the same turn; it never rejects.
   */
  const updateSettings = async (patch: Partial<Settings>, before?: () => Promise<void>) => {
    // A copy, so the same change asked twice is two changes.
    const change = { ...patch };
    settingsPendingRef.current.push(change);
    keepSettings(storedSettingsRef.current, settingsKeptRef.current);
    const write = settingsQueueRef.current.then(before).then(() => patchSettings(api.storage, change));
    settingsQueueRef.current = write.catch(() => {});
    const over = () => (settingsPendingRef.current = settingsPendingRef.current.filter((c) => c !== change));
    try {
      const written = await write;
      over();
      keepSettings(written, ++settingsTickRef.current);
      return true;
    } catch (e) {
      over();
      keepSettings(storedSettingsRef.current, settingsKeptRef.current);
      fail(e);
      return false;
    }
  };

  /**
   * The countries where the saved application lists banks, as Enable Banking gives them, never a list made here.
   * Read once per session, as each country's banks: only a success is kept, and new credentials start again.
   * A failure rejects, for Add a bank to explain it where the list would be.
   */
  const loadCountries = useCallback((): Promise<string[]> => {
    const catalog = catalogRef.current;
    const read = (catalog.countries ??= (async () => {
      const { countries } = await (await createClient(api)).getApplication();
      return Array.isArray(countries) ? countries.filter((c): c is string => typeof c === 'string') : [];
    })());
    // A list that failed or came empty is read again next time: the application may be fixed meanwhile.
    void read.then(
      (countries) => {
        if (!countries.length && catalog.countries === read) catalog.countries = undefined;
      },
      () => {
        if (catalog.countries === read) catalog.countries = undefined;
      },
    );
    return read;
  }, [api]);

  /** The banks Enable Banking lists in `country`, one entry per kind of sign-in, read once per session. */
  const loadBanks = useCallback(
    (country: string): Promise<Aspsp[]> => {
      const { banks } = catalogRef.current;
      const read = banks.get(country) ?? (async () => (await createClient(api)).listAspsps(country))();
      banks.set(country, read);
      void read.catch(() => {
        if (banks.get(country) === read) banks.delete(country);
      });
      return read;
    },
    [api],
  );

  /**
   * The bank's maximum consent length, as the sign-in came with it or else as Enable Banking lists it: a renewal or
   * a new try after a refusal knows only the name and the country. Without an answer the sign-in asks the default
   * length, as it always did, and says nothing: the bank may then refuse a length it does not allow.
   */
  const consentMaximum = async (bank: Pick<Aspsp, 'name' | 'country' | 'maximum_consent_validity'>) => {
    if (bank.maximum_consent_validity !== undefined) return bank.maximum_consent_validity;
    try {
      return bankConsentMaximum(await (await createClient(api)).listAspsps(bank.country), bank);
    } catch (e) {
      // The status alone, as for a refused answer: the API's text is not logged.
      api.logger.warn(
        e instanceof ApiError
          ? `Enable Banking ${e.method} ${e.route} refused the bank list (${e.status}), so the default consent length applies`
          : 'Could not read the bank list, so the default consent length applies',
      );
      return undefined;
    }
  };

  /**
   * `ready`: called once the sign-in is saved, so its bank's answer can finish it. `on`: the page it shows on,
   * whatever page it starts from.
   */
  const connect = async (aspsp: FlowBank, { ready, on }: { ready?: () => void; on?: FlowPage } = {}) => {
    // Enable Banking refuses a sign-in without a redirect URL, in words that do not say which one.
    if (!redirectUrl) {
      api.toast.error(text(msg('addBank.missingReturnAddress')));
      return;
    }
    // The sign-in shows on the page it starts on; from the overview, on Renew for a bank already listed, else on
    // Add a bank. The page moves to the wait while it starts.
    const listed = connectionsRef.current.find((c) => sameBank(c.aspsp, aspsp));
    const current = viewRef.current;
    const page: FlowPage = on ?? (current === 'add' || current === 'renew' ? current : listed ? 'renew' : 'add');
    setAuthBank(aspsp);
    if (current !== page) setView(page);
    setFlow({ step: 'signIn' });
    const state = crypto.randomUUID();
    const started = startedRef.current;
    const bank = { name: aspsp.name, country: aspsp.country };
    // Listed before the wait, so a removal meanwhile ends it.
    started.set(state, { bank, startingOn: page });
    // Before the attempt is counted, so a newer sign-in started meanwhile still wins below.
    const mode = returnMode(await hostRedirectUriOnce(), redirectUrl);
    if (!started.has(state)) return;
    const attempt = ++attemptRef.current;
    started.set(state, { bank, attempt, startingOn: page });
    // After the attempt is counted, like the request to Enable Banking: a later choice made meanwhile keeps the
    // screen, and a removal meanwhile ends this one.
    const maximum = await consentMaximum(aspsp);
    if (!started.has(state)) return;
    const target = maximum === undefined ? aspsp : { ...aspsp, maximum_consent_validity: maximum };
    let url: string;
    try {
      ({ url } = await (
        await createClient(api)
      ).startAuth({
        aspsp: target,
        redirectUrl,
        state,
        validUntil: consentValidUntil(maximum, Date.now()),
        language: signInLanguage(language),
      }));
      await savePending(api.storage, state, {
        name: target.name,
        country: target.country,
        ...(maximum !== undefined && { maximum_consent_validity: maximum }),
      });
    } catch (e) {
      started.delete(state);
      // The sign-in on screen, if any, keeps it, and still shows its own stop; without one, the choice of a bank
      // comes back.
      fail(e);
      if (attempt === attemptRef.current) {
        setAuthBank(authAspspRef.current);
        // A sign-in of another page does not show on this one; Renew, with none, gives way to the overview.
        const shownHere = authAspspRef.current !== undefined && authPageRef.current === viewRef.current;
        if (!shownHere && flowRef.current.step === 'signIn') {
          setFlow({ step: 'choose' });
          if (viewRef.current === 'renew') leaveRenew();
        }
      }
      return;
    }
    // Canceled, or its bank removed, while it started: nothing must finish it.
    if (!started.has(state)) {
      await dropPending(api.storage, state).catch(() => undefined);
      return;
    }
    ready?.();
    // A double click: the later sign-in opens the bank, this one stays valid for pasting.
    if (attempt !== attemptRef.current) return;
    // It replaces the older ones to its bank, which the overview no longer tells.
    let replaced = false;
    for (const [older, signIn] of started) {
      if (!signIn.offScreen || !sameBank(signIn.bank, bank)) continue;
      started.set(older, { ...signIn, offScreen: undefined });
      replaced = true;
    }
    if (replaced) void readPending();
    started.set(state, { bank, attempt });
    shownRef.current = attempt;
    shownStateRef.current = state;
    authAspspRef.current = target;
    setAuthShown(target);
    authRenewalRef.current = listed !== undefined;
    authBeforeRef.current = listed;
    authPageRef.current = page;
    // It shows on its page once ready, even if a renewal that finished while it started sent the flow back to the
    // choice of a bank.
    if (page === 'add' && flowRef.current.step === 'choose') setFlow({ step: 'signIn' });
    setAuthBank(target);
    setAuthUrl(url);
    setAuthStatus('waiting');
    setAuthMode(mode);
    setAuthNote(undefined);
    setCanReopen(true);

    const outcome = await openAuthPage(hostNavigation(api.navigation), {
      url,
      state,
      mode,
      isCurrent: () => attempt === attemptRef.current,
    });
    // Read when the outcome lands, not before: a newer sign-in may have taken the screen meanwhile.
    const onScreen = () => attempt === shownRef.current;
    // Off the screen but told by the overview: the user did not replace it, so what its bank answers is told too.
    const expected = () => onScreen() || started.get(state)?.offScreen;
    if (outcome.kind === 'returned') {
      const { callback } = outcome;
      // A refusal ends only this sign-in: once replaced on screen, the user already moved on, and it is only no longer
      // waiting for its bank.
      if ('error' in callback) {
        if (expected()) await showRefusal(callback);
        else await settlePending(api.storage, state).catch(() => undefined);
        void readPending();
        return;
      }
      // An earlier sign-in that still comes back is valid: its state is in the pending store.
      // Once replaced on screen, its failure is not worth a toast: the user already moved on.
      const awaited = expected();
      await completeAuthorization(callback).catch((e: unknown) => {
        // One another tab ended has just left the screen: it is told if it was there as its answer came, unless the
        // user ended it here meanwhile.
        if (e instanceof SignInEndedError ? awaited && !canceledRef.current.has(state) : expected()) fail(e);
        if (onScreen()) setAuthStatus('manual');
      });
      return;
    }
    // A newer sign-in shows its own link; this one was replaced.
    if (!onScreen()) return;
    setAuthStatus(outcome.kind);
    if (outcome.kind === 'manual' && outcome.note) {
      announce(outcome.note);
      await logStop(outcome.note, aspsp.name);
    }
  };

  /**
   * On the web the bank may come back to another tab, the addon route, which connects it or shows its refusal
   * there, while this one still shows the sign-in to paste. That tab records the state once the bank is saved,
   * or once the refusal is logged: the sign-in shown here ends for its own state only, never for another sign-in
   * to the same bank. A refusal shows here as it did there, without a second log entry or a change of view.
   * Says whether the sign-in shown here is still waiting, or whether it read the bank list to close it.
   */
  const closeIfFinishedElsewhere = useCallback(async (): Promise<'waiting' | 'connected' | undefined> => {
    const shown = shownRef.current;
    const state = shownStateRef.current;
    const bank = authAspspRef.current;
    if (shown === undefined || !state || !bank) return;
    // Given up in another tab, from its overview: over, with nothing to show, as when its bank is removed there. Read
    // last, as a sign-in that connected or was refused meanwhile tells that instead.
    const givenUp = async () => {
      if (!(await wasCanceled(api.storage, state)) || shownRef.current !== shown) return false;
      clearSignIn();
      leaveSignIn();
      return true;
    };
    if (authStatus !== 'opened' && authStatus !== 'manual') {
      // The host brings back the answer it waits for: only a give-up in another tab ends that wait from here.
      if (authStatus !== 'waiting' || (await wasConnected(api.storage, state))) return;
      if ((await refusedFor(api.storage, state)) === null) await givenUp();
      return;
    }
    if (!(await wasConnected(api.storage, state))) {
      const refusal = await refusedFor(api.storage, state);
      if (shownRef.current !== shown) return;
      if (!refusal) return (await givenUp()) ? undefined : 'waiting';
      // The sign-in ended there after the bank's answer: the same stop shows here.
      const stopped = (Object.keys(SIGN_IN_STOPPED) as Array<keyof typeof SIGN_IN_STOPPED>).find(
        (step) => SIGN_IN_STOPPED[step] === refusal.error,
      );
      if (stopped) {
        const flow: StopFlow = { step: stopped, bank, renewal: authRenewalRef.current };
        clearSignIn();
        closeDialogOf(bank);
        if (!land(answerLanding({ kind: 'stopped', flow }, screen()))) api.toast.warning(text(stopTitle(flow)));
        await readLog();
        return;
      }
      const note = bankRefusal(refusal, { sandbox: await isSandbox() });
      if (shownRef.current !== shown) return;
      refuseOnScreen(note);
      await readLog();
      return;
    }
    // As shown before the read, or when the renewal started if a read meanwhile already showed its new session:
    // a renewal finished there takes over from the session it held.
    const before = authBeforeRef.current;
    const shownList = before ? [before, ...connectionsRef.current] : connectionsRef.current;
    const renewal = authRenewalRef.current;
    let stored: Connection[];
    finishedRef.current = bank;
    try {
      stored = (await refreshConnections(api.storage)) ?? connectionsRef.current;
    } finally {
      finishedRef.current = undefined;
    }
    if (shownRef.current !== shown) return 'connected';
    // A sign-in still starting keeps its attempt: it opens the bank once ready.
    clearSignIn();
    // The same destination as when the answer comes back here. Removed there meanwhile: the sign-in is over all
    // the same, with nothing to show.
    const fresh = stored.find((c) => sameBank(c.aspsp, bank));
    const arrived = fresh && arrivalOf(seen(shownList), seen(stored), fresh.sessionId, renewal);
    if (arrived) landArrival(bank, arrived);
    // Removed there meanwhile: the sign-in is over all the same, with nothing to show.
    else leaveSignIn();
    await readLog();
    await loadStats(stored);
    return 'connected';
  }, [
    api,
    authStatus,
    isSandbox,
    leaveSignIn,
    loadStats,
    readLog,
    refuseOnScreen,
    clearSignIn,
    closeDialogOf,
    land,
    landArrival,
    screen,
    seen,
    text,
  ]);

  // The other tab may still be saving the bank or logging the refusal when the user comes back, so storage is
  // read again for a while. Each return reads the bank list once, unless closing the sign-in just did: another
  // tab may have renewed or removed a bank, and the open dialog follows it.
  useEffect(() => {
    let run = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The focus and the visibility change often come together: one read serves both.
    let reading = false;
    const readList = async () => {
      if (reading) return;
      reading = true;
      try {
        await refreshConnections(api.storage);
      } finally {
        reading = false;
      }
    };
    const watch = (id: number, left: number) =>
      closeIfFinishedElsewhere().then((outcome) => {
        if (outcome === 'waiting' && left > 0 && id === run) {
          timer = setTimeout(() => void watch(id, left - 1).catch(fail), RECHECK_MS);
        }
        return outcome;
      });
    // The Spending tracker is set in Wealthfolio's settings: the user may have changed it while away.
    const readSpendingBack = once(() => readSpending(true));
    // So are the accounts, which the user may have added, renamed or archived there.
    const readAccountsOnce = once(readAccountsBack);
    // Another tab may have started, finished or given up a sign-in meanwhile.
    const readPendingBack = once(readPending);
    const readUnclosedBack = once(readUnclosed);
    const readSetupOnce = once(readSetupBack);
    // Another tab may have run the auto sync, or written to the history.
    const readAutoSyncOnce = once(readAutoSyncBack);
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      void readAccountsOnce();
      void readSpendingBack();
      void readPendingBack();
      void readUnclosedBack();
      void readSetupOnce();
      clearTimeout(timer);
      void watch(++run, RECHECKS)
        .then(async (outcome) => {
          const connected = outcome === 'connected';
          if (!connected) await readList();
          // Last, as it may read the list too: a sign-in finished in another tab is told from the list shown before.
          await readAutoSyncOnce(connected);
        })
        .catch(fail);
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      run++;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [
    api,
    closeIfFinishedElsewhere,
    fail,
    readAccountsBack,
    readSpending,
    readPending,
    readUnclosed,
    readSetupBack,
    readAutoSyncBack,
  ]);

  // Wealthfolio shows the page again with a new `visit`, the iframe having stayed mounted meanwhile.
  const visited = useRef(visit);
  useEffect(() => {
    if (visited.current === visit) return;
    visited.current = visit;
    setArrival(undefined);
    void readAccountsBack();
    void readSpending(true);
    void readPending();
    void readUnclosed();
    void readSetupBack();
    void readAutoSyncBack(true);
  }, [visit, readAccountsBack, readSpending, readPending, readUnclosed, readSetupBack, readAutoSyncBack, setArrival]);

  /** A new sign-in, with a new state, since the provider ties each link to one state. */
  const reopenAuth = () => (authAspspRef.current ? connect(authAspspRef.current) : Promise.resolve());

  /** Renews a bank on its own page, from any Renew, of the overview or of Add a bank: no dialog stays open over it. */
  const renew = (sessionId: string) => {
    const connection = connectionsRef.current.find((c) => c.sessionId === sessionId);
    if (!connection) return Promise.resolve();
    setDialog(null);
    return connect(connection.aspsp, { on: 'renew' });
  };

  /** The sign-ins the overview tells waiting for their bank, as they stand now. */
  const waiting = useMemo(
    () => waitingSignIns(pending, { now, connections, started: NONE }),
    [pending, now, connections],
  );

  /**
   * Ends sign-ins waiting for their bank, for good: an answer that comes later connects nothing, here, in another
   * tab or after a reload. Each is tried whatever became of the others; a failure is told.
   */
  const endPending = async (states: readonly string[]) => {
    let failed: { error: unknown } | undefined;
    // All of them before any wait, or one could finish meanwhile.
    for (const state of states) {
      startedRef.current.delete(state);
      canceledRef.current.add(state);
      silentRef.current.add(state);
    }
    for (const state of states) {
      await cancelPending(api.storage, state).catch((error: unknown) => (failed ??= { error }));
    }
    if (failed) fail(failed.error);
    await readPending();
  };

  /** Gives up every sign-in the overview tells waiting. */
  const abandonPending = () => endPending(waiting.map((p) => p.state));

  /**
   * A new sign-in to a bank the overview tells waiting, on its page. The older ones to it end once it is saved: one
   * that cannot start leaves them, their answer still able to finish them.
   */
  const reopenPending = (bank: PendingAspsp) => {
    const older = waiting.filter((p) => sameBank(p.bank, bank)).map((p) => p.state);
    return connect(bank, { ready: () => void endPending(older) });
  };

  /** The consents left open the overview tells, as they stand now. */
  const leftOpen = useMemo(() => shownUnclosed(unclosed, savedList, now), [unclosed, savedList, now]);

  /** Gives up those the overview tells: they stay open until their end, and the addon forgets them. */
  const ignoreUnclosed = async () => {
    try {
      await dropUnclosed(
        api.storage,
        leftOpen.map((c) => c.sessionId),
      );
      // It was about them: one hidden meanwhile may show later.
      setUnclosedProblem(undefined);
    } catch (e) {
      fail(e);
    }
    await readUnclosed();
  };

  /** Tells why a change on `shown`, a bank another tab renewed or removed first, was not made. */
  const tellGone = (
    sessionId: string,
    shown: Connection | undefined,
    list: Connection[],
    options: { uid?: string; created?: string } = {},
  ): ChangeOutcome => {
    told(sessionId);
    if (shown) api.toast.warning(text(goneNotice(shown, successor(list, shown, options.uid), options)));
    return 'gone';
  };

  /**
   * Forgets the Wealthfolio accounts an earlier try created for these bank accounts that the user deleted or archived
   * since. To call before the bank list is read: once it is, nothing may be awaited until one of them is linked or
   * another is created, or a save at the same time would create a second one.
   */
  const forgetDeleted = async (keys: readonly string[]) => {
    const made = keys.map((key) => ({ key, left: createdRef.current.get(key), linked: linkedNewRef.current.get(key) }));
    if (made.every(({ left, linked }) => !left && linked === undefined)) return;
    await readAccounts();
    const there = (id: string) => hostRef.current.accounts.some((a) => a.id === id && !a.isArchived);
    // Only what this read was asked for: one created meanwhile may be missing from it.
    for (const { key, left, linked } of made) {
      if (left && createdRef.current.get(key) === left && !there(left.id)) createdRef.current.delete(key);
      if (linked !== undefined && linkedNewRef.current.get(key) === linked && !there(linked)) {
        linkedNewRef.current.delete(key);
      }
    }
  };

  /**
   * Saves an account's settings on its session as storage holds it. Once another tab renewed or removed the bank,
   * nothing changes: the new consent is never edited unseen, the dialog follows the list (`follow`), and the user
   * is told why. Nor once the account is no longer as the screen showed it (`shown`), and the screen says so. "Create
   * and link" checks both before it creates the Wealthfolio account.
   */
  const saveAccount = (
    sessionId: string,
    uid: string,
    patch: AccountChoice['patch'],
    shownSettings: ShownSettings,
    /** Told once the settings are written: what the account now holds, and the Wealthfolio account this save created. */
    onWritten?: (settings: AccountSettings, created?: string) => void,
  ): Promise<ChangeOutcome> =>
    changing(sessionId, async () => {
      const shown = connectionsRef.current.find((c) => c.sessionId === sessionId);
      const key = `${sessionId}:${uid}`;
      try {
        // The name only names a Wealthfolio account created here: it is not a setting of the bank account.
        const { name, ...settings } = patch;
        const ignore = 'ignored' in settings;
        const over = (list: Connection[], change: AccountPatch, shown = shownSettings) =>
          saveOver(list, { sessionId, uid, patch: change, shown, absent: hostRef.current.absent });
        let accountId = 'ignored' in settings ? undefined : settings.accountId;
        let created: string | undefined;
        if (accountId === NEW_ACCOUNT) {
          await forgetDeleted([key]);
          const stored = (await refreshConnections(api.storage)) ?? connectionsRef.current;
          const connection = stored.find((c) => c.sessionId === sessionId);
          const source = connection?.accounts.find((a) => a.uid === uid);
          if (!connection || !source) {
            const earlier = createdRef.current.get(key);
            createdRef.current.delete(key);
            return tellGone(sessionId, shown, stored, { uid, created: earlier?.name });
          }
          if (over(stored, settings).verdict === 'changed') return 'changed';
          const create = () => {
            const creating = api.accounts
              .create(buildAccountPayload(connection.aspsp.name, source, name, connection.accounts))
              .finally(() => creatingRef.current.delete(key));
            creatingRef.current.set(key, creating);
            return creating;
          };
          const left = createdRef.current.get(key);
          const account = left ?? (await (creatingRef.current.get(key) ?? create()));
          createdRef.current.set(key, account);
          if (!left) await readAccounts();
          accountId = account.id;
          created = account.name;
        }
        const change: AccountPatch =
          'ignored' in settings ? settings : { ...settings, ...(accountId && { accountId }) };
        let saved: ReturnType<typeof saveOver> | undefined;
        let linkedHere = false;
        const { list } = await updateConnections(api.storage, (current) => {
          const held = current.find((c) => c.sessionId === sessionId)?.accounts.find((a) => a.uid === uid);
          // Two saves here waited for the same creation, and the other linked it first: that is no change elsewhere.
          linkedHere = created !== undefined && held?.accountId === accountId;
          saved = over(current, change, linkedHere ? { ...shownSettings, target: accountId! } : shownSettings);
          return saved.list;
        });
        const { verdict, settings: written } = saved!;
        if (verdict === 'changed') {
          // Kept for a new try, which links it rather than create another one.
          if (created !== undefined && !linkedHere) {
            const bank = list.find((c) => c.sessionId === sessionId)!.aspsp.name;
            api.toast.warning(text(msg('changedElsewhere.createdUnlinked', { account: created, bank })));
          }
          // A read that started later but ended first may have kept the list that refused the save from the screen.
          await refreshConnections(api.storage).catch(() => undefined);
          return 'changed';
        }
        if (verdict !== 'kept' || linkedHere) createdRef.current.delete(key);
        if (verdict === 'gone') return tellGone(sessionId, shown, list, { uid, created });
        if (written) {
          markWritten(sessionId);
          onWritten?.(written, created !== undefined ? accountId : undefined);
        }
        // A new link brings the totals of its Wealthfolio account, over a read of the former one still under way;
        // an account left out of imports loses its own.
        if (accountId || ignore) {
          // The list shown, as a save with nothing to write may give back an older one.
          void loadStats(connectionsRef.current).catch(() =>
            api.logger.warn('The totals could not be read again after a new link'),
          );
        }
        await readSpending();
        return 'saved';
      } catch (e) {
        fail(e);
        // The editor moved to the new consent, where a new try would create another account: name this one.
        const made = createdRef.current.get(key);
        const notice = changingRef.current.get(sessionId)?.notice;
        if (made && notice) {
          createdRef.current.delete(key);
          told(sessionId);
          api.toast.warning(text(msg('changedElsewhere.createdUnlinked', { account: made.name, bank: notice.bank })));
        }
        return 'failed';
      }
    });

  const setColor = (sessionId: string, color: string): Promise<ChangeOutcome> =>
    changing(sessionId, async () => {
      const shown = connectionsRef.current.find((c) => c.sessionId === sessionId);
      try {
        const { previous, list } = await updateConnections(api.storage, (current) =>
          setBankColor(current, sessionId, color),
        );
        if (!previous.some((c) => c.sessionId === sessionId)) return tellGone(sessionId, shown, list);
        markWritten(sessionId);
        return 'saved';
      } catch (e) {
        fail(e);
        return 'failed';
      }
    });

  /**
   * Saves the choices made on the found accounts of a new bank, one account after the other, and stops at the
   * first that is not saved, the found accounts still on screen. An account changed elsewhere stops it before anything
   * is written or created, unless it changes while the others are saved. Then the overview tells what was linked, and
   * the bank syncs. In the setup guide nothing syncs, as its import comes next, even when an auto sync ended the setup
   * meanwhile.
   */
  const linkAccounts = async (sessionId: string, choices: readonly AccountChoice[]): Promise<LinkOutcome> => {
    const written: Record<string, AccountSettings> = {};
    const unsaved = new Set<string>();
    const changed = (uid: string): LinkOutcome => ({
      outcome: 'changed',
      uid,
      others: [...unsaved].filter((u) => u !== uid),
      written,
    });
    setLinking(sessionId);
    try {
      const asked: AccountChoice[] = [];
      // Within `changing`, so a bank renewed or removed meanwhile is told here, with the account an earlier try created.
      const stopped = await changing(sessionId, async (): Promise<LinkOutcome | undefined> => {
        const before = connectionsRef.current.find((c) => c.sessionId === sessionId);
        const creating = ({ patch }: AccountChoice) => 'accountId' in patch && patch.accountId === NEW_ACCOUNT;
        try {
          await forgetDeleted(choices.filter(creating).map(({ uid }) => `${sessionId}:${uid}`));
          const list = (await refreshConnections(api.storage)) ?? connectionsRef.current;
          // One left by an earlier try may be chosen here for another bank account.
          const chosen = choices.reduce(
            (now, { uid, patch }) =>
              'accountId' in patch && patch.accountId && patch.accountId !== NEW_ACCOUNT
                ? updateAccount(now, sessionId, uid, { accountId: patch.accountId })
                : now,
            list,
          );
          let first: string | undefined;
          for (const choice of choices) {
            const { name: _name, ...rest } = choice.patch;
            // Created and linked by an earlier try that stopped at a later account: another would be a duplicate, so
            // the rest of the choice goes to the account it created.
            const key = `${sessionId}:${choice.uid}`;
            const made = creating(choice) ? linkedNewRef.current.get(key) : undefined;
            const patch =
              made === undefined || takenFrom(chosen, key, made) ? choice.patch : { ...rest, accountId: made };
            const { absent } = hostRef.current;
            const { verdict } = saveOver(list, { ...choice, sessionId, patch, absent });
            if (verdict === 'gone') {
              // The bank is gone, or renewed, for every choice: the one whose account an earlier try created says more.
              const left = choices.find((c) => createdRef.current.has(`${sessionId}:${c.uid}`)) ?? choice;
              const leftKey = `${sessionId}:${left.uid}`;
              const created = createdRef.current.get(leftKey)?.name;
              createdRef.current.delete(leftKey);
              return { outcome: tellGone(sessionId, before, list, { uid: left.uid, created }), uid: left.uid, written };
            }
            if (verdict === 'changed') first ??= choice.uid;
            if (verdict !== 'kept') unsaved.add(choice.uid);
            asked.push({ ...choice, patch });
          }
          if (first !== undefined) return changed(first);
          // Only now: a click refused leaves it for the next try.
          forgetTaken(chosen);
        } catch (e) {
          fail(e);
          return { outcome: 'failed', written };
        }
      });
      if (stopped) return stopped;
      for (const { uid, patch, shown } of asked) {
        // The account this save created, not the link read after it, which another tab may have changed since.
        const outcome = await saveAccount(sessionId, uid, patch, shown, (settings, created) => {
          written[uid] = settings;
          if (created !== undefined) linkedNewRef.current.set(`${sessionId}:${uid}`, created);
        });
        if (outcome === 'changed') return changed(uid);
        if (outcome !== 'saved') return { outcome, uid, written };
        unsaved.delete(uid);
      }
      // All saved: nothing is left to try again. The setup guide leads back here, where another account asked for
      // is another one to create.
      for (const { uid } of choices) linkedNewRef.current.delete(`${sessionId}:${uid}`);
    } finally {
      setLinking(undefined);
    }
    const connection = connectionsRef.current.find((c) => c.sessionId === sessionId);
    if (!connection) return { outcome: 'gone', written };
    const inGuide = guideOpenRef.current;
    const next = nextInGuide(3);
    if (inGuide && next !== 'overview') {
      setFlow({ step: 'choose' });
      openGuide(next);
      return { outcome: 'saved', written };
    }
    const arrived = linkedArrival(seen([connection])[0]);
    setArrival(arrived);
    // The user may have left Add a bank while the choices were saved: they stay where they went.
    if (viewRef.current === 'add') setView('overview');
    const flow = flowRef.current;
    if (flow.step === 'accounts' && flow.sessionId === sessionId) setFlow({ step: 'choose' });
    if (!inGuide && arrived.kind === 'connected' && arrived.linked)
      await sync({ sessionId }, 'manual', { keepArrival: true, first: true });
    return { outcome: 'saved', written };
  };

  /**
   * The setup guide's import: the first sync of the accounts linked, one after the other, on its own step, which
   * tells how each stands. After a failure, it only tries what is left, and the totals add up.
   */
  const startImport = async () => {
    const held = firstImportRef.current;
    // A sync under way asks the bank for the same accounts.
    if (held?.stage === 'running' || busy !== null) return;
    const stored = connectionsRef.current;
    const list = seen(stored);
    if (!linkedBanks(list).length) return openGuide(3);
    const lines = importLines(list, held?.lines, {
      reopened: reopenedRef.current,
      starts: startsRef.current,
    });
    // Every linked account is paused, or synced already in a guide reopened: the step says so, in place of a failure.
    if (!lines.length) return settleImport();
    setFirstImport({ stage: 'running', lines });
    const mark = (uids: readonly string[], progress: ImportProgress) => {
      const shown = firstImportRef.current;
      if (!shown) return;
      setFirstImport({ ...shown, lines: shown.lines.map((l) => (uids.includes(l.uid) ? { ...l, progress } : l)) });
      if (!reopenedRef.current || progress.state !== 'done') return;
      for (const line of lines) if (uids.includes(line.uid)) setStarts(startImported(startsRef.current, line));
    };
    const left = lines.filter((l) => l.progress.state === 'waiting');
    const jobs = left.map((l) => ({ connection: stored.find((c) => c.sessionId === l.sessionId)!, uid: l.uid }));
    const drop = (uid: string) => {
      const shown = firstImportRef.current;
      if (shown) setFirstImport({ ...shown, lines: shown.lines.filter((l) => l.uid !== uid) });
    };
    if (jobs.length) await sync({}, 'manual', { first: true, steps: { jobs, mark, drop } });
    const shown = firstImportRef.current;
    if (shown) setFirstImport(ended(shown));
    if (shown?.lines.length) return;
    settleImport();
    // A read may have found the last account deleted meanwhile, which moved nothing during the import.
    followSeen();
  };

  /**
   * Lifts the pause of the linked accounts, all paused, then imports them, unless the user left the step meanwhile.
   * In a guide reopened, only of those that never synced.
   */
  const resumeImport = async () => {
    if (resumingRef.current) return;
    resumingRef.current = true;
    setResuming(true);
    try {
      await updateConnections(api.storage, (list) =>
        resumed(list, hostRef.current.absent, (read) =>
          reopenedRef.current ? resumeLeft(read, startsRef.current) : resumeAll(read),
        ),
      );
    } catch (e) {
      fail(e);
      return;
    } finally {
      resumingRef.current = false;
      setResuming(false);
    }
    if (viewRef.current === 'guide' && guideRef.current === 4) await startImport();
  };

  /** Back to the import's way in, after a failure; to the bank once nothing is linked any more. */
  const leaveImport = () => {
    settleImport();
    if (!linkedBanks(seen(connectionsRef.current)).length) openGuide(3);
  };

  /**
   * The user finishes the guide. The overview tells the bank connected after an import that left an account behind;
   * once every one is imported, nothing when the end screen said what came (`shown`), else that itself (`told`).
   * After a guide reopened, whose banks may be connected for long, it tells what came in place of the bank connected,
   * and nothing when nothing was imported.
   */
  const finishImport = (end?: 'shown' | 'told') => {
    const again = reopenedRef.current;
    const connections = seen(connectionsRef.current);
    const ending = guideEnding({
      firstImport: firstImportRef.current,
      connections,
      reopened: again,
      starts: startsRef.current,
    });
    const last = linkedBanks(connections).at(-1);
    setView('overview');
    if (end === 'shown') return;
    if (end === 'told' || again) {
      if (ending && ending.idle === undefined) setArrival({ kind: end === 'told' ? 'ready' : 'imported', ending });
    } else if (last) setArrival(linkedArrival(last));
  };

  /**
   * The import's switch of the auto sync. Turned on, the import counts as its last pass: the first one would
   * otherwise ask every bank again within minutes, and banks allow few a day. Not the import of a guide reopened that
   * left accounts out, synced before: that pass is the one to bring them up to date.
   */
  const turnAutoSync = async (on: boolean) => {
    const held = firstImportRef.current;
    const counts = held && (!reopenedRef.current || coversEvery(held.lines, seen(connectionsRef.current)));
    const endedAt = counts ? held.endedAt : undefined;
    // Stored first: a pass that reads the auto sync on must find the import counted.
    const count = async (at: number) => {
      await countAsAutoRun(api.storage, at).then(showLastAutoRun, () =>
        api.logger.warn('The import could not be counted as an auto sync'),
      );
    };
    await updateSettings({ autoSync: on }, on && endedAt !== undefined ? () => count(endedAt) : undefined);
  };

  /** Back to the overview from the found accounts: the bank stays, its accounts to link, as the overview tells. */
  const leaveFoundAccounts = (sessionId: string) => {
    const connection = connectionsRef.current.find((c) => c.sessionId === sessionId);
    if (connection) setArrival(linkedArrival(seen([connection])[0]));
    setView('overview');
    setFlow({ step: 'choose' });
  };

  /**
   * Ends the sign-ins started here to `bank`, and only those: a renewal answered after the removal would add the
   * bank back. Its answer then finds no sign-in, wherever it comes back. One still starting stops once started.
   * `removed`: the bank goes too, so an answer opening its session ends as well, wherever its sign-in started, and
   * tells nothing.
   */
  const endSignIns = async (bank: Connection['aspsp'], { removed = false } = {}) => {
    const opening = removed
      ? [...openingRef.current].filter(([, opened]) => sameBank(opened, bank)).map(([{ state }]) => state)
      : [];
    for (const state of opening) {
      canceledRef.current.add(state);
      silentRef.current.add(state);
    }
    const ending = [...startedRef.current].filter(([, signIn]) => sameBank(signIn.bank, bank));
    const wasStarting = startingOn(viewRef.current, new Map(ending), attemptRef.current);
    let wasShown = false;
    // All of them before any wait, or one could finish meanwhile.
    for (const [state, signIn] of ending) {
      startedRef.current.delete(state);
      canceledRef.current.add(state);
      // A sign-in still starting would otherwise open the bank once ready.
      if (signIn.attempt === attemptRef.current) attemptRef.current++;
      if (state === shownStateRef.current && shownRef.current !== undefined) {
        clearSignIn();
        wasShown = true;
      }
    }
    // One that was only starting leaves nothing to show, unless its page still shows another; one to another bank
    // goes on.
    if (wasShown || (wasStarting && shownRef.current === undefined && !authAspspRef.current)) leaveSignIn();
    // A record that cannot be written leaves this module knowing it all the same.
    for (const state of new Set([...ending.map(([state]) => state), ...opening])) {
      await cancelPending(api.storage, state).catch(() => undefined);
    }
    void readPending();
  };

  /**
   * The user gives up the sign-in on Add a bank: the sign-ins started here to its bank end, the one still starting
   * included, so an answer that comes later connects nothing, here, in another tab or after a reload. A renewal of
   * another bank, which does not show there, goes on.
   */
  const cancelSignIn = async () => {
    // The bank on screen, the one still starting included, rather than a sign-in shown before it.
    const shown = authAspspRef.current;
    const bank = authBank ?? shown;
    // A sign-in of another bank shown on the other page keeps its link there; one of this page ends with the one the
    // user cancels.
    const page = viewRef.current;
    const keep = shown !== undefined && bank !== undefined && !sameBank(shown, bank) && authPageRef.current !== page;
    const banks = [bank, keep ? undefined : shown].filter((b): b is FlowBank => b !== undefined);
    // Their own sign-ins only, ended at once: a newer one the user starts while the records are written stays.
    const ending = Promise.all(
      banks.filter((b, i) => banks.findIndex((o) => sameBank(o, b)) === i).map((b) => endSignIns(b)),
    );
    if (!keep) clearSignIn();
    setAuthBank(authAspspRef.current);
    setFlow({ step: 'choose' });
    // Renew has nothing but its sign-in.
    if (page === 'renew') leaveRenew();
    await ending;
    void readPending();
  };

  // Consents closed at the bank whose removal here could not be saved yet: a new try does not close them again.
  const revokedRef = useRef(new Set<string>());

  /**
   * Removes the bank the dialog shows, as storage holds it before its consent is closed and when it is removed:
   * once another tab renewed it, the user confirms again on the new consent, where the dialog moved (`follow`),
   * and once another tab removed it, nothing is left to do. The sign-ins other tabs started to it end once it left the
   * list, so that a removal that fails ends none of them, and that one started while its consent was closed ends too.
   */
  const removeBank = (sessionId: string) =>
    changing(sessionId, async () => {
      const shown = connectionsRef.current.find((c) => c.sessionId === sessionId);
      const confirmAgain = (list: Connection[], aspsp: Connection['aspsp'] | undefined) => {
        told(sessionId);
        const renewed = aspsp && list.find((c) => c.aspsp.name === aspsp.name && c.aspsp.country === aspsp.country);
        if (renewed) api.toast.warning(text(msg('manageBank.renewedElsewhere', { bank: renewed.aspsp.name })));
      };
      let stored: Connection[];
      try {
        stored = (await refreshConnections(api.storage)) ?? connectionsRef.current;
      } catch (e) {
        fail(e);
        return;
      }
      const bank = stored.find((c) => c.sessionId === sessionId);
      if (!bank) return confirmAgain(stored, shown?.aspsp);
      await endSignIns(bank.aspsp, { removed: true });
      let revokeFailed: Wording | null = null;
      if (!revokedRef.current.has(sessionId)) {
        const open = await closeConsent({ sessionId, bank: bank.aspsp, validUntil: bank.validUntil });
        if (open) {
          revokeFailed = open.error;
          tellUnclosed(bank.aspsp.name, open.kept);
        } else {
          revokedRef.current.add(sessionId);
        }
      }
      let written: { previous: Connection[]; list: Connection[] };
      try {
        written = await updateConnections(api.storage, (list) => removeConnection(list, sessionId));
      } catch (e) {
        fail(e);
        return;
      }
      revokedRef.current.delete(sessionId);
      if (!written.previous.some((c) => c.sessionId === sessionId)) return confirmAgain(written.list, bank.aspsp);
      // An older list may hold the bank twice: the one that stays can still be renewed.
      if (!written.list.some((c) => sameBank(c.aspsp, bank.aspsp))) {
        // One started here meanwhile too, which leaves the screen.
        await endSignIns(bank.aspsp, { removed: true });
        try {
          const left = (await listPending(api.storage)).filter((p) => sameBank(p.bank, bank.aspsp));
          if (left.length) await endPending(left.map((p) => p.state));
        } catch (e) {
          // Told too: the answer to one of them may bring the bank back.
          api.logger.warn('The sign-ins other tabs started to a removed bank could not be read');
          fail(e);
        }
      }
      await writeLog({
        at: Date.now(),
        kind: 'bank',
        ok: revokeFailed === null,
        title: msg('log.bankRemoved'),
        detail: revokeFailed ? msg('log.consentOpen', { bank: bank.aspsp.name, error: revokeFailed }) : bank.aspsp.name,
      });
    });

  /**
   * `keepArrival`: the sync that follows a new bank's linking, which the band tells. Any other sync the user starts
   * replaces that sentence. `first`: that same sync, logged as the bank's first import when it succeeds.
   * `steps`: the setup guide's import, one job per account, told how each goes; its step tells what a success brought.
   * An account whose Wealthfolio account is archived or deleted leaves it: the step tells it apart.
   */
  const sync = async (
    scope: { sessionId?: string; uid?: string },
    kind: Run['kind'],
    {
      keepArrival = false,
      first = false,
      steps,
    }: {
      keepArrival?: boolean;
      first?: boolean;
      steps?: {
        jobs: ReadonlyArray<{ connection: Connection; uid: string }>;
        mark: (uids: readonly string[], progress: ImportProgress) => void;
        drop: (uid: string) => void;
      };
    } = {},
  ) => {
    if (!keepArrival) setArrival(undefined);
    setBusy(scope.uid ?? scope.sessionId ?? 'all');
    syncsRunning.current++;
    const run = ++syncRun.current;
    const show = (list: readonly Connection[]) => {
      if (!steps) setProgress((lines) => startedRun(lines, run, list, Date.now(), scope.uid));
    };
    const mark = (uid: string, now: AccountProgress | undefined) => {
      if (!steps) setProgress((lines) => marked(lines, run, uid, now));
    };
    const inScope = () => connectionsRef.current.filter((x) => !scope.sessionId || x.sessionId === scope.sessionId);
    show(seen(inScope()));
    /** What stopped the sync before the accounts `uids`, which it tells of each in the guide. */
    const stoppedBy = (e: unknown, uids: readonly string[]) => {
      // Missing credentials are a state the overview tells, with the way to Settings: no toast on top of it.
      if (e instanceof MissingCredentialsError) setConfigured(false);
      else fail(e);
      const failure: ImportFailure =
        e instanceof MissingCredentialsError ? { cause: 'noCredentials' } : storedFailure(e);
      steps?.mark(uids, { state: 'failed', failure });
    };
    const logStopped = (e: unknown) =>
      writeLog({ at: Date.now(), kind, ok: false, title: msg('log.manualSyncFailed'), detail: wordingOf(e) });
    try {
      let deps: SyncDeps;
      try {
        deps = await createSyncDeps(api);
      } catch (e) {
        stoppedBy(e, steps?.jobs.map((job) => job.uid) ?? []);
        await logStopped(e);
        return;
      }
      const names = accountNames;
      const outcomes: AccountOutcome[] = [];
      const totals = { imported: 0, duplicates: 0, limited: false };
      // Failures the overview cannot explain, each account named as its line names it.
      const toasted: AccountFailure[] = [];
      const asked = steps ? [...new Set(steps.jobs.map((job) => job.connection))] : inScope();
      const synced = withAbsent(asked, deps.absent ?? new Map());
      show(synced);
      // An account archived, restored or deleted since the screen read them, before this sync or as the bank answered.
      let gone = !sameAbsent(deps.absent ?? new Map(), hostRef.current.absent);
      const jobs = steps
        ? steps.jobs.map((job) => ({ connection: synced[asked.indexOf(job.connection)], uid: job.uid }))
        : synced.map((connection) => ({ connection, uid: scope.uid }));

      let missing: SyncResult['missing'];
      for (const [at, { connection: c, uid: only }] of jobs.entries()) {
        if (only !== undefined) steps?.mark([only], { state: 'running' });
        const tried = outcomes.length;
        let duplicates = 0;
        let limited = false;
        const title = (uid: string) => {
          const account = c.accounts.find((a) => a.uid === uid)!;
          return accountTitle(account, c.accounts, names);
        };
        const sentAt = Date.now();
        try {
          const result = await syncConnection(c, deps, only, false, {
            started: (uid) => mark(uid, { state: 'running' }),
            ended: (uid, outcome) => mark(uid, outcome && outcomeProgress(outcome)),
          });
          outcomes.push(...result.outcomes);
          missing = result.missing;
          gone ||= result.stopped.length > 0;
          result.reports.forEach((r) => {
            totals.imported += r.imported ?? 0;
            totals.duplicates += r.duplicates ?? 0;
            duplicates += r.duplicates ?? 0;
            totals.limited ||= r.limited === true;
            limited ||= r.limited === true;
            if (!r.failure) return;
            api.logger.warn(failureLine('Sync', r.failure));
            const outcome = result.outcomes.find((o) => o.uid === r.uid);
            if (outcome && 'failure' in outcome.result && unexplained(outcome.result.failure)) {
              toasted.push({ ...r.failure, account: title(r.uid) });
            }
          });
        } catch (e) {
          const refused = refusedBank(c, e, Date.now(), only, sentAt);
          outcomes.push(...refused);
          for (const outcome of refused) mark(outcome.uid, outcomeProgress(outcome));
          for (const { uid, result } of refused) {
            if ('failure' in result && unexplained(result.failure)) {
              toasted.push({ bank: c.aspsp.name, account: title(uid), error: wordingOf(e) });
            }
          }
        }
        for (const { uid, result } of steps ? outcomes.slice(tried) : []) {
          steps?.mark(
            [uid],
            'imported' in result
              ? {
                  state: 'done',
                  imported: result.imported,
                  duplicates,
                  ...(limited ? { limited: true } : {}),
                  ...(result.refused ? { refused: result.refused } : {}),
                  ...(result.unreadable ? { unreadable: result.unreadable } : {}),
                }
              : { state: 'failed', failure: result.failure },
          );
        }
        if (missing) {
          stoppedBy(
            missing,
            jobs.slice(at).flatMap((job) => job.uid ?? []),
          );
          break;
        }
        if (only !== undefined && tried === outcomes.length) steps?.drop(only);
      }
      if (gone) void readAccountsBack();
      // Each account asked for is archived or deleted in Wealthfolio, which the screen tells: nothing synced nor failed.
      if (!outcomes.length) {
        if (missing) await logStopped(missing);
        return;
      }

      const leftOut = leftOutLine('Sync', outcomes);
      if (leftOut) api.logger.warn(leftOut);

      // Not on the list it started from: a change made while the banks answered stays.
      const { list } = await updateConnections(api.storage, (current) => recordSyncs(current, outcomes));
      const summary = summarizeRun({ kind, totals, connections: synced, outcomes, names });
      await writeLog({
        at: Date.now(),
        kind,
        ...summary,
        ...(first && summary.ok && outcomes.length > 0 && { title: msg('log.firstImport') }),
      });
      if (missing) await logStopped(missing);
      // The overview tells every other failure, by its cause, on the band and on the account's line.
      if (toasted.length) api.toast.error(text(msg('sync.errors', { errors: failureMessages(toasted) })));
      else if (summary.ok && !steps && !missing) {
        api.toast.success(
          text(
            totals.limited || leftOut
              ? summary.detail
              : totals.imported
                ? msg('sync.imported', { count: totals.imported })
                : msg('sync.nothingNew'),
          ),
        );
      }
      await loadStats(list);
    } catch (e) {
      fail(e);
    } finally {
      setProgress((lines) => withoutRun(lines, run));
      if (!--syncsRunning.current) setBusy(null);
    }
  };

  const apiHost = useMemo(() => hostStatus(approvals, API_HOST), [approvals]);
  const entries = useEntryList({
    api,
    active: view === 'entries',
    visit,
    connections,
    accounts,
    now,
    apiHost,
    timeZone: timezone,
    onNoCredentials: useCallback(() => setConfigured(false), []),
  });

  /** What Wealthfolio would say of a transaction, which writes nothing; undefined when it cannot say. */
  const checkEntry = async (item: EntryItem): Promise<EntryCheck | undefined> => {
    const { accountId } = item;
    if (!accountId) return undefined;
    try {
      const check = await checkAlone(item, accountId, settings.rewrites, (rows) => api.activities.checkImport(rows));
      // It may be this very transaction, which the auto sync imported since the activities were read.
      if (check.state === 'held') await entries.readActivities([accountId]);
      return check;
    } catch {
      // The host's text may name the transaction.
      api.logger.warn('Wealthfolio could not check a transaction');
      return undefined;
    }
  };

  /** The bank account of a transaction, and the Wealthfolio account it feeds, both as they are now. */
  const bankAccount = ({ accountUid }: EntryItem) =>
    connectionsRef.current.flatMap((c) => c.accounts).find((a) => a.uid === accountUid);
  const hostAccount = async (id: string) => {
    const { accounts, absent } = await readHostAccounts(hostAccountsApi(api), [id]);
    return { type: accounts.find((a) => a.id === id)?.accountType, absent: absent.get(id) };
  };

  /** Imports one transaction, without a call to its bank. Its detail tells what came of it. */
  const importEntry = async (item: EntryItem): Promise<AloneOutcome> => {
    try {
      // Another tab may have linked its account elsewhere, or changed the rules, since they were read here.
      const [{ rewrites }] = await Promise.all([loadSettings(api.storage), refreshConnections(api.storage)]);
      const outcome = await importAlone(item, {
        account: () => bankAccount(item),
        hostAccount,
        getActivities: (id) => api.activities.getAll(id),
        checkImport: (rows) => api.activities.checkImport(rows),
        importActivities: (rows) => api.activities.import(rows),
        rewrites,
      });
      // The page learns it too: its line goes away, or is one to link.
      if (outcome.state === 'absent' || outcome.state === 'changed') await readAccountsBack();
      return outcome;
    } catch (e) {
      return { state: 'failed', problem: apiProblem(e, 'other') };
    } finally {
      if (item.accountId) await entries.readActivities([item.accountId]);
    }
  };

  /** The other side of a transfer that may be linked, looked for among all the activities. */
  const readLink = async ({ activity, amount }: EntryItem): Promise<Link> => {
    if (!activity) return { state: 'unclear' };
    try {
      return linkOf(activity, await api.activities.getAll(), Math.abs(amount));
    } catch {
      // The host's text may name what it could not read.
      api.logger.warn('The other side of a transfer could not be read');
      return { state: 'unread' };
    }
  };

  /** Sets the amount of an activity back to the bank's, without a call to the bank. Its detail tells what came of it. */
  const restoreAmount = async (item: EntryItem, agreed?: OtherSide): Promise<RestoreOutcome> => {
    try {
      await refreshConnections(api.storage);
      const outcome = await correctAlone(item, agreed, {
        account: () => bankAccount(item),
        hostAccount,
        getActivities: (id) => api.activities.getAll(id),
        update: (activity) => api.activities.update(activity),
      });
      if (outcome.state === 'absent' || outcome.state === 'changed') await readAccountsBack();
      return outcome;
    } catch (e) {
      // The host's text may name the transaction.
      api.logger.warn('The amount of an activity could not be restored');
      return { state: 'failed', problem: apiProblem(e, 'other') };
    } finally {
      const linked = new Set(linkedAccountIds(connectionsRef.current));
      await entries.readActivities(
        [item.accountId, agreed?.accountId].flatMap((id) => (id && linked.has(id) ? id : [])),
      );
    }
  };

  /** When Enable Banking last refused the saved credentials, in Settings or in a sync, unless it accepted them since. */
  const refusedAt = useMemo(
    () => credentialsRefusedAt({ application, refusal, connections: savedList }),
    [application, refusal, savedList],
  );
  // A refusal kept by Settings that a later sync outdated is over for good: removing that bank must not bring it back.
  useEffect(() => {
    if (!refusal || refusedAt !== undefined) return;
    // Only this refusal: a newer one, from a check that ended since or another tab, holds.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once, when a later acceptance outdates the kept refusal
    setRefusal((shown) => (shown && shown.at > refusal.at ? shown : undefined));
    void clearRefusal(api.storage, refusal.at).catch(() =>
      api.logger.warn('The refusal of the credentials could not be cleared'),
    );
  }, [refusal, refusedAt, api]);

  const warningFor = (accountId?: string, options?: { button?: boolean }) => {
    if (!accountId || absent.has(accountId)) return null;
    const accountType = accounts.find((a) => a.id === accountId)?.accountType;
    return spendingWarning(spending, accountId, { ...options, accountType });
  };
  const wfAccountName = (accountId?: string) => accounts.find((a) => a.id === accountId)?.name;

  return {
    api,
    visit,
    view,
    setView,
    flow,
    setFlow,
    arrival,
    dialog,
    setDialog,
    closeDialog,
    leaveDialog,
    connections,
    accounts,
    accountNames,
    settings,
    settingsLoaded,
    settingsUnread,
    rereadSettings,
    credentialsUnread,
    rereadCredentials,
    updateSettings,
    log,
    lastAutoRun,
    configured,
    savedAppId,
    application,
    refusedAt,
    redirectUrl,
    redirectUnread,
    savedUnread,
    rereadRedirectUrl,
    hostRedirectUri,
    askHostRedirectUri: hostRedirectUriOnce,
    guideOpen,
    reopened,
    fromSettings,
    starts,
    reopenGuide,
    setupUnfinished,
    guide,
    openGuide,
    continueGuide,
    continueFromBank,
    firstImport,
    startImport,
    resumeImport,
    resuming,
    leaveImport,
    finishImport,
    turnAutoSync,
    approvals,
    apiHost,
    openAddons,
    openSpending,
    openAccounts,
    stats,
    busy,
    progress,
    authUrl,
    authStatus,
    authMode,
    authNote,
    canReopen,
    authBank,
    authShown,
    now,
    spending,
    saveCredentials,
    checkSavedCredentials,
    readBankTexts,
    saveRedirectUrl,
    loadCountries,
    loadBanks,
    connect,
    renew,
    cancelSignIn,
    reopenAuth,
    waiting,
    abandonPending,
    reopenPending,
    leftOpen,
    unclosedProblem,
    retryingUnclosed,
    retryUnclosed,
    ignoreUnclosed,
    linkAccounts,
    linking,
    leaveFoundAccounts,
    saveAccount,
    setColor,
    removeBank,
    submitReturnUrl,
    sync,
    entries,
    checkEntry,
    importEntry,
    readLink,
    restoreAmount,
    suggestImportStart,
    warningFor,
    wfAccountName,
    reload,
  };
}

export type BankSync = ReturnType<typeof useBankSync>;
