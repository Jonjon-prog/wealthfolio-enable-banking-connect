import { describe, expect, it } from 'vitest';
import type { FirstImport, ImportLine, ImportProgress } from './first-import';
import { formatEnglish, msg } from './message';
import {
  chroma,
  END_MS,
  endColor,
  endCount,
  endingOf,
  endNote,
  endSentence,
  endTitle,
  flightDelay,
  guideEnding,
  leftIn,
  openingMs,
  openMs,
  pillSpot,
  pillsOf,
  shownTotal,
  type Box,
} from './setup-end';
import type { Connection, LinkedAccount } from './state';

const connection = { sessionId: 's1' } as Connection;
const line = (uid: string, progress: ImportProgress, accountId = `w-${uid}`): ImportLine => ({
  sessionId: 's1',
  connection,
  uid,
  accountId,
  bank: 'Demo Bank',
  account: uid,
  progress,
});
const done = (imported: number, over: object = {}): ImportProgress => ({
  state: 'done',
  imported,
  duplicates: 0,
  ...over,
});

describe('the color of the end screen', () => {
  // --primary as the browser computes it in each theme of Wealthfolio, in the format `SetupEnd` asks for.
  it.each([
    ['signature light', 'color(srgb 0.164706 0.164706 0.164706)', 0, 'success'],
    ['signature dark', 'color(srgb 0.960784 0.960784 0.960784)', 0, 'success'],
    ['classic light', 'color(srgb 0.0618 0.0582 0.0582)', 0.002, 'success'],
    ['classic dark', 'color(srgb 0.811 0.8075 0.769)', 0.014, 'success'],
    ['ember light', 'color(srgb 0.207843 0.203922 0.192157)', 0.005, 'success'],
    ['ember dark', 'color(srgb 0.876089 0.870489 0.847648)', 0.008, 'success'],
    ['cupertino light', 'color(srgb 0 0.4 0.8)', 0.177, 'primary'],
    ['cupertino dark', 'color(srgb 0.0392157 0.517647 1)', 0.206, 'primary'],
    ['newspaper light', 'color(srgb 0.0901961 0.0862745 0.0784314)', 0.004, 'success'],
    ['newspaper dark', 'color(srgb 0.909804 0.894118 0.85098)', 0.015, 'success'],
    ['cyber light', 'color(srgb 0.109804 0.423529 0.4)', 0.075, 'primary'],
    ['cyber dark', 'color(srgb 0.352941 0.741176 0.67451)', 0.097, 'primary'],
    ['terminal light', 'color(srgb 0.0901961 0.419608 0.196078)', 0.119, 'primary'],
    ['terminal dark', 'color(srgb 0.494118 0.905882 0.529412)', 0.164, 'primary'],
    ['poster light', 'color(srgb 0.356863 0.172549 1)', 0.279, 'primary'],
    ['poster dark', 'color(srgb 0.603922 0.482353 1)', 0.188, 'primary'],
  ])('takes the color of %s', (_theme, primary, expected, color) => {
    expect(Math.abs(chroma(primary)! - expected)).toBeLessThan(0.0011);
    expect(endColor(primary)).toBe(color);
  });

  it('reads the older rgb() form too, with or without an opacity', () => {
    expect(endColor('rgb(0, 102, 204)')).toBe('primary');
    expect(endColor('rgba(42, 42, 42, 1)')).toBe('success');
    expect(chroma('color(srgb 0 0.4 0.8 / 0.5)')).toBeCloseTo(0.177, 2);
  });

  it('keeps to success for a color it cannot read', () => {
    for (const raw of ['', 'rebeccapurple', 'color(srgb none none)', 'oklch(0.5 0.2 200)']) {
      expect(chroma(raw)).toBeUndefined();
      expect(endColor(raw)).toBe('success');
    }
  });
});

