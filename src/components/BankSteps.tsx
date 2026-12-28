import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountState } from '../lib/state';
import { BankChoice } from './BankChoice';
import { BankWait, useHandoffEntry, WaitCard } from './BankWait';
import { NoAccounts, NotSaved, Refused, Spent, Unreadable } from './FlowStops';
import { FoundAccounts } from './FoundAccounts';
import { StepTitle } from './StepHead';
import { HostWarnings, Note } from './ui';

/**
 * Leaves a bank sign-in for the overview, or for Settings from the guide reopened there. Nothing is connected by leaving: a sign-in under way ends, and a bank
 * already saved keeps its accounts to link. A renewal lands on the overview once its session opens: its page has
 * nothing left to show meanwhile. A guide reopened still leads to the overview from accounts to link: that is where
 * they are told, by the band and their lines, with no word of a bank that may be connected for long. So does it while
 * the session of a new bank opens, whose accounts then show, as Settings would keep the user there.
 */
export function leaveSteps(app: BankSync) {
  const { flow } = app;
  if (flow.step === 'accounts' && !app.reopened) return app.leaveFoundAccounts(flow.sessionId);
  if (flow.step === 'signIn') void app.cancelSignIn();
  else if (flow.step !== 'connecting' || app.view === 'renew') app.setFlow({ step: 'choose' });
  const found = flow.step === 'accounts' && app.connections.find((c) => c.sessionId === flow.sessionId);
  const toLink = found && found.accounts.some((a) => accountState(a) === 'toLink');
  const opening = flow.step === 'connecting' && app.view !== 'renew';
  app.setView(app.reopened && !toLink && !opening ? 'settings' : 'overview');
}

/**
 * A bank sign-in, one step at a time, as the hook's `flow` tells: the choice of the bank, the wait for its answer, its
 * accounts to link, or why it stopped. Add a bank, Renew and the setup guide each show it under their own header.
 * `onChosen`: told how many accounts the found accounts on screen would link, and nothing once they are gone.
 */
export function BankSteps({ app, onChosen }: { app: BankSync; onChosen?: (count: number | undefined) => void }) {
  const { t } = useI18n();
  const { flow } = app;
  const renewing = app.view === 'renew';
  // The address pasted outlives the wait, which the session opening replaces until it fails or succeeds.
  const entry = useHandoffEntry();

  let step;
  switch (flow.step) {
    case 'choose':
      step = !renewing && <BankChoice app={app} />;
      break;
    case 'signIn':
      step = app.authStatus === 'refused' ? <Refused app={app} /> : <BankWait app={app} entry={entry} />;
      break;
    case 'connecting':
      step = (
        <WaitCard busy>
          <StepTitle app={app} role="status">
            {t('auth.connecting')}
          </StepTitle>
        </WaitCard>
      );
      break;
    case 'accounts':
      step = !renewing && (
        <FoundAccounts key={flow.sessionId} app={app} sessionId={flow.sessionId} onChosen={onChosen} />
      );
      break;
    case 'noAccounts':
      step = <NoAccounts app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
    case 'unreadable':
      step = <Unreadable app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
    case 'notSaved':
      step = <NotSaved app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
    case 'spent':
      step = <Spent app={app} bank={flow.bank} renewal={flow.renewal} />;
      break;
  }

  return (
    <>
      <HostWarnings app={app} signIn apiTold={flow.step === 'choose' && app.configured !== false} />
      {app.configured && !app.redirectUrl && (
        <Note tone="warn">
          <span>
            {t('addBank.missingReturnAddress')}{' '}
            <button className="ebs-btn" onClick={() => (app.guideOpen ? app.openGuide(1) : app.setView('settings'))}>
              {app.guideOpen ? t('guide.titles.application') : t('addBank.openSettings')}
            </button>
          </span>
        </Note>
      )}
      {step}
    </>
  );
}
