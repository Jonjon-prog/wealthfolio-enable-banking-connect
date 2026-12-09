/** The manifest `id`. Wealthfolio keys storage, secrets, activity ids and the sign-in return address by it. */
export const ADDON_ID = 'enable-banking-connect';

/**
 * The id before 2.0.0. Other Enable Banking addons use it too, so Wealthfolio
 * treated them all as one addon.
 */
export const LEGACY_ADDON_ID = 'enable-banking-sync';

/** Wealthfolio stores each imported entry as `addon:<id>:<sourceRecordId>`. */
export const SOURCE_PREFIX = `addon:${ADDON_ID}:`;
export const LEGACY_SOURCE_PREFIX = `addon:${LEGACY_ADDON_ID}:`;
