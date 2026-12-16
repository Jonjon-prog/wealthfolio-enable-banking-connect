import type { AddonTranslationResources } from '@wealthfolio/addon-sdk';
import type { Translate, TranslationKey } from '../i18n';
import { en } from '../i18n/en';
import { FALLBACK_LANGUAGE, hasKey, translate } from '../i18n/format';
import { ENGLISH_FORMAT, formatValue, isStorable, joinAnd, type FormatSettings, type Formatted } from './formatting';

/*
 * Text that leaves src/lib without React: a key of the `en` bundle and its parameters,
 * translated where it is shown (`text` from `useI18n`). A raw string, from the bank, the
 * API, the host or an older log entry, is shown as is. A date or a relative time travels
 * unformatted (`formatting.ts`) and takes the user's settings where it is shown.
 */

/**
 * A raw value shown as is, a message of ours, a value formatted where shown, a list joined by "; ", or a list
 * joined as the interface language joins one (`andList`), or one item per line (`inLines`).
 */
export type Param = string | number | Message | Formatted | readonly Wording[] | ListParam;

/** Items joined where shown: `and` as the language joins a list ("A, B and C"), `lines` one per line. */
export interface ListParam {
  list: readonly Wording[];
  join: 'and' | 'lines';
}

/** Names joined as the interface language joins a list, never glued by hand: "Checking and Joint". */
export const andList = (list: readonly Wording[]): ListParam => ({ list, join: 'and' });

/** Sentences shown one per line; a version that does not know this shape shows the stored English text. */
export const inLines = (list: readonly Wording[]): ListParam => ({ list, join: 'lines' });

export interface Message {
  key: TranslationKey;
  params?: Record<string, Param>;
}

export type Wording = Message | Formatted | string;

const ENGLISH: AddonTranslationResources = { en };
const LIST_SEPARATOR = '; ';

export function msg(key: TranslationKey, params?: Record<string, Param>): Message {
  return params ? { key, params } : { key };
}

function isList(param: Param): param is readonly Wording[] {
  return Array.isArray(param);
}

const LIST_JOINS: readonly unknown[] = ['and', 'lines'];

function isListParam(param: unknown): param is ListParam {
  if (!param || typeof param !== 'object' || Array.isArray(param)) return false;
  const { list, join } = param as { list?: unknown; join?: unknown };
  return Array.isArray(list) && LIST_JOINS.includes(join);
}

const isFormattedShape = (wording: Message | Formatted): wording is Formatted =>
  'calendarDate' in wording || 'relativeTime' in wording;

const knownItem = (item: unknown): boolean => typeof item === 'string' || isStorable(item) || isKnown(item);

const knownParam = (p: unknown): boolean =>
  typeof p === 'number' ||
  (Array.isArray(p) ? p.every(knownItem) : isListParam(p) ? p.list.every(knownItem) : knownItem(p));

/**
 * Whether a stored value is a message whose keys, its parameters included, are all still in
 * the bundle. Checks the shape too, since storage may hold what another version wrote. A
 * relative time is refused: it was only true when it was stored.
 */
export function isKnown(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false;
  const { key, params } = value as { key?: unknown; params?: unknown };
  if (typeof key !== 'string' || !hasKey(en, key)) return false;
  if (params === undefined) return true;
  return !!params && typeof params === 'object' && Object.values(params).every(knownParam);
}

/** Renders a wording with the given `t`, and its dates and times with the given settings. */
export function render(wording: Wording, t: Translate, format: FormatSettings): string {
  if (typeof wording === 'string') return wording;
  if (isFormattedShape(wording)) return formatValue(wording, format);
  const options: Record<string, string | number> = {};
  for (const [name, p] of Object.entries(wording.params ?? {})) {
    options[name] = isList(p)
      ? p.map((item) => render(item, t, format)).join(LIST_SEPARATOR)
      : isListParam(p)
        ? renderList(p, t, format)
        : typeof p === 'object'
          ? render(p, t, format)
          : p;
  }
  return t(wording.key, options);
}

function renderList({ list, join }: ListParam, t: Translate, format: FormatSettings): string {
  const isolate = format.isolate ?? ((value: string) => value);
  const items = list.map((item) => isolate(render(item, t, format)));
  return join === 'and' ? joinAnd(items, format.uiLocale) : items.join('\n');
}

/**
 * The English text, for `logger.warn`, `Error.message` and the log's English `title` and `detail`
 * (`log.ts`), never for the screen: the user sees `text` from `useI18n`.
 */
export function formatEnglish(wording: Wording): string {
  return render(wording, (key, options) => translate(ENGLISH, FALLBACK_LANGUAGE, key, options), ENGLISH_FORMAT);
}

/** The wordings without repeats, in order: one cause that hits every account is told once. */
export function distinctWordings(wordings: readonly Wording[]): Wording[] {
  const seen = new Set<string>();
  return wordings.filter((w) => {
    const key = JSON.stringify(w);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** An error the addon words itself, shown translated; `message` holds the English text. */
export class AddonError extends Error {
  constructor(
    readonly wording: Message,
    options?: ErrorOptions,
  ) {
    super(formatEnglish(wording), options);
    this.name = 'AddonError';
  }
}

/** What to show for a caught error: our own wording, else the raw message. */
export function wordingOf(error: unknown): Wording {
  if (error instanceof AddonError) return error.wording;
  return error instanceof Error ? error.message : String(error);
}
