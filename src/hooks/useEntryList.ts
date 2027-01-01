import type { Account, ActivityDetails, AddonContext } from '@wealthfolio/addon-sdk';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '../lib/api-deps';
import { consentEnded } from '../lib/bank';
import {
  absentNote,
  accountOptions,
  awaits,
  covers,
  entryItems,
  followLoads,
  hiddenIds,
  inScope,
  listed,
  limitedNote,
  loadedNote,
  loadFailure,
  periodStart,
  recordLoads,
  reloadAlerts,
  statusAlert,
  toAsk,
  unreadableNote,
  withUnread,
  type AccountLoad,
  type LoadFailure,
  type LoadOutcome,
  type Loads,
  type Period,
  type Unreads,
} from '../lib/entry-list';
import type { HostStatus } from '../lib/host-approval';
import type { Connection } from '../lib/state';
import { accountFailure, failureLine, fetchHistory } from '../lib/sync';
import { MissingCredentialsError } from '../lib/token';

type Api = AddonContext['api'];

const NOTHING_LOADED: Loads = new Map<string, AccountLoad>();

/** An account's request, with what is needed to tell its failure. */
interface Asked {
  run: number;
  days: Period;
}

/**
 * The list of Transactions, kept in memory until the addon is loaded again: the banks allow few reads a day, so coming
 * back to the page shows it at once. Each account is asked for on its own, and an answer counts only for an account
 * still listed and still imported when it comes.
 */
