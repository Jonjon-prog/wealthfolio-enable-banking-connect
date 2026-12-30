import {
  importedTotal,
  leftToImport,
  outNote,
  type FirstImport,
  type ImportedStarts,
  type ImportLine,
} from './first-import';
import { msg, type Message } from './message';
import { sentences } from './overview';
import { takesImports, type Connection } from './state';

/*
 * The end of the setup guide: once every account is imported, Finish opens the overview under a screen that says what
 * came, whose pills carry to each account what it received. A guide reopened may have had nothing to import: the screen
 * then says so, without a pill. What is computed is here; `SetupEnd` shows it.
 */

/** What the guide's import brought, kept from the click on Finish, as leaving the guide forgets the import. */
export interface Ending {
  total: number;
  /** Nothing came, as Wealthfolio already had everything. */
  known: boolean;
  accounts: EndAccount[];
  /**
   * The guide asked nothing of a bank: the number of accounts linked, all synced before, or `left` when one of them
   * cannot be imported for now, paused before its first sync, or archived or not found in Wealthfolio.
   */
  idle?: number | 'left';
}

export interface EndAccount {
  uid: string;
  accountId: string;
  imported: number;
}

export function endingOf(lines: readonly ImportLine[]): Ending {
  const accounts = lines.map(({ uid, accountId, progress }) => ({
    uid,
    accountId,
    imported: progress.state === 'done' ? progress.imported : 0,
  }));
  const total = accounts.reduce((sum, a) => sum + a.imported, 0);
  const done = lines.flatMap(({ progress }) => (progress.state === 'done' ? [progress] : []));
  const known = !total && done.some((p) => p.duplicates > 0) && !done.some((p) => p.refused || p.unreadable);
  return { total, known, accounts };
}

/**
 * The end Finish shows: what the guide's import brought, once over. In a guide reopened with nothing left to import,
 * what came before a failure, if anything, else why there was nothing. None in the first guide until its import is over.
 */
export function guideEnding({
  firstImport,
  connections,
  reopened,
  starts,
}: {
  firstImport?: FirstImport;
  connections: readonly Connection[];
  reopened: boolean;
  starts?: ImportedStarts;
}): Ending | undefined {
  if (firstImport?.stage === 'over') return endingOf(firstImport.lines);
  if (!reopened) return undefined;
  if (firstImport && importedTotal(firstImport.lines)) return endingOf(firstImport.lines);
  const { ready, paused } = leftToImport(connections, starts);
  const linked = connections.flatMap((c) => c.accounts).filter(takesImports).length;
  const left = ready > 0 || paused > 0 || outNote(connections) !== undefined;
  return { total: 0, known: false, accounts: [], idle: left ? 'left' : linked };
}

/** "All set" would be false beside an account that cannot be imported: the guide is only finished. */
export const endTitle = ({ idle }: Ending): Message =>
  idle === 'left' ? msg('guide.end.finished') : msg('guide.end.title');

/** What came, under the title of the end screen, or why nothing did. `number`: the total in the user's format. */
export function endNote({ total, known, idle }: Ending, number: string): Message {
  if (idle !== undefined) {
    return idle === 'left' ? msg('guide.import.nothingNow') : msg('guide.end.synced', { count: idle });
  }
  if (total) return msg('overview.account.transactions', { count: total, number });
  return known ? msg('guide.import.allKnown') : msg('guide.end.noneYet');
}

const asSentence = (text: Message) => msg('common.asSentence', { text });

/** The end screen in a sentence, for a screen reader, and for the band when nothing may move. */
export function endSentence(ending: Ending, number: string): Message {
  const { total, known, idle } = ending;
  if (idle !== undefined) {
    const note = endNote(ending, number);
    return sentences(asSentence(endTitle(ending)), idle === 'left' ? asSentence(note) : note);
  }
  if (total) return msg('guide.end.transactions', { count: total, number });
  return known ? msg('guide.end.known') : msg('guide.end.none');
}

/** The same beside something left to see to, where "all set" would contradict it. */
export const endCount = (ending: Ending, number: string): Message =>
  ending.total ? msg('guide.import.imported', { count: ending.total, number }) : endNote(ending, number);

const RGB = /^(?:color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)|rgba?\((\d+),\s*(\d+),\s*(\d+))/;

