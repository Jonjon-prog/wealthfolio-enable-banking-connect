import { describe, expect, it } from 'vitest';
import {
  allPaused,
  resumeAll,
  credentialsAccepted,
  credentialsVerdictOf,
  bankInitials,
  BANK_COLORS,
  bankColor,
  bankTint,
  colorName,
  connectionColor,
  consentTone,
  autoSyncPause,
  daysLeft,
  defaultBankColor,
  goneNotice,
  ignoreAccount,
  lastResultOf,
  lighten,
  lostAtRenewal,
  removalSummary,
  removeConnection,
  renewConnection,
  setBankColor,
  successor,
  syncLabel,
  timeAgo,
  updateAccount,
} from './bank';
import { formatEnglish } from './message';
import { linkAccount, type AccountResult, type Connection, type LinkedAccount } from './state';
import { setupProgress } from './setup';
import { recordSyncs } from './sync';

const conn = (id: string): Connection => ({
  sessionId: id,
  aspsp: { name: 'Crédit Agricole de Centre-Est', country: 'FR' },
  validUntil: '2027-02-25T00:00:00Z',
  accounts: [
    { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1', lastSyncedOn: '2026-11-20' },
    { uid: 'u2', name: 'B', currency: 'EUR' },
  ],
});

describe('bankInitials', () => {
  it('uses the first letters of the first two significant words', () => {
    expect(bankInitials('Crédit Agricole de Centre-Est')).toBe('CA');
    expect(bankInitials('Société Générale')).toBe('SG');
  });
  it('uses the first two letters of a single word', () => {
    expect(bankInitials('Boursorama')).toBe('BO');
    expect(bankInitials('N26')).toBe('N2');
  });
});

describe('colors', () => {
  it('cycles the default palette by position', () => {
    expect(defaultBankColor(0)).toBe(BANK_COLORS[0]);
    expect(defaultBankColor(BANK_COLORS.length)).toBe(BANK_COLORS[0]);
  });

  it('offers eight bright base colors, teal and raspberry last', () => {
    expect(BANK_COLORS).toEqual([
      '#669128',
      '#2b88db',
      '#b57728',
      '#f14536',
      '#ab5fef',
      '#848484',
      '#10938f',
      '#b2005e',
    ]);
  });

  it('lightens each color with 35% white for the dark theme', () => {
    expect(BANK_COLORS.map(lighten)).toEqual([
      '#9cb873',
      '#75b2e8',
      '#cfa773',
      '#f6867c',
      '#c897f5',
      '#afafaf',
      '#64b9b6',
      '#cd5996',
    ]);
  });

  it('shows a bank without a stored color in the default color of its place, on every screen', () => {
    expect(connectionColor(conn('a'), 6)).toBe('#10938f');
    expect(connectionColor({ ...conn('a'), color: '#234e78' }, 6)).toBe('#2b88db');
  });

  it('reads a color stored by an older version as its new color', () => {
    const legacy = ['#35500a', '#234e78', '#7a4a00', '#8a1c14', '#5a3a7a', '#151515'];
    expect(legacy.map(bankColor)).toEqual(BANK_COLORS.slice(0, 6));
    expect(bankColor('#2B88DB')).toBe('#2b88db');
    expect(bankColor('#123456')).toBe('#123456');
  });

  it('names every palette color, so a screen reader does not read a hex code', () => {
    const names = BANK_COLORS.map((color) => formatEnglish(colorName(color)));
    expect(names).toEqual(['Olive', 'Blue', 'Brown', 'Red', 'Purple', 'Gray', 'Teal', 'Raspberry']);
  });

  it('names a color stored by an older version as its new color', () => {
    expect(formatEnglish(colorName('#35500a'))).toBe('Olive');
    expect(formatEnglish(colorName('#151515'))).toBe('Gray');
  });

  it('shows a color outside the palette as it is stored', () => {
    expect(colorName('#123456')).toBe('#123456');
  });

  it('tints the badge: the color on 12% of it in light, the lightened color on 18% of it in dark', () => {
    expect(bankTint('#2b88db')).toEqual({
      ink: '#2b88db',
      fill: '#2b88db1F',
      inkDark: '#75b2e8',
      fillDark: '#75b2e82E',
      text: '#1c588e',
      textDark: '#aacff1',
    });
    expect(bankTint('#234e78')).toEqual(bankTint('#2b88db'));
  });

  // The cards and the accents, behind the bank chosen, of Wealthfolio's eight themes.
  it.each([
    ['light', ['#fdfdfd', '#faf6eb', '#fbfaf6', '#ebebeb', '#e7e6da', '#e2dfd6', '#d5eae8', '#c9e8ce', '#e0d7ff']],
    ['dark', ['#1a1a1c', '#2e2d2a', '#111820', '#29292c', '#33291d', '#2c2c2e', '#17222d', '#122c1a', '#2a2440']],
  ])('keeps the text of a label readable on its tint, on every %s background', (mode, backgrounds) => {
    const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const luminance = (color: number[]) => {
      const [r, g, b] = color.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    for (const color of BANK_COLORS) {
      const tint = bankTint(color);
      const [fill, text] = mode === 'dark' ? [tint.fillDark, tint.textDark] : [tint.fill, tint.text];
      const alpha = parseInt(fill.slice(7), 16) / 255;
      for (const background of backgrounds) {
        const under = channels(background).map((v, i) => v * (1 - alpha) + channels(fill)[i] * alpha);
        const [low, high] = [luminance(under), luminance(channels(text))].sort((a, b) => a - b);
        expect((high + 0.05) / (low + 0.05), `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('tints a stored value that is not a color like the first palette color', () => {
    expect(bankTint('blue')).toEqual(bankTint(BANK_COLORS[0]));
  });

  it('reads a stored value named like an object property as it is, never as an inherited member', () => {
    expect(bankColor('__proto__')).toBe('__proto__');
    expect(bankColor('constructor')).toBe('constructor');
    expect(bankTint(bankColor('constructor'))).toEqual(bankTint(BANK_COLORS[0]));
  });

  it('sets the color of one connection only', () => {
    const next = setBankColor([conn('a'), conn('b')], 'b', '#234e78');
    expect(next[0].color).toBeUndefined();
    expect(next[1].color).toBe('#234e78');
  });
});

describe('removalSummary', () => {
  const bank: Connection = {
    ...conn('a'),
    accounts: [
      { uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1' },
      { uid: 'u2', name: 'B', currency: 'EUR', accountId: 'wf-2', syncEnabled: false },
      { uid: 'u3', name: 'C', currency: 'EUR' },
      { uid: 'u4', name: 'D', currency: 'EUR', ignored: true },
    ],
  };
  const stats = {
    u1: { imported: 79, recent: 0 },
    u2: { imported: 12, recent: 0 },
    u4: { imported: 40, recent: 0 },
  };

  it('counts the transactions of the accounts the addon reads, never those of one left out', () => {
    expect(removalSummary(bank, stats).kept).toBe(91);
  });

  it('counts the linked accounts as those whose sync stops, paused ones included', () => {
    expect(removalSummary(bank, stats).syncing).toBe(2);
  });

  it('counts nothing for a bank without totals or links', () => {
    expect(removalSummary({ ...bank, accounts: [bank.accounts[2]] }, {})).toEqual({ kept: 0, syncing: 0 });
  });
});

describe('resumeAll and allPaused', () => {
  const list = (...accounts: Array<Partial<LinkedAccount>>): Connection[] => [
    { ...conn('a'), accounts: accounts.map((a, i) => ({ uid: `u${i}`, name: 'A', currency: 'EUR', ...a })) },
  ];
  const paused = { accountId: 'wf-1', syncEnabled: false };

  it('are about the linked accounts alone, once every one of them is paused', () => {
    expect(allPaused(list(paused, {}, { ignored: true }))).toBe(true);
    expect(allPaused(list(paused, { accountId: 'wf-2' }))).toBe(false);
    expect(allPaused(list({}, { ignored: true }))).toBe(false);
    expect(allPaused([])).toBe(false);
  });

  it('lift the pause of each linked account, and touch no other', () => {
    const before = list(paused, { syncEnabled: false }, { ignored: true, syncEnabled: false }, paused);
    const after = resumeAll(before);
    expect(after[0].accounts.map((a) => a.syncEnabled)).toEqual([true, false, false, true]);
    expect(before[0].accounts[0].syncEnabled).toBe(false);
  });

  it('leave a pause alone once another account syncs again, as from another tab', () => {
    const mixed = list(paused, { accountId: 'wf-2', syncEnabled: true });
    expect(resumeAll(mixed)).toBe(mixed);
  });
});

describe('updateAccount', () => {
  it('patches one bank account and leaves the others and the input untouched', () => {
    const list = [conn('a')];
    const next = updateAccount(list, 'a', 'u2', {
      accountId: 'wf-2',
      syncEnabled: false,
    });

    expect(next[0].accounts[1]).toMatchObject({
      accountId: 'wf-2',
      syncEnabled: false,
    });
    expect(next[0].accounts[0].accountId).toBe('wf-1');
    expect(list[0].accounts[1].accountId).toBeUndefined();
  });

  it('brings an account left out of imports back in once it is linked', () => {
    const list = [{ ...conn('a'), accounts: [{ uid: 'u2', name: 'B', currency: 'EUR', ignored: true }] }];
    const [account] = updateAccount(list, 'a', 'u2', { accountId: 'wf-2' })[0].accounts;
    expect(account).toEqual({ uid: 'u2', name: 'B', currency: 'EUR', accountId: 'wf-2' });
  });

  it('keeps an account left out of imports out while its link is not set', () => {
    const list = [{ ...conn('a'), accounts: [{ uid: 'u2', name: 'B', currency: 'EUR', ignored: true }] }];
    expect(updateAccount(list, 'a', 'u2', { syncEnabled: true })[0].accounts[0].ignored).toBe(true);
  });
});

describe('updateAccount, once the account feeds another Wealthfolio account', () => {
  const synced: LinkedAccount = {
    uid: 'u1',
    name: 'A',
    currency: 'EUR',
    accountId: 'wf-1',
    importFrom: '2026-10-01',
    lastSyncedOn: '2026-11-20',
    lastSyncedAt: 9,
    lastResult: { at: 9, accountId: 'wf-1', imported: 4 },
    credentialsVerdict: { accepted: { sentAt: 8, at: 9 } },
    wholeRead: { on: '2026-11-20', at: 9, from: '2026-10-01', since: '2026-01-05' },
  };
  const change = (patch: Parameters<typeof updateAccount>[3], account = synced) =>
    updateAccount([{ ...conn('a'), accounts: [account] }], 'a', 'u1', patch)[0].accounts[0];

  it('forgets when the former one synced, as the new one received nothing yet', () => {
    const moved = change({ accountId: 'wf-9' });
    expect(moved).not.toHaveProperty('lastSyncedOn');
    expect(moved).not.toHaveProperty('lastSyncedAt');
    expect(moved).toMatchObject({ accountId: 'wf-9', importFrom: '2026-10-01' });
  });

  it('forgets that the whole history was read, and only then', () => {
    expect(change({ accountId: 'wf-9' })).not.toHaveProperty('wholeRead');
    expect(change({ accountId: 'wf-1', importFrom: '2026-01-01' }).wholeRead).toEqual(synced.wholeRead);
  });

  it('keeps what the syncs learned of the credentials, which do not depend on the link', () => {
    expect(change({ accountId: 'wf-9' }).credentialsVerdict).toEqual(synced.credentialsVerdict);
  });

  it('keeps the last sync when another setting is saved, with or without the same link', () => {
    for (const patch of [{ syncEnabled: false }, { accountId: 'wf-1', importFrom: '2026-11-01' }]) {
      expect(change(patch)).toMatchObject({ lastSyncedOn: '2026-11-20', lastSyncedAt: 9 });
    }
  });

  it('forgets the last sync an older version left on an account it unlinked', () => {
    const { accountId: _link, ...unlinked } = synced;
    expect(change({ accountId: 'wf-1' }, unlinked)).not.toHaveProperty('lastSyncedAt');
  });
});

describe('ignoreAccount', () => {
  const account: LinkedAccount = {
    uid: 'u1',
    name: 'A',
    currency: 'EUR',
    iban: 'FR76A',
    accountId: 'wf-1',
    syncEnabled: false,
    importFrom: '2026-10-01',
    lastSyncedOn: '2026-11-20',
    lastSyncedAt: 9,
    lastResult: { at: 9, accountId: 'wf-1', imported: 4 },
    credentialsVerdict: { accepted: { sentAt: 8, at: 9 } },
    wholeRead: { on: '2026-11-20', at: 9, from: '2026-10-01', since: '2026-01-05' },
  };

  it('forgets the link, so that an older version sees an account to link and imports nothing', () => {
    const list = [{ ...conn('a'), accounts: [account, conn('a').accounts[1]] }];
    const next = ignoreAccount(list, 'a', 'u1');
    expect(next[0].accounts[0]).toEqual({
      uid: 'u1',
      name: 'A',
      currency: 'EUR',
      iban: 'FR76A',
      importFrom: '2026-10-01',
      ignored: true,
    });
    expect(next[0].accounts[1]).toBe(list[0].accounts[1]);
    expect(list[0].accounts[0]).toBe(account);
  });

  it('keeps the start date, so a new link does not import what the user left out before', () => {
    const [left] = ignoreAccount([{ ...conn('a'), accounts: [account] }], 'a', 'u1')[0].accounts;
    const [back] = updateAccount([{ ...conn('a'), accounts: [left] }], 'a', 'u1', { accountId: 'wf-9' })[0].accounts;
    expect(back).toEqual({
      uid: 'u1',
      name: 'A',
      currency: 'EUR',
      iban: 'FR76A',
      importFrom: '2026-10-01',
      accountId: 'wf-9',
    });
  });

  it('keeps what a newer version stored on the account', () => {
    const stored = { ...account, later: 'x' } as LinkedAccount;
    expect(ignoreAccount([{ ...conn('a'), accounts: [stored] }], 'a', 'u1')[0].accounts[0]).toHaveProperty(
      'later',
      'x',
    );
  });

  it('changes neither another bank nor another account', () => {
    const list = [conn('a'), conn('b')];
    const next = ignoreAccount(list, 'a', 'u1');
    expect(next[1]).toBe(list[1]);
    expect(next[0].accounts[1]).toBe(list[0].accounts[1]);
  });
});

describe('removeConnection', () => {
  it('drops the connection with that session id', () => {
    expect(removeConnection([conn('a'), conn('b')], 'a').map((c) => c.sessionId)).toEqual(['b']);
  });
});

describe('consent', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('counts a started day as a whole one, and none once the consent has ended', () => {
    expect(daysLeft('2027-02-25T00:00:00Z', now)).toBe(90);
    expect(daysLeft('2026-11-27T13:00:00Z', now)).toBe(1);
    expect(daysLeft('2026-11-27T12:00:00Z', now)).toBe(0);
    expect(daysLeft('2026-11-01T00:00:00Z', now)).toBe(0);
  });
  it('flags soon below 15 days and expired at zero', () => {
    expect(consentTone(89)).toBe('ok');
    expect(consentTone(14)).toBe('soon');
    expect(consentTone(0)).toBe('expired');
  });
});

describe('autoSyncPause', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const connection = (validUntil: string) => ({ ...conn('a'), validUntil });

  it('waits without a bank, or when every consent has ended, to the minute', () => {
    expect(autoSyncPause([], now)).toBe('noBank');
    expect(autoSyncPause([connection('2026-11-27T12:00:00Z'), connection('2026-01-01T00:00:00Z')], now)).toBe(
      'expired',
    );
    expect(autoSyncPause([connection('2026-11-27T12:00:00Z'), connection('2026-11-27T12:01:00Z')], now)).toBe(
      undefined,
    );
  });

  it('waits when no account of a consent that runs is to sync', () => {
    const [account] = connection('').accounts;
    const running = (...states: Partial<LinkedAccount>[]) => ({
      ...connection('2027-06-01T00:00:00Z'),
      accounts: states.map((state) => ({ ...account, ...state })),
    });
    const none = running({ syncEnabled: false }, { accountId: undefined }, { absent: 'archived' });
    expect(autoSyncPause([none], now)).toBe('noAccount');
    expect(autoSyncPause([connection('2026-01-01T00:00:00Z'), none], now)).toBe('noAccount');
    expect(autoSyncPause([none, running({})], now)).toBe(undefined);
  });
});

describe('timeAgo', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('formats short relative times', () => {
    expect(formatEnglish(timeAgo(undefined, now))).toBe('never');
    expect(formatEnglish(timeAgo(now - 20_000, now))).toBe('just now');
    expect(formatEnglish(timeAgo(now - 60_000, now))).toBe('1 minute ago');
    expect(formatEnglish(timeAgo(now - 2 * 60_000, now))).toBe('2 minutes ago');
    expect(formatEnglish(timeAgo(now - 3 * 3_600_000, now))).toBe('3 hours ago');
    expect(formatEnglish(timeAgo(now - 86_400_000, now))).toBe('yesterday');
    expect(formatEnglish(timeAgo(now - 2 * 86_400_000, now))).toBe('2 days ago');
  });
});

describe('renewConnection', () => {
  const existing = (): Connection => ({
    sessionId: 'old',
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2026-12-01T00:00:00Z',
    color: '#234e78',
    accounts: [
      {
        uid: 'o1',
        name: 'Courant',
        currency: 'EUR',
        iban: 'FR76A',
        accountId: 'wf-1',
        syncEnabled: false,
        importFrom: '2026-12-01',
        lastSyncedOn: '2026-11-26',
        lastSyncedAt: 9,
      },
      { uid: 'o2', name: 'Livret', currency: 'EUR', iban: 'FR76B', accountId: 'wf-2' },
    ],
  });
  const fresh = (): Connection => ({
    sessionId: 'new',
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [
      { uid: 'n2', name: 'Livret', currency: 'EUR', iban: 'FR76B' },
      { uid: 'n1', name: 'Courant', currency: 'EUR', iban: 'FR76A' },
    ],
  });

  it('appends a bank that is not connected yet', () => {
    const other = { ...fresh(), aspsp: { name: 'Other', country: 'DE' } };
    expect(renewConnection([existing()], other)).toHaveLength(2);
  });

  it('replaces the session of the same bank and carries over links, settings and color by IBAN', () => {
    const [merged, ...rest] = renewConnection([existing()], fresh());
    expect(rest).toEqual([]);
    expect(merged).toMatchObject({ sessionId: 'new', validUntil: '2027-03-01T00:00:00Z', color: '#234e78' });
    const courant = merged.accounts.find((a) => a.uid === 'n1')!;
    expect(courant).toMatchObject({
      accountId: 'wf-1',
      syncEnabled: false,
      importFrom: '2026-12-01',
      lastSyncedOn: '2026-11-26',
      lastSyncedAt: 9,
    });
    expect(merged.accounts.find((a) => a.uid === 'n2')!.accountId).toBe('wf-2');
  });

  it('does not carry over that the whole history was read, as the new consent may give more', () => {
    const e = existing();
    e.accounts[0].wholeRead = { on: '2026-11-26', at: 9, since: '2026-09-01' };
    const renewed = renewConnection([e], fresh())[0].accounts.find((a) => a.uid === 'n1')!;
    expect(renewed.lastSyncedAt).toBe(9);
    expect(renewed).not.toHaveProperty('wholeRead');
  });

  it('falls back to the account name when the bank gives no IBAN', () => {
    const e = existing();
    e.accounts.forEach((a) => delete a.iban);
    const f = fresh();
    f.accounts.forEach((a) => delete a.iban);
    expect(renewConnection([e], f)[0].accounts.find((a) => a.uid === 'n1')!.accountId).toBe('wf-1');
  });

  it('carries over the last result of a success, and drops a failure that came from the old consent', () => {
    const e = existing();
    const success: AccountResult = { at: 9, accountId: 'wf-1', imported: 4 };
    e.accounts[0].lastResult = success;
    e.accounts[1].lastResult = {
      at: 9,
      accountId: 'wf-2',
      failure: { cause: 'consent', status: 401, apiMessage: 'x' },
    };

    const [merged] = renewConnection([e], fresh());

    expect(merged.accounts.find((a) => a.uid === 'n1')!.lastResult).toEqual(success);
    expect(merged.accounts.find((a) => a.uid === 'n2')).not.toHaveProperty('lastResult');
    expect(merged.accounts.find((a) => a.uid === 'n2')!.accountId).toBe('wf-2');
  });

  it('carries over what the syncs learned of the credentials, which the consent does not change', () => {
    const e = existing();
    e.accounts[0].credentialsVerdict = { accepted: { sentAt: 3, at: 9 }, refusedAt: 5 };

    const [merged] = renewConnection([e], fresh());

    expect(merged.accounts.find((a) => a.uid === 'n1')!.credentialsVerdict).toEqual({
      accepted: { sentAt: 3, at: 9 },
      refusedAt: 5,
    });
  });
});

describe('when a consent started', () => {
  const START = '2026-12-01T10:00:00.000Z';
  const started = (id: string): Connection => ({ ...conn(id), consentStart: START });

  it('is the new session one after a renewal, never the old one', () => {
    const old = started('old');
    const renewed = { ...conn('new'), consentStart: '2027-01-05T09:00:00.000Z' };
    expect(renewConnection([old], renewed)[0].consentStart).toBe('2027-01-05T09:00:00.000Z');
    expect(renewConnection([old], conn('new'))[0]).not.toHaveProperty('consentStart');
  });

  // An older version reads and writes the list without knowing the field: each change copies the connection.
  const other = { ...conn('other'), aspsp: { name: 'Other', country: 'FR' } };
  const outcome = { sessionId: 's', uid: 'u1', result: { at: 10, accountId: 'wf-1', imported: 1 } };
  it.each<[string, (list: Connection[]) => Connection[]]>([
    ['setBankColor', (list) => setBankColor(list, 's', '#2b88db')],
    ['updateAccount', (list) => updateAccount(list, 's', 'u1', { syncEnabled: false })],
    ['recordSyncs', (list) => recordSyncs(list, [{ ...outcome, lastSyncedOn: '2026-12-02' }])],
    ['linkAccount', (list) => list.map((c) => linkAccount(c, 'u2', 'wf-2'))],
    ['renewConnection of another bank', (list) => renewConnection(list, other)],
  ])('is kept by %s', (_name, change) => {
    expect(change([started('s')])[0].consentStart).toBe(START);
  });
});

describe('renewConnection with a result another version stored', () => {
  it('drops a result that is not an object instead of failing', () => {
    const old = conn('a');
    (old.accounts[0] as { lastResult?: unknown }).lastResult = 'ok';
    const [merged] = renewConnection([old], { ...conn('b'), accounts: [{ uid: 'n1', name: 'A', currency: 'EUR' }] });
    expect(merged.accounts[0]).toEqual({
      uid: 'n1',
      name: 'A',
      currency: 'EUR',
      accountId: 'wf-1',
      lastSyncedOn: '2026-11-20',
    });
  });
});

const linked = (uid: string, accountId: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: 'Compte',
  currency: 'EUR',
  accountId,
  syncEnabled: false,
  importFrom: '2026-10-01',
  lastSyncedOn: '2026-11-26',
  lastSyncedAt: 9,
  lastResult: { at: 9, accountId, imported: 4 },
  ...more,
});
const arriving = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: 'Compte',
  currency: 'EUR',
  ...more,
});
const keeps = (account: LinkedAccount, previous: LinkedAccount): LinkedAccount => ({
  ...previous,
  uid: account.uid,
});
const renew = (before: LinkedAccount[], after: LinkedAccount[]) =>
  renewConnection([{ ...conn('old'), accounts: before }], { ...conn('new'), accounts: after })[0].accounts;

describe('renewConnection with an account left out of imports', () => {
  const left = (uid: string, more: Partial<LinkedAccount> = {}): LinkedAccount => ({
    uid,
    name: 'Compte',
    currency: 'EUR',
    ignored: true,
    importFrom: '2026-10-01',
    ...more,
  });

  it('keeps it out when the bank account is surely the same one, by its IBAN', () => {
    const [renewed] = renew([left('o1', { iban: 'FR76A' })], [arriving('n1', { iban: 'FR76A' })]);
    expect(renewed).toEqual({
      uid: 'n1',
      name: 'Compte',
      currency: 'EUR',
      iban: 'FR76A',
      ignored: true,
      importFrom: '2026-10-01',
    });
  });

  it('keeps it out when the bank account is surely the same one, by its name', () => {
    const renewed = renew(
      [left('o1', { name: 'Livret' }), linked('o2', 'wf-2', { name: 'Courant' })],
      [arriving('n2', { name: 'Courant' }), arriving('n1', { name: 'Livret' })],
    );
    expect(renewed.map((a) => [a.uid, a.ignored, a.accountId])).toEqual([
      ['n2', undefined, 'wf-2'],
      ['n1', true, undefined],
    ]);
  });

  it('sends it back to link when it cannot tell which new account it is', () => {
    const renewed = renew([left('o1')], [arriving('n1'), arriving('n2')]);
    expect(renewed.map((a) => a.ignored)).toEqual([undefined, undefined]);
  });

  it('sends it back to link when it could be either of two accounts left out before', () => {
    const [renewed] = renew([left('o1'), left('o2')], [arriving('n1')]);
    expect(renewed).toEqual(arriving('n1'));
  });

  it('brings a new account to link, never out of imports', () => {
    const renewed = renew(
      [left('o1', { iban: 'FR76A' })],
      [arriving('n1', { iban: 'FR76A' }), arriving('n2', { iban: 'FR76B' })],
    );
    expect(renewed[1]).toEqual(arriving('n2', { iban: 'FR76B' }));
  });
});

describe('renewConnection with two accounts it cannot tell apart', () => {
  it('carries no result when two accounts share a name and have no IBAN', () => {
    const old: Connection = {
      sessionId: 'old',
      aspsp: { name: 'Bank', country: 'FR' },
      validUntil: '2026-12-01T00:00:00Z',
      accounts: [
        {
          uid: 'o1',
          name: 'Compte',
          currency: 'EUR',
          accountId: 'wf-1',
          lastResult: { at: 9, accountId: 'wf-1', imported: 4 },
        },
        {
          uid: 'o2',
          name: 'Compte',
          currency: 'EUR',
          accountId: 'wf-2',
          lastResult: { at: 9, accountId: 'wf-2', imported: 1 },
        },
        {
          uid: 'o3',
          name: 'Livret',
          currency: 'EUR',
          accountId: 'wf-3',
          lastResult: { at: 9, accountId: 'wf-3', imported: 0 },
        },
      ],
    };
    const renewed: Connection = {
      ...old,
      sessionId: 'new',
      accounts: [
        { uid: 'n1', name: 'Compte', currency: 'EUR' },
        { uid: 'n2', name: 'Compte', currency: 'EUR' },
        { uid: 'n3', name: 'Livret', currency: 'EUR' },
      ],
    };

    const [merged] = renewConnection([old], renewed);

    expect(merged.accounts[0]).not.toHaveProperty('lastResult');
    expect(merged.accounts[1]).not.toHaveProperty('lastResult');
    expect(merged.accounts[2].lastResult).toEqual({ at: 9, accountId: 'wf-3', imported: 0 });
  });

  it('gives the link to neither of two new accounts that could be the old one', () => {
    const after = [arriving('n1'), arriving('n2')];
    expect(renew([linked('o1', 'wf-1')], after)).toEqual(after);
  });

  it('gives nothing to a new account that could be either of two old ones', () => {
    const after = [arriving('n1')];
    expect(renew([linked('o1', 'wf-1'), linked('o2', 'wf-2')], after)).toEqual(after);
  });

  it('never pairs two accounts on each side by their position in the list', () => {
    const before = [linked('o1', 'wf-1'), linked('o2', 'wf-2')];
    const after = [arriving('n1'), arriving('n2')];
    expect(renew(before, after)).toEqual(after);
    expect(renew([...before].reverse(), after)).toEqual(after);
    expect(renew(before, [...after].reverse())).toEqual([...after].reverse());
  });

  it('tells an account with an IBAN from one without, under the same name', () => {
    const withIban = linked('o1', 'wf-1', { iban: 'FR76A' });
    const without = linked('o2', 'wf-2');
    const after = [arriving('n1', { iban: 'FR76A' }), arriving('n2')];
    const expected = [keeps(after[0], withIban), keeps(after[1], without)];
    expect(renew([withIban, without], after)).toEqual(expected);
    expect(renew([without, withIban], after)).toEqual(expected);
    expect(renew([withIban, without], [...after].reverse())).toEqual([...expected].reverse());
  });

  it('keeps the accounts it can tell apart when others of the same bank are ambiguous', () => {
    const livret = linked('o3', 'wf-3', { name: 'Livret' });
    const after = [arriving('n1'), arriving('n2'), arriving('n3', { name: 'Livret' })];
    expect(renew([linked('o1', 'wf-1'), linked('o2', 'wf-2'), livret], after)).toEqual([
      after[0],
      after[1],
      keeps(after[2], livret),
    ]);
  });

  it('does not fall back to the name when several old accounts have the IBAN', () => {
    const iban = 'FR76A';
    const after = [arriving('n1', { iban, name: 'Euros' })];
    expect(
      renew([linked('o1', 'wf-1', { iban, name: 'Euros' }), linked('o2', 'wf-2', { iban, name: 'Dollars' })], after),
    ).toEqual(after);
  });

  it('does not fall back to the name when several new accounts have the IBAN', () => {
    const iban = 'FR76A';
    const after = [arriving('n1', { iban, name: 'Euros' }), arriving('n2', { iban, name: 'Dollars' })];
    expect(renew([linked('o1', 'wf-1', { iban, name: 'Euros' })], after)).toEqual(after);
  });

  it('sends the setup back to linking a bank account when every account is ambiguous', () => {
    const accounts = renew([linked('o1', 'wf-1'), linked('o2', 'wf-2')], [arriving('n1'), arriving('n2')]);
    const progress = setupProgress({
      configured: true,
      application: undefined,
      redirectUrl: '',
      connections: [{ ...conn('new'), accounts }],
    });
    expect(progress).toMatchObject({ mode: 'guide', linkedAccounts: 0, steps: { 3: { reason: 'toLink' } } });
  });
});

describe('renewConnection with an account the bank gives no name', () => {
  it('never pairs two accounts without a name or an IBAN, even when each side has only that one', () => {
    const after = [arriving('n1', { name: '' })];
    expect(renew([linked('o1', 'wf-1', { name: '' })], after)).toEqual(after);
  });

  it('never pairs an account whose stored name is its id, as older versions saved it', () => {
    const after = [arriving('n1', { name: '' })];
    expect(renew([linked('o1', 'wf-1', { name: 'o1' })], after)).toEqual(after);
  });

  it('never tells two accounts without a name apart by their currency', () => {
    const after = [arriving('n1', { name: '', currency: 'USD' }), arriving('n2', { name: 'Compte' })];
    const before = [linked('o1', 'wf-1', { name: '', currency: 'USD' }), linked('o2', 'wf-2')];
    expect(renew(before, after)).toEqual([after[0], keeps(after[1], before[1])]);
  });

  it('still pairs an account without a name by its IBAN', () => {
    const after = [arriving('n1', { name: '', iban: 'FR76A' })];
    const before = [linked('o1', 'wf-1', { name: '', iban: 'FR76A' })];
    expect(renew(before, after)).toEqual([keeps(after[0], before[0])]);
  });
});

describe('renewConnection with an account the bank sends without an id', () => {
  const blocked = (more: Partial<LinkedAccount> = {}) => arriving('', more);

  it('leaves it out of a new bank and of a renewed one, as nothing could be read from it', () => {
    const fresh = { ...conn('new'), accounts: [blocked({ iban: 'FR76A' }), arriving('n2', { iban: 'FR76B' })] };
    expect(renewConnection([], fresh)[0].accounts).toEqual([fresh.accounts[1]]);
    const kept = linked('o2', 'wf-2', { iban: 'FR76B' });
    expect(renew([linked('o1', 'wf-1', { iban: 'FR76A' }), kept], fresh.accounts)).toEqual([
      keeps(fresh.accounts[1], kept),
    ]);
  });

  it('never gives its link to a namesake, which would stand alone without it', () => {
    const after = [blocked(), arriving('n2')];
    expect(renew([linked('o1', 'wf-1')], after)).toEqual([after[1]]);
  });

  it('tells a linked account blocked since as no longer provided, unless another may be it', () => {
    const before = { ...conn('old'), accounts: [linked('o1', 'wf-1', { iban: 'FR76A' })] };
    const lost = (after: LinkedAccount[]) =>
      lostAtRenewal(before, renewConnection([before], { ...conn('new'), accounts: after })[0]).map((a) => a.uid);
    expect(lost([blocked({ iban: 'FR76A' })])).toEqual(['o1']);
    expect(lost([blocked({ iban: 'FR76A' }), arriving('n2')])).toEqual([]);
  });
});

describe('renewConnection with one account per currency', () => {
  const iban = 'FR76A';
  const pocket = (uid: string, accountId: string, currency: string) => linked(uid, accountId, { iban, currency });
  const newPocket = (uid: string, currency: string) => arriving(uid, { iban, currency });

  it('gives each pocket of a multi-currency account its link back', () => {
    const eur = pocket('o1', 'wf-1', 'EUR');
    const usd = pocket('o2', 'wf-2', 'USD');
    const after = [newPocket('n1', 'USD'), newPocket('n2', 'EUR')];
    expect(renew([eur, usd], after)).toEqual([keeps(after[0], usd), keeps(after[1], eur)]);
  });

  it('links the pocket whose currency is unique and leaves two in the same currency unlinked', () => {
    const usd = pocket('o3', 'wf-3', 'USD');
    const after = [newPocket('n1', 'EUR'), newPocket('n2', 'EUR'), newPocket('n3', 'USD')];
    expect(renew([pocket('o1', 'wf-1', 'EUR'), pocket('o2', 'wf-2', 'EUR'), usd], after)).toEqual([
      after[0],
      after[1],
      keeps(after[2], usd),
    ]);
  });

  it('keeps the links of the pockets it knew and leaves a new currency unlinked', () => {
    const eur = pocket('o1', 'wf-1', 'EUR');
    const usd = pocket('o2', 'wf-2', 'USD');
    const after = [newPocket('n1', 'EUR'), newPocket('n2', 'GBP'), newPocket('n3', 'USD')];
    expect(renew([eur, usd], after)).toEqual([keeps(after[0], eur), after[1], keeps(after[2], usd)]);
  });

  it('keeps the link of an account unique by its IBAN whose currency changed', () => {
    const eur = pocket('o1', 'wf-1', 'EUR');
    const after = [newPocket('n1', 'USD')];
    expect(renew([eur], after)).toEqual([{ ...keeps(after[0], eur), currency: 'USD' }]);
  });

  it('tells apart two accounts without an IBAN under one name by their currency', () => {
    const eur = linked('o1', 'wf-1');
    const usd = linked('o2', 'wf-2', { currency: 'USD' });
    const after = [arriving('n1', { currency: 'USD' }), arriving('n2')];
    expect(renew([eur, usd], after)).toEqual([keeps(after[0], usd), keeps(after[1], eur)]);
  });

  it('links neither of two accounts without an IBAN under one name in the same currency', () => {
    const after = [arriving('n1', { currency: 'USD' }), arriving('n2', { currency: 'USD' })];
    expect(
      renew([linked('o1', 'wf-1', { currency: 'USD' }), linked('o2', 'wf-2', { currency: 'USD' })], after),
    ).toEqual(after);
  });

  it('tells nothing apart by a currency missing on one side', () => {
    const after = [newPocket('n1', 'EUR'), newPocket('n2', '')];
    expect(renew([pocket('o1', 'wf-1', ''), pocket('o2', 'wf-2', 'USD')], after)).toEqual(after);
  });

  it('tells nothing apart by XXX, the code for no currency', () => {
    const after = [newPocket('n1', 'XXX'), newPocket('n2', 'XXX')];
    expect(renew([pocket('o1', 'wf-1', 'XXX'), pocket('o2', 'wf-2', 'XXX')], after)).toEqual(after);
    const usd = pocket('o4', 'wf-4', 'USD');
    const mixed = [newPocket('n3', 'XXX'), newPocket('n4', 'USD')];
    expect(renew([pocket('o3', 'wf-3', 'XXX'), usd], mixed)).toEqual([mixed[0], keeps(mixed[1], usd)]);
  });

  it('leaves unlinked a pocket without a currency, even against an old EUR one', () => {
    const usd = pocket('o2', 'wf-2', 'USD');
    const after = [newPocket('n1', ''), newPocket('n2', 'USD')];
    expect(renew([pocket('o1', 'wf-1', 'EUR'), usd], after)).toEqual([after[0], keeps(after[1], usd)]);
  });
});

describe('renewConnection with the hash Enable Banking gives each account', () => {
  const hash = (identificationHash: string, more: Partial<LinkedAccount> = {}) => ({ identificationHash, ...more });

  it('tells apart accounts without a name or an IBAN, and namesakes, by their hash', () => {
    const before = [
      linked('o1', 'wf-1', hash('h1', { name: '' })),
      linked('o2', 'wf-2', hash('h2', { name: '' })),
      linked('o3', 'wf-3', hash('h3')),
      linked('o4', 'wf-4', hash('h4')),
    ];
    const after = [
      arriving('n4', hash('h4')),
      arriving('n2', hash('h2', { name: '' })),
      arriving('n3', hash('h3')),
      arriving('n1', hash('h1', { name: '' })),
    ];
    expect(renew(before, after)).toEqual([
      keeps(after[0], before[3]),
      keeps(after[1], before[1]),
      keeps(after[2], before[2]),
      keeps(after[3], before[0]),
    ]);
  });

  it('follows the hash of an account the bank renamed, before the name another one took', () => {
    const before = [linked('o1', 'wf-1', hash('h1', { name: 'A' })), linked('o2', 'wf-2', hash('h2', { name: 'B' }))];
    const after = [arriving('n1', hash('h1', { name: 'B' })), arriving('n2', hash('h2', { name: 'A' }))];
    expect(renew(before, after).map((a) => a.accountId)).toEqual(['wf-1', 'wf-2']);
  });

  it('keeps an account out of imports by its hash', () => {
    const [renewed] = renew(
      [arriving('o1', hash('h1', { name: '', ignored: true }))],
      [arriving('n1', hash('h1', { name: '' }))],
    );
    expect(renewed.ignored).toBe(true);
  });

  it('stores the hash of the new consent, never one carried over', () => {
    const iban = 'FR76A';
    const old = [linked('o1', 'wf-1', hash('h1', { iban }))];
    expect(renew(old, [arriving('n1', { iban })])[0]).not.toHaveProperty('identificationHash');
    expect(renew(old, [arriving('n1', hash('h1', { iban }))])[0].identificationHash).toBe('h1');
  });

  it.each([
    ['before', {}, hash('h1')],
    ['after', hash('h1'), {}],
  ])('falls back to the IBAN, then to the name, when the hash is missing %s', (_, old, fresh) => {
    const iban = 'FR76A';
    expect(renew([linked('o1', 'wf-1', { iban, ...old })], [arriving('n1', { iban, ...fresh })])[0].accountId).toBe(
      'wf-1',
    );
    expect(renew([linked('o1', 'wf-1', old)], [arriving('n1', fresh)])[0].accountId).toBe('wf-1');
  });

  it('never pairs namesakes whose hashes differ, even when each side has only that one', () => {
    const after = [arriving('n1', hash('h2'))];
    expect(renew([linked('o1', 'wf-1', hash('h1'))], after)).toEqual(after);
  });

  it('never pairs a namesake left alone because the other one was found by its hash', () => {
    const before = [linked('o1', 'wf-1', hash('h1')), linked('o2', 'wf-2')];
    const after = [arriving('n1', hash('h1')), arriving('n2', hash('h2'))];
    expect(renew(before, after)).toEqual([{ ...keeps(after[0], before[0]) }, after[1]]);
  });

  it('never pairs an account of one IBAN left alone because the other one was found by its hash', () => {
    const iban = 'FR76A';
    const before = [linked('o1', 'wf-1', hash('h1', { iban })), linked('o2', 'wf-2', { iban })];
    const after = [arriving('n1', hash('h1', { iban })), arriving('n2', hash('h2', { iban }))];
    expect(renew(before, after)).toEqual([keeps(after[0], before[0]), after[1]]);
  });

  describe('when several accounts share it', () => {
    it('links none of two in the same currency, whatever their names', () => {
      const before = [linked('o1', 'wf-1', hash('h', { name: 'A' })), linked('o2', 'wf-2', hash('h', { name: 'B' }))];
      const after = [arriving('n1', hash('h', { name: 'A' })), arriving('n2', hash('h', { name: 'B' }))];
      expect(renew(before, after)).toEqual(after);
    });

    it('links neither of two new accounts to the one old account, nor one new account to either of two', () => {
      const two = [arriving('n1', hash('h', { name: 'A' })), arriving('n2', hash('h', { name: 'B' }))];
      expect(renew([linked('o1', 'wf-1', hash('h', { name: 'A' }))], two)).toEqual(two);
      const one = [arriving('n1', hash('h', { name: 'A' }))];
      expect(
        renew([linked('o1', 'wf-1', hash('h', { name: 'A' })), linked('o2', 'wf-2', hash('h', { name: 'B' }))], one),
      ).toEqual(one);
    });

    it('tells the pockets of one account apart by their currency, one missing telling nothing', () => {
      const before = [
        linked('o1', 'wf-1', hash('h')),
        linked('o2', 'wf-2', hash('h', { currency: 'USD' })),
        linked('o3', 'wf-3', hash('h', { currency: 'XXX' })),
      ];
      const after = [
        arriving('n3', hash('h', { currency: 'XXX' })),
        arriving('n2', hash('h', { currency: 'USD' })),
        arriving('n1', hash('h')),
      ];
      expect(renew(before, after)).toEqual([after[0], keeps(after[1], before[1]), keeps(after[2], before[0])]);
    });

    it('tells them apart by IBANs that differ', () => {
      const before = [linked('o1', 'wf-1', hash('h', { iban: 'A' })), linked('o2', 'wf-2', hash('h', { iban: 'B' }))];
      const after = [arriving('n2', hash('h', { iban: 'B' })), arriving('n1', hash('h', { iban: 'A' }))];
      expect(renew(before, after)).toEqual([keeps(after[0], before[1]), keeps(after[1], before[0])]);
    });

    it('goes by an IBAN alone on both sides, and leaves to link the ones without it, whatever their currency', () => {
      const old = linked('o1', 'wf-1', hash('h', { iban: 'A' }));
      const same = arriving('n1', hash('h', { iban: 'A' }));
      const without = arriving('n2', hash('h'));
      expect(renew([old], [same, without])).toEqual([keeps(same, old), without]);
      expect(renew([old, linked('o2', 'wf-2', hash('h'))], [without, same])).toEqual([without, keeps(same, old)]);
      // The currency alone would say the other one: the link must go to one account only.
      const usd = arriving('n1', hash('h', { iban: 'A', currency: 'USD' }));
      expect(renew([old], [usd, without])).toEqual([{ ...keeps(usd, old), currency: 'USD' }, without]);
    });

    it('links nothing by an IBAN two of them share on one side, in the same currency', () => {
      const after = ['n1', 'n2'].map((uid) => arriving(uid, hash('h', { iban: 'A' })));
      expect(renew([linked('o1', 'wf-1', hash('h', { iban: 'A' }))], after)).toEqual(after);
    });
  });

  describe('when it and the IBAN contradict each other', () => {
    const iban = 'FR76A';

    it('links nothing for one hash under two IBANs, not even by the name or to the one with the IBAN', () => {
      const before = [linked('o1', 'wf-1', hash('h1', { iban }))];
      const after = [arriving('n1', hash('h1', { iban: 'FR76B' })), arriving('n2', hash('h2', { iban }))];
      expect(renew(before, after)).toEqual(after);
      expect(renew(before, [after[0]])).toEqual([after[0]]);
    });

    it('keeps the link of one IBAN under two hashes only in the same known currency', () => {
      const before = (currency: string) => [linked('o1', 'wf-1', hash('h1', { iban, currency }))];
      const after = (currency: string) => [arriving('n1', hash('h2', { iban, currency }))];
      expect(renew(before('EUR'), after('EUR'))[0]).toMatchObject({ accountId: 'wf-1', identificationHash: 'h2' });
      expect(renew(before('EUR'), after('USD'))).toEqual(after('USD'));
      expect(renew(before(''), after(''))).toEqual(after(''));
      expect(renew(before('XXX'), after('XXX'))).toEqual(after('XXX'));
    });

    it('links none of them once that IBAN is shared on either side, even by an account in another currency', () => {
      const eur = linked('o1', 'wf-1', hash('h1', { iban }));
      const usd = linked('o2', 'wf-2', hash('h2', { iban, currency: 'USD' }));
      const after = [arriving('n1', hash('h3', { iban })), arriving('n2', hash('h4', { iban, currency: 'USD' }))];
      expect(renew([eur, usd], after)).toEqual(after);
      expect(renew([eur], after)).toEqual(after);
      expect(renew([eur, usd], [after[0]])).toEqual([after[0]]);
    });
  });
});

describe('lostAtRenewal with the hash of the accounts', () => {
  const lost = (before: LinkedAccount[], after: LinkedAccount[]) =>
    lostAtRenewal({ ...conn('old'), accounts: before }, { ...conn('new'), accounts: after }).map((a) => a.uid);

  it('tells an account gone though a namesake, or an account without a name, is there under another hash', () => {
    const old = linked('o1', 'wf-1', { identificationHash: 'h1' });
    expect(lost([old], [arriving('n1', { identificationHash: 'h2' })])).toEqual(['o1']);
    expect(lost([old], [arriving('n1', { identificationHash: 'h2', name: '' })])).toEqual(['o1']);
    expect(lost([old], [arriving('n1', { name: '' })])).toEqual([]);
  });

  it('tells a pocket gone though another one of its number is there, in the currency of another link', () => {
    for (const key of [{ identificationHash: 'h' }, { iban: 'A' }]) {
      const before = [linked('o1', 'wf-1', key), linked('o2', 'wf-2', { ...key, currency: 'USD' })];
      expect(lost(before, [arriving('n1', key)])).toEqual(['o2']);
      // Without a currency to tell which one is there, neither is said to be gone.
      expect(lost(before, [arriving('n1', { ...key, currency: '' })])).toEqual([]);
    }
  });

  it('tells no account gone while its hash or its IBAN is there, linked or not', () => {
    const old = linked('o1', 'wf-1', { identificationHash: 'h1', iban: 'A' });
    expect(lost([old], [arriving('n1', { identificationHash: 'h1', iban: 'B', name: 'New' })])).toEqual([]);
    expect(lost([old], [arriving('n1', { identificationHash: 'h2', iban: 'A', name: 'New' })])).toEqual([]);
  });
});

describe('credentialsAccepted', () => {
  it('counts an import Wealthfolio refused, as the bank had already given its transactions', () => {
    expect(credentialsAccepted({ at: 1, accountId: 'wf-1', failure: { cause: 'rejected' } })).toBe(true);
    expect(credentialsAccepted({ at: 1, accountId: 'wf-1', failure: { cause: 'other' } })).toBe(false);
  });
});

describe('credentialsVerdictOf', () => {
  const account = (credentialsVerdict: unknown): LinkedAccount =>
    ({ uid: 'u1', name: 'A', currency: 'EUR', accountId: 'wf-1', credentialsVerdict }) as LinkedAccount;

  it('reads what another version may have written, keeping only numbers', () => {
    expect(credentialsVerdictOf(account({ accepted: { sentAt: 1, at: 2 }, refusedAt: 3 }))).toEqual({
      accepted: { sentAt: 1, at: 2 },
      refusedAt: 3,
    });
    expect(credentialsVerdictOf(account({ accepted: { sentAt: 'x', at: 2 }, refusedAt: '3' }))).toEqual({});
    expect(credentialsVerdictOf(account('x'))).toEqual({});
    expect(credentialsVerdictOf(account(undefined))).toEqual({});
  });
});

describe('lastResultOf', () => {
  const account = (lastResult: unknown, accountId: string | undefined = 'wf-1'): LinkedAccount =>
    ({ uid: 'u1', name: 'A', currency: 'EUR', accountId, lastResult }) as LinkedAccount;

  it('keeps when the request went out, and only as a number', () => {
    expect(lastResultOf(account({ at: 5, sentAt: 3, accountId: 'wf-1', imported: 0 }))).toMatchObject({ sentAt: 3 });
    expect(lastResultOf(account({ at: 5, sentAt: 'x', accountId: 'wf-1', imported: 0 }))).not.toHaveProperty('sentAt');
    const failure = { cause: 'credentials' };
    expect(lastResultOf(account({ at: 5, sentAt: 3, accountId: 'wf-1', failure }))).toMatchObject({ sentAt: 3 });
  });

  it('reads a success and a failure of the Wealthfolio account linked now', () => {
    expect(lastResultOf(account({ at: 5, accountId: 'wf-1', imported: 0 }))).toEqual({
      at: 5,
      accountId: 'wf-1',
      imported: 0,
    });
    const failure = { cause: 'rateLimit', status: 429, apiMessage: 'Too Many Requests' };
    expect(lastResultOf(account({ at: 5, accountId: 'wf-1', failure }))).toEqual({ at: 5, accountId: 'wf-1', failure });
  });

  it.each(['refused', 'unreadable'])(
    'reads how many transactions were left out, only as a count above zero: %s',
    (key) => {
      const read = (count: unknown) => lastResultOf(account({ at: 5, accountId: 'wf-1', imported: 1, [key]: count }));
      expect(read(2)).toEqual({ at: 5, accountId: 'wf-1', imported: 1, [key]: 2 });
      for (const other of [0, -1, '2', null]) expect(read(other)).not.toHaveProperty(key);
    },
  );

  it('ignores a result kept for another Wealthfolio account, or for none', () => {
    expect(lastResultOf(account({ at: 5, accountId: 'wf-1', imported: 2 }, 'wf-9'))).toBeUndefined();
    const unlinked = { ...account({ at: 5, accountId: 'wf-1', imported: 2 }), accountId: undefined };
    expect(lastResultOf(unlinked)).toBeUndefined();
  });

  it('ignores a failure older than the last success, which a version without results recorded since', () => {
    const failed = { at: 5, accountId: 'wf-1', failure: { cause: 'bank' } };
    expect(lastResultOf({ ...account(failed), lastSyncedAt: 8 })).toBeUndefined();
    expect(lastResultOf({ ...account(failed), lastSyncedAt: 3 })).toEqual(failed);
    expect(lastResultOf({ ...account({ at: 5, accountId: 'wf-1', imported: 1 }), lastSyncedAt: 8 })).toEqual({
      at: 5,
      accountId: 'wf-1',
      imported: 1,
    });
  });

  it('reads a list without results as before', () => {
    expect(lastResultOf(conn('a').accounts[0])).toBeUndefined();
  });

  it.each([
    ['not an object', 'ok'],
    ['without a time', { accountId: 'wf-1', imported: 1 }],
    ['without a count or a failure', { at: 5, accountId: 'wf-1' }],
    ['with a failure that is not an object', { at: 5, accountId: 'wf-1', failure: 'bank' }],
  ])('ignores a result %s', (_, stored) => {
    expect(lastResultOf(account(stored))).toBeUndefined();
  });

  it('reads a refused period as its own cause', () => {
    const failure = { cause: 'period', status: 422, apiMessage: 'Wrong transactions period requested' };
    expect(lastResultOf(account({ at: 5, accountId: 'wf-1', failure }))).toEqual({ at: 5, accountId: 'wf-1', failure });
  });

  it('reads a host left unapproved as its own cause', () => {
    const failure = { cause: 'hostNotApproved' };
    expect(lastResultOf(account({ at: 5, accountId: 'wf-1', failure }))).toEqual({ at: 5, accountId: 'wf-1', failure });
  });

  it('reads a cause it does not know, from a newer version, as other, and drops fields of the wrong type', () => {
    expect(
      lastResultOf(account({ at: 5, accountId: 'wf-1', failure: { cause: 'newCause', status: '500', apiMessage: 3 } })),
    ).toEqual({ at: 5, accountId: 'wf-1', failure: { cause: 'other' } });
  });
});

describe('the last result through the changes made by older code', () => {
  const result: AccountResult = { at: 5, accountId: 'wf-1', failure: { cause: 'bank', status: 400, apiMessage: 'x' } };
  const withResult = (): Connection[] => {
    const c = conn('a');
    c.accounts[0].lastResult = result;
    return [c];
  };
  const kept = (list: Connection[]) => list[0].accounts.find((a) => a.uid === 'u1')!.lastResult;

  it.each<[string, (list: Connection[]) => Connection[]]>([
    ['updateAccount on it', (list) => updateAccount(list, 'a', 'u1', { syncEnabled: false })],
    ['updateAccount on another account', (list) => updateAccount(list, 'a', 'u2', { accountId: 'wf-2' })],
    ['setBankColor', (list) => setBankColor(list, 'a', '#2b88db')],
    ['linkAccount on another account', (list) => list.map((c) => linkAccount(c, 'u2', 'wf-2'))],
    ['recordSyncs of another account', (list) => recordSyncs(list, [])],
    [
      'renewConnection of another bank',
      (list) => renewConnection(list, { ...conn('b'), aspsp: { name: 'Other', country: 'DE' } }),
    ],
  ])('keeps it through %s', (_, change) => {
    expect(kept(change(withResult()))).toEqual(result);
    expect(kept(JSON.parse(JSON.stringify(change(withResult()))))).toEqual(result);
  });

  it('keeps it stored, but ignored, once the account is linked elsewhere', () => {
    const [bank] = updateAccount(withResult(), 'a', 'u1', { accountId: 'wf-9' });
    expect(bank.accounts[0].lastResult).toEqual(result);
    expect(lastResultOf(bank.accounts[0])).toBeUndefined();
  });
});

describe('successor', () => {
  const gone: Connection = {
    sessionId: 'old',
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2026-12-01T00:00:00Z',
    accounts: [
      { uid: 'o1', name: 'Courant', currency: 'EUR', iban: 'FR76A' },
      { uid: 'o2', name: 'Livret', currency: 'EUR' },
      { uid: 'o3', name: 'Closed', currency: 'EUR', iban: 'FR76C' },
    ],
  };
  const renewed: Connection = {
    sessionId: 'new',
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [
      { uid: 'n2', name: 'Livret', currency: 'EUR' },
      // Renamed by the bank: the IBAN still tells it is the same account.
      { uid: 'n1', name: 'Compte courant', currency: 'EUR', iban: 'FR76A' },
    ],
  };
  const elsewhere: Connection = { ...renewed, sessionId: 'be', aspsp: { name: 'Bank', country: 'BE' } };

  it('finds the renewed session of the same bank, and the account with the same IBAN', () => {
    expect(successor([elsewhere, renewed], gone, 'o1')).toEqual({ connection: renewed, account: renewed.accounts[1] });
  });

  it('finds an account the bank gives no IBAN for by its name', () => {
    expect(successor([renewed], gone, 'o2')).toEqual({ connection: renewed, account: renewed.accounts[0] });
  });

  it('gives the session alone when no account is asked for', () => {
    expect(successor([renewed], gone)).toEqual({ connection: renewed, account: undefined });
  });

  it('finds an account left out of imports, by its IBAN or by its name', () => {
    const gone = {
      ...conn('old'),
      accounts: [
        { uid: 'o1', name: 'A', currency: 'EUR', iban: 'FR76A', ignored: true },
        { uid: 'o2', name: 'B', currency: 'EUR', ignored: true },
      ],
    };
    const next = {
      ...conn('new'),
      accounts: [
        { uid: 'n1', name: 'A', currency: 'EUR', iban: 'FR76A', ignored: true },
        { uid: 'n2', name: 'B', currency: 'EUR', ignored: true },
      ],
    };
    expect(successor([next], gone, 'o1').account?.uid).toBe('n1');
    expect(successor([next], gone, 'o2').account?.uid).toBe('n2');
  });

  it('finds no account that the new consent left out', () => {
    expect(successor([renewed], gone, 'o3')).toEqual({ connection: renewed, account: undefined });
  });

  it('prefers the account with the same IBAN to an earlier one with the same name', () => {
    const fresh: Connection = {
      ...renewed,
      accounts: [
        { uid: 'n9', name: 'Courant', currency: 'EUR' },
        { uid: 'n1', name: 'Renamed', currency: 'EUR', iban: 'FR76A' },
      ],
    };
    expect(successor([fresh], gone, 'o1').account?.uid).toBe('n1');
  });

  it('finds no account when two renewed accounts could stand for it', () => {
    const twins: Connection = {
      ...gone,
      accounts: [
        { uid: 'o1', name: 'Joint', currency: 'EUR', accountId: 'wf-1' },
        { uid: 'o2', name: 'Joint', currency: 'EUR', accountId: 'wf-2' },
      ],
    };
    const fresh: Connection = {
      ...renewed,
      accounts: [
        { uid: 'n1', name: 'Joint', currency: 'EUR' },
        { uid: 'n2', name: 'Joint', currency: 'EUR' },
      ],
    };
    // The renewal carries no link to either new account: nothing tells which one it was.
    const list = renewConnection([twins], fresh);
    expect(successor(list, twins, 'o1').account).toBeUndefined();
    expect(successor(list, twins, 'o2').account).toBeUndefined();
  });

  it('tells apart two accounts without an IBAN that feed the same Wealthfolio account', () => {
    const shared: Connection = {
      ...gone,
      accounts: [
        { uid: 'o1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' },
        { uid: 'o2', name: 'Savings', currency: 'EUR', accountId: 'wf-1' },
      ],
    };
    const list = renewConnection([shared], {
      ...renewed,
      accounts: [
        { uid: 'n1', name: 'Checking', currency: 'EUR' },
        { uid: 'n2', name: 'Savings', currency: 'EUR' },
      ],
    });
    expect(successor(list, shared, 'o2').account?.uid).toBe('n2');
  });

  it('follows an account by its IBAN after another tab changed its link and renewed', () => {
    const shown: Connection = {
      ...gone,
      accounts: [
        { uid: 'o1', name: 'A', currency: 'EUR', iban: 'FR76A', accountId: 'wf-x' },
        { uid: 'o2', name: 'B', currency: 'EUR', iban: 'FR76B' },
      ],
    };
    // Another tab links A to wf-y and B to wf-x, then renews.
    const relinked: Connection = {
      ...shown,
      accounts: [
        { ...shown.accounts[0], accountId: 'wf-y' },
        { ...shown.accounts[1], accountId: 'wf-x' },
      ],
    };
    const list = renewConnection([relinked], {
      ...renewed,
      accounts: [
        { uid: 'n2', name: 'B', currency: 'EUR', iban: 'FR76B' },
        { uid: 'n1', name: 'A', currency: 'EUR', iban: 'FR76A' },
      ],
    });
    expect(successor(list, shown, 'o1').account?.uid).toBe('n1');
    expect(successor(list, shown, 'o2').account?.uid).toBe('n2');
  });

  it('finds no account without an IBAN whose link another tab changed before renewing', () => {
    const shown: Connection = { ...gone, accounts: [{ uid: 'o1', name: 'A', currency: 'EUR', accountId: 'wf-1' }] };
    const list = renewConnection([{ ...shown, accounts: [{ ...shown.accounts[0], accountId: 'wf-2' }] }], {
      ...renewed,
      accounts: [{ uid: 'n1', name: 'A', currency: 'EUR' }],
    });
    expect(successor(list, shown, 'o1').account).toBeUndefined();
  });

  it('follows the account that feeds the same Wealthfolio account across renewals this tab did not see', () => {
    const shown: Connection = {
      ...gone,
      accounts: [
        { uid: 'o2', name: 'A', currency: 'EUR', accountId: 'wf-2' },
        { uid: 'o1', name: 'A', currency: 'EUR', iban: 'X', accountId: 'wf-1' },
      ],
    };
    const first = renewConnection([shown], {
      ...renewed,
      sessionId: 's1',
      accounts: [{ uid: 'n1', name: 'C', currency: 'EUR', iban: 'X' }],
    });
    const second = renewConnection(first, {
      ...renewed,
      sessionId: 's2',
      accounts: [{ uid: 'p1', name: 'A', currency: 'EUR', iban: 'X' }],
    });

    expect(successor(second, shown, 'o1').account?.uid).toBe('p1');
    expect(successor(second, shown, 'o2').account).toBeUndefined();
  });

  it('finds no account without a name or an IBAN, even alone and linked the same way', () => {
    const shown: Connection = { ...gone, accounts: [{ uid: 'o1', name: '', currency: 'EUR', accountId: 'wf-1' }] };
    const list = [{ ...renewed, accounts: [{ uid: 'n1', name: '', currency: 'EUR', accountId: 'wf-1' }] }];
    expect(successor(list, shown, 'o1').account).toBeUndefined();
    const legacy: Connection = { ...gone, accounts: [{ uid: 'o1', name: 'o1', currency: 'EUR', accountId: 'wf-1' }] };
    expect(successor(list, legacy, 'o1').account).toBeUndefined();
  });

  it('follows an account without a name by its hash, whatever link another tab set', () => {
    const accounts = [
      { uid: 'o1', name: '', currency: 'EUR', identificationHash: 'h1', accountId: 'wf-1' },
      { uid: 'o2', name: '', currency: 'EUR', identificationHash: 'h2', accountId: 'wf-1' },
    ];
    const shown: Connection = { ...gone, accounts };
    const next: Connection = {
      ...renewed,
      accounts: [
        { ...accounts[1], uid: 'n2', accountId: 'wf-9' },
        { ...accounts[0], uid: 'n1' },
      ],
    };
    expect(successor([next], shown, 'o1').account?.uid).toBe('n1');
    expect(successor([next], shown, 'o2').account?.uid).toBe('n2');
  });

  it('tells the pockets of one hash or one IBAN apart by their currency', () => {
    for (const key of [{ identificationHash: 'h' }, { iban: 'FR76A' }]) {
      const pocket = (uid: string, currency: string) => ({ uid, name: 'A', currency, ...key });
      const shown: Connection = { ...gone, accounts: [pocket('o1', 'EUR'), pocket('o2', 'USD')] };
      const next: Connection = { ...renewed, accounts: [pocket('n2', 'USD'), pocket('n1', 'EUR')] };
      expect(successor([next], shown, 'o1').account?.uid).toBe('n1');
      expect(successor([next], shown, 'o2').account?.uid).toBe('n2');
    }
  });

  it('finds no account by its name and link once the hash says it is another, or that it may be one of two', () => {
    const one = { uid: 'o1', name: 'A', currency: 'EUR', accountId: 'wf-1', identificationHash: 'h1' };
    const shown: Connection = { ...gone, accounts: [one] };
    const heir = (...accounts: LinkedAccount[]) => successor([{ ...renewed, accounts }], shown, 'o1').account;
    expect(heir({ ...one, uid: 'n1', identificationHash: 'h2' })).toBeUndefined();
    expect(heir({ ...one, uid: 'n1' }, { ...one, uid: 'n2', accountId: undefined })).toBeUndefined();
  });

  it('finds no account by its name and link once it is another one, as its hash tells', () => {
    const one = { uid: 'o1', name: 'A', currency: 'EUR', accountId: 'wf-1' };
    const other = { ...one, uid: 'o2', name: 'B', identificationHash: 'h2' };
    const shown: Connection = { ...gone, accounts: [one, other] };
    // The bank renamed the second one, and no longer provides the first.
    const next: Connection = { ...renewed, accounts: [{ ...other, uid: 'n2', name: 'A' }] };
    expect(successor([next], shown, 'o1').account).toBeUndefined();
    expect(successor([next], shown, 'o2').account?.uid).toBe('n2');
  });

  it('finds no account the renewal left to link, as it could not tell it from one that is blocked', () => {
    const same = { name: 'A', currency: 'EUR', identificationHash: 'h' };
    for (const kept of [{ accountId: 'wf-1' }, { ignored: true }]) {
      const shown: Connection = { ...gone, accounts: [{ uid: 'o1', ...same, ...kept }] };
      const list = renewConnection([shown], {
        ...renewed,
        accounts: [
          { uid: '', ...same },
          { uid: 'n2', ...same },
        ],
      });
      expect(list[0].accounts).toEqual([{ uid: 'n2', ...same }]);
      expect(successor(list, shown, 'o1')).toEqual({ connection: list[0], account: undefined });
    }
  });

  it('finds nothing once the bank was removed, even when a bank of the same name is in another country', () => {
    expect(successor([elsewhere], gone, 'o1')).toEqual({ connection: undefined, account: undefined });
  });
});

describe('goneNotice', () => {
  const gone: Connection = {
    sessionId: 'old',
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2026-12-01T00:00:00Z',
    accounts: [{ uid: 'o1', name: 'Courant', currency: 'EUR' }],
  };
  const renewed: Connection = { ...gone, sessionId: 'new', accounts: [{ ...gone.accounts[0], uid: 'n1' }] };

  it('asks for the change again on the renewed consent', () => {
    expect(formatEnglish(goneNotice(gone, successor([renewed], gone, 'o1')))).toBe(
      'The consent for Bank was renewed in another tab, so nothing was changed: check the new consent, then make your change again if you still want to.',
    );
    expect(formatEnglish(goneNotice(gone, successor([renewed], gone)))).toContain('renewed in another tab');
  });

  it('says that nothing was removed when the user was removing the bank', () => {
    expect(formatEnglish(goneNotice(gone, successor([renewed], gone), { removing: true }))).toBe(
      'The consent for Bank was renewed in another tab, so nothing was removed. Check the new consent, then remove the bank again if you still want to.',
    );
    expect(formatEnglish(goneNotice(gone, successor([], gone), { removing: true }))).toBe(
      'Bank was removed in another tab, so nothing was changed.',
    );
  });

  it('says the bank was removed', () => {
    expect(formatEnglish(goneNotice(gone, successor([], gone, 'o1'), { uid: 'o1' }))).toBe(
      'Bank was removed in another tab, so nothing was changed.',
    );
  });

  it('says the account is not part of the renewed consent', () => {
    const without = { ...renewed, accounts: [] };
    expect(formatEnglish(goneNotice(gone, successor([without], gone, 'o1'), { uid: 'o1' }))).toBe(
      'Courant · EUR is not part of the renewed consent for Bank, so nothing was changed.',
    );
  });

  it('asks to check the renewed consent when an account there may still be the one, without certainty', () => {
    const twins = { ...renewed, accounts: [renewed.accounts[0], { ...renewed.accounts[0], uid: 'n2' }] };
    expect(formatEnglish(goneNotice(gone, successor([twins], gone, 'o1'), { uid: 'o1' }))).toContain(
      'renewed in another tab',
    );
  });

  it('says the account is not part of the renewed consent when its namesake there has another hash', () => {
    const hashed = (c: Connection, identificationHash: string): Connection => ({
      ...c,
      accounts: [{ ...c.accounts[0], identificationHash }],
    });
    const before = hashed(gone, 'h1');
    const notice = (after: Connection) =>
      formatEnglish(goneNotice(before, successor([after], before, 'o1'), { uid: 'o1' }));
    expect(notice(hashed(renewed, 'h2'))).toContain('is not part of the renewed consent');
    expect(notice(hashed(renewed, 'h1'))).toContain('renewed in another tab');
  });

  it('says a pocket is not part of the renewed consent when only another one of its number is', () => {
    const pocket = (uid: string, currency: string) => ({ uid, name: 'A', currency, identificationHash: 'h' });
    const before = { ...gone, accounts: [pocket('o1', 'EUR'), pocket('o2', 'USD')] };
    const after = { ...renewed, accounts: [pocket('n1', 'EUR')] };
    expect(formatEnglish(goneNotice(before, successor([after], before, 'o2'), { uid: 'o2' }))).toContain(
      'is not part of the renewed consent',
    );
  });

  it('names an account without a name as such, never by the id an older version stored as its name', () => {
    const legacy: Connection = { ...gone, accounts: [{ uid: 'acc-7f3e', name: 'acc-7f3e', currency: 'EUR' }] };
    const without = { ...renewed, accounts: [] };
    const notice = formatEnglish(goneNotice(legacy, successor([without], legacy, 'acc-7f3e'), { uid: 'acc-7f3e' }));
    expect(notice).toBe('Unnamed account · EUR is not part of the renewed consent for Bank, so nothing was changed.');
  });

  it('names the account as the dialog that showed it did', () => {
    const described: Connection = {
      ...gone,
      accounts: ['LDDS', 'PEL'].map((product, i) => ({
        ...gone.accounts[0],
        uid: `o${i + 1}`,
        details: 'Savings',
        product,
      })),
    };
    const without = { ...renewed, accounts: [] };
    const notice = formatEnglish(goneNotice(described, successor([without], described, 'o1'), { uid: 'o1' }));
    expect(notice).toContain('LDDS · EUR is not part of the renewed consent');
  });

  it('numbers an account without a name as the screens of its bank did', () => {
    const two: Connection = {
      ...gone,
      accounts: [
        { uid: 'o1', name: '', currency: 'EUR' },
        { uid: 'o2', name: 'o2', currency: 'EUR' },
      ],
    };
    const without = { ...renewed, accounts: [] };
    expect(formatEnglish(goneNotice(two, successor([without], two, 'o2'), { uid: 'o2' }))).toBe(
      'Unnamed account 2 · EUR is not part of the renewed consent for Bank, so nothing was changed.',
    );
  });

  it('asks to check the renewed consent when an account without a name may still be there', () => {
    const unnamed: Connection = { ...gone, accounts: [{ uid: 'o1', name: '', currency: 'EUR' }] };
    const fresh = { ...renewed, accounts: [{ uid: 'n1', name: '', currency: 'EUR' }] };
    expect(formatEnglish(goneNotice(unnamed, successor([fresh], unnamed, 'o1'), { uid: 'o1' }))).toContain(
      'renewed in another tab',
    );
  });

  it('names the Wealthfolio account created for nothing, whatever became of the bank', () => {
    for (const list of [[renewed], []]) {
      expect(formatEnglish(goneNotice(gone, successor(list, gone, 'o1'), { uid: 'o1', created: 'Bank Courant' }))).toBe(
        'Bank Courant was created in Wealthfolio but not linked, as Bank changed in another tab.',
      );
    }
  });
});

describe('syncLabel', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('uses the most recent timestamp when there is one', () => {
    expect(formatEnglish(syncLabel([{ lastSyncedAt: now - 3 * 60_000 }, { lastSyncedAt: now - 3_600_000 }], now))).toBe(
      '3 minutes ago',
    );
  });
  it('falls back to the sync date for data saved by older versions', () => {
    expect(formatEnglish(syncLabel([{ lastSyncedOn: '2026-11-20' }, { lastSyncedOn: '2026-11-27' }], now))).toBe(
      'on 2026-11-27',
    );
  });
  it('says never when nothing was synced', () => {
    expect(formatEnglish(syncLabel([{}, {}], now))).toBe('never');
  });
});

describe('what the bank says of its accounts, at a renewal', () => {
  const bank = (sessionId: string, accounts: LinkedAccount[]): Connection => ({
    sessionId,
    aspsp: { name: 'Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts,
  });
  const holder = { name: 'JANE DOE', currency: 'EUR' };

  it('comes with the new consent, never from the former one', () => {
    const old = bank('s1', [
      { ...holder, uid: 'o1', identificationHash: 'h', accountId: 'wf-1', details: 'Old', kind: 'SVGS' },
    ]);
    const fresh = bank('s2', [{ ...holder, uid: 'n1', identificationHash: 'h', product: 'LDDS' }]);
    expect(renewConnection([old], fresh)[0].accounts).toEqual([
      { ...holder, uid: 'n1', identificationHash: 'h', product: 'LDDS', accountId: 'wf-1' },
    ]);
  });

  it('never pairs namesakes nor parts a pair: a bank may word it otherwise the next time', () => {
    const twins = (prefix: string, accountIds: Array<string | undefined>) =>
      ['Livret A', 'PEL'].map((details, i) => ({
        ...holder,
        uid: `${prefix}${i}`,
        details,
        otherId: `000${i}`,
        ...(accountIds[i] && { accountId: accountIds[i] }),
      }));
    const list = renewConnection([bank('s1', twins('o', ['wf-1', 'wf-2']))], bank('s2', twins('n', [])));
    expect(list[0].accounts.map((a) => a.accountId)).toEqual([undefined, undefined]);
    const reworded = renewConnection(
      [bank('s1', [{ ...holder, uid: 'o1', details: 'Livret A', kind: 'SVGS', accountId: 'wf-1' }])],
      bank('s2', [{ ...holder, uid: 'n1', details: 'Regulated savings', kind: 'CACC' }]),
    );
    expect(reworded[0].accounts[0].accountId).toBe('wf-1');
  });
});
