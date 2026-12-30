import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BankSteps, leaveSteps } from '../components/BankSteps';
import { CheckButton } from '../components/CheckButton';
import { useKeyReplacement } from '../components/credentials-parts';
import { useCredentialsWork } from '../components/credentials-work';
import { GuideActions, GuideContinue } from '../components/GuideActions';
import { GuideApplication } from '../components/GuideApplication';
import { GuideHeader } from '../components/GuideHeader';
import { GuideImport } from '../components/GuideImport';
import { GuideKey } from '../components/GuideKey';
import { GuideWelcome } from '../components/GuideWelcome';
import { KeySave, useKeyForm } from '../components/KeyForm';
import { StepHead } from '../components/StepHead';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { waitOf } from '../lib/bank-flow';
import { importOver, leftToImport } from '../lib/first-import';
import { msg, type Message } from '../lib/message';
import { sentences } from '../lib/overview';
import { checkReturnAddress } from '../lib/return-address';
import { credentialsState, returnAddressState } from '../lib/settings-page';
import { setupProgress } from '../lib/setup';
import {
  accountsChip,
  backToWelcome,
  headerStates,
  linkedBanks,
  pointsLeft,
  type GuideScreen,
} from '../lib/setup-guide';

/**
 * The setup guide, one step at a time under its header: a welcome while nothing is saved or as the guide opens from
 * Settings, the application to create, the key, the bank, whose steps are those of Add a bank, then the import. What
 * the user gave for the first two and did not save yet stays from a step to the other, as long as the page lives.
 * `onFinish`: every account is imported, and the user ends the guide, which the end screen then covers.
 */
