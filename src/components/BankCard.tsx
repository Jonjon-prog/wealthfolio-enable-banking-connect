import { Icons, useNumberFormatting } from '@wealthfolio/ui';
import { Hourglass } from 'lucide-react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountTitle, accountWithCurrency } from '../lib/accounts';
import { bankInitials, connectionColor, consentTone, daysLeft } from '../lib/bank';
import { lineReason } from '../lib/first-import';
import { calendarDate } from '../lib/formatting';
import { msg } from '../lib/message';
import {
  absenceNote,
  bankMeta,
  consentFailed,
  consentGauge,
  countryName,
  lastSuccess,
  lineFailure,
  lineLeftOut,
  type BandCause,
  type LineFailure,
} from '../lib/overview';
import { accountState, type Connection, type LinkedAccount } from '../lib/state';
import { shownTotal } from '../lib/setup-end';
import { progressOf, type AccountProgress } from '../lib/sync-progress';
import type { EndView } from './SetupEnd';
import { BankMark, Details, Sentences } from './ui';

/** What a sync just imported, by bank account, and the accounts whose total comes back after it. */
export interface Flash {
  imported: ReadonlyMap<string, number>;
  back: ReadonlySet<string>;
}

/** Where an account stands in the sync under way, in the place of its Sync button, told apart without the motion. */
function StepIcon({ state }: { state: AccountProgress['state'] | undefined }) {
  if (state === 'waiting') return <Hourglass />;
  if (state === 'done') return <Icons.Check className="ebs-tick" />;
  if (state === 'failed') return <Icons.XCircle className="ebs-cross" />;
  return <Icons.RefreshCw className={state && 'ebs-spin'} />;
}

/** One bank: its badge and name, its consent, and a line per bank account. */
export function BankCard({
  app,
  connection,
  index,
  flash,
  end,
  filledRenew,
  told,
}: {
  app: BankSync;
  connection: Connection;
  index: number;
  flash: Flash;
  end?: EndView;
  /** Whether this bank's Renew is the page's one filled button. */
  filledRenew: boolean;
  /** The failure cause the band tells: a line shows its own details only for another one. */
  told?: BandCause;
}) {
  const { t, text, language } = useI18n();
  const { sessionId, aspsp, accounts } = connection;
  // An account left out of imports has no line; each line still names an account among all of its bank.
  const shown = accounts.filter((a) => accountState(a) !== 'ignored');
  const manage = () => app.setDialog({ kind: 'bank', sessionId });
  const expired = consentTone(daysLeft(connection.validUntil, app.now)) === 'expired';

  return (
    <section className="ebs-panel ebs-bank">
      <header className="ebs-bank-head">
        <button
          className="ebs-bank-badge"
          aria-label={t('overview.bank.manage', { bank: aspsp.name })}
          aria-haspopup="dialog"
          onClick={manage}
        >
          <BankMark initials={bankInitials(aspsp.name)} color={connectionColor(connection, index)} />
        </button>
        <div className="ebs-bank-t">
          <h2>{aspsp.name}</h2>
          <p>{text(bankMeta(connection, countryName(aspsp.country, language)))}</p>
        </div>
        <button
          className="ebs-btn ebs-btn-ghost ebs-ib"
          aria-label={t('overview.bank.manage', { bank: aspsp.name })}
          aria-haspopup="dialog"
          onClick={manage}
        >
          <Icons.Ellipsis />
        </button>
      </header>
      <ConsentLine app={app} connection={connection} filled={filledRenew} />
      <ul className="ebs-rows">
        {shown.map((account) => (
          <AccountLine
            key={account.uid}
            app={app}
            connection={connection}
            account={account}
            expired={expired}
            told={told}
            imported={flash.imported.get(account.uid)}
            back={flash.back.has(account.uid)}
            end={end}
          />
        ))}
      </ul>
    </section>
  );
}

