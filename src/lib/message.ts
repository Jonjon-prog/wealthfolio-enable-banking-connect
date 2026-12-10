import type { AddonTranslationResources } from '@wealthfolio/addon-sdk';
import type { Translate, TranslationKey } from '../i18n';
import { en } from '../i18n/en';
import { FALLBACK_LANGUAGE, hasKey, translate } from '../i18n/format';

/*
 * Text that leaves src/lib without React: a key of the `en` bundle and its parameters,
 * translated where it is shown (`text` from `useI18n`). A raw string, from the bank, the
 * API, the host or an older log entry, is shown as is.
 */

/** A raw value shown as is, a message of ours, or a list of either, joined by "; ". */
export type Param = string | number | Message | readonly Wording[];

export interface Message {
  key: TranslationKey;
  params?: Record<string, Param>;
}

export type Wording = Message | string;

const ENGLISH: AddonTranslationResources = { en };
const LIST_SEPARATOR = '; ';

export function msg(key: TranslationKey, params?: Record<string, Param>): Message {
  return params ? { key, params } : { key };
}

function isList(param: Param): param is readonly Wording[] {
  return Array.isArray(param);
}

const knownParam = (p: unknown): boolean =>
  typeof p === 'string' ||
  typeof p === 'number' ||
  (Array.isArray(p) ? p.every((item) => typeof item === 'string' || isKnown(item)) : isKnown(p));

/**
 * Whether a stored value is a message whose keys, its parameters included, are all still in
 * the bundle. Checks the shape too, since storage may hold what another version wrote.
 */
export function isKnown(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false;
  const { key, params } = value as { key?: unknown; params?: unknown };
  if (typeof key !== 'string' || !hasKey(en, key)) return false;
  if (params === undefined) return true;
  return !!params && typeof params === 'object' && Object.values(params).every(knownParam);
}

/** Renders a wording with the given `t`. */
export function render(wording: Wording, t: Translate): string {
  if (typeof wording === 'string') return wording;
  const options: Record<string, string | number> = {};
  for (const [name, p] of Object.entries(wording.params ?? {})) {
    options[name] = isList(p)
      ? p.map((item) => render(item, t)).join(LIST_SEPARATOR)
      : typeof p === 'object'
        ? render(p, t)
        : p;
  }
  return t(wording.key, options);
}

/**
 * The English text, for `logger.warn`, `Error.message` and the log's English `title` and `detail`
 * (`log.ts`), never for the screen: the user sees `text` from `useI18n`.
 */
export function formatEnglish(wording: Wording): string {
  return render(wording, (key, options) => translate(ENGLISH, FALLBACK_LANGUAGE, key, options));
}

/** An error the addon words itself, shown translated; `message` holds the English text. */
export class AddonError extends Error {
  constructor(readonly wording: Message) {
    super(formatEnglish(wording));
    this.name = 'AddonError';
  }
}

/** What to show for a caught error: our own wording, else the raw message. */
export function wordingOf(error: unknown): Wording {
  if (error instanceof AddonError) return error.wording;
  return error instanceof Error ? error.message : String(error);
}
