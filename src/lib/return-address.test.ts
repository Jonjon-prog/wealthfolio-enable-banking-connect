import { describe, expect, it } from 'vitest';
import { checkReturnAddress } from './return-address';

const WEB_RETURN = 'https://wealthfolio.example.com/addon-callback/enable-banking-connect';
const LOCAL_RETURN = 'http://localhost:8088/addon-callback/enable-banking-connect';
const DESKTOP_RETURN = 'wealthfolio://addon/enable-banking-connect/callback';
const INVALID = { error: { key: 'settings.returnAddress.error.invalid' } };
const DESKTOP = { error: { key: 'settings.returnAddress.error.desktop' } };

describe('checkReturnAddress', () => {
  it('accepts a full https address as typed', () => {
    for (const url of [WEB_RETURN, 'https://example.com/wf-callback', 'https://example.com/wf-callback?x=1']) {
      expect(checkReturnAddress(url, undefined)).toEqual({ url });
    }
  });

  it('keeps a trailing slash and the case, which Enable Banking compares', () => {
    expect(checkReturnAddress('https://Example.com/wf-callback/', undefined)).toEqual({
      url: 'https://Example.com/wf-callback/',
    });
  });

  it('drops the spaces around a pasted address', () => {
    expect(checkReturnAddress(`  ${WEB_RETURN}\n`, WEB_RETURN)).toEqual({ url: WEB_RETURN });
  });

  it('refuses a space inside the address', () => {
    expect(checkReturnAddress('https://example.com/wf callback', undefined)).toEqual(INVALID);
  });

  it('accepts http only when it is exactly the address of a local host', () => {
    expect(checkReturnAddress(LOCAL_RETURN, LOCAL_RETURN)).toEqual({ url: LOCAL_RETURN });
    expect(checkReturnAddress(LOCAL_RETURN, undefined)).toEqual(INVALID);
    expect(checkReturnAddress(`${LOCAL_RETURN}/`, LOCAL_RETURN)).toEqual(INVALID);
    expect(checkReturnAddress('http://wealthfolio.example.com/addons/x', WEB_RETURN)).toEqual(INVALID);
  });

  it('refuses the address the desktop return page forwards to', () => {
    expect(checkReturnAddress(DESKTOP_RETURN, DESKTOP_RETURN)).toEqual(DESKTOP);
    expect(checkReturnAddress('WEALTHFOLIO://addon/x/callback', undefined)).toEqual(DESKTOP);
  });

  it('refuses what is not a full web address', () => {
    for (const value of [
      '',
      '   ',
      'example.com/wf-callback',
      '/addons/x',
      'https://',
      'ftp://example.com/x',
      // URL reads these as https://example.com/wf-callback, but the address would be saved as typed.
      'https:example.com/wf-callback',
      'https:/example.com/wf-callback',
    ]) {
      expect(checkReturnAddress(value, undefined)).toEqual(INVALID);
    }
  });
});