function ConsentLine({ app, connection, filled }: { app: BankSync; connection: Connection; filled: boolean }) {
  const { t, text } = useI18n();
  const gauge = consentGauge(connection, app.now);
  const date = calendarDate(gauge.until);
  const renew = () => void app.renew(connection.sessionId);
  // Expired or revoked before its end date, as a sync found: no days are left to count, whatever the date says.
  const failed = gauge.tone !== 'expired' && consentFailed(connection, app.now);

  if (failed) {
    return (
      <div className="ebs-line ebs-consent bad">
        <div className="ebs-line-l">
          <Icons.AlertTriangle className="ebs-wi" />
          <div>
            <strong>{t('overview.consent.failed')}</strong>
            <span>
              <Sentences wording={msg('overview.consent.failedNote')} />
            </span>
          </div>
        </div>
        <div className="ebs-line-r">
          <button className="ebs-btn ebs-btn-sm" onClick={renew}>
            {t('overview.consent.renew')}
          </button>
        </div>
      </div>
    );
  }

  const renewClass = {
    ok: 'ebs-link ebs-renew',
    soon: 'ebs-btn ebs-btn-sm',
    expired: filled ? 'ebs-btn ebs-btn-sm ebs-btn-primary' : 'ebs-btn ebs-btn-sm',
  }[gauge.tone];

  return (
    <div className={`ebs-line ebs-consent${gauge.tone === 'expired' ? ' bad' : gauge.tone === 'soon' ? ' warn' : ''}`}>
      <div className="ebs-line-l">
        {gauge.tone !== 'ok' && <Icons.AlertTriangle className="ebs-wi" />}
        <div>
          <strong>{gauge.tone === 'expired' ? t('overview.consent.expired') : t('overview.consent.title')}</strong>
          <span>
            {text(
              gauge.tone === 'expired'
                ? msg('overview.consent.ended', { date })
                : msg('overview.consent.until', { date }),
            )}
          </span>
          {gauge.tone !== 'ok' && (
            <span>{gauge.tone === 'expired' ? t('overview.consent.sinceThen') : t('overview.consent.afterThat')}</span>
          )}
        </div>
      </div>
      <div className="ebs-line-r">
        {gauge.tone === 'expired' ? (
          <span className="ebs-days">
            {gauge.daysSince !== undefined && <b>{t('overview.consent.expiredSince', { count: gauge.daysSince })}</b>}
            <span className="ebs-gauge out" role="img" aria-label={t('overview.consent.expired')}>
              <span />
            </span>
          </span>
        ) : (
          <span className="ebs-days">
            <b>{t('overview.consent.daysLeft', { count: gauge.days })}</b>
            {gauge.bar && (
              <span
                className={`ebs-gauge${gauge.tone === 'soon' ? ' warn' : ''}`}
                role="img"
                aria-label={t('overview.consent.daysLeftOf', { count: gauge.days, total: gauge.bar.total })}
              >
                <span style={{ width: `${Math.round(gauge.bar.fraction * 100)}%` }} />
              </span>
            )}
          </span>
        )}
        <button className={renewClass} onClick={renew}>
          {t('overview.consent.renew')}
        </button>
      </div>
    </div>
  );
}

