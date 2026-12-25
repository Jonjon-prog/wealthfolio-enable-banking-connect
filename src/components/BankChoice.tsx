import {
  Icons,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useLocalizationSettings,
} from '@wealthfolio/ui';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { apiProblem } from '../lib/api-problem';
import { filterAspsps } from '../lib/aspsps';
import { bankInitials, connectionColor, defaultBankColor, sameBank } from '../lib/bank';
import { accessNote, bankAccess, bankToResume } from '../lib/bank-flow';
import type { Aspsp } from '../lib/client';
import { consentDays } from '../lib/consent';
import { banksIn, countryOptions, initialCountry } from '../lib/countries';
import { API_HOST } from '../lib/host-approval';
import { msg, type Message, type Wording } from '../lib/message';
import { countryName, sentences } from '../lib/overview';
import { linkedBanks } from '../lib/setup-guide';
import { GuideActions, GuideContinue } from './GuideActions';
import { PendingCard } from './PendingCard';
import { StepHead } from './StepHead';
import { BankLabel, BankMark, Sentences } from './ui';

// The consent length every bank allows at least: a shorter one is worth telling before the user picks the bank.
const USUAL_DAYS = 90;

type Read<T> = { status: 'loading' } | { status: 'failed'; error: unknown } | { status: 'ready'; value: T };

/**
 * Reads `load()` whenever `key` changes, and again on `retry()`; nothing while `key` is undefined. Only the read of
 * the latest key and try shows, whichever ends first.
 */
function useRead<T>(key: string | undefined, load: (key: string) => Promise<T>) {
  const [tries, setTries] = useState(0);
  const [read, setRead] = useState<{ key: string; tries: number; read: Read<T> }>();
  useEffect(() => {
    if (key === undefined) return;
    let live = true;
    load(key).then(
      (value) => live && setRead({ key, tries, read: { status: 'ready', value } }),
      (error: unknown) => live && setRead({ key, tries, read: { status: 'failed', error } }),
    );
    return () => {
      live = false;
    };
  }, [key, tries, load]);
  const current: Read<T> =
    key !== undefined && read?.key === key && read.tries === tries ? read.read : { status: 'loading' };
  return { read: current, retry: () => setTries((n) => n + 1) };
}

/**
 * Choosing the bank to connect: the countries of the application first, then the banks of the chosen country in a
 * box of fixed height that scrolls, so the way on stays in sight below it whatever the number of banks. Every state
 * of the list shows in that box: loading, its failure, a host not approved, missing credentials, no country, no
 * match. A bank already connected is labeled, and choosing it leads to its accounts or to its renewal, never to a
 * second connection. The setup guide starts from the bank connected already, its accounts one click away; reopened, it
 * chooses none and goes on as things are.
 */
