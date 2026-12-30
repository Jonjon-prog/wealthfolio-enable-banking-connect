import type { AddonContext } from '@wealthfolio/addon-sdk';
import { useEffect, useRef } from 'react';
import { OpenDialog } from '../components/OpenDialog';
import { useSetupEnd } from '../components/SetupEnd';
import { toTop } from '../components/to-top';
import { useBankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { STYLES } from '../styles';
import { AddBankView } from './AddBankView';
import { EntriesView } from './EntriesView';
import { GuideView } from './GuideView';
import { OpeningView } from './OpeningView';
import { OverviewView } from './OverviewView';
import { SettingsView } from './SettingsView';

export function BankSyncApp({ ctx, search, visit }: { ctx: AddonContext; search: string; visit?: unknown }) {
  const app = useBankSync(ctx, search, visit);
  const { language } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const end = useSetupEnd(app, visit, root);
  const { reopened, view } = app;
  // The end of the guide gives the focus itself, once its screen is gone.
  const ending = end.view.covered || end.view.calm;
  const last = useRef({ view, reopened, ending });
  // Every page scrolls in the same document, so one would open where the page before it was left.
  useEffect(() => {
    const before = last.current;
    last.current = { view, reopened, ending };
    if (before.view !== view) toTop(root.current);
    if (ending || before.ending) return;
    // The link to the guide is at the bottom of Settings, and the way out at the bottom of each step.
    if (!(before.view === 'settings' && app.guideOpen) && !(before.reopened && !reopened)) return;
    toTop(root.current);
    if (document.hasFocus()) root.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, [view, reopened, ending, app.guideOpen]);
  const banking = app.view === 'add' || app.view === 'renew';
  // Over the bank's answer read on load, nothing shows either until the guide is known open or not.
  const opening = app.view === 'opening' || app.guideOpen === undefined;

  return (
    <div ref={root} className="ebs ebs-flush" lang={language}>
      <style>{STYLES}</style>
      {opening && <OpeningView />}
      {!opening && (app.view === 'guide' || (banking && app.guideOpen)) && (
        <GuideView app={app} covered={end.view.covered} onFinish={end.start} />
      )}
      {!opening && app.view === 'overview' && <OverviewView app={app} end={end.view} />}
      {!opening && banking && !app.guideOpen && <AddBankView app={app} />}
      {app.view === 'entries' && <EntriesView app={app} />}
      {app.view === 'settings' && <SettingsView app={app} />}
      <OpenDialog app={app} />
      {end.screen}
    </div>
  );
}
