import { isolateBidi, type TextDirection } from '@wealthfolio/ui';
import type { Translate } from '.';

// Same split as Wealthfolio's own interpolation (apps/frontend/src/i18n/interpolation.ts).
const RIGHT_TO_LEFT_LETTER =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;
const LEFT_TO_RIGHT_LETTER = new RegExp(`(?!${RIGHT_TO_LEFT_LETTER.source})\\p{L}`, 'u');

/** How the end of a masked number starts (`maskIban`, `maskNumbers`): neutral signs, then digits. */
const MASKED = '••••';

/**
 * A value written left to right only, such as a bank name or the end of a masked number, wrapped in a first-strong
 * isolate; any other as is.
 */
export function isolateValue(value: string): string {
  const leftToRight = LEFT_TO_RIGHT_LETTER.test(value) || value.startsWith(MASKED);
  return leftToRight && !RIGHT_TO_LEFT_LETTER.test(value) ? isolateBidi(value) : value;
}

/**
 * In a right-to-left language, wraps each inserted value written left to right, such as a bank
 * name, in a first-strong isolate, so "Example Bank!" does not show as "!Example Bank". The
 * host does this for its own strings, not for an addon's. A value holding right-to-left words,
 * like a message already translated, keeps its own isolates inside; numbers stay bare. Only for
 * the screen: `formatEnglish` and the log never come through here.
 */
export function withIsolatedValues(t: Translate, direction: TextDirection): Translate {
  if (direction !== 'rtl') return t;
  return (key, options) => {
    if (!options) return t(key);
    const isolated: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(options)) {
      isolated[name] = typeof value === 'string' ? isolateValue(value) : value;
    }
    return t(key, isolated);
  };
}
