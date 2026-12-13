import type { AddonTranslationApi } from '@wealthfolio/addon-sdk';
import { installHostUiI18n } from '../../demo/host-ui-i18n';
import { resources } from '../i18n';
import { translate } from '../i18n/format';

// One object per language, as the host memoizes it: a new `t` at each render would rerun the hook's effects.
const translations = new Map<string, AddonTranslationApi>();

function translationIn(language: string) {
  let api = translations.get(language);
  if (!api) {
    api = { t: (key, options) => translate(resources, language, key, options), language };
    translations.set(language, api);
  }
  return api;
}

/**
 * What Wealthfolio's sandbox installs for the addon, as the demo does: the translation runtime, answering in
 * `language()` at each render, and the host's own `ui` catalog, read by the close cross of its dialogs.
 */
export function installTestI18n(language: () => string = () => 'en') {
  globalThis.__wealthfolioAddonI18n = {
    registerTranslations: () => {},
    useAddonTranslation: () => translationIn(language()),
  };
  installHostUiI18n('en');
}
