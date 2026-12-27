/*
 * An import reads what a Wealthfolio account holds, gives each transaction its id from it, then writes. Two at once
 * into one account, such as a sync and a transaction imported alone, would both take the same number under a reference
 * the bank repeats: Wealthfolio would skip one as a duplicate, lost, and take the other twice. Nothing locks between
 * two tabs.
 */
const turns = new Map<string, Promise<unknown>>();

/** Runs `work` once every import into that Wealthfolio account started before it is over, whether it failed or not. */
export function inAccountTurn<T>(accountId: string, work: () => Promise<T>): Promise<T> {
  const turn = (turns.get(accountId) ?? Promise.resolve()).then(work);
  const over = turn
    .catch(() => undefined)
    .then(() => {
      if (turns.get(accountId) === over) turns.delete(accountId);
    });
  turns.set(accountId, over);
  return turn;
}
