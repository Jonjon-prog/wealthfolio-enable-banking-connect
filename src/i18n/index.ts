import { useAddonTranslation, type AddonTranslationResources } from '@wealthfolio/addon-sdk';
import { useDateFormatting, useDirection, useLocalizationSettings, useNumberFormatting } from '@wealthfolio/ui';
import { useCallback, useMemo } from 'react';
import type { FormatSettings } from '../lib/formatting';
import { render, sentenceBlocks, type SentenceBlock, type Wording } from '../lib/message';
import { isolateValue, withIsolatedValues } from './bidi';
import { en } from './en';
import { ar } from './ar';
import { de } from './de';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { pt } from './pt';
import { zh } from './zh';
import { zhHant } from './zh-hant';
import { withFormattedNumbers } from './numbers';

// One bundle per Wealthfolio language, under the exact code its settings use. `en` is the source.
export const resources: AddonTranslationResources = { en, ar, de, es, fr, it, ja, ko, pt, zh, 'zh-Hant': zhHant };

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

type WithoutPlural<K extends string> = K extends `${infer Base}_${'zero' | 'one' | 'two' | 'few' | 'many' | 'other'}`
  ? Base
  : K;

/** Every key of the `en` bundle, plurals under their base key, as `t` takes them. */
export type TranslationKey = WithoutPlural<Leaves<typeof en>>;

export type Translate = (key: TranslationKey, options?: Record<string, unknown>) => string;

/**
 * `useAddonTranslation`, with `t` limited to the keys of the `en` bundle, and `text` for
 * what `src/lib` returns: a message of ours, translated, or a raw string, as is. Numbers
 * (`numbers.ts`) and dates take the user's region and relative times the interface language, from the host's
 * `FormattingProvider`. In a right-to-left language, inserted values are isolated (`bidi.ts`), each item of a list
 * on its own.
 */
export function useI18n(): {
  t: Translate;
  text: (wording: Wording) => string;
  /** `text`, cut into its sentences, to set each as a block (`Sentences`, `src/components/ui.tsx`). */
  sentences: (wording: Wording) => SentenceBlock[];
  language: string;
} {
  const { t: translate, language } = useAddonTranslation();
  const direction = useDirection();
  const { formatDecimal } = useNumberFormatting();
  const t = useMemo(
    () => withIsolatedValues(withFormattedNumbers(translate, formatDecimal), direction),
    [translate, formatDecimal, direction],
  );
  const { uiLocale } = useLocalizationSettings();
  const { formatCalendarDate, formatDate, formatTime } = useDateFormatting();
  const format = useMemo<FormatSettings>(
    () => ({
      uiLocale,
      formatCalendarDate,
      formatDate,
      formatTime,
      ...(direction === 'rtl' && { isolate: isolateValue }),
    }),
    [uiLocale, formatCalendarDate, formatDate, formatTime, direction],
  );
  const text = useCallback((wording: Wording) => render(wording, t, format), [t, format]);
  const sentences = useCallback((wording: Wording) => sentenceBlocks(wording, t, format), [t, format]);
  return { t, text, sentences, language };
}
