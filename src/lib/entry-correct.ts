import type { ActivityDetails, ActivityUpdate } from '@wealthfolio/addon-sdk';
import { inAccountTurn } from './account-turn';
import { isRecord, storedMetadata } from './activity-raw';
import { readAmount } from './bank-transaction';
import { ABSENT, changedSince, entryWords } from './entry-detail';
import type { EntryItem } from './entry-list';
import { calendarDate } from './formatting';
import { msg, type Message, type Wording } from './message';
import { accountState, type Absence, type LinkedAccount } from './state';

/*
 * The amount of an activity changed in Wealthfolio, set back to the one the bank gives, its currency with it, without a
 * call to the bank. Nothing else is corrected: its day and its type may have been changed on purpose.
 */

/** An activity as Wealthfolio returns it: `sourceGroupId` comes with each, though the SDK does not declare it. */
export type HostActivity = ActivityDetails & { sourceGroupId?: string | null };

/** The other side of a linked transfer, which Wealthfolio changes with the one corrected. */
export interface OtherSide {
  id: string;
  accountId: string;
  accountName: string;
  currency: string;
  amount: string | null;
  /** Its amount once the correction is made. */
  after: number;
}

/** What is known of the other side of a transfer in a group, which alone does not prove a link. */
export type Link = { state: 'linked'; other: OtherSide } | { state: 'unclear' } | { state: 'unread' };

/** Whether the detail offers the correction: `other` when it changes a linked transfer too. */
export type RestoreOffer = { state: 'ready'; other?: OtherSide } | { state: 'unclear' } | { state: 'unread' };

/** The types that move money alone: on any other, such as a purchase of shares, an amount is a total Wealthfolio checks. */
const MONEY_TYPES: readonly string[] = [
  'DEPOSIT',
  'WITHDRAWAL',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'CREDIT',
  'FEE',
  'TAX',
  'INTEREST',
];

/** The asset Wealthfolio may give an activity that is only cash. */
const CASH_ASSET = /^\$?CASH[-_:][A-Z]{3}$/i;
const hasAsset = ({ assetId }: HostActivity) => !!assetId?.trim();
const isCash = (activity: HostActivity) => !hasAsset(activity) || CASH_ASSET.test(activity.assetId.trim());

const isTransfer = ({ activityType }: HostActivity) =>
  activityType === 'TRANSFER_IN' || activityType === 'TRANSFER_OUT';
const groupOf = (activity: HostActivity) => (isTransfer(activity) && activity.sourceGroupId?.trim()) || undefined;

/** Some banks send XXX, the ISO code for no currency: never in the place of the one the user gave. */
const isCurrency = (code: string) => /^[A-Z]{3}$/.test(code) && code !== 'XXX';

/** The activity whose amount can be corrected, if so. */
function correctable(item: EntryItem): HostActivity | undefined {
  const { activity, currency } = item;
  if (!activity || !changedSince(item).includes('amount')) return undefined;
  // Wealthfolio refuses another currency on a side of a linked transfer.
  if (activity.currency !== currency && (groupOf(activity) || !isCurrency(currency))) return undefined;
  return MONEY_TYPES.includes(activity.activityType) && isCash(activity) ? activity : undefined;
}

/** Whether the other side of its transfer must be read before anything is offered. */
export function needsLink(item: EntryItem): boolean {
  const activity = correctable(item);
  return !!activity && !item.outdated && groupOf(activity) !== undefined;
}

/** Nothing while the other side of a transfer is being read. */
export function offerOf(item: EntryItem, link?: Link): RestoreOffer | undefined {
  const activity = correctable(item);
  if (!activity) return undefined;
  if (item.outdated) return { state: 'unread' };
  if (!groupOf(activity)) return { state: 'ready' };
  return link?.state === 'linked' ? { state: 'ready', other: link.other } : link;
}

/** Whether Wealthfolio would erase the split of the activity in Spending: for its number, not for its currency alone. */
export const erasesSplit = ({ activity, amount }: EntryItem) => readAmount(activity?.amount) !== Math.abs(amount);

/** The mark Wealthfolio puts on both sides of a transfer it links: it changes them together only with it. */
function isInternal(activity: HostActivity, group: string): boolean {
  const { flow, transfer } = storedMetadata(activity.metadata) ?? {};
  return (
    (isRecord(flow) && flow.is_external === false) ||
    (isRecord(transfer) && transfer.source === 'wealthfolio') ||
    group.startsWith('wf-transfer-')
  );
}

/**
 * The other side of a transfer among all the activities, and its amount once `to` is written on this one: the same, or
 * in proportion in another currency, as Wealthfolio does. Any doubt, such as a side in an archived account, whose
 * activities Wealthfolio hides, is `unclear`: it would change unseen.
 */
export function linkOf(activity: HostActivity, all: readonly HostActivity[], to: number): Link {
  const unclear = { state: 'unclear' } as const;
  const group = groupOf(activity);
  if (!group) return unclear;
  const sides = all.filter((a) => a.sourceGroupId?.trim() === group);
  const other = sides.find((a) => a.id !== activity.id);
  if (sides.length !== 2 || !other || !sides.some((a) => a.id === activity.id)) return unclear;
  if (!isTransfer(other) || other.activityType === activity.activityType) return unclear;
  if (other.accountId === activity.accountId) return unclear;
  // With an asset on either side, even cash, Wealthfolio would change this side alone.
  if (!sides.every((a) => !hasAsset(a) && isInternal(a, group))) return unclear;

  const { id, accountId, accountName, currency, amount } = other;
  const side = { id, accountId, accountName, currency, amount };
  if (currency === activity.currency) return { state: 'linked', other: { ...side, after: to } };
  const [mine, theirs] = [readAmount(activity.amount), readAmount(amount)];
  return mine && theirs ? { state: 'linked', other: { ...side, after: (to * theirs) / mine } } : unclear;
}

