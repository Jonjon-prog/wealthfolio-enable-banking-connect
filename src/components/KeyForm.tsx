import { Icons } from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { useI18n } from '../i18n';
import type { NewCredentials } from '../lib/credentials';
import {
  EMPTY_ENTRY,
  readEntry,
  takeFileId,
  withFile,
  withId,
  withText,
  withWay,
  type KeyEntry,
} from '../lib/key-form';
import { msg, type Wording } from '../lib/message';
import { AlertBox } from './AlertBox';
import { Note, Sentences } from './ui';

const ID_EXAMPLE = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ID_SHAPE = '00000000-0000-0000-0000-000000000000';
/** Far more than a key takes: the rest of a file chosen by mistake is not read. */
const KEY_FILE_BYTES = 65_536;

const holdsFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');

/**
 * The application's id and private key, given as the .pem file, dropped or chosen, or as its text. What a file holds
 * never shows, and what was given lives as long as the form. `onSave` checks and saves it, and gives back the problem
 * to show, if any.
 */
export function KeyForm({
  busy,
  autoFocus = false,
  onSave,
  onCancel,
}: {
  busy: boolean;
  /** Takes the focus, when the form replaces the button that opened it. */
  autoFocus?: boolean;
  onSave: (candidate: NewCredentials) => Promise<Wording | undefined>;
  onCancel?: () => void;
}) {
  const { t, text } = useI18n();
  const id = useId();
  const [entry, setEntry] = useState<KeyEntry>(EMPTY_ENTRY);
  const [problem, setProblem] = useState<Wording>();
  const [over, setOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const lastRead = useRef(0);
  /** The file last chosen is being read: the key shown is still the one before. */
  const [reading, setReading] = useState(false);
  const { appId, mismatch, malformed, keyError, missing, candidate, fileId } = readEntry(entry);
  const pasting = entry.way === 'paste';
  const { file } = entry;

  useEffect(() => {
    if (autoFocus) chooser.current?.focus();
  }, [autoFocus]);

  // A file let go beside its box would open in place of the page, and the form with it.
  useEffect(() => {
    const ignore = (e: globalThis.DragEvent) => {
      if (holdsFiles(e)) e.preventDefault();
    };
    window.addEventListener('dragover', ignore);
    window.addEventListener('drop', ignore);
    return () => {
      window.removeEventListener('dragover', ignore);
      window.removeEventListener('drop', ignore);
    };
  }, []);

  const change = (next: (entry: KeyEntry) => KeyEntry) => {
    setEntry(next);
    setProblem(undefined);
  };

  const readFile = async (chosen: File | undefined) => {
    if (!chosen || busy) return;
    const turn = ++lastRead.current;
    setReading(true);
    const read = await chosen
      .slice(0, KEY_FILE_BYTES)
      .text()
      .catch(() => null);
    if (turn !== lastRead.current) return;
    change((now) => withFile(now, { name: chosen.name, text: read }));
    setReading(false);
  };

  const save = async () => {
    if (!candidate || reading) return;
    setProblem(undefined);
    setProblem(await onSave(candidate));
  };

  const drag = (e: DragEvent, inside: boolean) => {
    if (holdsFiles(e)) setOver(inside && !busy);
  };

  const idHint = pasting
    ? t('settings.form.idToType')
    : mismatch
      ? t('settings.form.mismatch.hint', mismatch)
      : !file
        ? msg('settings.form.idHint')
        : !fileId
          ? t('settings.form.idToType')
          : entry.typedId === undefined
            ? msg('settings.form.idFilled')
            : undefined;

  return (
    <>
      <div className="ebs-lpad ebs-kform">
        {mismatch && file && (
          <AlertBox
            tone="bad"
            boxed
            title={t('settings.form.mismatch.title')}
            text={msg('settings.form.mismatch.text', { file: file.name })}
            actions={
              <button className="ebs-btn ebs-btn-sm" disabled={busy} onClick={() => change(takeFileId)}>
                {t('settings.form.mismatch.use')}
              </button>
            }
          />
        )}
        <p className="ebs-muted">
          <Sentences wording={msg('settings.form.intro')} />
        </p>
        <div className="ebs-seg ebs-way" role="group" aria-label={t('settings.form.way')}>
          <button aria-pressed={!pasting} disabled={busy} onClick={() => change((now) => withWay(now, 'file'))}>
            {t('settings.form.file')}
          </button>
          <button aria-pressed={pasting} disabled={busy} onClick={() => change((now) => withWay(now, 'paste'))}>
            {t('settings.form.paste')}
          </button>
        </div>

        {pasting ? (
          <div className="ebs-col">
            <label className="ebs-field-l" htmlFor={`${id}-text`}>
              {t('settings.form.text')}
            </label>
            <textarea
              id={`${id}-text`}
              className="ebs-textarea ebs-mono"
              dir="ltr"
              placeholder="-----BEGIN PRIVATE KEY-----"
              value={entry.text}
              disabled={busy}
              aria-invalid={!!keyError}
              onChange={(e) => {
                const typed = e.target.value;
                change((now) => withText(now, typed));
              }}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="ebs-small ebs-muted">{t('settings.form.textHint')}</p>
          </div>
        ) : (
          <label
            className={over ? 'ebs-drop over' : 'ebs-drop'}
            onDragEnter={(e) => drag(e, true)}
            onDragOver={(e) => drag(e, true)}
            onDragLeave={(e) => drag(e, false)}
            onDrop={(e) => {
              setOver(false);
              if (!holdsFiles(e)) return;
              e.preventDefault();
              void readFile(e.dataTransfer.files[0]);
            }}
          >
            <input
              ref={chooser}
              className="ebs-sr"
              type="file"
              accept=".pem,.key,.txt,text/plain"
              disabled={busy}
              onChange={(e) => {
                void readFile(e.target.files?.[0]);
                // The same file can be chosen again, once corrected.
                e.target.value = '';
              }}
            />
            <Icons.Upload aria-hidden="true" />
            {file ? <strong dir="auto">{file.name}</strong> : <strong>{t('settings.form.drop')}</strong>}
            <span className="ebs-small ebs-muted">
              {file ? t('settings.form.anotherFile') : <Sentences wording={msg('settings.form.dropHint')} />}
            </span>
          </label>
        )}
        {keyError && (
          <Note tone="bad">
            <span role="status">
              <Sentences wording={keyError} />
            </span>
          </Note>
        )}

        <div className="ebs-col">
          <label className="ebs-field-l" htmlFor={`${id}-id`}>
            {t('settings.appId')}
          </label>
          <input
            id={`${id}-id`}
            className="ebs-input ebs-mono"
            dir="ltr"
            placeholder={pasting || file ? ID_SHAPE : t('settings.form.idFromFile')}
            value={appId}
            disabled={busy}
            aria-invalid={!!malformed || !!mismatch}
            aria-describedby={idHint ? `${id}-id-hint` : undefined}
            onChange={(e) => {
              const typed = e.target.value;
              change((now) => withId(now, typed));
            }}
            spellCheck={false}
            autoComplete="off"
          />
          {idHint && (
            <p id={`${id}-id-hint`} className="ebs-small ebs-muted">
              <Sentences wording={idHint} />
            </p>
          )}
          {malformed && (
            <Note tone="bad">
              <span>
                <Sentences wording={msg('settings.form.idInvalid', { example: ID_EXAMPLE })} />
              </span>
            </Note>
          )}
        </div>
        {problem && (
          <Note tone="bad">
            <span role="alert">{typeof problem === 'string' ? text(problem) : <Sentences wording={problem} />}</span>
          </Note>
        )}
      </div>
      <div className="ebs-lrow ebs-acts">
        <button
          className="ebs-btn ebs-btn-sm ebs-btn-primary"
          disabled={!candidate || busy || reading}
          aria-describedby={missing ? `${id}-missing` : undefined}
          onClick={() => void save()}
        >
          {busy && <Icons.Spinner className="ebs-spin" aria-hidden="true" />}
          {busy ? t('settings.checking') : t('settings.form.save')}
        </button>
        {onCancel && (
          <button className="ebs-btn ebs-btn-sm" disabled={busy} onClick={onCancel}>
            {t('settings.form.cancel')}
          </button>
        )}
        {missing && (
          <span id={`${id}-missing`} className="ebs-small ebs-muted">
            {text(missing)}
          </span>
        )}
      </div>
    </>
  );
}