/** The chroma, in OKLCH, of a color as the browser computes it in sRGB; nothing for another format. */
export function chroma(color: string): number | undefined {
  const found = RGB.exec(color);
  if (!found) return undefined;
  const channels =
    found[1] !== undefined ? found.slice(1, 4).map(Number) : found.slice(4, 7).map((c) => Number(c) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return Math.hypot(
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  );
}

const COLORED = 0.05;

/** The color of the end screen: the theme's own when it has one, else success, as a gray would confirm nothing. */
export const endColor = (primary: string): 'primary' | 'success' =>
  (chroma(primary) ?? 0) > COLORED ? 'primary' : 'success';

/** The end screen covers the guide, says what came, then opens on the overview. All of it is over at `END_MS`. */
export const MESSAGE_MS = 700;
export const END_MS = 3_000;
const OPEN_MS = 1_250;
const OPENING_MS = 1_350;
/** Without a pill, the message is all there is to read: it stays longer, on the time of the opening. */
const READ_MS = 500;

export const openMs = (pills: boolean) => (pills ? OPEN_MS : OPEN_MS + READ_MS);
export const openingMs = (pills: boolean) => (pills ? OPENING_MS : END_MS - OPEN_MS - READ_MS);

/** Each pill leaves a little after the one before. */
const NEXT_MS = 60;
const FLIGHT_MS = 780;
export const flightDelay = (rank: number) => rank * NEXT_MS;

const COUNTED_MS = 1_525;
const STEP_MS = 62;

/** What a pill of `n` transactions still holds, `since` milliseconds after the opening: it empties once landed. */
export function leftIn(n: number, rank: number, since: number): number {
  const start = FLIGHT_MS + flightDelay(rank);
  if (since >= COUNTED_MS) return 0;
  const steps = Math.min(n, Math.floor((COUNTED_MS - start) / STEP_MS));
  const step = Math.floor((Math.max(0, since - start) / (COUNTED_MS - start)) * steps);
  return Math.round((n * (steps - step)) / steps);
}

/** The number of an account while its pills empty: its total less what they still hold (`left`, by Wealthfolio account). */
export const shownTotal = (total: number, accountId: string, left: ReadonlyMap<string, number> | undefined) =>
  Math.max(0, total - (left?.get(accountId) ?? 0));

/** When the line of an account lights up, after the opening, and for how long. */
export const landDelay = (rank: number) => FLIGHT_MS + flightDelay(rank);
export const LAND_MS = 1_455;

const MAX_PILLS = 5;

/**
 * A pill for each of the first five accounts on screen that received something (`visible`, by uid), and the sum of
 * the others, whose pill goes nowhere.
 */
export function pillsOf(
  accounts: readonly EndAccount[],
  visible: ReadonlySet<string>,
): { own: EndAccount[]; rest: number } {
  const own = accounts.filter((a) => a.imported > 0 && visible.has(a.uid)).slice(0, MAX_PILLS);
  const all = accounts.reduce((sum, a) => sum + a.imported, 0);
  return { own, rest: all - own.reduce((sum, a) => sum + a.imported, 0) };
}

export type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

/**
 * The center of a pill once landed: on the line of the number, before it, else after it, where it hides neither the
 * number nor the name, nor the tags (`around`); else just above it, or under it when only that is free.
 */
export function pillSpot({
  count,
  row,
  around,
  size,
  gap,
  rtl,
}: {
  count: Box;
  row: Box;
  around: readonly Box[];
  size: { width: number; height: number };
  gap: number;
  rtl: boolean;
}): { x: number; y: number } {
  // Only what shares the line of the number is in the way: the name is on the line above it on a phone.
  const y = (count.top + count.bottom) / 2;
  const away = gap + size.width / 2;
  const sides = [count.left - away, count.right + away];
  if (rtl) sides.reverse();
  const left = (x: number) => x - size.width / 2;
  const right = (x: number) => x + size.width / 2;
  const taken = (x: number, top: number, bottom: number) =>
    around.some((b) => b.left < right(x) && b.right > left(x) && b.top < bottom && b.bottom > top);
  const beside = sides.find((x) => left(x) >= row.left && right(x) <= row.right && !taken(x, count.top, count.bottom));
  if (beside !== undefined) return { x: beside, y };
  const x = rtl ? count.left + size.width / 2 : count.right - size.width / 2;
  const under = taken(x, count.top - size.height, count.top) && !taken(x, count.bottom, count.bottom + size.height);
  return { x, y: under ? count.bottom + size.height / 2 : count.top - size.height / 2 };
}
