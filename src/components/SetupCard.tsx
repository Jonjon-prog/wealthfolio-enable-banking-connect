import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { resumeAll } from '../lib/bank';
import { fullHistoryOpen } from '../lib/history-window';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import type { SetupAside } from '../lib/setup-guide';
import { GuideContinue } from './GuideActions';
import { Sentences } from './ui';

/** The setup guide set aside, above the overview's band: how far it went, and the way back to the first step to do. */
export function SetupCard({ app, aside }: { app: BankSync; aside: SetupAside }) {
  const { t } = useI18n();
  return (
    <section className="ebs-panel ebs-aside">
      <div className="ebs-aside-m">
        <h2>{t('overview.setup.title', { done: aside.done })}</h2>
        <p>
          <Sentences
            wording={sentences(
              msg('overview.setup.aside'),
              fullHistoryOpen(resumeAll(app.connections), app.now) ? msg('overview.setup.fullHistory') : undefined,
            )}
          />
        </p>
      </div>
      {/* The guide's import would ask the bank again for the accounts a sync is asking for. */}
      <GuideContinue small disabled={app.busy !== null} onContinue={() => app.openGuide(aside.next)} />
    </section>
  );
}
