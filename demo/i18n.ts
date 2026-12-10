import type { AddonTranslationApi, AddonTranslationResources } from '@wealthfolio/addon-sdk';
import { FALLBACK_LANGUAGE, translate } from '../src/i18n/format';

/**
 * Stands in for the translation runtime Wealthfolio's sandbox installs on `globalThis`, which the SDK's
 * `registerTranslations` and `useAddonTranslation` call. Same lookup as the addon's English formatter:
 * nested keys, `{{name}}`, `_one`/`_other`, then the `en` bundle, then the key itself.
 */
export function installDemoI18n(language = FALLBACK_LANGUAGE) {
  const resources: AddonTranslationResources = {};
  // One object for the session, as the host memoizes it: a new `t` at each render would rerun effects.
  const api: AddonTranslationApi = { t: (key, options) => translate(resources, language, key, options), language };

  document.documentElement.setAttribute('lang', language);
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: (added) => Object.assign(resources, added),
    useAddonTranslation: () => api,
  };
}
