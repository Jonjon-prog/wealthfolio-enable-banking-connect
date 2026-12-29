import { describe, expect, it } from 'vitest';
import type { Connection, LinkedAccount } from './state';
import type { AccountOutcome } from './sync';
import { marked, outcomeProgress, progressCount, progressOf, startedRun, withoutRun } from './sync-progress';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const DAY = 86_400_000;

const account = (uid: string, over: Partial<LinkedAccount> = {}): LinkedAccount => ({
  uid,
  name: uid,
  currency: 'EUR',
  accountId: `wf-${uid}`,
  ...over,
});
const bank = (sessionId: string, accounts: LinkedAccount[], ends = 60 * DAY): Connection => ({
  sessionId,
  aspsp: { name: sessionId, country: 'FR' },
  validUntil: new Date(NOW + ends).toISOString(),
  accounts,
});

const A = bank('a', [account('1'), account('2')]);
const B = bank('b', [account('3')]);

describe('startedRun', () => {
  it('holds the accounts a sync asks for, each waiting for its turn', () => {
    const lines = startedRun([], 1, [A, B], NOW);

    expect(lines.map((l) => [l.uid, l.progress.state])).toEqual([
      ['1', 'waiting'],
      ['2', 'waiting'],
      ['3', 'waiting'],
    ]);
    expect(progressCount(lines, [A, B])).toEqual({ done: 0, total: 3 });
  });

  it.each([
    ['paused', bank('a', [account('1'), account('2', { syncEnabled: false })])],
    ['archived in Wealthfolio', bank('a', [account('1'), account('2', { absent: 'archived' })])],
    ['to link', bank('a', [account('1'), account('2', { accountId: undefined })])],
    ['left out of imports', bank('a', [account('1'), account('2', { accountId: undefined, ignored: true })])],
  ])('leaves out an account %s', (_name, connection) => {
    expect(startedRun([], 1, [connection], NOW).map((l) => l.uid)).toEqual(['1']);
  });

  it('leaves out a bank whose consent has ended, as its lines tell it', () => {
    expect(startedRun([], 1, [bank('a', [account('1')], -DAY), B], NOW).map((l) => l.uid)).toEqual(['3']);
  });

  it('holds only the account a sync is for', () => {
    expect(startedRun([], 1, [A], NOW, '2').map((l) => l.uid)).toEqual(['2']);
  });

  it('starts anew the lines of its own run, once Wealthfolio said which accounts are there', () => {
    const before = startedRun([], 1, [A], NOW);
    const archived = bank('a', [account('1'), account('2', { absent: 'archived' })]);

    expect(startedRun(before, 1, [archived], NOW).map((l) => l.uid)).toEqual(['1']);
  });

  it('keeps the lines of another run still going', () => {
    const other = marked(startedRun([], 1, [A], NOW), 1, '1', { state: 'done', imported: 2 });
    const both = startedRun(other, 2, [B], NOW);

    expect(progressCount(both, [A, B])).toEqual({ done: 1, total: 3 });
    expect(withoutRun(both, 1).map((l) => l.uid)).toEqual(['3']);
    expect(withoutRun(both, 2).map((l) => l.uid)).toEqual(['1', '2']);
  });

  it('tells an account two runs ask for once, as the later one has it, then as the other still does', () => {
    const first = marked(startedRun([], 1, [A], NOW), 1, '1', { state: 'done', imported: 2 });
    const both = marked(startedRun(first, 2, [A], NOW), 2, '1', { state: 'running' });

    expect(progressOf(both, A, A.accounts[0])).toEqual({ state: 'running' });
    expect(progressCount(both, [A])).toEqual({ done: 0, total: 2 });

    const over = withoutRun(both, 2);
    expect(progressOf(over, A, A.accounts[0])).toEqual({ state: 'done', imported: 2 });
    expect(progressCount(over, [A])).toEqual({ done: 1, total: 2 });
  });

  it('leaves a later run its accounts when an earlier one gets ready after it', () => {
    const second = startedRun(startedRun([], 1, [A], NOW), 2, [B], NOW);
    const ready = marked(startedRun(second, 1, [A, B], NOW), 2, '3', { state: 'running' });

    expect(progressOf(ready, B, B.accounts[0])).toEqual({ state: 'running' });
    expect(progressCount(ready, [A, B])).toEqual({ done: 0, total: 3 });
  });
});

describe('marked', () => {
  const lines = startedRun([], 1, [A, B], NOW);

  it('moves one account alone, and counts it once it is done or failed', () => {
    const running = marked(lines, 1, '1', { state: 'running' });
    expect(progressOf(running, A, A.accounts[0])).toEqual({ state: 'running' });
    expect(progressOf(running, A, A.accounts[1])).toEqual({ state: 'waiting' });
    expect(progressCount(running, [A, B]).done).toBe(0);

    const done = marked(running, 1, '1', { state: 'done', imported: 0 });
    const failed = marked(done, 1, '2', { state: 'failed', failure: { cause: 'bank' } });
    expect(progressCount(failed, [A, B])).toEqual({ done: 2, total: 3 });
  });

  it('drops an account whose Wealthfolio account went meanwhile', () => {
    expect(progressCount(marked(lines, 1, '2', undefined), [A, B])).toEqual({ done: 0, total: 2 });
  });

  it('changes nothing of another run', () => {
    expect(marked(lines, 2, '1', { state: 'running' })).toEqual(lines);
  });
});

describe('what the list became during a sync', () => {
  const done = marked(startedRun([], 1, [A, B], NOW), 1, '1', { state: 'done', imported: 2 });

  it.each<[string, Connection[], { done: number; total: number }]>([
    ['a bank removed', [B], { done: 0, total: 1 }],
    ['a bank renewed, whose accounts are new ones', [bank('a2', [account('1b')]), B], { done: 0, total: 1 }],
    ['an account paused', [bank('a', [account('1'), account('2', { syncEnabled: false })]), B], { done: 1, total: 2 }],
    [
      'an account linked to another Wealthfolio account',
      [bank('a', [account('1', { accountId: 'wf-other' }), account('2')]), B],
      { done: 0, total: 2 },
    ],
    [
      'an account found archived',
      [bank('a', [account('1'), account('2', { absent: 'archived' })]), B],
      { done: 1, total: 2 },
    ],
    [
      'an account left out of imports',
      [bank('a', [account('1', { accountId: undefined, ignored: true })]), B],
      { done: 0, total: 1 },
    ],
  ])('leaves %s out of the count', (_name, connections, count) => {
    expect(progressCount(done, connections)).toEqual(count);
  });

  it('tells nothing on the line of an account that feeds another Wealthfolio account since', () => {
    expect(progressOf(done, A, account('1', { accountId: 'wf-other' }))).toBeUndefined();
    expect(progressOf(done, A, account('1'))).toEqual({ state: 'done', imported: 2 });
  });
});

describe('outcomeProgress', () => {
  const outcome = (result: object) =>
    ({ sessionId: 'a', uid: '1', result: { at: NOW, accountId: 'wf-1', ...result } }) as AccountOutcome;

  it('keeps what an account brought, or why it failed', () => {
    expect(outcomeProgress(outcome({ imported: 3, refused: 1 }))).toEqual({ state: 'done', imported: 3 });
    const failure = { cause: 'bank', status: 400 };
    expect(outcomeProgress(outcome({ failure }))).toEqual({ state: 'failed', failure });
  });
});