describe('what the import brought, as its end tells it', () => {
  it('adds up what each account received', () => {
    expect(endingOf([line('a', done(79)), line('b', done(0)), line('c', done(49))])).toEqual({
      total: 128,
      known: false,
      accounts: [
        { uid: 'a', accountId: 'w-a', imported: 79 },
        { uid: 'b', accountId: 'w-b', imported: 0 },
        { uid: 'c', accountId: 'w-c', imported: 49 },
      ],
    });
  });

  it('counts only what was imported when Wealthfolio refused some', () => {
    expect(endingOf([line('a', done(10, { refused: 2 }))]).total).toBe(10);
  });

  it('knows an import that brought nothing because Wealthfolio had it all', () => {
    expect(endingOf([line('a', done(0, { duplicates: 12 })), line('b', done(0))]).known).toBe(true);
    expect(endingOf([line('a', done(3, { duplicates: 12 }))]).known).toBe(false);
    // Refused transactions are not in Wealthfolio, so not everything was there already.
    expect(endingOf([line('a', done(0, { duplicates: 12, refused: 1 }))]).known).toBe(false);
    expect(endingOf([line('a', done(0, { duplicates: 12, unreadable: 1 }))]).known).toBe(false);
  });

  const ending = (total: number, known = false) => ({ total, known, accounts: [] });

  it('says the whole sentence, with the number in the format of the user', () => {
    expect(endSentence(ending(1240), '1,240')).toEqual(msg('guide.end.transactions', { count: 1240, number: '1,240' }));
    expect(endSentence(ending(0), '0')).toEqual(msg('guide.end.none'));
    expect(endSentence(ending(0, true), '0')).toEqual(msg('guide.end.known'));
  });

  it('says what came alone, beside something left to see to', () => {
    expect(endCount(ending(128), '128')).toEqual(msg('guide.import.imported', { count: 128, number: '128' }));
    expect(endCount(ending(0), '0')).toEqual(msg('guide.end.noneYet'));
    expect(endCount(ending(0, true), '0')).toEqual(msg('guide.import.allKnown'));
  });
});

describe('the pills', () => {
  const accounts = (...counts: number[]) =>
    counts.map((imported, i) => ({ uid: `u${i}`, accountId: `w${i}`, imported }));
  const seen = (...uids: string[]) => new Set(uids);
  const all = (n: number) => seen(...Array.from({ length: n }, (_, i) => `u${i}`));

  it('gives one to each account that received something', () => {
    const { own, rest } = pillsOf(accounts(79, 0, 49), all(3));
    expect(own.map((p) => [p.uid, p.imported])).toEqual([
      ['u0', 79],
      ['u2', 49],
    ]);
    expect(rest).toBe(0);
  });

  it('gives five at most, and puts the others together', () => {
    const { own, rest } = pillsOf(accounts(1, 2, 3, 4, 5, 6, 7), all(7));
    expect(own.map((p) => p.imported)).toEqual([1, 2, 3, 4, 5]);
    expect(rest).toBe(13);
  });

  it('puts with the others an account that is off the screen', () => {
    const { own, rest } = pillsOf(accounts(1, 2, 3, 4, 5, 6, 7), seen('u0', 'u2', 'u5', 'u6'));
    expect(own.map((p) => p.uid)).toEqual(['u0', 'u2', 'u5', 'u6']);
    expect(rest).toBe(2 + 4 + 5);
  });

  it('gives none when nothing came', () => {
    expect(pillsOf(accounts(0, 0), all(2))).toEqual({ own: [], rest: 0 });
  });
});

describe('the countdown', () => {
  /** Each number the pill shows, in order, as the frames go by. */
  const shown = (n: number, rank = 0) => {
    const values: number[] = [];
    for (let at = 0; at <= 1_600; at++) {
      const left = leftIn(n, rank, at);
      if (values.at(-1) !== left) values.push(left);
    }
    return values;
  };

  it('goes down by the steps of the mockup', () => {
    expect(shown(79)).toEqual([79, 72, 66, 59, 53, 46, 40, 33, 26, 20, 13, 7, 0]);
    expect(shown(3)).toEqual([3, 2, 1, 0]);
    expect(shown(1)).toEqual([1, 0]);
  });

  it('waits for the pill to land, later for each one, and ends for all at once', () => {
    expect(leftIn(79, 0, 780)).toBe(79);
    expect(leftIn(79, 0, 780 + 63)).toBe(72);
    expect(leftIn(79, 4, 780 + 240)).toBe(79);
    for (const rank of [0, 1, 2, 3, 4]) {
      expect(leftIn(79, rank, 1_524)).toBeGreaterThan(0);
      expect(leftIn(79, rank, 1_525)).toBe(0);
      expect(leftIn(79, rank, 60_000)).toBe(0);
    }
  });

  it('shows in the account what its pill already gave', () => {
    const left = new Map([['w0', 26]]);
    expect(shownTotal(100, 'w0', left)).toBe(74);
    expect(shownTotal(100, 'w1', left)).toBe(100);
    expect(shownTotal(100, 'w0', undefined)).toBe(100);
    // The total may have been read before the import was all in: never below zero.
    expect(shownTotal(10, 'w0', left)).toBe(0);
  });

  it('starts as the pill lands', () => {
    expect([0, 1, 4].map(flightDelay)).toEqual([0, 60, 240]);
  });
});

