import { DialogDescription, DialogHeader, DialogTitle } from '@wealthfolio/ui';
import { useState } from 'react';
import { useI18n } from '../i18n';
import { msg } from '../lib/message';
import { HostDialog, Sentences } from './ui';

/** The way back into the setup guide, at the bottom of Settings: it asks first when something given there would be lost. */
export function ReopenGuide({
  unsaved,
  disabled,
  onOpen,
}: {
  unsaved: boolean;
  /** A check or a save is under way: its answer would land on another page. */
  disabled: boolean;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const stay = () => setAsking(false);
  return (
    <footer className="ebs-set-foot">
      <button className="ebs-link" disabled={disabled} onClick={() => (unsaved ? setAsking(true) : onOpen())}>
        {t('settings.guide.open')}
      </button>
      <p>
        <Sentences wording={msg('settings.guide.text')} />
      </p>
      {asking && (
        <HostDialog keep={false} onClose={stay}>
          <DialogHeader>
            <DialogTitle>{t('settings.guide.unsaved.title')}</DialogTitle>
            <DialogDescription>{t('settings.guide.unsaved.text')}</DialogDescription>
          </DialogHeader>
          <div className="ebs-row" style={{ justifyContent: 'flex-end' }}>
            <button className="ebs-btn" onClick={stay}>
              {t('settings.guide.unsaved.stay')}
            </button>
            <button className="ebs-btn ebs-btn-primary" onClick={onOpen}>
              {t('settings.guide.unsaved.open')}
            </button>
          </div>
        </HostDialog>
      )}
    </footer>
  );
}
