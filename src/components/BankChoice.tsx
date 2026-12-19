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
import { bankInitials, defaultBankColor } from '../lib/bank';
import type { Aspsp } from '../lib/client';
import { consentDays } from '../lib/consent';
import { banksIn, countryOptions, initialCountry } from '../lib/countries';
import { API_HOST } from '../lib/host-approval';
import { msg, type Wording } from '../lib/message';
import { countryName, sentences } from '../lib/overview';
import { BankMark, Sentences } from './ui';

// The consent length every bank allows at least: a shorter one is worth telling before the user picks the bank.
const USUAL_DAYS = 90;

type Read<T> = { status: 'loading' } | { status: 'failed'; error: unknown } | { status: 'ready'; value: T };

/**
 * Reads `load()` whenever `key` changes, and again on `retry()`; nothing while `key` is undefined. Only the read of
 * the latest key and try shows, whichever ends first.
 */
/** The same bank of the list: a bank of the same name may be listed in another country. */
const sameAspsp = (a: Aspsp, b: Aspsp) => a.name === b.name && a.country === b.country;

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
 * match.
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
  const country =
    picked ??
    (codes
      ? initialCountry(
          app.connections,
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
  const chosen = bankPicked && listed.some((b) => sameAspsp(b, bankPicked)) ? bankPicked : undefined;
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
      <button className="ebs-btn ebs-btn-sm" onClick={() => app.setView('settings')}>
        {t('addBank.openSettings')}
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
          return (
            <label key={bank.name} className="ebs-bx-bank">
              <input
                type="radio"
                name={`${fieldsId}-bank`}
                className="ebs-sr"
                checked={chosen !== undefined && sameAspsp(chosen, bank)}
                onChange={() => setChosen(bank)}
              />
              <BankMark initials={bankInitials(bank.name)} color={defaultBankColor(app.connections.length)} />
              <span className="ebs-bx-name">{bank.name}</span>
              {bank.maximum_consent_validity !== undefined && days < USUAL_DAYS && (
                <span className="ebs-bx-days">{t('addBank.choice.upTo', { count: days })}</span>
              )}
            </label>
          );
        })}
      </fieldset>
    );
  }
  const listing = banks.read.status === 'ready' && listed.length > 0;
  const ready = chosen !== undefined && !!app.redirectUrl && canAsk;

  return (
    <>
      <section className="ebs-card ebs-af-card" aria-labelledby={`${fieldsId}-title`}>
        <div className="ebs-col" style={{ gap: '0.25rem' }}>
          <h2 id={`${fieldsId}-title`}>{t('addBank.choice.title')}</h2>
          <p className="ebs-muted">{t('addBank.choice.hint')}</p>
        </div>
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
        <Sentences
          wording={
            chosen
              ? sentences(
                  msg('addBank.choice.authorizations', { bank: chosen.name }),
                  msg('addBank.choice.readOnlyDays', { count: consentDays(chosen.maximum_consent_validity) }),
                )
              : sentences(msg('addBank.choice.authorizationsAny'), msg('addBank.choice.readOnly'))
          }
        />
      </p>
      <div className="ebs-af-actions">
        <button className="ebs-btn" onClick={() => app.setView('overview')}>
          {t('addBank.choice.back')}
        </button>
        <button
          className="ebs-btn ebs-btn-primary"
          disabled={!ready}
          onClick={() => chosen && void app.connect(chosen)}
        >
          {chosen ? t('addBank.choice.open', { bank: chosen.name }) : t('addBank.choice.openAny')}
        </button>
      </div>
    </>
  );
}