describe('the time of each part', () => {
  it('opens on the overview at 1250 ms, for 1350 ms', () => {
    expect(openMs(true)).toBe(1_250);
    expect(openingMs(true)).toBe(1_350);
  });

  it('keeps the message half a second longer without a pill, in the same three seconds', () => {
    expect(openMs(false)).toBe(1_750);
    expect(openMs(false) + openingMs(false)).toBeLessThanOrEqual(END_MS);
  });
});

describe('where a pill lands', () => {
  const box = (left: number, top: number, width: number, height: number): Box => ({
    left,
    top,
    right: left + width,
    bottom: top + height,
  });
  const row = box(0, 100, 600, 60);
  const count = box(300, 120, 100, 20);
  const size = { width: 60, height: 26 };
  const spot = (around: Box[], over: Partial<Parameters<typeof pillSpot>[0]> = {}) =>
    pillSpot({ count, row, around, size, gap: 10, rtl: false, ...over });

  it('lands before the number when there is room', () => {
    expect(spot([box(16, 110, 150, 40)])).toEqual({ x: 260, y: 130 });
  });

  it('lands after it when the name comes too close', () => {
    expect(spot([box(16, 110, 250, 40)])).toEqual({ x: 440, y: 130 });
  });

  it('lands just above it when neither side is free', () => {
    const { x, y } = spot([box(16, 110, 250, 40), box(412, 115, 180, 30)]);
    // Its end on the end of the number, and its bottom over the number's top.
    expect(x + size.width / 2).toBe(count.right);
    expect(y + size.height / 2).toBeLessThanOrEqual(count.top);
  });

  it('lands just under it when the name is right above, as on a phone', () => {
    const narrow = { row: box(0, 80, 160, 80), count: box(16, 120, 130, 20) };
    const name = box(16, 90, 110, 30);
    const { y } = spot([name], narrow);
    expect(y - size.height / 2).toBeGreaterThanOrEqual(narrow.count.bottom);
    // Tags under the number too: one of the two is hidden for a moment, the name being read already.
    expect(spot([name, box(16, 140, 130, 20)], narrow).y).toBeLessThan(narrow.count.top);
  });

  it('never leaves the row on the side', () => {
    expect(spot([], { count: box(20, 120, 100, 20) })).toEqual({ x: 160, y: 130 });
  });

  it('ignores what is on another line', () => {
    expect(spot([box(16, 60, 500, 20)])).toEqual({ x: 260, y: 130 });
  });

  it('starts from the right in a right-to-left language', () => {
    expect(spot([], { rtl: true })).toEqual({ x: 440, y: 130 });
    expect(spot([box(412, 110, 150, 40)], { rtl: true })).toEqual({ x: 260, y: 130 });
    const above = spot([box(412, 110, 150, 40), box(16, 110, 250, 40)], { rtl: true });
    expect(above.x - size.width / 2).toBe(count.left);
  });
});

