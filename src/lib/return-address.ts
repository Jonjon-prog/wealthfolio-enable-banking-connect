import { msg, type Message } from './message';

/**
 * Checks the return address before Settings saves it. Enable Banking compares it with the
 * declared redirect URL character by character, so it stays as typed: only the spaces around
 * a pasted address go, never a trailing slash.
 * `hostRedirectUri` is the address the host expects, when it says: plain `http://` is only
 * accepted when it is exactly that one, for a local instance.
 */
export function checkReturnAddress(
  value: string,
  hostRedirectUri: string | undefined,
): { url: string } | { error: Message } {
  const url = value.trim();
  // The address a desktop return page forwards to; Enable Banking only takes https.
  if (/^wealthfolio:/i.test(url)) return { error: msg('settings.returnAddress.error.desktop') };
  const invalid = { error: msg('settings.returnAddress.error.invalid') };
  if (!url || /\s/.test(url)) return invalid;
  // An http or https URL without a host does not parse.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return invalid;
  }
  // URL also reads `https:example.com` as https://example.com/, but the address is saved as typed.
  if (parsed.protocol === 'https:' && /^https:\/\//i.test(url)) return { url };
  if (parsed.protocol === 'http:' && url === hostRedirectUri) return { url };
  return invalid;
}
