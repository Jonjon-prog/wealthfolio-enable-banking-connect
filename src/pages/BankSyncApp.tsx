import type { AddonContext } from '@wealthfolio/addon-sdk';
import { useRef } from 'react';
import { OpenDialog } from '../components/OpenDialog';
import { useSetupEnd } from '../components/SetupEnd';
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
  const banking = app.view === 'add' || app.view === 'renew';
  // Over the bank's answer read on load, nothing shows either until the guide is known open or not.
  const opening = app.view === 'opening' || app.guideOpen === undefined;

  return (
    <div ref={root} className={app.view === 'entries' ? 'ebs' : 'ebs ebs-flush'} lang={language}>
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