describe('the end of the guide, from what is saved and what it imported', () => {
  const account = (uid: string, over: Partial<LinkedAccount> = {}): LinkedAccount => ({
    uid,
    name: uid,
    currency: 'EUR',
    accountId: `w-${uid}`,
    lastSyncedAt: 1,
    ...over,
  });
  const never = { lastSyncedAt: undefined };
  const bank = (...accounts: LinkedAccount[]): Connection[] => [
    {
      sessionId: 's1',
      aspsp: { name: 'Demo Bank', country: 'FR' },
      validUntil: '2027-05-01T00:00:00Z',
      accounts,
    },
  ];
  const held = (stage: FirstImport['stage'], ...lines: ImportLine[]): FirstImport => ({ stage, lines });
  const failed: ImportProgress = { state: 'failed', failure: { cause: 'bank' } };
  const told = (ending: ReturnType<typeof guideEnding>) =>
    ending &&
    [endTitle(ending), endNote(ending, `${ending.total}`), endSentence(ending, `${ending.total}`)].map(english);
  const english = (message: Parameters<typeof formatEnglish>[0]) => formatEnglish(message);

  it('is what the import brought, in a guide reopened as in the first one', () => {
    const firstImport = held('over', line('a', done(79)), line('b', done(0)));
    for (const reopened of [false, true]) {
      expect(guideEnding({ firstImport, connections: bank(account('a')), reopened })).toEqual(
        endingOf(firstImport.lines),
      );
    }
  });

  it('is none in the first guide until its import is over', () => {
    for (const firstImport of [undefined, held('ready', line('a', done(3))), held('running', line('a', done(3)))]) {
      expect(guideEnding({ firstImport, connections: bank(account('a')), reopened: false })).toBeUndefined();
    }
  });

  it.each([
    ['one account', [account('a')], 'Your linked account has already synced.'],
    ['two', [account('a'), account('b')], 'Your linked accounts have already synced.'],
    // It synced before its pause.
    ['one paused since', [account('a', { syncEnabled: false })], 'Your linked account has already synced.'],
    // Neither is linked.
    [
      'one to link and one left out',
      [account('a'), account('b', { accountId: undefined }), account('c', { accountId: undefined, ignored: true })],
      'Your linked account has already synced.',
    ],
  ])('says that all is set with %s synced before, never a number of transactions', (_which, accounts, note) => {
    const ending = guideEnding({ connections: bank(...accounts), reopened: true });
    expect(ending).toMatchObject({ total: 0, accounts: [] });
    expect(told(ending)).toEqual(["You're all set", note, `You're all set. ${note}`]);
  });

  it.each([
    ['paused and never synced', [account('a', { ...never, syncEnabled: false })]],
    ['the same beside one that synced', [account('a'), account('b', { ...never, syncEnabled: false })]],
    ['archived in Wealthfolio', [account('a', { absent: 'archived' })]],
    ['not found there', [account('a', { absent: 'unknown' })]],
    ['archived beside one that synced', [account('a'), account('b', { absent: 'archived' })]],
  ] as Array<[string, LinkedAccount[]]>)('only says that the guide is finished with one %s', (_which, accounts) => {
    expect(told(guideEnding({ connections: bank(...accounts), reopened: true }))).toEqual([
      'Guide finished',
      'Nothing to import for now',
      'Guide finished. Nothing to import for now.',
    ]);
  });

  // The guide brought nothing: what another sync brought since the failure would contradict a number, or "already there".
  it.each([
    ['had none', done(0)],
    ['had only what Wealthfolio held', done(0, { duplicates: 12 })],
  ])('leaves out an import that failed for one account when the other %s', (_what, progress) => {
    const firstImport = held('ready', line('a', progress), line('b', failed));
    const connections = bank(account('a'), account('b'));
    expect(told(guideEnding({ firstImport, connections, reopened: true }))).toEqual([
      "You're all set",
      'Your linked accounts have already synced.',
      "You're all set. Your linked accounts have already synced.",
    ]);
    // Told as it is while it is what Finish follows.
    const over = held('over', line('a', progress));
    expect(guideEnding({ firstImport: over, connections, reopened: true })!.idle).toBeUndefined();
  });

  it('is what came before a failure, once nothing is left to import', () => {
    const firstImport = held('ready', line('a', done(79)), line('b', failed));
    const connections = bank(account('a'), account('b'));
    expect(guideEnding({ firstImport, connections, reopened: true })).toMatchObject({ total: 79, known: false });
    // Nothing came: the import failed for each, and another sync brought them since.
    expect(
      told(
        guideEnding({ firstImport: held('ready', line('a', failed)), connections: bank(account('a')), reopened: true }),
      ),
    ).toEqual(["You're all set", 'Your linked account has already synced.', expect.any(String)]);
  });
});
