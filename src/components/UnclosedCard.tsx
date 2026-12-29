import { Icons } from '@wealthfolio/ui';
import { useId } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { calendarDate } from '../lib/formatting';
import { msg } from '../lib/message';
import { Sentences } from './ui';

/**
 * The consents the addon no longer uses and could not close: each with its end date, a new try for all, or the user
 * gives them up, as when they revoked them at their bank. Missing credentials and an unapproved host, which the band
 * tells, leave nothing to try.
 */
export function UnclosedCard({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const id = useId();
  const { leftOpen, retryingUnclosed, unclosedProblem } = app;
  if (!leftOpen.length) return null;
  const blocked = app.configured === false || app.apiHost?.approved === false;

  return (
    <section className="ebs-card ebs-pending" aria-labelledby={`${id}-note`}>
      <div className="ebs-pending-note">
        <Icons.ShieldAlert className="ebs-pending-icon" aria-hidden="true" />
        <p id={`${id}-note`}>
          <Sentences wording={msg('unclosed.note', { count: leftOpen.length })} />
        </p>
      </div>
      <div>
        <ul className="ebs-unclosed">
          {leftOpen.map((consent) => (
            <li key={consent.sessionId}>
              <strong>{consent.bank.name}</strong>
              <span>{text(msg('unclosed.until', { date: calendarDate(consent.validUntil) }))}</span>
              {consent.unknown && (
                <p>
                  <Sentences wording={msg('unclosed.unknown')} />
                </p>
              )}
            </li>
          ))}
        </ul>
        <div role="status">
          {unclosedProblem && (
            <p className="ebs-unclosed-problem">
              <Sentences wording={unclosedProblem} />
            </p>
          )}
        </div>
      </div>
      <div className="ebs-pending-actions">
        <button className="ebs-btn" disabled={blocked || retryingUnclosed} onClick={() => void app.retryUnclosed()}>
          {retryingUnclosed ? t('unclosed.retrying') : t('overview.failure.retry')}
        </button>
        <button className="ebs-btn ebs-btn-ghost" disabled={retryingUnclosed} onClick={() => void app.ignoreUnclosed()}>
          {t('unclosed.ignore')}
        </button>
      </div>
    </section>
  );
}