export function GuideView({ app, covered, onFinish }: { app: BankSync; covered: boolean; onFinish: () => void }) {
  const { t, text } = useI18n();
  const id = useId();
  const { flow, redirectUrl, hostRedirectUri: host } = app;
  const guide: GuideScreen = app.view === 'guide' ? app.guide : 3;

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
  const imported = guide === 4 && app.firstImport?.stage === 'over' ? app.firstImport.lines : undefined;
  const importing = guide === 4 && app.firstImport?.stage === 'running';
  /** Every account is imported: the setup is over, with nothing to go back to. */
  const over = !!imported && importOver(imported);
  const locked = saving || !!work || app.linking !== undefined || app.resuming || importing || over;
  /** The accounts the found accounts on screen would link. */
  const [chosen, setChosen] = useState<number>();
  /** The bank whose accounts were on screen last. */
  const [reviewed, setReviewed] = useState<string>();

  const stage = useRef<HTMLDivElement>(null);
  const refused = flow.step === 'signIn' && app.authStatus === 'refused';
  const session = flow.step === 'accounts' ? flow.sessionId : undefined;
  /** What is on screen: the bank's step has several screens, and the accounts found start afresh on a new session. */
  const place =
    guide === 3
      ? `3 ${refused ? 'refused' : flow.step} ${session ?? ''}`
      : guide === 4
        ? `4 ${importing ? 'running' : imported ? 'over' : 'ready'}`
        : guide;
  const shown = useRef(place);
  /** Set once the user moved: the page then fades in, and nothing moves as it opens. */
  const [first, setFirst] = useState(guide);
  const [moved, setMoved] = useState(false);
  if (first !== guide) {
    setFirst(guide);
    setMoved(true);
  }
  if (session && session !== reviewed) setReviewed(session);
  useEffect(() => {
    if (shown.current === place) return;
    shown.current = place;
    // The import may end while the user is elsewhere in Wealthfolio, whose focus is not ours to take. Every other
    // screen comes from a click here, or from the bank's answer the user waits for.
    if (guide === 4 && !document.hasFocus()) return;
    stage.current?.querySelector('h1')?.focus();
  }, [place, guide]);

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

  /** Once an account is imported, Finish leads to the overview instead. The welcome of a first setup only leads on. */
  const skippable =
    guide === 'welcome' ? app.fromSettings : !importing && !imported?.some((l) => l.progress.state === 'done');
  const leave = skippable && (
    <button className="ebs-link ebs-g-skip" disabled={locked} onClick={() => leaveSteps(app)}>
      {app.reopened ? t('guide.leave') : t('guide.skip')}
    </button>
  );

  let head: { title: string; intro: Message } | undefined;
  let body: ReactNode;
  let actions: ReactNode;

  if (guide === 'welcome') {
    return (
      <div className="ebs-af ebs-set ebs-guide">
        <div className="ebs-g-wrap">
          <div ref={stage} className={moved ? 'ebs-g-stage moved' : 'ebs-g-stage'}>
            <GuideWelcome again={app.reopened} onStart={app.continueGuide} />
            {leave}
          </div>
        </div>
      </div>
    );
  }

  const left = pointsLeft(app);
  const hostBlocked = !!app.apiHost && !app.apiHost.approved;
  const giving = credentials === 'empty' || replacement.replacing;
  const keyFailed =
    !hostBlocked && (replacement.asked ? replacement.asked.problem !== undefined : giving ? form.failed : left > 0);
  const bankFailed = refused || flow.step === 'spent' || flow.step === 'notSaved';
  const bankWaits =
    flow.step === 'connecting' ||
    (flow.step === 'signIn' &&
      !refused &&
      !!app.authBank &&
      waitOf({
        bank: app.authBank,
        shown: app.authShown,
        status: app.authStatus,
        link: app.authUrl,
        mode: app.authMode,
      }).waiting);
  const progress = setupProgress(app);
  const linked = linkedBanks(app.connections);
  /** A sign-in not over yet: its link and its field to paste show nowhere else. */
  const signingIn = flow.step === 'connecting' || (flow.step === 'signIn' && !refused);
  /** Back to the accounts just linked, or to those of the last bank once theirs is gone; to a sign-in under way first. */
  const reviewAccounts = () => {
    if (signingIn) return app.openGuide(3);
    const bank = linked.find((c) => c.sessionId === reviewed) ?? linked.at(-1);
    if (bank) app.setFlow({ step: 'accounts', sessionId: bank.sessionId });
    app.openGuide(3);
  };
  /** Back from the import. Once the guide is reopened, to the banks, unless the user came by the accounts of one. */
  const backFromImport = () => {
    if (!app.reopened || signingIn || linked.some((c) => c.sessionId === reviewed)) return reviewAccounts();
    app.setFlow({ step: 'choose' });
    app.openGuide(3);
  };
  const toImport = leftToImport(app.connections, app.starts);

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
    actions = (
      <GuideActions locked={locked} onBack={backToWelcome(app) ? () => app.openGuide('welcome') : undefined}>
        <GuideContinue
          hint={missing ? { id: `${id}-missing`, text: t('guide.application.needAddress') } : undefined}
          disabled={locked || missing || app.redirectUnread}
          onContinue={() => void continueFromApplication()}
        />
      </GuideActions>
    );
  } else if (guide === 2) {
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
      <GuideActions locked={locked} onBack={() => app.openGuide(1)}>
        {next}
      </GuideActions>
    );
  } else if (guide === 3) {
    body = <BankSteps app={app} onChosen={setChosen} />;
  } else {
    body = <GuideImport app={app} onBack={backFromImport} onFinish={onFinish} />;
  }

  return (
    <div
      className="ebs-af ebs-set ebs-guide"
      inert={covered}
      data-busy={work ? '' : undefined}
      data-answered={answered ? '' : undefined}
    >
      <div className="ebs-g-wrap">
        <GuideHeader
          screen={guide}
          states={headerStates({
            screen: guide,
            progress,
            working: !!work || (guide === 3 && bankWaits) || importing,
            failed: guide === 2 ? keyFailed : guide === 3 ? bankFailed : !!imported,
            over,
            importing: app.firstImport !== undefined,
            unread: app.savedUnread,
            left: app.reopened ? toImport.ready + toImport.paused > 0 : undefined,
          })}
          accounts={accountsChip({ screen: guide, linked: progress.linkedAccounts, chosen, held: signingIn })}
          locked={locked}
          onGo={app.openGuide}
          onAccounts={reviewAccounts}
        />
        <div ref={stage} key={guide} className={moved ? 'ebs-g-stage moved' : 'ebs-g-stage'}>
          {head && <StepHead app={app} title={head.title} intro={head.intro} />}
          {body}
          {actions}
          {leave}
        </div>
      </div>
    </div>
  );
}
