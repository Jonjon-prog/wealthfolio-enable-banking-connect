import { describe, expect, it } from 'vitest';
import { fullHistoryOpen, historyAtStake } from './history-window';
import type { Connection, LinkedAccount } from './state';

const NOW = Date.parse('2026-12-24T12:00:00Z');
const MINUTE = 60_000;
const DAY = 86_400_000;

const account = (more: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid: 'u1',
  name: 'JANE DOE',
  currency: 'EUR',
  accountId: 'wf-1',
  ...more,
});
const bank = (accounts: LinkedAccount[], connectedAgo?: number): Connection => ({
  sessionId: 's1',
  aspsp: { name: 'Demo Bank', country: 'FR' },
  validUntil: new Date(NOW + 90 * DAY).toISOString(),
  ...(connectedAgo !== undefined && { consentStart: new Date(NOW - connectedAgo).toISOString() }),
  accounts,
});
const day = (ago: number) => new Date(NOW - ago * DAY).toISOString().slice(0, 10);

describe('historyAtStake', () => {
  it('is at stake while a linked account that never synced imports more than 90 days', () => {
    expect(historyAtStake([bank([account()])], NOW)).toBe(true);
    expect(historyAtStake([bank([account({ importFrom: day(200) })])], NOW)).toBe(true);
    expect(historyAtStake([bank([account({ importFrom: day(3) }), account({ uid: 'u2' })])], NOW)).toBe(true);
  });

  it('is not for a start within the 90 days every bank still gives', () => {
    expect(historyAtStake([bank([account({ importFrom: day(30) })])], NOW)).toBe(false);
  });

  it('is not without an account left to import', () => {
    expect(historyAtStake([], NOW)).toBe(false);
    expect(historyAtStake([bank([account({ lastSyncedAt: NOW - DAY })])], NOW)).toBe(false);
    expect(historyAtStake([bank([account({ lastSyncedOn: day(1) })])], NOW)).toBe(false);
    expect(historyAtStake([bank([account({ accountId: undefined })])], NOW)).toBe(false);
    expect(historyAtStake([bank([account({ accountId: undefined, ignored: true })])], NOW)).toBe(false);
    expect(historyAtStake([bank([account({ syncEnabled: false })])], NOW)).toBe(false);
  });
});

describe('historyAtStake, for a start moved back', () => {
  it('counts the account synced that is to import again', () => {
    const list = [bank([account({ lastSyncedAt: NOW - DAY, importFrom: day(200) })])];
    expect(historyAtStake(list, NOW, () => true)).toBe(true);
    expect(historyAtStake([bank([account({ lastSyncedAt: NOW - DAY, importFrom: day(30) })])], NOW, () => true)).toBe(
      false,
    );
  });
});

describe('fullHistoryOpen', () => {
  it('lasts about an hour from the sign-in to the bank', () => {
    expect(fullHistoryOpen([bank([account()], 0)], NOW)).toBe(true);
    expect(fullHistoryOpen([bank([account()], 59 * MINUTE)], NOW)).toBe(true);
    expect(fullHistoryOpen([bank([account()], 60 * MINUTE)], NOW)).toBe(false);
  });

  it('is open for one bank among others, but only where history is at stake', () => {
    const late = bank([account()], 3 * DAY);
    expect(fullHistoryOpen([late, { ...bank([account()], MINUTE), sessionId: 's2' }], NOW)).toBe(true);
    const recent = bank([account({ importFrom: day(3) })], MINUTE);
    expect(fullHistoryOpen([late, { ...recent, sessionId: 's2' }], NOW)).toBe(false);
  });

  it('says nothing of a sign-in whose time is not known', () => {
    expect(fullHistoryOpen([bank([account()])], NOW)).toBe(false);
    expect(fullHistoryOpen([{ ...bank([account()]), consentStart: 'soon' }], NOW)).toBe(false);
  });
});
