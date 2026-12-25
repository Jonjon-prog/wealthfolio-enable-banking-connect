// The Wealthfolio languages Enable Banking's sign-in page is translated into, as its public page listed them on
// 2026-12-25. Its API documents no list, nor what it answers to a language it does not know, so no other is sent.
const PAGE_LANGUAGES = ['de', 'en', 'es', 'fr', 'it'];

/** The `language` to ask a sign-in for, from the interface language; none lets Enable Banking choose. */
export function signInLanguage(interfaceLanguage: string): string | undefined {
  const code = interfaceLanguage.split(/[-_]/)[0].toLowerCase();
  return PAGE_LANGUAGES.includes(code) ? code : undefined;
}
