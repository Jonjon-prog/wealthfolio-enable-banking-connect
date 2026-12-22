import { Icons } from '@wealthfolio/ui';
import { useEffect, useState } from 'react';
import type { CredentialsWork } from '../components/CheckButton';
import { CredentialsCard } from '../components/CredentialsCard';
import { ReturnAddressCard } from '../components/ReturnAddressCard';
import { RewriteRulesCard } from '../components/RewriteRulesCard';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import type { Wording } from '../lib/message';

/** Longer than the last mark takes to come back. */
const ANSWERED_MS = 600;

/**
 * The credentials and the return address side by side, as a check answers for both, then the description rewrite.
 * One call to Enable Banking at a time, whichever card asked for it.
 */
export function SettingsView({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const [work, setWork] = useState<CredentialsWork>();
  /** Why the last check got no verdict, for the card that asked. */
  const [failed, setFailed] = useState<{ from: CredentialsWork; problem: Wording }>();
  /** Set for a moment by each answer: the marks and the alerts then confirm it, and nothing moves otherwise. */
  const [answered, setAnswered] = useState<object>();
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setAnswered(undefined), ANSWERED_MS);
    return () => clearTimeout(timer);
  }, [answered]);

  const run = async <T,>(from: CredentialsWork, call: () => Promise<T>) => {
    setWork(from);
    setFailed(undefined);
    setAnswered(undefined);
    try {
      return await call();
    } finally {
      setWork(undefined);
      setAnswered({});
    }
  };

  const check = async (from: CredentialsWork) => {
    const outcome = await run(from, app.checkSavedCredentials);
    if (typeof outcome === 'object') setFailed({ from, problem: outcome.problem });
  };
  const problemFrom = (from: CredentialsWork) => (failed?.from === from ? failed.problem : undefined);

  return (
    <div className="ebs-af ebs-set" data-busy={work ? '' : undefined} data-answered={answered ? '' : undefined}>
      <div className="ebs-af-wrap">
        <header className="ebs-af-head">
          <button
            className="ebs-btn ebs-btn-ghost ebs-ib ebs-back"
            aria-label={t('common.backToOverview')}
            title={t('common.backToOverview')}
            onClick={() => app.setView('overview')}
          >
            <Icons.ArrowLeft />
          </button>
          <div>
            <h1>{t('settings.title')}</h1>
            <p className="ebs-muted">{t('overview.title')}</p>
          </div>
        </header>
        <div className="ebs-two">
          <CredentialsCard
            app={app}
            work={work}
            problem={problemFrom('credentials')}
            onCheck={() => void check('credentials')}
            onSave={(candidate, confirmed) => run('save', () => app.saveCredentials(candidate, confirmed))}
          />
          <ReturnAddressCard
            app={app}
            work={work}
            problem={problemFrom('address')}
            onCheck={() => void check('address')}
          />
        </div>
        <RewriteRulesCard
          // Rules written before the saved ones are read would replace them.
          rules={app.settingsLoaded ? app.settings.rewrites : undefined}
          unread={app.settingsUnread}
          onRetry={() => void app.rereadSettings()}
          onSave={(rewrites) => app.updateSettings({ rewrites })}
          readTexts={app.readBankTexts}
        />
      </div>
    </div>
  );
}
