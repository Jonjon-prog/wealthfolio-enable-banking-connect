const KEY = 'eb-auto-sync-claim';
// Past the calls a bank takes with a pass going well: the tab that claimed it is closed, or its computer slept.
const HELD_MS = 10 * 60_000;
// Every write goes to the paired devices: a short pass writes its claim once.
const RENEW_MS = 60_000;
// Past the time a tab takes between reading that nothing is claimed and writing its own claim.
const SETTLE_MS = 2_000;

interface Claim {
  /** The tab, by an id it drew as it loaded the addon. */
  by: string;
  at: number;
}

export interface ClaimDeps {
  storage: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    delete(key: string): Promise<void>;
  };
  now(): number;
  id: string;
  wait(ms: number): Promise<void>;
}

/** What tells the other tabs that this one runs the auto sync. Nothing here ever fails. */
export interface AutoSyncClaim {
  /** False when another tab runs it. */
  take(): Promise<boolean>;
  /** Dates the claim again, for a long pass. */
  renew(): Promise<void>;
  release(): Promise<void>;
  /** Releases it for good, as Wealthfolio stops the addon: nothing would take back a claim written after. */
  stop(): Promise<void>;
}

/** What storage holds, whatever wrote it: a claim that cannot be read is none. */
function parse(raw: string | null): Claim | undefined {
  try {
    const { by, at } = JSON.parse(raw ?? '{}') as Partial<Claim>;
    return typeof by === 'string' && typeof at === 'number' ? { by, at } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Each tab of Wealthfolio web loads its own module of the addon, and nothing locks between them: a tab claims the auto
 * sync before it runs it, and the others give way. Two that start together both find nothing claimed and both write:
 * the last one stands, and each reads again, after a wait longer than that takes, whether it is its own. When storage
 * fails the tab goes on, as a bank read twice is better than one never read.
 */
export function autoSyncClaim({ storage, now, id, wait }: ClaimDeps): AutoSyncClaim {
  let claimedAt: number | undefined;
  let stopped = false;
  let writing: Promise<unknown> = Promise.resolve();

  const read = async () => parse(await storage.get(KEY));
  const write = () => {
    claimedAt = now();
    const written = storage.set(KEY, JSON.stringify({ by: id, at: claimedAt } satisfies Claim));
    writing = written.catch(() => undefined);
    return written;
  };

  const release = async () => {
    if (claimedAt === undefined) return;
    claimedAt = undefined;
    try {
      // Wealthfolio may stop the addon while a claim is being written: it would land after this.
      await writing;
      if ((await read())?.by === id) await storage.delete(KEY);
    } catch {
      // It ends by its date, before the next check of this tab.
    }
  };

  return {
    async take() {
      try {
        const held = await read();
        // The clock that dated it may be ahead, or was changed since.
        if (held && held.by !== id && Math.abs(now() - held.at) < HELD_MS) return false;
        if (stopped) return false;
        await write();
        await wait(SETTLE_MS);
        return (await read())?.by === id && !stopped;
      } catch {
        return !stopped;
      }
    },

    async renew() {
      if (claimedAt === undefined || Math.abs(now() - claimedAt) < RENEW_MS) return;
      try {
        // Another tab may have taken over while the computer slept; this one may have been stopped meanwhile.
        if ((await read())?.by === id && claimedAt !== undefined) await write();
      } catch {
        // The claim keeps its date.
      }
    },

    release,

    stop() {
      stopped = true;
      return release();
    },
  };
}
