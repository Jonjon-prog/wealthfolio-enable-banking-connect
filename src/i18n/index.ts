import { useAddonTranslation, type AddonTranslationResources } from '@wealthfolio/addon-sdk';
import { useCallback } from 'react';
import { render, type Wording } from '../lib/message';
import { en } from './en';

export const resources: AddonTranslationResources = { en };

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
 * what `src/lib` returns: a message of ours, translated, or a raw string, as is.
 */
export function useI18n(): { t: Translate; text: (wording: Wording) => string; language: string } {
  const { t, language } = useAddonTranslation();
  const text = useCallback((wording: Wording) => render(wording, t), [t]);
  return { t, text, language };
}