function AccountLine({
  app,
  connection,
  account,
  expired,
  told,
  imported,
  back,
  end,
}: {
  app: BankSync;
  connection: Connection;
  account: LinkedAccount;
  expired: boolean;
  told: BandCause | undefined;
  imported: number | undefined;
  back: boolean;
  end?: EndView;
}) {
  const { t, text } = useI18n();
  const { formatDecimal } = useNumberFormatting();
  const { sessionId } = connection;
  const line = text(accountWithCurrency(account, connection.accounts));
  const edit = () => app.setDialog({ kind: 'account', sessionId, uid: account.uid });

  if (!account.accountId) {
    return (
      <li className="ebs-line ebs-acct warn">
        <div className="ebs-line-l">
          <Icons.AlertTriangle className="ebs-wi" />
          <div>
            <strong>{line}</strong>
            <span>{text(absenceNote(account) ?? msg('overview.account.unlinked'))}</span>
          </div>
        </div>
        <span className="ebs-tags">
          <span className="ebs-badge warn">{t('common.toLink')}</span>
        </span>
        <span className="ebs-act">
          <button
            className="ebs-btn ebs-btn-sm"
            aria-label={t('overview.account.linkLabel', { account: line })}
            onClick={edit}
          >
            <Icons.Link />
            {t('overview.account.link')}
          </button>
        </span>
      </li>
    );
  }

  const title = text(accountTitle(account, connection.accounts, app.accountNames));
  // Its Wealthfolio account is archived or not found: nothing else is told of it, as no sync goes into it.
  const absence = absenceNote(account);
  const paused = !absence && account.syncEnabled === false;
  const untracked = !!app.warningFor(account.accountId);
  const stored = absence ? undefined : app.stats[account.uid]?.imported;
  const total = stored === undefined ? undefined : shownTotal(stored, account.accountId, end?.left);
  const totalText =
    total === undefined
      ? undefined
      : t('overview.account.transactions', {
          count: total,
          number: formatDecimal(total, { maximumFractionDigits: 0 }),
        });
  const lands = end?.landing?.delays.get(account.uid);
  const step = progressOf(app.progress, connection, account);
  // A line of the sync under way tells that sync alone, on two rows until it ends: neither why an earlier one failed,
  // nor how old it is, nor yet what Enable Banking answered or what was left out.
  const failure: LineFailure | undefined = !step
    ? lineFailure(connection, account, app.now, told)
    : step.state === 'failed'
      ? { reason: lineReason(step.failure) }
      : undefined;
  const leftOut = step ? undefined : lineLeftOut(connection, account, app.now);
  // The flash takes over once the sync ends, in the same element, so nothing plays again; one left by the sync before
  // goes as this one starts.
  const fromStep = step?.state === 'done' && step.imported > 0 ? step.imported : undefined;
  const brought = step ? fromStep : imported;
  const last = step || brought !== undefined ? undefined : lastSuccess(connection, account, app.now);

  return (
    <li
      ref={(line) => end?.row(account.uid, line)}
      className={`ebs-line ebs-acct${failure ? ' bad' : absence ? ' warn' : ''}${last ? ' has-last' : ''}${lands === undefined ? '' : ` land ${end?.landing?.color}`}`}
      style={lands === undefined ? undefined : { animationDelay: `${lands}ms` }}
    >
      <div className="ebs-line-l">
        {failure && !step && <Icons.XCircle className="ebs-wi" />}
        {(leftOut || absence) && <Icons.AlertTriangle className="ebs-wi" />}
        <div>
          <strong>{title}</strong>
          {step && failure ? (
            <span className="ebs-held" data-held={line}>
              <span>{text(failure.reason)}</span>
            </span>
          ) : (
            <span>{failure ? text(failure.reason) : absence ? text(absence) : line}</span>
          )}
          {leftOut && (
            <span>
              <Sentences wording={leftOut} />
            </span>
          )}
          {failure?.details && <Details details={[failure.details]} />}
        </div>
      </div>
      {brought !== undefined ? (
        <span key="flash" className="ebs-cnt flash" data-held={totalText}>
          <span>
            {t('overview.account.justImported', { number: formatDecimal(brought, { maximumFractionDigits: 0 }) })}
          </span>
        </span>
      ) : (
        totalText !== undefined && (
          <span
            key="total"
            className={`ebs-cnt${back ? ' back' : ''}`}
            style={end?.widths && { minWidth: end.widths.get(account.uid) }}
          >
            {totalText}
          </span>
        )
      )}
      {last && <span className="ebs-last">{text(last)}</span>}
      {(absence || paused || untracked) && (
        <span className="ebs-tags">
          {absence && (
            <span className="ebs-badge warn">
              {account.absent === 'archived' ? t('common.archived') : t('common.notFound')}
            </span>
          )}
          {paused && (
            <span className="ebs-badge plain">
              <Icons.PauseCircle />
              {t('overview.tag.paused')}
            </span>
          )}
          {untracked && (
            <>
              <span className="ebs-badge plain">{t('overview.tag.untracked')}</span>
              <button
                className="ebs-btn ebs-btn-sm"
                aria-label={t('overview.account.openSpending', { account: title })}
                onClick={() => void app.openSpending()}
              >
                {t('spending.open')}
              </button>
            </>
          )}
        </span>
      )}
      <span className="ebs-act">
        <button
          className={`ebs-btn ebs-btn-ghost ebs-ib${step ? ` ebs-step ${step.state}` : ''}`}
          aria-label={
            step?.state === 'waiting'
              ? t('overview.account.waiting', { account: title })
              : step?.state === 'running'
                ? t('overview.account.running', { account: title })
                : step?.state === 'done'
                  ? t('overview.account.done', { account: title })
                  : step?.state === 'failed'
                    ? t('overview.account.failed', { account: title })
                    : t('overview.account.sync', { account: title })
          }
          disabled={
            !!absence ||
            paused ||
            expired ||
            app.busy !== null ||
            app.configured === false ||
            app.apiHost?.approved === false
          }
          onClick={() => app.sync({ sessionId, uid: account.uid }, 'manual')}
        >
          <StepIcon state={step?.state} />
        </button>
        <button
          className="ebs-btn ebs-btn-ghost ebs-ib"
          aria-label={t('overview.account.edit', { account: title })}
          onClick={edit}
        >
          <Icons.Pencil />
        </button>
      </span>
    </li>
  );
}
