import { Icons } from '@wealthfolio/ui';
import { useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import type { Message } from '../lib/message';
import { CONTROL_PANEL_URL, hostNavigation, openPage } from '../lib/navigation';
import { CopyField } from './CopyField';
import { Note } from './ui';

/**
 * Opens the Enable Banking Control Panel in the browser. Where Wealthfolio cannot, its address is left to copy,
 * with the host to approve when that is the reason; a page the user declined to open leaves nothing.
 */
export function useControlPanel(app: Pick<BankSync, 'api'>) {
  const [toCopy, setToCopy] = useState(false);
  const [unapproved, setUnapproved] = useState<Message>();
  const open = async () => {
    const outcome = await openPage(hostNavigation(app.api.navigation), CONTROL_PANEL_URL);
    setUnapproved(typeof outcome === 'object' ? outcome.unapproved : undefined);
    setToCopy(outcome === 'manual' || typeof outcome === 'object');
  };
  return { open, toCopy, unapproved };
}

/** `link`: as a link among the words of an alert, whose one filled button is another. */
export function ControlPanelButton({ panel, link }: { panel: ReturnType<typeof useControlPanel>; link?: boolean }) {
  const { t } = useI18n();
  return (
    <button className={link ? 'ebs-link' : 'ebs-btn ebs-btn-sm'} onClick={() => void panel.open()}>
      {t('settings.controlPanel.open')}
      <Icons.ExternalLink aria-hidden="true" />
    </button>
  );
}

/** The Control Panel's address to copy, once Wealthfolio could not open it. */
export function ControlPanelFallback({
  app,
  panel,
}: {
  app: Pick<BankSync, 'api'>;
  panel: ReturnType<typeof useControlPanel>;
}) {
  const { t, text } = useI18n();
  if (!panel.toCopy) return null;
  return (
    <div className="ebs-col" style={{ gap: '0.5rem' }}>
      {panel.unapproved && <Note tone="warn">{text(panel.unapproved)}</Note>}
      <span>{t('settings.controlPanel.manual')}</span>
      <CopyField
        value={CONTROL_PANEL_URL}
        label={t('settings.controlPanel.label')}
        blocked={t('settings.returnAddress.copyBlocked')}
        toast={app.api.toast}
      />
    </div>
  );
}
