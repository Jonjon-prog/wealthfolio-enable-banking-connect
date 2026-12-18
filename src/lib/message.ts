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
  return renderMarked(wording, t, format, (value) => value);
}

/**
 * `render`, with each inserted value, a date, a name, a list or a text from the API, passed through `mark` before
 * it goes into its sentence. Numbers stay bare, as `count` picks the plural form; a message stays unmarked, as its
 * own sentences count.
 */
function renderMarked(wording: Wording, t: Translate, format: FormatSettings, mark: Mark): string {
  if (typeof wording === 'string') return wording;
  if (isFormattedShape(wording)) return formatValue(wording, format);
  const options: Record<string, string | number> = {};
  for (const [name, p] of Object.entries(wording.params ?? {})) {
    options[name] = isList(p)
      ? mark(p.map((item) => renderMarked(item, t, format, mark)).join(LIST_SEPARATOR))
      : isListParam(p)
        ? renderList(p, t, format, mark)
        : typeof p === 'number'
          ? p
          : typeof p === 'string' || isFormattedShape(p)
            ? mark(renderMarked(p, t, format, mark))
            : renderMarked(p, t, format, mark);
  }
  return t(wording.key, options);
}

type Mark = (value: string) => string;

/** A list joined as the language joins one, a value as a whole; or one item per line, each a value of its own. */
function renderList({ list, join }: ListParam, t: Translate, format: FormatSettings, mark: Mark): string {
  const isolate = format.isolate ?? ((value: string) => value);
  const items = list.map((item) => isolate(renderMarked(item, t, format, mark)));
  return join === 'and' ? mark(joinAnd(items, format.uiLocale)) : items.map(mark).join('\n');
}

/** A sentence of a rendered text, and what follows it before the next one: a space, a line break, or nothing. */
export interface SentenceBlock {
  text: string;
  after: string;
}

// Characters of the private use area, which no translation, value or isolate holds.
const VALUE_START = '\uE000';
const VALUE_END = '\uE001';
const sentenceSegmenters = new Map<string, Intl.Segmenter>();

function sentenceSegmenter(locale: string) {
  let segmenter = sentenceSegmenters.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    sentenceSegmenters.set(locale, segmenter);
  }
  return segmenter;
}

/**
 * A rendered wording cut into its sentences, as the interface language cuts them (`Intl.Segmenter`), so that each
 * can be set as a block. A cut never falls inside an inserted value: "24 déc. 2026" or a bank's "S.A." stays whole.
 * Put back together, the blocks give `render`'s text.
 */
export function sentenceBlocks(wording: Wording, t: Translate, format: FormatSettings): SentenceBlock[] {
  // A date or a time alone is one value.
  if (typeof wording !== 'string' && isFormattedShape(wording))
    return [{ text: render(wording, t, format), after: '' }];
  const marked = renderMarked(wording, t, format, (value) => VALUE_START + value + VALUE_END);
  let text = '';
  // Where a cut would fall inside a value: after its first character, up to its last.
  const inside = new Set<number>();
  let depth = 0;
  let valueStart = 0;
  for (const char of marked) {
    if (char === VALUE_START) {
      if (depth++ === 0) valueStart = text.length;
    } else if (char === VALUE_END) {
      if (--depth === 0) for (let i = valueStart + 1; i < text.length; i++) inside.add(i);
    } else {
      text += char;
    }
  }

  const blocks: SentenceBlock[] = [];
  let start = 0;
  const cut = (end: number) => {
    const sentence = text.slice(start, end);
    const body = sentence.trimEnd();
    blocks.push({ text: body, after: sentence.slice(body.length) });
    start = end;
  };
  for (const { index } of sentenceSegmenter(format.uiLocale).segment(text)) {
    if (index > start && !inside.has(index)) cut(index);
  }
  cut(text.length);
  return blocks;
}

/**
 * The English text, for `logger.warn`, `Error.message` and the log's English `title` and `detail`
 * (`log.ts`), never for the screen: the user sees `text` from `useI18n`.
 */
export function formatEnglish(wording: Wording): string {
  return render(wording, (key, options) => translate(ENGLISH, FALLBACK_LANGUAGE, key, options), ENGLISH_FORMAT);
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
