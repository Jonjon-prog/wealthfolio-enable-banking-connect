import { Icons } from '@wealthfolio/ui';
import { BankSteps, leaveSteps } from '../components/BankSteps';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';

/**
 * Adding a bank: the steps of its sign-in under the page's own header. Renewing a bank is the same page from the wait
 * on, titled after the bank, with no choice of a bank and no accounts to link.
 */
export function AddBankView({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const { flow } = app;
  const bank = flow.step === 'connecting' || 'bank' in flow ? flow.bank : app.authBank;
  // An answer read on load is a new bank's or a renewal's, which its sign-in tells once read: no title until then.
  const title =
    flow.step === 'connecting' && !flow.bank
      ? undefined
      : app.view === 'renew'
        ? bank && t('renew.title', { bank: bank.name })
        : t('addBank.title');
  const linking = flow.step === 'accounts' && app.linking === flow.sessionId;

  return (
    <div className="ebs-af">
      <div className="ebs-af-wrap">
        <header className="ebs-af-head">
          <button
            className="ebs-btn ebs-btn-ghost ebs-ib ebs-back"
            aria-label={t('common.backToOverview')}
            title={t('common.backToOverview')}
            disabled={linking}
            onClick={() => leaveSteps(app)}
          >
            <Icons.ArrowLeft />
          </button>
          <div>
            {title && <h1>{title}</h1>}
            <p className="ebs-muted">{t('overview.title')}</p>
          </div>
        </header>
        <div className="ebs-af-body">
          <BankSteps app={app} />
        </div>
      </div>
    </div>
  );
}