/** Whether the correction changes the other side, which the user is asked about first. */
export const changesOther = ({ amount, after }: OtherSide) => readAmount(amount) !== after;

export type RestoreOutcome =
  | { state: 'corrected' }
  /** The activity, or the other side of its transfer, is no longer as it was shown. */
  | { state: 'moved' }
  /** Deleted, or in another account. */
  | { state: 'gone' }
  /** Its bank account no longer feeds that Wealthfolio account, or that account was deleted. */
  | { state: 'changed' }
  /** That Wealthfolio account is archived, or cannot be found. */
  | { state: 'absent'; absent: Exclude<Absence, 'deleted'> }
  | { state: 'failed'; problem: Wording };

export interface CorrectDeps {
  /** The bank account of the transaction as it is now; undefined once it left the list. */
  account(): LinkedAccount | undefined;
  /** The Wealthfolio account as it is now. Throws when Wealthfolio cannot give its accounts. */
  hostAccount(accountId: string): Promise<{ absent?: Absence }>;
  /** Of one account, or of all. */
  getActivities(accountId?: string): Promise<HostActivity[]>;
  update(activity: ActivityUpdate): Promise<unknown>;
}

/** What the user saw of the activity, and acted on. */
const asShown = (a: HostActivity) =>
  JSON.stringify([
    readAmount(a.amount) ?? null,
    a.currency,
    a.date,
    a.activityType,
    groupOf(a) ?? null,
    a.assetId?.trim() || null,
  ]);
const otherAsShown = ({ id, accountId, currency, amount }: OtherSide) =>
  JSON.stringify([id, accountId, currency, readAmount(amount) ?? null]);

/**
 * Writes the amount of the bank and its currency on the activity of `item`, and nothing else: Wealthfolio keeps what is
 * left out, but for the day and the type, given back as it holds them. `agreed`: the other side of its transfer as the user
 * saw it, which Wealthfolio changes too. Everything is read again first, and no import into that account runs
 * meanwhile. A change made elsewhere between that read and the write would be lost: Wealthfolio has no way to tell.
 */
export async function correctAlone(
  item: Pick<EntryItem, 'accountId' | 'activity' | 'amount' | 'currency'>,
  agreed: OtherSide | undefined,
  deps: CorrectDeps,
): Promise<RestoreOutcome> {
  const { accountId, activity: shown, currency } = item;
  const to = Math.abs(item.amount);
  const feeding = () => {
    const account = deps.account();
    return !!account && accountState(account) === 'linked' && account.accountId === accountId;
  };

  if (!accountId || !shown || !feeding()) return { state: 'changed' };
  return inAccountTurn(accountId, async () => {
    const activities = await deps.getActivities(agreed ? undefined : accountId);
    // After them: Wealthfolio gives none of an archived account, which may just have been.
    const { absent } = await deps.hostAccount(accountId);
    if (!feeding() || absent === 'deleted') return { state: 'changed' };
    if (absent) return { state: 'absent', absent };
    const held = (all: readonly HostActivity[]) => all.find((a) => a.id === shown.id && a.accountId === accountId);
    const now = held(activities);
    if (!now) return { state: 'gone' };
    if (asShown(now) !== asShown(shown)) return { state: 'moved' };
    if (groupOf(now)) {
      const link = linkOf(now, activities, to);
      const same = agreed && link.state === 'linked' && otherAsShown(link.other) === otherAsShown(agreed);
      if (!same) return { state: 'moved' };
    }

    try {
      await deps.update({
        id: now.id,
        accountId,
        activityType: now.activityType,
        activityDate: now.date,
        currency,
        amount: String(to),
        // Kept otherwise, a rate given for the former currency would count the new one wrong.
        ...(currency !== now.currency && { fxRate: null }),
      });
    } catch (error) {
      // It may have been written all the same.
      const written = held(await deps.getActivities(accountId).catch(() => []));
      if (!written || readAmount(written.amount) !== to || written.currency !== currency) throw error;
    }
    return { state: 'corrected' };
  });
}

/** Why nothing was written; nothing when the amount was. */
export function restoreFailure(outcome: RestoreOutcome): Wording | undefined {
  switch (outcome.state) {
    case 'corrected':
      return undefined;
    case 'failed':
      return outcome.problem;
    case 'absent':
      return ABSENT[outcome.absent];
    case 'moved':
      return msg('entries.detail.restore.moved');
    case 'gone':
      return msg('entries.detail.restore.gone');
    case 'changed':
      return msg('entries.detail.restore.linkChanged');
  }
}

/** The same, once the detail is no longer on screen. */
export function restoreProblem(item: EntryItem, outcome: RestoreOutcome): Message | undefined {
  const why = restoreFailure(outcome);
  if (why === undefined) return undefined;
  const words = entryWords(item);
  const date = calendarDate(item.date);
  const failed = words
    ? msg('entries.detail.restore.failedOne', { words, date })
    : msg('entries.detail.restore.failedBare', { date });
  return msg('common.twoSentences', { first: failed, next: why });
}
