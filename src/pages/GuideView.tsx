import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CheckButton } from '../components/CheckButton';
import { useKeyReplacement } from '../components/credentials-parts';
import { useCredentialsWork } from '../components/credentials-work';
import { GuideActions, GuideContinue } from '../components/GuideActions';
import { GuideApplication } from '../components/GuideApplication';
import { GuideHeader } from '../components/GuideHeader';
import { GuideKey } from '../components/GuideKey';
import { GuideWelcome } from '../components/GuideWelcome';
import { KeySave, useKeyForm } from '../components/KeyForm';
import { Sentences } from '../components/ui';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { msg, type Message } from '../lib/message';
import { sentences } from '../lib/overview';
import { checkReturnAddress } from '../lib/return-address';
import { credentialsState, returnAddressState } from '../lib/settings-page';
import { setupProgress } from '../lib/setup';
import { headerStates, pointsLeft } from '../lib/setup-guide';

/**
 * The setup guide, one step at a time under its header: a welcome while nothing is saved, the application to create,
 * then the key. What the user gave and did not save yet stays from a step to the other, as long as the page lives.
 */
export function GuideView({ app }: { app: BankSync }) {
  const { t, text } = useI18n();
  const id = useId();
  const { guide, redirectUrl, hostRedirectUri: host } = app;

  const { work, answered, check, save, problemFrom } = useCredentialsWork(app);
  const form = useKeyForm({ busy: !!work, onSave: (candidate) => replacement.save(candidate) });
  const replacement = useKeyReplacement(save, form.reset);
  const credentials = credentialsState(app);

  /** The address typed; the saved one shows until then. */
  const [draft, setDraft] = useState<string>();
  /** On a web address without https, the user asked to type another one. */
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState<Message>();
  const [saving, setSaving] = useState(false);
  const locked = saving || !!work;

  const title = useRef<HTMLHeadingElement>(null);
  const shown = useRef(guide);
  /** Set once the user moved: the page then fades in, and nothing moves as it opens. */
  const [first, setFirst] = useState(guide);
  const [moved, setMoved] = useState(false);
  if (first !== guide) {
    setFirst(guide);
    setMoved(true);
  }
  useEffect(() => {
    if (shown.current === guide) return;
    shown.current = guide;
    title.current?.focus();
  }, [guide]);

  const address = returnAddressState({
    redirectUrl,
    hostRedirectUri: host,
    credentials,
    application: app.application,
  });
  const web = address.variant === 'web' && !entering;
  const value = draft ?? (entering && address.saved !== 'other' ? '' : redirectUrl);

  const enter = (next: boolean) => {
    setEntering(next);
    setDraft(undefined);
    setError(undefined);
  };

  /** Says whether the address is saved. */
  const store = async (url: string, options?: { ifNone: boolean }) => {
    setSaving(true);
    const stored = await app.saveRedirectUrl(url, { quiet: true, ...options });
    if (stored) enter(false);
    setSaving(false);
    return stored;
  };

  const continueFromApplication = async () => {
    // On the web, another address saved before stays until the user asks for Wealthfolio's own.
    if (web ? redirectUrl : value.trim() === redirectUrl) {
      enter(false);
      app.continueGuide();
      return;
    }
    if (web && host) {
      if (await store(host, { ifNone: true })) app.continueGuide();
      return;
    }
    const checked = checkReturnAddress(value, host);
    if ('error' in checked) setError(checked.error);
    else if (await store(checked.url)) app.continueGuide();
  };

  let head: { title: string; intro: Message };
  let body: ReactNode;
  let actions: ReactNode;

  if (guide === 'welcome') {
    return (
      <div className="ebs-af ebs-set ebs-guide">
        <div className="ebs-g-wrap">
          <div className={moved ? 'ebs-g-stage moved' : 'ebs-g-stage'}>
            <GuideWelcome title={title} onStart={app.continueGuide} />
          </div>
        </div>
      </div>
    );
  }

  const left = pointsLeft(app);
  const hostBlocked = !!app.apiHost && !app.apiHost.approved;
  const giving = credentials === 'empty' || replacement.replacing;
  const failed =
    guide === 2 &&
    !hostBlocked &&
    (replacement.asked ? replacement.asked.problem !== undefined : giving ? form.failed : left > 0);

  if (guide === 1) {
    head = { title: t('guide.titles.application'), intro: msg('guide.application.intro') };
    body = (
      <GuideApplication
        app={app}
        address={address}
        value={value}
        error={error}
        busy={saving}
        entering={entering}
        onEnter={enter}
        onChange={(next) => {
          setDraft(next);
          setError(undefined);
        }}
        onUse={() => host && void store(host)}
      />
    );
    const missing = !web && !app.redirectUnread && !value.trim();
    const nothingSaved = !redirectUrl && !app.redirectUnread && app.configured === false;
    actions = (
      <GuideActions locked={locked} onBack={nothingSaved ? () => app.setGuide('welcome') : undefined}>
        <GuideContinue
          hint={missing ? { id: `${id}-missing`, text: t('guide.application.needAddress') } : undefined}
          disabled={locked || missing || app.redirectUnread}
          onContinue={() => void continueFromApplication()}
        />
      </GuideActions>
    );
  } else {
    const saved = !giving && credentials !== 'loading' && credentials !== 'unread' && !replacement.asked;
    head = {
      title: t('guide.titles.key'),
      intro: saved
        ? sentences(msg('guide.key.saved'), hostBlocked ? undefined : msg('guide.key.everyLine'))
        : msg('settings.form.intro'),
    };
    body = (
      <GuideKey
        app={app}
        state={credentials}
        form={form}
        replacement={replacement}
        work={work}
        problem={problemFrom('credentials') ?? problemFrom('address')}
        onCheck={(from) => void check(from)}
      />
    );
    let next: ReactNode;
    if (hostBlocked) {
      next = (
        <button className="ebs-btn ebs-btn-primary" onClick={() => void app.openAddons()}>
          {t('overview.failure.openAddons')}
        </button>
      );
    } else if (credentials === 'loading' || credentials === 'unread' || replacement.asked) {
      next = null;
    } else if (giving) {
      next = (
        <KeySave form={form} hintFirst>
          {replacement.replacing && (
            <button className="ebs-btn" disabled={!!work} onClick={replacement.close}>
              {t('settings.form.cancel')}
            </button>
          )}
        </KeySave>
      );
    } else if (credentials === 'unchecked') {
      next = <CheckButton work={work} from="credentials" first primary onCheck={() => void check('credentials')} />;
    } else {
      next = (
        <GuideContinue
          hint={left ? { id: `${id}-left`, text: text(msg('guide.key.pointsLeft', { count: left })) } : undefined}
          disabled={locked || left > 0}
          onContinue={app.continueGuide}
        />
      );
    }
    actions = (
      <GuideActions locked={locked} onBack={() => app.setGuide(1)}>
        {next}
      </GuideActions>
    );
  }

  return (
    <div
      className="ebs-af ebs-set ebs-guide"
      data-busy={work ? '' : undefined}
      data-answered={answered ? '' : undefined}
    >
      <div className="ebs-g-wrap">
        <GuideHeader
          screen={guide}
          states={headerStates({ screen: guide, progress: setupProgress(app), working: !!work, failed })}
          locked={locked}
          onGo={app.setGuide}
        />
        <div key={guide} className={moved ? 'ebs-g-stage moved' : 'ebs-g-stage'}>
          <div className="ebs-g-head">
            <h1 ref={title} tabIndex={-1} className="ebs-focus">
              {head.title}
            </h1>
            <p className="ebs-g-lede">
              <Sentences wording={head.intro} />
            </p>
          </div>
          {body}
          {actions}
          <button className="ebs-link ebs-g-skip" disabled={locked} onClick={() => app.setView('overview')}>
            {t('guide.skip')}
          </button>
        </div>
      </div>
    </div>
  );
}
