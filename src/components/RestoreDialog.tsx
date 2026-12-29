import { DialogDescription, DialogHeader, DialogTitle, useAmountFormatting } from '@wealthfolio/ui';
import type { Restore } from '../hooks/useRestore';
import { useI18n } from '../i18n';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { HostDialog, Sentences } from './ui';

/** Asks before the amount of a linked transfer is restored, as its other side changes in another account too. */
export function RestoreDialog({ restore }: { restore: Restore }) {
  const { t } = useI18n();
  const { formatAmount } = useAmountFormatting();
  const { asked, asking, cancel, confirm } = restore;
  if (!asked) return null;
  const { item, activity, other } = asked;
  const to = formatAmount(Math.abs(item.amount), item.currency);
  const here =
    activity.amount === null
      ? msg('entries.detail.restore.confirm.hereEmpty', { to })
      : msg('entries.detail.restore.confirm.here', { from: formatAmount(activity.amount, activity.currency), to });
  const side = { account: other.accountName, to: formatAmount(other.after, other.currency) };
  const there =
    other.amount === null
      ? msg('entries.detail.restore.confirm.thereEmpty', side)
      : msg('entries.detail.restore.confirm.there', { ...side, from: formatAmount(other.amount, other.currency) });
  return (
    <HostDialog closing={!asking} keep={false} onClose={cancel}>
      <DialogHeader>
        <DialogTitle>{t('entries.detail.restore.confirm.title')}</DialogTitle>
        <DialogDescription>
          <Sentences wording={sentences(here, there)} />
        </DialogDescription>
      </DialogHeader>
      <div className="ebs-row" style={{ justifyContent: 'flex-end' }}>
        <button className="ebs-btn" onClick={cancel}>
          {t('editAccount.cancel')}
        </button>
        <button className="ebs-btn ebs-btn-primary" onClick={confirm}>
          {t('entries.detail.restore.confirm.action')}
        </button>
      </div>
    </HostDialog>
  );
}
