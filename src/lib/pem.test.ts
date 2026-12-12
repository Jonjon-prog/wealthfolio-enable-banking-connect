import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formatEnglish } from './message';
import { applicationIdFromFileName, appIdFromKeyFile, isApplicationId, normalizePrivateKey } from './pem';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pkcs8 = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const pkcs1 = keys.privateKey.export({ type: 'pkcs1', format: 'pem' }) as string;

const NOT_A_PEM = 'This is not a PEM private key. It should start with "-----BEGIN PRIVATE KEY-----".';

/** The error in English, as the user reads it today, or null for a valid key. */
const keyError = (input: string) => {
  const result = normalizePrivateKey(input);
  return 'error' in result ? formatEnglish(result.error) : null;
};

const importable = async (pem: string) => {
  const body = pem.replace(/-----[A-Z ]+-----|\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
};

describe('normalizePrivateKey', () => {
  it('accepts a PKCS#8 key as is', () => {
    const result = normalizePrivateKey(pkcs8);
    expect(result).toEqual({ pem: pkcs8.trim(), converted: false });
  });

  it('tolerates surrounding whitespace and Windows line endings', () => {
    const result = normalizePrivateKey(`\n  ${pkcs8.replace(/\n/g, '\r\n')}  \n`);
    expect(result).toEqual({ pem: pkcs8.trim(), converted: false });
  });

  it('converts a PKCS#1 key to a PKCS#8 key that Web Crypto can import', async () => {
    const result = normalizePrivateKey(pkcs1);
    if ('error' in result) throw new Error(formatEnglish(result.error));

    expect(result.converted).toBe(true);
    expect(result.pem.startsWith('-----BEGIN PRIVATE KEY-----')).toBe(true);
    await expect(importable(result.pem)).resolves.toBeDefined();
  });

  it('produces a key that signs the same as the original', async () => {
    const result = normalizePrivateKey(pkcs1);
    if ('error' in result) throw new Error(formatEnglish(result.error));
    const data = new TextEncoder().encode('hello');
    const sign = async (pem: string) =>
      new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importable(pem), data));

    expect(await sign(result.pem)).toEqual(await sign(pkcs8));
  });

  it('explains what is wrong with a certificate', () => {
    expect(keyError('-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----')).toBe(
      'This is a certificate, not the private key. Use the .pem file downloaded when you registered the application.',
    );
  });

  it('refuses an encrypted key', () => {
    expect(keyError('-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----')).toBe(
      'This key is encrypted with a passphrase. Remove the passphrase first, then use it here.',
    );
  });

  it('refuses anything else, and an empty value', () => {
    expect(keyError('hello')).toBe(NOT_A_PEM);
    expect(keyError('   ')).toBe('The private key is empty.');
  });

  it('refuses a key whose body is not base64', () => {
    expect(keyError('-----BEGIN PRIVATE KEY-----\n!!!!\n-----END PRIVATE KEY-----')).toBe(NOT_A_PEM);
  });
});

describe('applicationIdFromFileName', () => {
  it('reads the application id from the file Enable Banking downloads', () => {
    expect(applicationIdFromFileName('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem')).toBe(
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    );
  });

  it('is case-insensitive about the extension and ignores other names', () => {
    expect(applicationIdFromFileName('AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE.PEM')).toBe(
      'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE',
    );
    expect(applicationIdFromFileName('key.pem')).toBeNull();
    expect(applicationIdFromFileName('private.key')).toBeNull();
  });

  it('still finds the id when the browser numbered a second download', () => {
    expect(applicationIdFromFileName('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee (1).pem')).toBe(
      'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    );
  });
});

describe('isApplicationId', () => {
  it('accepts the id Enable Banking gives, in either case, with spaces around', () => {
    expect(isApplicationId('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe(true);
    expect(isApplicationId(' 0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9 ')).toBe(true);
  });

  it.each([
    ['a missing character', 'aaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'],
    ['an extra character at the end', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee)'],
    ['a character that is not hexadecimal', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeeg'],
    ['no dashes', 'aaaaaaaabbbbccccddddeeeeeeeeeeee'],
    ['a space inside', 'aaaaaaaa-bbbb-cccc-dddd -eeeeeeeeeeee'],
  ])('refuses an id with %s', (_, id) => {
    expect(isApplicationId(id)).toBe(false);
  });
});

describe('appIdFromKeyFile', () => {
  const FILE_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const OTHER_ID = '11111111-2222-3333-4444-555555555555';

  it('takes the id of the file when it differs from the field, never keeping the old one', () => {
    expect(appIdFromKeyFile(`${FILE_ID}.pem`, OTHER_ID)).toBe(FILE_ID);
  });

  it('fills an empty field', () => {
    expect(appIdFromKeyFile(`${FILE_ID}.pem`, '')).toBe(FILE_ID);
  });

  it('leaves the field alone when it already holds that id', () => {
    expect(appIdFromKeyFile(`${FILE_ID}.pem`, ` ${FILE_ID.toUpperCase()} `)).toBeNull();
  });

  it('leaves the field alone when the file name holds no id', () => {
    expect(appIdFromKeyFile('private.pem', OTHER_ID)).toBeNull();
  });
});
