import { Icons } from '@wealthfolio/ui';
import { useState } from 'react';
import type { CardEntry } from '../components/card-entry';
import { CredentialsCard } from '../components/CredentialsCard';
import { useCredentialsWork } from '../components/credentials-work';
import { ReturnAddressCard } from '../components/ReturnAddressCard';
import { ReopenGuide } from '../components/ReopenGuide';
import { RewriteRulesCard } from '../components/RewriteRulesCard';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';

/**
 * The credentials and the return address side by side, as a check answers for both, then the description rewrite,
 * and the way back into the setup guide. One call to Enable Banking at a time, whichever card asked for it.
 */
export function SettingsView({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const { work, answered, check, save, problemFrom } = useCredentialsWork(app);
  const [credentials, setCredentials] = useState<CardEntry>();
  const [address, setAddress] = useState<CardEntry>();
  const [rules, setRules] = useState<CardEntry>();
  const entries = [credentials, address, rules];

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
            <h1 tabIndex={-1} className="ebs-focus">
              {t('settings.title')}
            </h1>
            <p className="ebs-muted">{t('overview.title')}</p>
          </div>
        </header>
        <div className="ebs-two">
          <CredentialsCard
            app={app}
            work={work}
            problem={problemFrom('credentials')}
            onCheck={() => void check('credentials')}
            onSave={save}
            onEntry={setCredentials}
          />
          <ReturnAddressCard
            app={app}
            work={work}
            problem={problemFrom('address')}
            onCheck={() => void check('address')}
            onEntry={setAddress}
          />
        </div>
        <RewriteRulesCard
          // Rules written before the saved ones are read would replace them.
          rules={app.settingsLoaded ? app.settings.rewrites : undefined}
          unread={app.settingsUnread}
          onRetry={() => void app.rereadSettings()}
          onSave={(rewrites) => app.updateSettings({ rewrites })}
          readTexts={app.readBankTexts}
          onEntry={setRules}
        />
        <ReopenGuide
          unsaved={entries.some((e) => e?.unsaved)}
          disabled={!!work || app.savedUnread || entries.some((e) => e?.saving)}
          onOpen={app.reopenGuide}
        />
      </div>
    </div>
  );
}
