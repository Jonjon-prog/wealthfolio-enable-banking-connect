import type { AddonTranslationBundle, AddonTranslationResources } from '@wealthfolio/addon-sdk';

/*
 * The part of i18next the addon relies on, outside the Wealthfolio sandbox: nested keys,
 * `{{name}}` placeholders, `_one`/`_other` plurals driven by `count`, `replace` for the values shown when they are not
 * the options themselves, and the `en` fallback.
 * Inside Wealthfolio the host's i18next does this; values are not escaped there either.
 */

export const FALLBACK_LANGUAGE = 'en';

const PLACEHOLDER = /\{\{\s*([\w.]+)\s*\}\}/g;

function lookup(bundle: AddonTranslationBundle | undefined, key: string): string | undefined {
  let node: string | AddonTranslationBundle | undefined = bundle;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function resolve(bundle: AddonTranslationBundle | undefined, language: string, key: string, count: unknown) {
  if (typeof count === 'number') {
    const form = new Intl.PluralRules(language).select(count);
    return lookup(bundle, `${key}_${form}`) ?? lookup(bundle, key);
  }
  return lookup(bundle, key);
}

/** Whether the bundle holds the key, as is or in its plural forms. */
export function hasKey(bundle: AddonTranslationBundle | undefined, key: string): boolean {
  return lookup(bundle, key) !== undefined || lookup(bundle, `${key}_other`) !== undefined;
}

/** Like i18next's `t`: a missing key renders as the key, a missing value as nothing. */
export function translate(
  resources: AddonTranslationResources,
  language: string,
  key: string,
  options: Record<string, unknown> = {},
): string {
  const template =
    resolve(resources[language], language, key, options.count) ??
    resolve(resources[FALLBACK_LANGUAGE], FALLBACK_LANGUAGE, key, options.count);
  if (template === undefined) return key;
  const values = (options.replace ?? options) as Record<string, unknown>;
  return template.replace(PLACEHOLDER, (_, name: string) => (values[name] === undefined ? '' : String(values[name])));
}
