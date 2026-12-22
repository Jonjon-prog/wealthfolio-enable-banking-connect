import type { AddonContext } from '@wealthfolio/addon-sdk';
import { OpenDialog } from '../components/OpenDialog';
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

  return (
    <div className={app.view === 'entries' ? 'ebs' : 'ebs ebs-flush'} lang={language}>
      <style>{STYLES}</style>
      {app.view === 'opening' && <OpeningView />}
      {app.view === 'guide' && <GuideView app={app} />}
      {app.view === 'overview' && <OverviewView app={app} />}
      {(app.view === 'add' || app.view === 'renew') && <AddBankView app={app} />}
      {app.view === 'entries' && <EntriesView app={app} />}
      {app.view === 'settings' && <SettingsView app={app} />}
      <OpenDialog app={app} />
    </div>
  );
}
