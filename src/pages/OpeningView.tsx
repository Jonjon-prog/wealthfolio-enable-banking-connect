import { Icons } from '@wealthfolio/ui';
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';

/** Reading what is saved is quicker than this, unless something is slow: a wheel would only flash. */
const QUIET_MS = 300;

/** Before the addon knows which page to open. */
export function OpeningView() {
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="ebs-opening" role="status">
      {slow && (
        <>
          <Icons.Spinner className="ebs-spin" aria-hidden="true" />
          <span className="ebs-sr">{t('common.loading')}</span>
        </>
      )}
    </div>
  );
}
