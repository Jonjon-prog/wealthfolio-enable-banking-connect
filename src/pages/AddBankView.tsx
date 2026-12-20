import { Icons } from '@wealthfolio/ui';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { BankChoice } from '../components/BankChoice';
import { BankWait, useHandoffEntry } from '../components/BankWait';
import { FoundAccounts } from '../components/FoundAccounts';
import { NoAccounts, NotSaved, Refused, Spent } from '../components/FlowStops';
import { HostWarnings, Note } from '../components/ui';

/**
 * Adding a bank, one step at a time, as the hook's `flow` tells: the choice of the bank, the wait for its answer,
 * its accounts to link, or why it stopped. Renewing a bank is the same page from the wait on, titled after the bank,
 * with no choice of a bank and no accounts to link. The screens carry no header of their own, so the setup guide can
 * show them under its own.
 */
export function AddBankView({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const { flow } = app;
  const renewing = app.view === 'renew';
  const bank = flow.step === 'connecting' || 'bank' in flow ? flow.bank : app.authBank;
  // An answer read on load is a new bank's or a renewal's, which its sign-in tells once read: no title until then.
  const title =
    flow.step === 'connecting' && !flow.bank
      ? undefined
      : renewing
        ? bank && t('renew.title', { bank: bank.name })
        : t('addBank.title');
  const refused = flow.step === 'signIn' && app.authStatus === 'refused';
  // The address pasted outlives the wait, which the session opening replaces until it fails or succeeds.
  const entry = useHandoffEntry();
  const linking = flow.step === 'accounts' && app.linking === flow.sessionId;

  // Nothing is connected by leaving: a sign-in under way ends, and a bank already saved keeps its accounts to link.
  // A renewal lands on the overview once its session opens: its page has nothing left to show meanwhile.
  const back = () => {
    if (flow.step === 'accounts') return app.leaveFoundAccounts(flow.sessionId);
    if (flow.step === 'signIn') void app.cancelSignIn();
    else if (flow.step !== 'connecting' || renewing) app.setFlow({ step: 'choose' });
    app.setView('overview');
  };

  let step;
  switch (flow.step) {
    case 'choose':
      step = !renewing && <BankChoice app={app} />;
      break;
    case 'signIn':
      step = refused ? <Refused app={app} /> : <BankWait app={app} entry={entry} />;
      break;
    case 'connecting':
      step = (
        <section className="ebs-card ebs-af-card" aria-busy="true">
          <div className="ebs-af-wait">
            <Icons.Spinner className="ebs-spin ebs-af-wheel" aria-hidden="true" />
            <h2 role="status">{t('auth.connecting')}</h2>
          </div>
        </section>
      );
      break;
    case 'accounts':
      step = !renewing && <FoundAccounts key={flow.sessionId} app={app} sessionId={flow.sessionId} />;
      break;
    case 'noAccounts':
      step = <NoAccounts app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
    case 'notSaved':
      step = <NotSaved app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
    case 'spent':
      step = <Spent app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
  }

  return (
    <div className="ebs-af">
      <div className="ebs-af-wrap">
        <header className="ebs-af-head">
          <button
            className="ebs-btn ebs-btn-ghost ebs-ib ebs-back"
            aria-label={t('common.backToOverview')}
            title={t('common.backToOverview')}
            disabled={linking}
            onClick={back}
          >
            <Icons.ArrowLeft />
          </button>
          <div>
            {title && <h1>{title}</h1>}
            <p className="ebs-muted">{t('overview.title')}</p>
          </div>
        </header>
        <div className="ebs-af-body">
          <HostWarnings app={app} signIn apiTold={flow.step === 'choose' && app.configured !== false} />
          {app.configured && !app.redirectUrl && (
            <Note tone="warn">
              <span>
                {t('addBank.missingReturnAddress')}{' '}
                <button className="ebs-btn" onClick={() => app.setView('settings')}>
                  {t('addBank.openSettings')}
                </button>
              </span>
            </Note>
          )}
          {step}
        </div>
      </div>
    </div>
  );
}
