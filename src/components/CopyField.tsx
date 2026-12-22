import { Icons } from '@wealthfolio/ui';
import { useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';

const COPIED_MS = 1500;

/**
 * Copies a value and says so in the button itself for a moment, aloud too. `onBlocked` is what is left where the
 * frame blocks the clipboard: the text to select, for the user to copy it by hand.
 */
export function CopyButton({
  value,
  label,
  className = 'ebs-btn',
  describedBy,
  onBlocked,
}: {
  value: string;
  /** "Copy" when what is copied is beside the button. */
  label?: string;
  className?: string;
  /** The id of what names the value, where several buttons say "Copy". */
  describedBy?: string;
  onBlocked: () => void;
}) {
  const { t } = useI18n();
  // The value copied, not a mere flag: another one on screen meanwhile was not. An object, so each copy counts anew.
  const [last, setLast] = useState<{ value: string }>();
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setLast(undefined), COPIED_MS);
    return () => clearTimeout(timer);
  }, [last]);
  const copied = last?.value === value;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setLast({ value });
    } catch {
      onBlocked();
    }
  };

  return (
    <>
      <button className={className} disabled={!value} aria-describedby={describedBy} onClick={() => void copy()}>
        {copied ? <Icons.Check aria-hidden="true" /> : <Icons.Copy aria-hidden="true" />}
        {copied ? t('common.copied') : (label ?? t('common.copy'))}
      </button>
      <span className="ebs-sr" role="status">
        {copied && t('common.copied')}
      </span>
    </>
  );
}

/**
 * A value to copy, with its Copy button. Where the frame blocks the clipboard, the value is selected instead, for the
 * user to copy it by hand. Read-only, unless `input` makes it a field.
 */
export function CopyField({
  value,
  label,
  blocked,
  toast,
  wrap = false,
  input,
  describedBy,
  ref,
  children,
}: {
  value: string;
  label: string;
  /** The toast after a blocked copy. */
  blocked: string;
  toast: BankSync['api']['toast'];
  /** Shows the whole value, on several lines if it takes them. */
  wrap?: boolean;
  input?: Omit<ComponentProps<'input'>, 'value' | 'ref'>;
  /** What names the value, for its Copy button (`CopyButton`). */
  describedBy?: string;
  /** For another button that copies the same value. */
  ref?: Ref<{ select: () => void }>;
  /** More buttons after Copy. */
  children?: ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // An address reads left to right, from its start, in a right-to-left language too.
  const shared = { 'aria-label': label, dir: 'ltr' } as const;

  const select = () => {
    if (field.current) {
      field.current.focus();
      field.current.select();
    }
    if (box.current) getSelection()?.selectAllChildren(box.current);
  };
  useImperativeHandle(ref, () => ({ select }));

  return (
    <div className="ebs-copyrow">
      {wrap ? (
        <div ref={box} className="ebs-input ebs-url" role="textbox" aria-readonly="true" tabIndex={0} {...shared}>
          {value}
        </div>
      ) : (
        <input
          ref={field}
          className="ebs-input"
          value={value}
          {...shared}
          {...(input ?? { readOnly: true, onFocus: (e) => e.target.select() })}
        />
      )}
      <CopyButton
        value={value}
        describedBy={describedBy}
        onBlocked={() => {
          select();
          toast.info(blocked);
        }}
      />
      {children}
    </div>
  );
}
