import { describe, expect, it } from 'vitest';
import { EMPTY_ENTRY, holdsEntry, readEntry, takeFileId, withFile, withId, withText, withWay } from './key-form';
import { msg } from './message';

const PEM = '-----BEGIN PRIVATE KEY-----\nMIIB\n-----END PRIVATE KEY-----';
const FILE_ID = '0b7f3c2e-1111-4111-8111-111111111111';
const TYPED_ID = '7c1d9a40-2222-4222-8222-222222222222';
const file = (name: string, text: string | null = PEM) => ({ name, text });
const named = withFile(EMPTY_ENTRY, file(`${FILE_ID}.pem`));
const renamed = withFile(EMPTY_ENTRY, file('key.pem'));

describe('the key form: a file', () => {
  it('asks for the file first', () => {
    expect(readEntry(EMPTY_ENTRY)).toEqual({ appId: '', missing: msg('settings.form.needFile') });
    // An id alone changes nothing: the pair is checked whole.
    expect(readEntry(withId(EMPTY_ENTRY, TYPED_ID))).toMatchObject({ missing: msg('settings.form.needFile') });
  });

  it('takes the id from the name Enable Banking gives the file', () => {
    expect(readEntry(named)).toEqual({
      appId: FILE_ID,
      fileId: FILE_ID,
      candidate: { appId: FILE_ID, privateKey: PEM },
    });
  });

  it('asks for the id when the file was renamed', () => {
    expect(readEntry(renamed)).toMatchObject({ appId: '', missing: msg('settings.form.needId') });
    expect(readEntry(renamed).candidate).toBeUndefined();
    expect(readEntry(withId(renamed, ` ${TYPED_ID} `)).candidate).toEqual({ appId: TYPED_ID, privateKey: PEM });
  });

  it('keeps an id typed before the file, and tells it does not match the file', () => {
    const entry = withFile(withId(EMPTY_ENTRY, TYPED_ID), file(`${FILE_ID}.pem`));
    expect(readEntry(entry)).toMatchObject({ appId: TYPED_ID, mismatch: { typed: TYPED_ID, file: FILE_ID } });
    // Enable Banking has the last word: a file may have been renamed after another id.
    expect(readEntry(entry).candidate).toEqual({ appId: TYPED_ID, privateKey: PEM });
    expect(readEntry(takeFileId(entry))).toMatchObject({ appId: FILE_ID });
    expect(readEntry(takeFileId(entry)).mismatch).toBeUndefined();
  });

  it('tells no mismatch for the same id in another case, nor while the id is being typed', () => {
    expect(readEntry(withId(named, FILE_ID.toUpperCase())).mismatch).toBeUndefined();
    const typing = readEntry(withId(named, TYPED_ID.slice(0, 20)));
    expect(typing.mismatch).toBeUndefined();
    expect(typing).toMatchObject({ malformed: true });
    expect(typing.candidate).toBeUndefined();
  });

  it('lets the id be emptied, then fills it again from the next file', () => {
    const emptied = withId(named, '');
    expect(readEntry(emptied)).toMatchObject({ appId: '', missing: msg('settings.form.needId') });
    expect(readEntry(withFile(emptied, file(`${TYPED_ID}.pem`)))).toMatchObject({ appId: TYPED_ID });
  });

  it('follows the file chosen instead while the id was not typed', () => {
    expect(readEntry(withFile(named, file(`${TYPED_ID}.pem`)))).toMatchObject({ appId: TYPED_ID });
  });

  it('says why a file holds no usable key', () => {
    const wrong = readEntry(withFile(EMPTY_ENTRY, file(`${FILE_ID}.pem`, 'hello')));
    expect(wrong.keyError).toEqual(msg('settings.keyError.notPem'));
    expect(wrong.candidate).toBeUndefined();
    expect(wrong.missing).toBeUndefined();
    expect(readEntry(withFile(EMPTY_ENTRY, file('key.pem', ''))).keyError).toEqual(msg('settings.keyError.empty'));
    expect(readEntry(withFile(EMPTY_ENTRY, file('key.pem', null))).keyError).toEqual(
      msg('settings.keyError.unreadable'),
    );
  });

  it('converts a key in the RSA format, as Enable Banking checks it', () => {
    const rsa = PEM.replaceAll('PRIVATE', 'RSA PRIVATE');
    const { candidate } = readEntry(withFile(EMPTY_ENTRY, file(`${FILE_ID}.pem`, rsa)));
    expect(candidate!.privateKey).toContain('BEGIN PRIVATE KEY');
  });
});

describe('the key form: the text', () => {
  const paste = withWay(EMPTY_ENTRY, 'paste');

  it('asks for the text, then for the id, which nothing gives', () => {
    expect(readEntry(paste).missing).toEqual(msg('settings.form.needText'));
    expect(readEntry(withText(paste, '  ')).missing).toEqual(msg('settings.form.needText'));
    expect(readEntry(withText(paste, PEM)).missing).toEqual(msg('settings.form.needId'));
    expect(readEntry(withId(withText(paste, PEM), TYPED_ID)).candidate).toEqual({ appId: TYPED_ID, privateKey: PEM });
  });

  it('says why a text is no usable key', () => {
    expect(readEntry(withText(paste, '-----BEGIN CERTIFICATE-----')).keyError).toEqual(
      msg('settings.keyError.certificate'),
    );
  });

  it('leaves the file aside, and finds it again on the way back', () => {
    const pasting = withWay(named, 'paste');
    expect(readEntry(pasting)).toMatchObject({ appId: '', missing: msg('settings.form.needText') });
    expect(readEntry(withWay(withText(pasting, PEM), 'file'))).toMatchObject({ appId: FILE_ID, fileId: FILE_ID });
  });
});

describe('the key form: what leaving it would lose', () => {
  it('is a file, a text or an id typed, not an empty form nor the way chosen', () => {
    expect(holdsEntry(EMPTY_ENTRY)).toBe(false);
    expect(holdsEntry(withWay(EMPTY_ENTRY, 'paste'))).toBe(false);
    expect(holdsEntry(withId(withText(EMPTY_ENTRY, ' \n'), ' '))).toBe(false);
    expect(holdsEntry(named)).toBe(true);
    expect(holdsEntry(withFile(EMPTY_ENTRY, file('key.pem', null)))).toBe(true);
    expect(holdsEntry(withText(EMPTY_ENTRY, 'MIIB'))).toBe(true);
    expect(holdsEntry(withId(EMPTY_ENTRY, TYPED_ID))).toBe(true);
    // Kept while the other way shows.
    expect(holdsEntry(withWay(named, 'paste'))).toBe(true);
  });
});
