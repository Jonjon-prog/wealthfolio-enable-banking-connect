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
  'calendarDate' in wording || 'relativeTime' in wording || 'moment' in wording;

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
  return renderMarked(wording, t, format, PLAIN);
}

/** What `renderMarked` does to an inserted value, and to every raw text: none of it for `render`. */
interface Marks {
  value: (text: string) => string;
  raw: (text: string) => string;
  /** The second of two whole sentences put together. */
  next: (text: string) => string;
}

const PLAIN: Marks = { value: (text) => text, raw: (text) => text, next: (text) => text };

/**
 * `render`, with each inserted value, a date, a name, a list or a text from the API, passed through `marks.value`
 * before it goes into its sentence, and each raw text through `marks.raw`. Numbers stay bare, as `count` picks the
 * plural form; a message stays unmarked, as its own sentences count.
 */
function renderMarked(wording: Wording, t: Translate, format: FormatSettings, marks: Marks): string {
  if (typeof wording === 'string') return marks.raw(wording);
  if (isFormattedShape(wording)) return marks.raw(formatValue(wording, format));
  const options: Record<string, string | number> = {};
  for (const [name, p] of Object.entries(wording.params ?? {})) {
    options[name] = isList(p)
      ? marks.value(p.map((item) => renderMarked(item, t, format, marks)).join(LIST_SEPARATOR))
      : isListParam(p)
        ? renderList(p, t, format, marks)
        : typeof p === 'number'
          ? p
          : typeof p === 'string' || isFormattedShape(p)
            ? marks.value(renderMarked(p, t, format, marks))
            : wording.key === 'common.twoSentences' && name === 'next'
              ? marks.next(renderMarked(p, t, format, marks))
              : renderMarked(p, t, format, marks);
  }
  return t(wording.key, options);
}

const isMessage = (wording: Wording): wording is Message => typeof wording !== 'string' && !isFormattedShape(wording);

/**
 * A list joined as the language joins one, a value as a whole; or one item per line, each raw text or date a value of
 * its own and each message keeping its sentences.
 */
function renderList({ list, join }: ListParam, t: Translate, format: FormatSettings, marks: Marks): string {
  const isolate = format.isolate ?? ((value: string) => value);
  const items = list.map((item) => isolate(renderMarked(item, t, format, marks)));
  if (join === 'and') return marks.value(joinAnd(items, format.uiLocale));
  return items.map((item, i) => (isMessage(list[i]) ? item : marks.value(item))).join('\n');
}

/** A sentence of a rendered text, and what follows it before the next one: a space, a line break, or nothing. */
export interface SentenceBlock {
  text: string;
  after: string;
}

// Characters of the private use area that no translation holds. A raw text that holds one has it escaped, so it
// shows as it came.
const VALUE_START = '\uE000';
const VALUE_END = '\uE001';
const ESCAPE = '\uE002';
const NEXT_START = '\uE003';
const RESERVED = /[\uE000-\uE003]/g;
const ISOLATE_START = /[\u2066-\u2068]/;
// Spaces and direction marks, but not a line break, which ends a line of a list whatever it holds.
const GAP = /[^\S\n]|[\u061C\u200E\u200F\u2066-\u2069]/;
const SENTENCE_MARKS: Marks = {
  value: (text) => VALUE_START + text + VALUE_END,
  raw: (text) => text.replace(RESERVED, (char) => ESCAPE + char),
  next: (text) => NEXT_START + text,
};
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
 * can be set as a block. A cut never falls inside an inserted value, nor right after one: "24 déc. 2026" stays whole,
 * and a bank named "… S.A." does not end its sentence. Two whole sentences put together are always cut, as the
 * segmenter leaves "… refused. 2 more …" in one piece.
 * Put back together, the blocks give `render`'s text.
 */
export function sentenceBlocks(wording: Wording, t: Translate, format: FormatSettings): SentenceBlock[] {
  // A date or a time alone is one value. Firefox before 125, which Wealthfolio still builds for, has no segmenter.
  if ((typeof wording !== 'string' && isFormattedShape(wording)) || typeof Intl.Segmenter !== 'function')
    return [{ text: render(wording, t, format), after: '' }];
  const marked = [...renderMarked(wording, t, format, SENTENCE_MARKS)];
  let text = '';
  // Where a cut would fall inside a value: after its first character, up to its last.
  const inside = new Set<number>();
  // Where a value ends, as a name ending with its own period ("S.A.") does not end the sentence.
  const valueEnds = new Set<number>();
  const nextStarts = new Set<number>();
  let depth = 0;
  let valueStart = 0;
  for (let i = 0; i < marked.length; i++) {
    const char = marked[i];
    if (char === ESCAPE) {
      text += marked[++i] ?? '';
    } else if (char === NEXT_START) {
      nextStarts.add(text.length);
    } else if (char === VALUE_START) {
      if (depth++ === 0) valueStart = text.length;
    } else if (char === VALUE_END) {
      if (--depth === 0) {
        for (let at = valueStart + 1; at < text.length; at++) inside.add(at);
        valueEnds.add(text.length);
      }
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
  const found = Array.from(sentenceSegmenter(format.uiLocale).segment(text), ({ index }) => index);
  for (const index of [...new Set([...found, ...nextStarts])].sort((a, b) => a - b)) {
    // The segmenter leaves the start of an isolate (U+2066 to U+2068) at the end of the sentence before it.
    let end = index;
    while (end > start && ISOLATE_START.test(text[end - 1])) end--;
    let before = end;
    while (before > start && GAP.test(text[before - 1])) before--;
    if (end > start && (nextStarts.has(index) || (!inside.has(end) && !valueEnds.has(before)))) cut(end);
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