export function BankChoice({ app }: { app: BankSync }) {
  const { t, language } = useI18n();
  const { locale } = useLocalizationSettings();
  const fieldsId = useId();
  const blocked = app.apiHost?.approved === false;
  // Nothing is asked of Enable Banking before the credentials are known saved and its host is not known refused.
  const canAsk = app.configured === true && !blocked;
  const countries = useRead(canAsk ? 'countries' : undefined, app.loadCountries);
  const codes = countries.read.status === 'ready' ? countries.read.value : undefined;
  const options = useMemo(() => (codes ? countryOptions(codes, language) : []), [codes, language]);
  const [picked, setPicked] = useState<string>();
  const left = app.guideOpen && !app.reopened ? bankToResume(app.connections) : undefined;
  const country =
    picked ??
    (codes
      ? initialCountry(
          left ? [left] : app.connections,
          locale,
          options.map((o) => o.code),
        )
      : undefined);
  const banks = useRead(canAsk && codes ? country : undefined, app.loadBanks);
  const listed = useMemo(
    () => (banks.read.status === 'ready' && country ? banksIn(banks.read.value, country, language) : []),
    [banks.read, country, language],
  );
  const [query, setQuery] = useState('');
  const [bankPicked, setChosen] = useState<Aspsp>();
  // Another country shown, by the user or by default after a bank was added elsewhere, forgets the bank chosen,
  // even once the country shown comes back.
  const [pickedIn, setPickedIn] = useState(country);
  if (pickedIn !== country) {
    setPickedIn(country);
    setChosen(undefined);
  }
  // Kept while the search hides it, as the button names it; gone once the list shown no longer holds it, such as
  // for another country shown by default after a bank was added elsewhere.
  const chosen = bankPicked && listed.some((b) => sameBank(b, bankPicked)) ? bankPicked : undefined;
  // Until the user picks a country or a bank, and whether the list loads or not.
  const resumed = !picked && !bankPicked ? left?.aspsp : undefined;
  const selected = chosen ?? resumed;
  const shown = useMemo(() => filterAspsps(listed, query), [listed, query]);

  const pickCountry = (code: string) => {
    setPicked(code);
    setQuery('');
    setChosen(undefined);
  };

  const failure = (title: string, explanation: Wording, action: ReactNode) => (
    <div className="ebs-bx-state" role="alert">
      <strong>{title}</strong>
      <span>
        <Sentences wording={explanation} />
      </span>
      {action}
    </div>
  );
  const quiet = (title: string, hint?: string) => (
    <div className="ebs-bx-state">
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
  );
  const retry = (again: () => void) => (
    <button className="ebs-btn ebs-btn-sm" onClick={again}>
      {t('addBank.choice.retry')}
    </button>
  );

  let content: ReactNode;
  let loading = false;
  if (app.configured === false) {
    content = failure(
      t('addBank.choice.blocked'),
      msg('addBank.missingCredentials'),
      <button
        className="ebs-btn ebs-btn-sm"
        onClick={() => (app.guideOpen ? app.openGuide(2) : app.setView('settings'))}
      >
        {app.guideOpen ? t('guide.titles.key') : t('addBank.openSettings')}
      </button>,
    );
  } else if (blocked) {
    content = failure(
      t('addBank.choice.blocked'),
      msg('hostApproval.blocked', { host: API_HOST }),
      <button className="ebs-btn ebs-btn-sm" onClick={() => void app.openAddons()}>
        {t('overview.failure.openAddons')}
      </button>,
    );
  } else if (countries.read.status === 'failed') {
    content = failure(t('addBank.choice.failed'), apiProblem(countries.read.error, 'other'), retry(countries.retry));
  } else if (countries.read.status === 'ready' && !options.length) {
    content = (
      <div className="ebs-bx-state" role="alert">
        <strong>{t('addBank.choice.noCountries')}</strong>
        <span>{t('addBank.choice.noCountriesHint')}</span>
        {retry(countries.retry)}
      </div>
    );
  } else if (countries.read.status === 'ready' && !country) {
    content = quiet(t('addBank.choice.noCountry'), t('addBank.choice.noCountryHint'));
  } else if (banks.read.status === 'failed') {
    content = failure(t('addBank.choice.failed'), apiProblem(banks.read.error, 'other'), retry(banks.retry));
  } else if (banks.read.status !== 'ready') {
    loading = true;
    content = (
      <div className="ebs-bx-state" role="status">
        <Icons.Spinner className="ebs-spin" aria-hidden="true" />
        <span>{t('addBank.choice.loading')}</span>
      </div>
    );
  } else if (!listed.length) {
    content = quiet(t('addBank.choice.noBanks', { country: countryName(country!, language) }));
  } else if (!shown.length) {
    content = quiet(t('addBank.choice.noMatch', { query: query.trim() }), t('addBank.choice.noMatchHint'));
  } else {
    content = (
      <fieldset className="ebs-bx-list">
        <legend className="ebs-sr">{t('addBank.choice.banksIn', { country: countryName(country!, language) })}</legend>
        {shown.map((bank) => {
          const days = consentDays(bank.maximum_consent_validity);
          const access = bankAccess(app.connections, bank, app.now);
          const color = access
            ? connectionColor(access.connection, access.index)
            : defaultBankColor(app.connections.length);
          return (
            <label key={bank.name} className="ebs-bx-bank">
              <input
                type="radio"
                name={`${fieldsId}-bank`}
                className="ebs-sr"
                checked={selected !== undefined && sameBank(selected, bank)}
                onChange={() => setChosen(bank)}
              />
              <BankMark initials={bankInitials(bank.name)} color={color} />
              <span className="ebs-bx-who">
                <span className="ebs-bx-name">{bank.name}</span>
                {access ? (
                  <BankLabel color={color}>{t('addBank.choice.connected')}</BankLabel>
                ) : (
                  bank.maximum_consent_validity !== undefined &&
                  days < USUAL_DAYS && <span className="ebs-bx-days">{t('addBank.choice.upTo', { count: days })}</span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
    );
  }
  const listing = banks.read.status === 'ready' && listed.length > 0;
  const access = selected && bankAccess(app.connections, selected, app.now);
  /** The guide reopened goes on without a choice, once an account is linked. */
  const goesOn = app.reopened && linkedBanks(app.connections).length > 0;
  const ready = selected !== undefined && !!app.redirectUrl && canAsk;

  let note: Message;
  if (access) {
    note = accessNote(access, app.guideOpen === true);
  } else if (chosen) {
    note = sentences(
      msg('addBank.choice.authorizations', { bank: chosen.name }),
      msg('addBank.choice.readOnlyDays', { count: consentDays(chosen.maximum_consent_validity) }),
    );
  } else {
    note = sentences(msg('addBank.choice.authorizationsAny'), msg('addBank.choice.readOnly'));
  }

  const viewAccounts = (sessionId: string) => {
    if (app.guideOpen) return app.setFlow({ step: 'accounts', sessionId });
    app.setDialog({ kind: 'bank', sessionId });
    app.setView('overview');
  };

  return (
    <>
      <StepHead
        app={app}
        title={app.guideOpen ? t('guide.titles.bank') : t('addBank.choice.title')}
        intro={msg('addBank.choice.hint')}
      />
      {app.guideOpen && <PendingCard app={app} />}
      <section className="ebs-card ebs-af-card">
        <div className="ebs-af-fields">
          <div className="ebs-col">
            <label className="ebs-label" htmlFor={`${fieldsId}-country`}>
              {t('addBank.choice.country')}
            </label>
            <Select
              value={country ?? null}
              items={options.map((o) => ({ value: o.code, label: o.name }))}
              onValueChange={(value) => {
                if (typeof value === 'string') pickCountry(value);
              }}
              disabled={!options.length}
            >
              <SelectTrigger id={`${fieldsId}-country`} className="ebs-select">
                <SelectValue>
                  {(value: unknown) =>
                    options.find((o) => o.code === value)?.name ?? (
                      <span className="ebs-muted">{t('addBank.choice.chooseCountry')}</span>
                    )
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
                {options.map((o) => (
                  <SelectItem key={o.code} value={o.code}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="ebs-col">
            <label className="ebs-label" htmlFor={`${fieldsId}-search`}>
              {t('addBank.choice.bank')}
            </label>
            <input
              id={`${fieldsId}-search`}
              className="ebs-input"
              type="search"
              placeholder={t('addBank.choice.search')}
              value={query}
              disabled={!listing}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div
          className={`ebs-bx${listing && shown.length ? '' : ' ebs-bx-msg'}${app.configured === false || blocked ? ' ebs-bx-grow' : ''}`}
          aria-busy={loading}
        >
          {content}
        </div>
      </section>
      <p className="ebs-muted ebs-af-note">
        <Sentences wording={note} />
      </p>
      <GuideActions
        locked={app.linking !== undefined}
        onBack={() => (app.guideOpen ? app.openGuide(2) : app.setView('overview'))}
      >
        {goesOn && selected && (
          <button className="ebs-btn" onClick={app.continueFromBank}>
            {t('guide.continue')}
            <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />
          </button>
        )}
        {goesOn && !selected ? (
          <GuideContinue disabled={false} onContinue={app.continueFromBank} />
        ) : access && !access.renew ? (
          <button className="ebs-btn ebs-btn-primary" onClick={() => viewAccounts(access.connection.sessionId)}>
            {t('addBank.choice.viewAccounts')}
          </button>
        ) : access ? (
          <button
            className="ebs-btn ebs-btn-primary"
            disabled={!ready}
            onClick={() => void app.renew(access.connection.sessionId)}
          >
            {t('overview.consent.renew')}
          </button>
        ) : (
          <button
            className="ebs-btn ebs-btn-primary"
            disabled={!ready}
            onClick={() => chosen && void app.connect(chosen)}
          >
            {chosen ? t('addBank.choice.open', { bank: chosen.name }) : t('addBank.choice.openAny')}
            <Icons.ExternalLink aria-hidden="true" />
          </button>
        )}
      </GuideActions>
    </>
  );
}
