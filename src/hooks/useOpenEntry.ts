import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../i18n';
import { entryNote, importProblem, type AloneOutcome } from '../lib/entry-detail';
import type { EntryCheck } from '../lib/entry-import';
import { justImported, type Done, type EntryItem } from '../lib/entry-list';
import type { BankSync } from './useBankSync';

/** The line opened: by its key, then, once imported here, by the activity made of it, which another line may hold. */
interface Open {
  key: string;
  done?: Done;
}

/** What an import brought, and its place among the imports and the checks, in the order each was known or asked. */
interface Outcome {
  item: EntryItem;
  result: AloneOutcome;
  turn: number;
}

/** Whether an outcome is about that line: it holds for the account it was imported into, unless the link changed. */
const isAbout = ({ item, result }: Outcome, line: EntryItem) =>
  item.key === line.key && (item.accountId === line.accountId || result.state === 'changed');

/**
 * Gives `target` the focus where it was lost: with a button now gone, or turned off meanwhile, or in the dialog just
 * closed, `inert` while it fades. Anywhere else, the user put it there.
 */
function takeFocus(target: HTMLElement | null) {
  const at = document.activeElement;
  if (document.hasFocus() && (!at || at === document.body || at.closest('[inert]'))) {
    target?.focus({ preventScroll: true });
  }
}

/**
 * The open detail of Transactions: its line among those `shown`, what Wealthfolio's check says of it, and what came of
 * its import. `just` are the lines imported since the last filter, and `onImported` adds one.
 */
export function useOpenEntry(
  app: BankSync,
  shown: readonly EntryItem[],
  just: ReadonlySet<EntryItem>,
  onImported: (done: Done) => void,
  /** Where the focus goes once the button that had it is gone: the block of Wealthfolio in the detail, or the page. */
  heading: RefObject<HTMLElement | null>,
  title: RefObject<HTMLElement | null>,
) {
  const { connections, busy, dialog, visit } = app;
  const { text } = useI18n();
  const [open, setOpen] = useState<Open>();
  const [checked, setChecked] = useState<{ subject: string; check?: EntryCheck }>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [importing, setImporting] = useState<ReadonlySet<string>>(new Set());
  const running = useRef(new Set<string>());
  const turns = useRef(0);

  // Its activity deleted in Wealthfolio since, it is the line opened again.
  const made = open?.done && [...justImported(shown, [open.done])][0];
  const item = made ?? (open && shown.find((i) => i.key === open.key));
  const connection = item && connections.find((c) => c.sessionId === item.sessionId);
  const missing = item && !item.activity && !just.has(item) ? item : undefined;

  // What the check is about: the same line read again is no reason to ask again.
  const subject =
    missing?.reason === 'new'
      ? JSON.stringify([missing.key, missing.ref, missing.accountId, missing.accountType])
      : undefined;
  const latest = useRef({ app, missing, open });
  useEffect(() => {
    latest.current = { app, missing, open };
  });
  useEffect(() => {
    if (subject === undefined || !latest.current.missing) return;
    let current = true;
    const turn = ++turns.current;
    void latest.current.app.checkEntry(latest.current.missing).then((check) => {
      if (!current) return;
      setChecked({ subject, check });
      // It knows more than what an import learned before it was asked, never than one that ended since.
      setOutcome((o) =>
        o && o.turn < turn && o.result.state !== 'failed' && o.result.state !== 'changed' ? undefined : o,
      );
    });
    return () => {
      current = false;
    };
    // `visit`: the user may have deleted what refused it while Wealthfolio showed another page.
  }, [subject, visit]);
  const check = checked && checked.subject === subject ? checked.check : undefined;

  // A failure is told in its detail, else, when it never showed there, by a toast.
  const told = useRef<typeof outcome>(undefined);
  const { toast } = app.api;
  useEffect(() => {
    if (!outcome || told.current === outcome) return;
    told.current = outcome;
    // Its line may have left the list, with an account archived meanwhile.
    if (!item || item.key === outcome.item.key) takeFocus(item ? heading.current : title.current);
    if (item && isAbout(outcome, item)) return;
    const problem = importProblem(outcome.item, outcome.result);
    if (problem) toast.error(text(problem));
  }, [outcome, item, toast, text, heading, title]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const importIt = async (target: EntryItem) => {
    const { key } = target;
    if (running.current.has(key)) return;
    const mark = (on: boolean) => {
      if (on) running.current.add(key);
      else running.current.delete(key);
      setImporting(new Set(running.current));
    };
    mark(true);
    setOutcome(undefined);
    const result = await app.importEntry(target);
    mark(false);
    if (result.state === 'imported') {
      const done = { uid: target.accountUid, accountId: target.accountId, key, id: result.id };
      onImported(done);
      setOpen((now) => (now?.key === key ? { ...now, done } : now));
    } else if (mounted.current && latest.current.open?.key === key) {
      setOutcome({ item: target, result, turn: ++turns.current });
    } else {
      const problem = importProblem(target, result);
      if (problem) toast.error(text(problem));
    }
  };
  const imported = open?.done;
  useEffect(() => {
    if (imported) takeFocus(heading.current);
  }, [imported, heading]);

  // The dialog that links an account: once it closed, the focus goes to what the line became.
  const linking = useRef(false);
  const { pending } = app.entries;
  useEffect(() => {
    if (!linking.current || dialog) return;
    // Its activities are being read: it has no line meanwhile.
    if (!item && pending) return;
    linking.current = false;
    // Given up, the button is still there, and Wealthfolio's dialog gives it the focus back.
    if (item?.reason !== 'notLinked') takeFocus(item ? heading.current : title.current);
  }, [dialog, item, pending, heading, title]);
  const link = ({ sessionId, accountUid }: EntryItem) => {
    linking.current = true;
    app.setDialog({ kind: 'account', sessionId, uid: accountUid });
  };

  const show = useCallback((key?: string) => {
    setOpen(key === undefined ? undefined : { key });
    setOutcome(undefined);
  }, []);

  const note =
    missing &&
    connection &&
    entryNote({
      item: missing,
      connection,
      now: app.now,
      configured: app.configured,
      apiHost: app.apiHost,
      syncing: busy === 'all' || busy === missing.sessionId || busy === missing.accountUid,
      check,
      outcome: outcome && isAbout(outcome, missing) ? outcome.result : undefined,
    });

  return { item, note, check, importing, importIt, link, show };
}

export type OpenEntry = ReturnType<typeof useOpenEntry>;
