import { useRef, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';

/**
 * A value to copy, read-only, with its Copy button. Where the frame blocks the clipboard,
 * the value is selected instead, for the user to copy it by hand.
 */
export function CopyField({
  value,
  label,
  copied,
  blocked,
  toast,
  children,
}: {
  value: string;
  label: string;
  /** Toasts after a copy, and after a blocked one. */
  copied: string;
  blocked: string;
  toast: BankSync['api']['toast'];
  /** More buttons after Copy. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(copied);
    } catch {
      ref.current?.select();
      toast.info(blocked);
    }
  };

  return (
    <div className="ebs-row" style={{ flexWrap: 'nowrap', gap: '0.5rem' }}>
      <input
        ref={ref}
        className="ebs-input"
        aria-label={label}
        // An address reads left to right, from its start, in a right-to-left language too.
        dir="ltr"
        readOnly
        value={value}
        onFocus={(e) => e.target.select()}
      />
      <button className="ebs-btn" onClick={copy}>
        {t('common.copy')}
      </button>
      {children}
    </div>
  );
}
