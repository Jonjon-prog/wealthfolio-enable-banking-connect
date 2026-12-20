import { useId, useState, type ReactNode } from 'react';
import type { BankSync, FlowBank } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { sameBank } from '../lib/bank';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { ControlPanelFallback, useControlPanel } from './ControlPanel';
import { Sentences } from './ui';

/** A stop of the sign-in, with its way on: a new sign-in to the same bank, and another bank for a new one. */
function Stop({
  app,
  title,
  renewal,
  children,
  actions,
  after,
}: {
  app: BankSync;
  title: string;
  /** The bank was connected already: choosing another one makes no sense. */
  renewal: boolean;
  children: ReactNode;
  actions: ReactNode;
  after?: ReactNode;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <>
      <section className="ebs-card ebs-af-card" aria-labelledby={`${id}-title`} role="alert">
        <h2 id={`${id}-title`}>{title}</h2>
        {children}
      </section>
      <div className="ebs-af-actions">
        {!renewal && (
          <button className="ebs-btn" onClick={() => void app.cancelSignIn()}>
            {t('addBank.another')}
          </button>
        )}
        {actions}
      </div>
      {after}
    </>
  );
}

const reopen = (app: BankSync, bank: FlowBank, label: string) => (
  <button className="ebs-btn ebs-btn-primary" disabled={!app.redirectUrl} onClick={() => void app.connect(bank)}>
    {label}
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
      renewal={renewal}
      actions={
        <>
          <button className="ebs-btn" onClick={() => void panel.open()}>
            {t('addBank.noAccounts.openControlPanel')}
          </button>
          {reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
        </>
      }
      after={<ControlPanelFallback app={app} panel={panel} />}
    >
      <p>{t('addBank.noAccounts.why')}</p>
      {/* Safari drops the list semantics of a list without markers unless the role says it again. */}
      <ol className="ebs-steps" role="list">
        <li>{t('addBank.noAccounts.step1')}</li>
        <li>{t('addBank.noAccounts.step2', { bank: bank.name })}</li>
        <li>{t('addBank.noAccounts.step3', { bank: bank.name })}</li>
      </ol>
    </Stop>
  );
}

/** The bank's session opened but Wealthfolio could not save it: it was closed, and a new sign-in is the way on. */
export function NotSaved({ app, bank, renewal }: { app: BankSync; bank: FlowBank; renewal: boolean }) {
  const { t } = useI18n();
  return (
    <Stop
      app={app}
      title={t('addBank.notSaved.title', { bank: bank.name })}
      renewal={renewal}
      actions={reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
    >
      <p>{t('addBank.notSaved.hint')}</p>
    </Stop>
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
      renewal={renewal}
      actions={reopen(app, bank, t('addBank.reopen', { bank: bank.name }))}
    >
      <p>
        <Sentences wording={sentences(msg('addBank.spent.why'), msg('addBank.notSaved.hint'))} />
      </p>
    </Stop>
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
      renewal={renewal}
      actions={
        app.canReopen && (
          <button className="ebs-btn ebs-btn-primary" onClick={() => void app.reopenAuth()}>
            {t('addBank.refused.retry')}
          </button>
        )
      }
    >
      {note && (
        <p>
          <Sentences wording={note.message} />
        </p>
      )}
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
