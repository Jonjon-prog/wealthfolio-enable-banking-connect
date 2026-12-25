import type { NewCredentials } from './credentials';
import { msg, type Message } from './message';
import { applicationIdFromFileName, isApplicationId, normalizePrivateKey } from './pem';

/** A file dropped or chosen; no text when it could not be read. */
export interface KeyFile {
  name: string;
  text: string | null;
}

/** What the user gave so far. The file and the text are kept apart, so changing the way loses neither. */
export interface KeyEntry {
  way: 'file' | 'paste';
  file?: KeyFile;
  text: string;
  /** The id as the user typed it; absent while the file's name gives it. */
  typedId?: string;
}

export const EMPTY_ENTRY: KeyEntry = { way: 'file', text: '' };

export const withWay = (entry: KeyEntry, way: KeyEntry['way']): KeyEntry => ({ ...entry, way });
export const withText = (entry: KeyEntry, text: string): KeyEntry => ({ ...entry, text });
export const withId = (entry: KeyEntry, typedId: string): KeyEntry => ({ ...entry, typedId });
/** An id typed before stays: the file only fills an empty field. */
export const withFile = (entry: KeyEntry, file: KeyFile): KeyEntry => ({
  ...entry,
  file,
  typedId: entry.typedId?.trim() ? entry.typedId : undefined,
});
/** The id in the file's name replaces the one typed. */
export const takeFileId = (entry: KeyEntry): KeyEntry => ({ ...entry, typedId: undefined });

/** Something given, in either way, that leaving the form would lose. */
export const holdsEntry = ({ file, text, typedId }: KeyEntry): boolean => !!file || !!text.trim() || !!typedId?.trim();

/** What the form shows of an entry, and what it would check. */
export interface EntryReading {
  /** The id in the field: typed, else the one in the file's name. */
  appId: string;
  /** The id in the file's name, as Enable Banking names it. */
  fileId?: string;
  /** The id typed is not the one the file is named after: the key is probably another application's. */
  mismatch?: { typed: string; file: string };
  /** The id is not shaped like one. */
  malformed?: true;
  keyError?: Message;
  /** What is still to give, while nothing on screen says it. */
  missing?: Message;
  candidate?: NewCredentials;
}

export function readEntry({ way, file, text, typedId }: KeyEntry): EntryReading {
  const fileId = way === 'file' && file ? (applicationIdFromFileName(file.name) ?? undefined) : undefined;
  const appId = typedId ?? fileId ?? '';
  const id = appId.trim();
  const reading: EntryReading = { appId, ...(fileId && { fileId }) };
  const wellFormed = isApplicationId(id);
  if (id && !wellFormed) reading.malformed = true;
  if (fileId && wellFormed && id.toLowerCase() !== fileId.toLowerCase()) reading.mismatch = { typed: id, file: fileId };

  if (way === 'file' ? !file : !text.trim()) {
    reading.missing = way === 'file' ? msg('settings.form.needFile') : msg('settings.form.needText');
    return reading;
  }
  const given = way === 'file' ? file!.text : text;
  const key = given === null ? { error: msg('settings.keyError.unreadable') } : normalizePrivateKey(given);
  if ('error' in key) reading.keyError = key.error;
  else if (!id) reading.missing = msg('settings.form.needId');
  else if (wellFormed) reading.candidate = { appId: id, privateKey: key.pem };
  return reading;
}
