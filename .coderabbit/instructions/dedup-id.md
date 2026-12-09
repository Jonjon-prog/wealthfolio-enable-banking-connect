---
id: dedup-id
name: The dedup id is stable
paths: ['src/lib/mapping.ts', 'src/lib/entries.ts', 'src/lib/addon-id.ts']
---

`sourceRecordId` is the dedup key, and Wealthfolio stores it behind the addon id. Changing how it is computed, or the addon id, makes every existing user import their history again as duplicates.
