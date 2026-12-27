import { describe, expect, it, vi } from 'vitest';
import { inAccountTurn } from './account-turn';

/** Works on an account until let go, and keeps what started and what ended, in order. */
function start() {
  const seen: string[] = [];
  const work = (accountId: string, name: string) => {
    let end!: (error?: Error) => void;
    const over = new Promise<void>((resolve, reject) => {
      end = (error) => (error ? reject(error) : resolve());
    });
    const turn = inAccountTurn(accountId, async () => {
      seen.push(`${name} starts`);
      await over;
      seen.push(`${name} ends`);
      return name;
    });
    return { turn, end };
  };
  return { seen, work };
}

describe('inAccountTurn', () => {
  it('imports into one Wealthfolio account one after the other, in the order asked', async () => {
    const { seen, work } = start();
    const [sync, alone, last] = ['sync', 'alone', 'last'].map((name) => work('wf-1', name));
    last.end();
    alone.end();
    await vi.waitFor(() => expect(seen).toEqual(['sync starts']));
    sync.end();
    expect(await Promise.all([sync.turn, alone.turn, last.turn])).toEqual(['sync', 'alone', 'last']);
    expect(seen).toEqual(['sync starts', 'sync ends', 'alone starts', 'alone ends', 'last starts', 'last ends']);
  });

  it('holds back no other account', async () => {
    const { seen, work } = start();
    const [held, other] = [work('wf-1', 'held'), work('wf-2', 'other')];
    other.end();
    expect(await other.turn).toBe('other');
    expect(seen).not.toContain('held ends');
    held.end();
    await held.turn;
  });

  it('gives the turn to the next one after a failure, which only its own caller hears of', async () => {
    const { work } = start();
    const [failing, next] = [work('wf-1', 'failing'), work('wf-1', 'next')];
    next.end();
    failing.end(new Error('Timed out'));
    await expect(failing.turn).rejects.toThrow('Timed out');
    expect(await next.turn).toBe('next');
  });
});
