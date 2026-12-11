import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

/*
 * The host's own `ui` catalog, which `@wealthfolio/ui` components read through react-i18next:
 * inside Wealthfolio, the sandbox installs it (apps/frontend/src/addons/iframe/addon-sandbox-i18n.ts).
 * Only the labels the addon's dialogs show, copied from apps/frontend/src/i18n/locales/<code>/ui.json.
 */
const resources = {
  en: { ui: { dialog: { close: 'Close' }, sheet: { close: 'Close' } } },
  fr: { ui: { dialog: { close: 'Fermer' }, sheet: { close: 'Fermer' } } },
  de: { ui: { dialog: { close: 'Schließen' }, sheet: { close: 'Schließen' } } },
  es: { ui: { dialog: { close: 'Cerrar' }, sheet: { close: 'Cerrar' } } },
  pt: { ui: { dialog: { close: 'Fechar' }, sheet: { close: 'Fechar' } } },
  zh: { ui: { dialog: { close: '关闭' }, sheet: { close: '关闭' } } },
  'zh-Hant': { ui: { dialog: { close: '關閉' }, sheet: { close: '關閉' } } },
  ja: { ui: { dialog: { close: '閉じる' }, sheet: { close: '閉じる' } } },
  ko: { ui: { dialog: { close: '닫기' }, sheet: { close: '닫기' } } },
  it: { ui: { dialog: { close: 'Chiudi' }, sheet: { close: 'Chiudi' } } },
  ar: { ui: { dialog: { close: 'إغلاق' }, sheet: { close: 'إغلاق' } } },
};

/** Sets up react-i18next for the host components, as Wealthfolio does, in the given language. */
export function installHostUiI18n(language: string) {
  const instance = i18next.createInstance();
  void instance.use(initReactI18next).init({
    lng: language,
    fallbackLng: 'en',
    ns: ['ui'],
    defaultNS: 'ui',
    resources,
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return instance;
}
