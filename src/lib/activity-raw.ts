import { ADDON_ID, LEGACY_ADDON_ID } from './addon-id';

/** What the addon kept with an activity it imported, as the host hands it back. */
export interface WithMetadata {
  metadata?: string | Record<string, unknown>;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** The metadata of an activity, which Wealthfolio hands back as stored: as an object or as JSON text. */
export function storedMetadata(metadata: WithMetadata['metadata']): Record<string, unknown> | undefined {
  let stored: unknown = metadata;
  if (typeof stored === 'string') {
    try {
      stored = JSON.parse(stored);
    } catch {
      return undefined;
    }
  }
  return isRecord(stored) ? stored : undefined;
}

/**
 * What this addon kept with an activity. Wealthfolio stores it under the addon's id; a host that kept it as given has
 * it at the top.
 */
function ownMetadata(metadata: WithMetadata['metadata']): Record<string, unknown> | undefined {
  const stored = storedMetadata(metadata);
  if (!stored) return undefined;
  const addons = stored.addons;
  return isRecord(addons) ? (isRecord(addons[ADDON_ID]) ? addons[ADDON_ID] : undefined) : stored;
}

/** The bank's transaction an import kept with its activity, as stored: read each field before trusting it. */
export function keptTransaction(activity: WithMetadata): Record<string, unknown> | undefined {
  const raw = ownMetadata(activity.metadata)?.raw;
  return isRecord(raw) ? raw : undefined;
}

/**
 * The same for an activity imported up to 1.x, under the former id of the addon. Two other addons share that id, and
 * keep something else there.
 */
export function formerTransaction(activity: WithMetadata): Record<string, unknown> | undefined {
  const addons = storedMetadata(activity.metadata)?.addons;
  const own = isRecord(addons) ? addons[LEGACY_ADDON_ID] : undefined;
  return isRecord(own) && isRecord(own.raw) ? own.raw : undefined;
}

/** The same whichever version of this addon imported the activity. */
export const importedTransaction = (activity: WithMetadata): Record<string, unknown> | undefined =>
  keptTransaction(activity) ?? formerTransaction(activity);
