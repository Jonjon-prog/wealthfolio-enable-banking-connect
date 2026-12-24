import { Icons } from '@wealthfolio/ui';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';

/** Under a step of the setup guide or of a bank sign-in: the way back, then what is missing and the way on. */
export function GuideActions({
  onBack,
  back,
  locked,
  children,
}: {
  /** Absent where there is nowhere to go back to. */
  onBack?: () => void;
  /** Names a way back that is not to the step before, so without its arrow. */
  back?: string;
  locked?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="ebs-g-actions">
      {onBack && (
        <button className="ebs-btn ebs-btn-ghost" disabled={locked} onClick={onBack}>
          {!back && <Icons.ArrowLeft className="ebs-flip" aria-hidden="true" />}
          {back ?? t('guide.back')}
        </button>
      )}
      <span className="ebs-g-on">{children}</span>
    </div>
  );
}

/** On to the next step, with what is still to do before. */
export function GuideContinue({
  hint,
  small,
  disabled,
  onContinue,
}: {
  hint?: { id: string; text: string };
  small?: boolean;
  disabled: boolean;
  onContinue: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      {hint && (
        <span id={hint.id} className="ebs-small ebs-muted">
          {hint.text}
        </span>
      )}
      <button
        className={`ebs-btn ebs-btn-primary${small ? ' ebs-btn-sm' : ''}`}
        disabled={disabled}
        aria-describedby={hint?.id}
        onClick={onContinue}
      >
        {t('guide.continue')}
        <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />
      </button>
    </>
  );
}
