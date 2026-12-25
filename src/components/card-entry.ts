import { useEffect } from 'react';

/** What a card of Settings holds, for what would leave the page. */
export interface CardEntry {
  /** Something the user gave and did not save. */
  unsaved: boolean;
  saving: boolean;
}

/** Tells the page what its card holds, and nothing any more once it is gone. `onEntry` never changes. */
export function useCardEntry(onEntry: ((entry: CardEntry) => void) | undefined, { unsaved, saving }: CardEntry) {
  useEffect(() => {
    onEntry?.({ unsaved, saving });
    return () => onEntry?.({ unsaved: false, saving: false });
  }, [onEntry, unsaved, saving]);
}
