import { Icons } from '@wealthfolio/ui';
import { useId, useState, type ReactNode } from 'react';
import type { BankSync, FlowBank } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { sameBank } from '../lib/bank';
import { msg, type Wording } from '../lib/message';
import { sentences } from '../lib/overview';
import { ControlPanelFallback, useControlPanel } from './ControlPanel';
import { GuideActions } from './GuideActions';
import { StepHead } from './StepHead';

/**
 * A stop of the sign-in, with its way on: a new sign-in to the same bank, and another bank for a new one. A renewal in
 * the setup guide, which has no page of its own to leave, goes back to the choice of a bank.
 */
function Stop({
  app,
  title,
  why,
  renewal,
  children,
  actions,
  after,
}: {
  app: BankSync;
  title: string;
  why?: Wording;
  /** The bank was connected already: choosing another one makes no sense. */
  renewal: boolean;
  /** The card, for what there is to do or to know besides. */
  children?: ReactNode;
  actions: ReactNode;
  after?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      <div role="alert">
        <StepHead app={app} title={title} intro={why} />
      </div>
      {children && <section className="ebs-card ebs-af-card">{children}</section>}
      <GuideActions
        onBack={renewal && !app.guideOpen ? undefined : () => void app.cancelSignIn()}
        back={renewal ? undefined : t('addBank.another')}
      >
        {actions}
      </GuideActions>
      {after}
    </>
  );
}

const reopen = (app: BankSync, bank: FlowBank, label: string) => (
  <button className="ebs-btn ebs-btn-primary" disabled={!app.redirectUrl} onClick={() => void app.connect(bank)}>
    {label}
    <Icons.ExternalLink aria-hidden="true" />
  </button>
);

/**
 * The bank sent no account: an application in restricted mode only sees the accounts linked to it in the Control
 * Panel. The session was closed and nothing saved.
 */
export function NoAccounts({ app, bank, renewal }: { app: BankSync; bank: FlowBank; renewal: boolean }) {
  const { t } = useI18n();
  const panel = useControlPanel(app);
  return (
    <Stop
      app={app}
      title={t('addBank.noAccounts.title', { bank: bank.name })}
      why={msg('addBank.noAccounts.why')}
      renewal={renewal}
      actions={
        <>
          <button className="ebs-btn" onClick={() => void panel.open()}>
            {t('addBank.noAccounts.openControlPanel')}
            <Icons.ExternalLink aria-hidden="true" />
          </button>
          {reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
        </>
      }
      after={<ControlPanelFallback app={app} panel={panel} />}
    >
      {/* Safari drops the list semantics of a list without markers unless the role says it again. */}
      <ol className="ebs-steps" role="list">
        <li>{t('addBank.noAccounts.step1')}</li>
        <li>{t('addBank.noAccounts.step2', { bank: bank.name })}</li>
        <li>{t('addBank.noAccounts.step3', { bank: bank.name })}</li>
      </ol>
    </Stop>
  );
}

/**
 * The bank sent accounts, none of which Enable Banking can read, as when they are all blocked or closed. The session was
 * closed and nothing saved.
 */
export function Unreadable({ app, bank, renewal }: { app: BankSync; bank: FlowBank; renewal: boolean }) {
  const { t } = useI18n();
  return (
    <Stop
      app={app}
      title={t('addBank.unreadable.title', { bank: bank.name })}
      why={msg('addBank.unreadable.why')}
      renewal={renewal}
      actions={reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
    />
  );
}

/** The bank's session opened but Wealthfolio could not save it: it was closed, and a new sign-in is the way on. */
export function NotSaved({ app, bank, renewal }: { app: BankSync; bank: FlowBank; renewal: boolean }) {
  const { t } = useI18n();
  return (
    <Stop
      app={app}
      title={t('addBank.notSaved.title', { bank: bank.name })}
      why={msg('addBank.notSaved.hint')}
      renewal={renewal}
      actions={reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
    />
  );
}

/**
 * Enable Banking refused the bank's answer for good, already used or expired, so trying it again cannot help: a new
 * sign-in is the way on.
 */
export function Spent({ app, bank, renewal }: { app: BankSync; bank: FlowBank; renewal: boolean }) {
  const { t } = useI18n();
  return (
    <Stop
      app={app}
      title={t('addBank.spent.title', { bank: bank.name })}
      why={sentences(msg('addBank.spent.why'), msg('addBank.notSaved.hint'))}
      renewal={renewal}
      actions={reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
    />
  );
}

/** The bank refused the sign-in on screen: why, in our words, and what it answered, folded. */
export function Refused({ app }: { app: BankSync }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  const bank = app.authBank;
  const note = app.authNote;
  const renewal = app.view === 'renew' || (!!bank && app.connections.some((c) => sameBank(c.aspsp, bank)));
  return (
    <Stop
      app={app}
      title={bank ? t('addBank.refused.title', { bank: bank.name }) : t('addBank.refused.titleAny')}
      why={note?.message}
      renewal={renewal}
      actions={
        app.canReopen && (
          <button className="ebs-btn ebs-btn-primary" onClick={() => void app.reopenAuth()}>
            <Icons.Refresh aria-hidden="true" />
            {t('addBank.refused.retry')}
          </button>
        )
      }
    >
      {note?.detail && (
        <div className="ebs-col" style={{ alignItems: 'flex-start' }}>
          <button
            className="ebs-link"
            aria-expanded={open}
            aria-controls={open ? `${id}-answer` : undefined}
            onClick={() => setOpen(!open)}
          >
            {t('addBank.refused.answer')}
          </button>
          {open && (
            <code id={`${id}-answer`} className="ebs-api" dir="auto">
              {note.detail}
            </code>
          )}
        </div>
      )}
    </Stop>
  );
}
