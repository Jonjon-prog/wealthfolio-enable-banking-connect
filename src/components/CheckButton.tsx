import { Icons } from '@wealthfolio/ui';
import { useI18n } from '../i18n';
import type { Wording } from '../lib/message';
import { AlertBox } from './AlertBox';
import { Sentences } from './ui';

/** What Settings is doing with Enable Banking, and the card that asked: one call at a time for the whole page. */
export type CredentialsWork = 'credentials' | 'address' | 'save';

/** Checks the saved credentials. Only the button pressed says it is at work; every other waits. */
export function CheckButton({
  work,
  from,
  first = false,
  primary = false,
  onCheck,
}: {
  work: CredentialsWork | undefined;
  from: CredentialsWork;
  /** No check was made yet. */
  first?: boolean;
  primary?: boolean;
  onCheck: () => void;
}) {
  const { t } = useI18n();
  const busy = work === from;
  return (
    <button
      className={primary ? 'ebs-btn ebs-btn-sm ebs-btn-primary' : 'ebs-btn ebs-btn-sm'}
      disabled={!!work}
      onClick={onCheck}
    >
      <Icons.RefreshCw className={busy ? 'ebs-spin' : undefined} aria-hidden="true" />
      {busy ? t('settings.checking') : first ? t('settings.check') : t('settings.checkAgain')}
    </button>
  );
}

/** A check that got no verdict: what was known still stands. */
export function CheckFailed({ problem }: { problem: Wording | undefined }) {
  const { t } = useI18n();
  if (problem === undefined) return null;
  return (
    <AlertBox tone="warn" title={t('settings.checkFailed.title')} text={problem}>
      <span>
        <Sentences wording={t('settings.checkFailed.unchanged')} />
      </span>
    </AlertBox>
  );
}