export function useEntryList({
  api,
  active,
  visit,
  connections,
  accounts,
  now,
  apiHost,
  timeZone,
  onNoCredentials,
}: {
  api: Api;
  /** The page is on screen. */
  active: boolean;
  /** Changes each time Wealthfolio shows the page again. */
  visit: unknown;
  connections: Connection[];
  accounts: readonly Account[];
  now: number;
  apiHost?: HostStatus;
  /** The one of Wealthfolio's settings. */
  timeZone?: string;
  onNoCredentials: () => void;
}) {
  const [days, setDays] = useState<Period>(30);
  const [loads, showLoads] = useState(NOTHING_LOADED);
  // Read and written as answers come, outside React's renders.
  const loadsRef = useRef(NOTHING_LOADED);
  const setLoads = useCallback((next: Loads) => {
    loadsRef.current = next;
    showLoads(next);
  }, []);
  const connectionsRef = useRef<Connection[]>([]);
  const askedRef = useRef(new Map<string, Asked>());
  const [asked, showAsked] = useState<ReadonlyMap<string, Asked>>(new Map());
  const runRef = useRef(0);
  const [activities, setActivities] = useState<ReadonlyMap<string, readonly ActivityDetails[]>>(new Map());
  const [unread, setUnread] = useState<Unreads>(new Map());
  // The last read of each account's activities to start: an older one shows nothing once it ends.
  const readsRef = useRef(new Map<string, number>());

  const readActivities = useCallback(
    async (accountIds: Iterable<string>) => {
      const run = ++runRef.current;
      await Promise.all(
        [...new Set(accountIds)].map(async (id) => {
          readsRef.current.set(id, run);
          const latest = () => readsRef.current.get(id) === run;
          try {
            const read = await api.activities.getAll(id);
            if (!latest() || hiddenIds(connectionsRef.current).has(id)) return;
            setActivities((all) => new Map(all).set(id, read));
            setUnread((all) => {
              if (!all.has(id)) return all;
              const left = new Map(all);
              left.delete(id);
              return left;
            });
          } catch (error) {
            if (!latest()) return;
            // The host's text may name what it could not read.
            api.logger.warn('The activities of a Wealthfolio account could not be read');
            setUnread((all) => new Map(all).set(id, { at: Date.now(), failure: loadFailure(error) }));
          }
        }),
      );
    },
    [api],
  );

  /** Asks the banks for these accounts, but one already being asked for as much. */
  const ask = useCallback(
    async (uids: readonly string[], period: Period) => {
      const known = connectionsRef.current;
      const targets = inScope(known).filter(
        ({ account: { uid } }) => uids.includes(uid) && (askedRef.current.get(uid)?.days ?? 0) < period,
      );
      if (!targets.length) return;
      const run = ++runRef.current;
      for (const { account } of targets) askedRef.current.set(account.uid, { run, days: period });
      showAsked(new Map(askedRef.current));

      const dateFrom = periodStart(period, Date.now());
      const approved = apiHost?.approved !== false;
      const client = approved ? createClient(api) : undefined;
      // Each account awaits it too, and tells its failure.
      client?.catch(() => undefined);
      await Promise.all(
        targets.map(async ({ connection, account }) => {
          const { uid } = account;
          const answer = async (): Promise<{ failure: LoadFailure } | Awaited<ReturnType<typeof fetchHistory>>> => {
            if (!client) return { failure: { cause: 'hostNotApproved' } };
            if (consentEnded(connection, Date.now())) return { failure: { cause: 'consent' } };
            try {
              const bank = await client;
              return await fetchHistory((id, options) => bank.getTransactions(id, options), uid, { dateFrom });
            } catch (error) {
              if (error instanceof MissingCredentialsError) onNoCredentials();
              const failure = loadFailure(error);
              if (failure.status !== undefined || failure.cause === 'other') {
                api.logger.warn(failureLine('Reload', accountFailure(connection, account, error)));
              }
              return { failure };
            }
          };
          const sentAt = Date.now();
          const got = await answer();
          const latest = askedRef.current.get(uid);
          const overtaken = latest !== undefined && latest.run > run;
          if (latest?.run === run) {
            askedRef.current.delete(uid);
            showAsked(new Map(askedRef.current));
          }
          // Removed, renewed or left out of imports meanwhile: nothing is kept of it, nor said.
          if (!listed(connectionsRef.current).some((s) => s.account.uid === uid)) return;
          // The request still under way tells what becomes of this account.
          if (overtaken && 'failure' in got) return;
          const base = { uid, days: period, at: Date.now(), run };
          const outcome: LoadOutcome =
            'failure' in got
              ? { ...base, failure: got.failure }
              : {
                  ...base,
                  sentAt,
                  transactions: got.transactions,
                  unreadable: got.unreadable,
                  ...(got.limited && { limited: true }),
                };
          setLoads(recordLoads(loadsRef.current, [outcome]));
        }),
      );
    },
    [api, apiHost, onNoCredentials, setLoads],
  );

  // What was loaded follows the bank list, whatever the page on screen.
  useEffect(() => {
    const before = connectionsRef.current;
    connectionsRef.current = connections;
    if (before === connections) return;
    const uids = new Set(listed(connections).map((s) => s.account.uid));
    const asking = new Set(askedRef.current.keys());
    for (const uid of asking) if (!uids.has(uid)) askedRef.current.delete(uid);
    if (loadsRef.current.size) setLoads(followLoads(loadsRef.current, before, connections, asking));
    showAsked(new Map(askedRef.current));
    // Read as empty meanwhile, maybe: once restored, the account waits for a new read.
    const hidden = hiddenIds(connections);
    setActivities((all) =>
      [...hidden].some((id) => all.has(id)) ? new Map([...all].filter(([id]) => !hidden.has(id))) : all,
    );
  }, [connections, setLoads]);

  // The activities change with each sync, which writes the bank list, and in Wealthfolio while the user is away.
  useEffect(() => {
    if (!active) return;
    void readActivities(inScope(connections).flatMap(({ account }) => account.accountId ?? []));
  }, [active, visit, connections, readActivities]);

  // `entering`: the user comes to the page, or back to it, not a change of the list nor of the period. An answer asks
  // too: a longer period that failed or was refused leaves the one chosen meanwhile to ask for.
  const shownRef = useRef<{ visit: unknown }>(undefined);
  useEffect(() => {
    if (!active) {
      shownRef.current = undefined;
      return;
    }
    if (!connections.length) return;
    const entering = !shownRef.current || shownRef.current.visit !== visit;
    shownRef.current = { visit };
    void ask(toAsk(connections, loadsRef.current, days, { now: Date.now(), entering }), days);
  }, [active, visit, connections, days, loads, ask]);

  /** Reads again what Wealthfolio holds of these accounts, or of all, and asks no bank. */
  const reread = useCallback(
    async (uids?: readonly string[]) => {
      const targets = inScope(connectionsRef.current).filter((s) => !uids || uids.includes(s.account.uid));
      await readActivities(targets.flatMap(({ account }) => account.accountId ?? []));
    },
    [readActivities],
  );
  /** Asks the banks again, for every account or those a failure stopped, and Wealthfolio with them. */
  const reload = useCallback(
    async (uids: readonly string[] = inScope(connectionsRef.current).map((s) => s.account.uid)) => {
      await Promise.all([reread(uids), ask(uids, days)]);
    },
    [ask, days, reread],
  );

  const names = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const types = useMemo(() => new Map(accounts.map((a) => [a.id, a.accountType as string])), [accounts]);
  const from = periodStart(days, now);
  const items = useMemo(
    () => entryItems({ connections, loads, activities, names, types, unread, timeZone }, from),
    [connections, loads, activities, names, types, unread, timeZone, from],
  );
  const told = useMemo(
    () => withUnread({ connections, loads, activities }, unread, days),
    [connections, loads, activities, unread, days],
  );
  const scope = inScope(connections);
  const busy = scope.some(({ account }) => asked.has(account.uid));
  /** Accounts whose answer for this period is still to come, or whose activities are: the numbers are not known yet. */
  const pending = scope.some(({ account }) => {
    const load = loads.get(account.uid);
    if (load?.failed && !asked.has(account.uid) && !awaits(load, days)) return false;
    if (!covers(load, days)) return true;
    const { accountId } = account;
    return accountId !== undefined && !activities.has(accountId) && !unread.has(accountId);
  });
  /** Accounts that gave nothing the page can show: it knows no number of them. */
  const unloaded = useMemo(
    () =>
      new Set(
        inScope(connections)
          .map(({ account }) => account.uid)
          .filter((uid) => !told.get(uid)?.fetched),
      ),
    [connections, told],
  );

  return {
    items,
    days,
    setDays,
    /** A request to a bank is under way. */
    busy,
    pending,
    accounts: useMemo(() => accountOptions(connections, names), [connections, names]),
    alerts: useMemo(() => {
      const old = statusAlert({ connections, loads, activities, names }, unread);
      return [...reloadAlerts({ connections, loads: told, names }, days, now, apiHost), ...(old ? [old] : [])];
    }, [connections, loads, told, activities, unread, names, days, now, apiHost]),
    limited: useMemo(
      () => limitedNote({ connections, loads, names }, days, from),
      [connections, loads, names, days, from],
    ),
    unreadable: useMemo(() => unreadableNote({ connections, loads, names }, from), [connections, loads, names, from]),
    absent: useMemo(() => absentNote({ connections, names }), [connections, names]),
    loaded: useMemo(() => loadedNote(connections, told, now), [connections, told, now]),
    unloaded,
    reload,
    reread,
    readActivities,
  };
}

export type EntryList = ReturnType<typeof useEntryList>;
