import type { AddonTranslationApi, AddonTranslationResources } from '@wealthfolio/addon-sdk';
import { FALLBACK_LANGUAGE, translate } from '../src/i18n/format';

/**
 * Stands in for the translation runtime Wealthfolio's sandbox installs on `globalThis`, which the SDK's
 * `registerTranslations` and `useAddonTranslation` call. Same lookup as `src/i18n/format.ts`:
 * nested keys, `{{name}}`, `_one`/`_other`, then the `en` bundle, then the key itself.
 */
export function installDemoI18n(requested?: string | null): string {
  const language = languageTag(requested);
  const resources: AddonTranslationResources = {};
  // One object for the session, as the host memoizes it: a new `t` at each render would rerun effects.
  const api: AddonTranslationApi = { t: (key, options) => translate(resources, language, key, options), language };

  document.documentElement.setAttribute('lang', language);
  document.documentElement.setAttribute('dir', direction(language));
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: (added) => Object.assign(resources, added),
    useAddonTranslation: () => api,
  };
  return language;
}

// The host only ever hands over a valid code, but `?lang=` can hold anything, and
// Intl.PluralRules throws on an empty or malformed tag such as `en_US`.
export function languageTag(requested: string | null | undefined) {
  try {
    return requested ? Intl.getCanonicalLocales(requested)[0] : FALLBACK_LANGUAGE;
  } catch {
    return FALLBACK_LANGUAGE;
  }
}

// Wealthfolio sets the iframe's `dir` from i18next's list of right-to-left languages; of the
// languages it ships, only Arabic is one.
const RIGHT_TO_LEFT = new Set(['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'ps', 'sd', 'ur', 'yi']);

export function direction(language: string): 'ltr' | 'rtl' {
  return RIGHT_TO_LEFT.has(language.split('-')[0].toLowerCase()) ? 'rtl' : 'ltr';
}
