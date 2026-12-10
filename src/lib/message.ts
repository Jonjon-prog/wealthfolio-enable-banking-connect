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

/** A message as the sync log keeps it: with its English text at the time, shown if a later version drops the key. */
export type Recorded = Message & { en: string };

const ENGLISH: AddonTranslationResources = { en };
const LIST_SEPARATOR = '; ';

export function msg(key: TranslationKey, params?: Record<string, Param>): Message {
  return params ? { key, params } : { key };
}

function isList(param: Param): param is readonly Wording[] {
  return Array.isArray(param);
}

/** Whether every key in the message, its parameters included, is still in the bundle. */
function known(message: Message): boolean {
  const param = (p: Param): boolean => (isList(p) ? p.every(param) : typeof p === 'object' ? known(p) : true);
  return hasKey(en, message.key) && Object.values(message.params ?? {}).every(param);
}

/** Renders a wording with the given `t`; a recorded message whose key is gone falls back to its English text. */
export function render(wording: Wording, t: Translate): string {
  if (typeof wording === 'string') return wording;
  if ('en' in wording && typeof wording.en === 'string' && !known(wording)) return wording.en;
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

/** The English text, for developer logs and `Error.message` only; the user sees `text` from `useI18n`. */
export function formatEnglish(wording: Wording): string {
  return render(wording, (key, options) => translate(ENGLISH, FALLBACK_LANGUAGE, key, options));
}

/** What the sync log stores: a raw string as is, a message with its English text of the moment. */
export function record(wording: Wording): string | Recorded {
  return typeof wording === 'string' ? wording : { ...wording, en: formatEnglish(wording) };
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
