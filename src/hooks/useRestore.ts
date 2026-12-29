import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useI18n } from '../i18n';
import {
  changesOther,
  needsLink,
  offerOf,
  restoreFailure,
  restoreProblem,
  type HostActivity,
  type Link,
  type OtherSide,
  type RestoreOutcome,
} from '../lib/entry-correct';
import { changedSince } from '../lib/entry-detail';
import type { EntryItem } from '../lib/entry-list';
import type { BankSync } from './useBankSync';

/**
 * Gives `target` the focus where it was lost: with a button now gone, or turned off meanwhile, or in the dialog just
 * closed, `inert` while it fades. Anywhere else, the user put it there.
 */
export function takeFocus(target: HTMLElement | null) {
  const at = document.activeElement;
  if (document.hasFocus() && (!at || at === document.body || at.closest('[inert]'))) {
    target?.focus({ preventScroll: true });
  }
}

/** A linked transfer the user is asked about, as it was shown at the click. */
export interface Asked {
  item: EntryItem;
  activity: HostActivity;
  other: OtherSide;
}

/** The same transaction, still in the same Wealthfolio account: a link changed meanwhile puts another activity there. */
const sameLine = (item: EntryItem | undefined, other: EntryItem) =>
  item?.key === other.key && item.accountId === other.accountId;

/**
 * In the open detail of Transactions, the amount of the bank set back on the activity of `item`: whether it can be,
 * the question asked when a linked transfer changes too, and what came of it.
 */
export function useRestore(
  app: BankSync,
  item: EntryItem | undefined,
  /** Where the focus goes once the button is gone: the block of Wealthfolio in the detail, or the page. */
  heading: RefObject<HTMLElement | null>,
  title: RefObject<HTMLElement | null>,
) {
  const { text } = useI18n();
  const [read, setRead] = useState<{ subject: string; link: Link }>();
  const [asked, setAsked] = useState<Asked>();
  const [asking, setAsking] = useState(false);
  const [outcome, setOutcome] = useState<{ item: EntryItem; result: RestoreOutcome }>();
  const [writing, setWriting] = useState<ReadonlySet<string>>(new Set());
  const running = useRef(new Set<string>());
  const asks = asking && !!asked && sameLine(item, asked.item);
  // Its line gone, the question is over: it never comes back on its own with the line.
  if (asking && !asks) setAsking(false);

  // What the other side is looked for from.
  const activity: HostActivity | undefined = item?.activity;
  const subject =
    item && activity && needsLink(item)
      ? JSON.stringify([item.key, item.amount, activity.id, activity.sourceGroupId, activity.amount])
      : undefined;
  const latest = useRef({ app, item });
  useEffect(() => {
    latest.current = { app, item };
  });
  useEffect(() => {
    const { app: now, item: line } = latest.current;
    if (subject === undefined || !line) return;
    let current = true;
    void now.readLink(line).then((link) => {
      if (current) setRead({ subject, link });
    });
    return () => {
      current = false;
    };
    // `activity`: another one at each read of the activities, as the other side may have changed too, or could not be read.
  }, [subject, activity]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A failure is told in its detail, else, when it never showed there, by a toast.
  const told = useRef<typeof outcome>(undefined);
  const { toast } = app.api;
  useEffect(() => {
    if (!outcome || told.current === outcome) return;
    told.current = outcome;
    // Its line may have left the list, with an account archived meanwhile.
    if (!item || item.key === outcome.item.key) takeFocus(item ? heading.current : title.current);
    if (sameLine(item, outcome.item)) return;
    const problem = restoreProblem(outcome.item, outcome.result);
    if (problem) toast.error(text(problem));
  }, [outcome, item, toast, text, heading, title]);

  const write = async (target: EntryItem, other?: OtherSide) => {
    const { key } = target;
    if (running.current.has(key)) return;
    const mark = (on: boolean) => {
      if (on) running.current.add(key);
      else running.current.delete(key);
      setWriting(new Set(running.current));
    };
    mark(true);
    setOutcome(undefined);
    const result = await app.restoreAmount(target, other);
    mark(false);
    if (mounted.current && sameLine(latest.current.item, target)) {
      setOutcome({ item: target, result });
      return;
    }
    const problem = restoreProblem(target, result);
    if (problem) toast.error(text(problem));
  };

  const mine = outcome && sameLine(item, outcome.item) ? outcome : undefined;
  // Changed again since, unless Wealthfolio could not be read again: the line then shows the amount it had before.
  const done =
    mine?.result.state === 'corrected' &&
    !!item?.activity &&
    item.activity.id === mine.item.activity?.id &&
    (!!item.outdated || !changedSince(item).includes('amount'));
  const offer = item && !done ? offerOf(item, read && read.subject === subject ? read.link : undefined) : undefined;

  return {
    offer,
    /** The amount of the bank was just restored. */
    done,
    busy: !!item && writing.has(item.key),
    /** Why it was not. */
    failure: mine && restoreFailure(mine.result),
    /** Restores the amount of the bank, after a question when a linked transfer changes too. */
    start: () => {
      if (!item || !activity || offer?.state !== 'ready') return;
      const { other } = offer;
      if (other && changesOther(other)) {
        setAsked({ item, activity, other });
        setAsking(true);
      } else {
        void write(item, other);
      }
    },
    /** The question, kept while its dialog closes. */
    asked,
    asking: asks,
    cancel: () => setAsking(false),
    confirm: () => {
      setAsking(false);
      if (asks) void write(asked.item, asked.other);
    },
    /** Another line, or none, is open: what was said of this one is over. */
    forget: useCallback(() => {
      setOutcome(undefined);
      setAsking(false);
    }, []),
  };
}

export type Restore = ReturnType<typeof useRestore>;
