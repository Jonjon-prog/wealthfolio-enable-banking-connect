import { DialogDescription, DialogHeader, DialogTitle } from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountLabel, currencyLabel } from '../lib/accounts';
import { calendarDate } from '../lib/formatting';
import type { ImportStart } from '../lib/import-start';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { accountState } from '../lib/state';
import { DONT_IMPORT, HostDialog, Note, Switch } from './ui';

export function EditAccountDialog({ app, sessionId, uid }: { app: BankSync; sessionId: string; uid: string }) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const account = connection?.accounts.find((a) => a.uid === uid);
  // An account to link starts on the prompt, which is no choice: the user picks an account or "Don't import".
  const initial = !account ? '' : (account.accountId ?? (accountState(account) === 'ignored' ? DONT_IMPORT : ''));
  const [target, setTarget] = useState(initial);
  const [syncEnabled, setSyncEnabled] = useState(account?.syncEnabled !== false);
  const [importFrom, setImportFrom] = useState(account?.importFrom ?? '');
  const ignoredHint = useId();
  // The start proposed for the Wealthfolio account chosen here, which the field holds until the user changes it.
  const [proposal, setProposal] = useState<ImportStart & { account: string }>();
  // Each choice and each typed date outdate the read under way: only the read of the last choice may fill the field.
  const read = useRef(0);
  // A save can end once this editor is gone, after Cancel and a reopen of the same account: it must not close
  // that one. `closeDialog` covers the short moment before React unmounts an editor the hook moved elsewhere.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  if (!connection || !account) return null;

  // Only while the hook still shows this editor.
  const close = () => app.closeDialog({ kind: 'account', sessionId, uid });
  const warning = app.warningFor(account.accountId);
  const others = connection.accounts.length - 1;
  const ignoring = target === DONT_IMPORT;
  const edited =
    target !== initial ||
    (!ignoring && (syncEnabled !== (account.syncEnabled !== false) || importFrom !== (account.importFrom ?? '')));

  const proposed = proposal !== undefined && importFrom === proposal.suggested;

  const choose = async (value: string) => {
    setTarget(value);
    const current = ++read.current;
    setProposal(undefined);
    if (proposed) setImportFrom('');
    // A date saved on this bank account or typed here is the user's: it is never replaced.
    const free = !account.importFrom && (importFrom === '' || proposed);
    if (!free || value === '' || value === 'new' || value === DONT_IMPORT) return;
    const found = await app.suggestImportStart(value);
    if (!found || current !== read.current || !shown.current) return;
    setImportFrom(found.suggested);
    setProposal({ ...found, account: app.wfAccountName(value) ?? '' });
  };

  const type = (value: string) => {
    read.current++;
    // A typed date is the user's, even one equal to the proposal: no later choice replaces it.
    setProposal(undefined);
    setImportFrom(value);
  };

  const save = async () => {
    const outcome = await app.saveAccount(
      sessionId,
      uid,
      ignoring
        ? { ignored: true }
        : { accountId: target || undefined, syncEnabled, importFrom: importFrom || undefined },
    );
    // Not saved: a failure keeps the draft; a bank changed in another tab already moved or closed the dialog.
    if (outcome === 'saved' && shown.current) close();
  };

  return (
    <HostDialog keep={edited} onClose={close}>
      <DialogHeader>
        <DialogTitle>
          {text(msg('editAccount.title', { name: accountLabel(account, connection.accounts) }))}
        </DialogTitle>
        <DialogDescription>
          {t('editAccount.scope', { currency: text(currencyLabel(account.currency)) })}
        </DialogDescription>
      </DialogHeader>

      <label className="ebs-col">
        <span className="ebs-label">{t('editAccount.feeds')}</span>
        <select
          className="ebs-input"
          value={target}
          aria-describedby={ignoring ? ignoredHint : undefined}
          onChange={(e) => void choose(e.target.value)}
        >
          {target === '' && (
            <option value="" disabled>
              {t('addBank.link.placeholder')}
            </option>
          )}
          {app.accounts
            .filter((a) => a.isActive && !a.isArchived)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          <option value="new">{t('editAccount.createCash')}</option>
          <option value={DONT_IMPORT}>{t('common.dontImport')}</option>
        </select>
      </label>
      {ignoring && (
        <span id={ignoredHint} className="ebs-small ebs-muted">
          {text(
            sentences(
              msg('editAccount.ignoredHidden'),
              msg('editAccount.ignoredUnread'),
              account.accountId ? msg('editAccount.ignoredKept') : undefined,
            ),
          )}
        </span>
      )}

      {!ignoring && (
        <>
          {account.accountId && warning && (
            <>
              <Note tone="warn">{text(warning)}</Note>
              <button
                className="ebs-btn ebs-btn-outline"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => void app.openSpending()}
              >
                {t('spending.open')}
              </button>
            </>
          )}
          {account.accountId && !warning && app.spending && <Note tone="ok">{t('editAccount.spendingOn')}</Note>}

          <label className="ebs-row" style={{ gap: '0.75rem' }}>
            <Switch on={syncEnabled} label={t('common.syncThisAccount')} onChange={setSyncEnabled} />
            {t('common.syncThisAccount')}
          </label>
          <label className="ebs-col">
            <span className="ebs-label">{t('editAccount.importFrom')}</span>
            <input
              className="ebs-input"
              type="date"
              aria-label={t('editAccount.importFrom')}
              value={importFrom}
              onChange={(e) => type(e.target.value)}
            />
            <span className="ebs-small ebs-muted">{t('editAccount.importFromHint')}</span>
            {proposed && (
              <span className="ebs-small ebs-muted">
                {text(
                  msg('editAccount.importFromSuggested', {
                    account: proposal.account,
                    count: proposal.count,
                    date: calendarDate(proposal.last),
                  }),
                )}
              </span>
            )}
          </label>
          <span className="ebs-small ebs-muted">{t('editAccount.historyHint')}</span>
        </>
      )}

      <div className="ebs-row ebs-between" style={{ borderTop: '1px solid var(--border)', paddingTop: '1.125rem' }}>
        <div className="ebs-col">
          <span className="ebs-label">{t('editAccount.bank')}</span>
          <span className="ebs-small">
            {connection.aspsp.name}
            {others > 0 ? ` · ${t('editAccount.sharedWith', { count: others })}` : ''}
          </span>
        </div>
        <button className="ebs-btn ebs-btn-outline" onClick={() => app.setDialog({ kind: 'bank', sessionId })}>
          {t('editAccount.manage', { bank: connection.aspsp.name })}
        </button>
      </div>

      <div
        className="ebs-row"
        style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: '1.125rem' }}
      >
        <button className="ebs-btn" onClick={close}>
          {t('editAccount.cancel')}
        </button>
        <button className="ebs-btn ebs-btn-primary" disabled={target === ''} onClick={save}>
          {t('editAccount.save')}
        </button>
      </div>
    </HostDialog>
  );
}
