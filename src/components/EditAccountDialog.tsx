import {
  DatePickerInput,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@wealthfolio/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import { useI18n } from '../i18n';
import { accountCurrency, accountWithCurrency, defaultAccountName, offeredAccounts } from '../lib/accounts';
import { calendarDate, isoDay } from '../lib/formatting';
import type { ImportStart } from '../lib/import-start';
import { msg } from '../lib/message';
import { sentences } from '../lib/overview';
import { accountState } from '../lib/state';
import { DONT_IMPORT, HostDialog, Note, Switch } from './ui';

/** The choice of the menu that creates a Wealthfolio account on save: never a Wealthfolio id, a UUID. */
const NEW = 'new';

export function EditAccountDialog({
  app,
  sessionId,
  uid,
  from,
}: {
  app: BankSync;
  sessionId: string;
  uid: string;
  /** Opened from Manage bank, where closing it goes back. */
  from?: 'bank';
}) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const account = connection?.accounts.find((a) => a.uid === uid);
  // An account to link starts on the prompt, which is no choice: the user picks an account or "Don't import".
  const initial = !account ? '' : (account.accountId ?? (accountState(account) === 'ignored' ? DONT_IMPORT : ''));
  const [picked, setTarget] = useState(initial);
  const [syncEnabled, setSyncEnabled] = useState(account?.syncEnabled !== false);
  const [start, setImportFrom] = useState(account?.importFrom ?? '');
  const [name, setName] = useState(() =>
    connection && account ? defaultAccountName(connection.aspsp.name, account) : '',
  );
  const [more, setMore] = useState(false);
  // A save under way: a second one would create a second Wealthfolio account. The ref holds it at once, before
  // React renders the buttons off.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const menuId = useId();
  const hintId = useId();
  const moreId = useId();
  const nameId = useId();
  // The start proposed for the Wealthfolio account `target`, which the field holds while it is chosen, until the user
  // types one.
  const [proposal, setProposal] = useState<ImportStart & { target: string; account: string }>();
  // The account whose start to propose is being read: saving it now would import from no start.
  const [lookedUp, setLookedUp] = useState<string>();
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

  // Only while the hook still shows this editor; back to Manage bank when it was opened there.
  const close = () => app.closeDialog({ kind: 'account', sessionId, uid, ...(from && { from }) });
  const linked = accountState(account) === 'linked';
  const options = [
    ...offeredAccounts(app.accounts, account.accountId).map((a) => ({
      value: a.id,
      label: a.name || t('common.feedsUnnamed'),
    })),
    { value: NEW, label: t('editAccount.createCash') },
    { value: DONT_IMPORT, label: t('common.dontImport') },
  ];
  // An account chosen here, then archived in Wealthfolio, is no choice any more: back to what is saved, without the
  // start proposed for it.
  const target = picked === '' || picked === initial || options.some((o) => o.value === picked) ? picked : initial;
  // For good: restored in Wealthfolio meanwhile, it would be chosen again unseen.
  if (target !== picked) setTarget(target);
  const proposed = start === '' && proposal?.target === target ? proposal : undefined;
  const importFrom = proposed?.suggested ?? start;
  const looking = lookedUp !== undefined && lookedUp === target;
  const ignoring = target === DONT_IMPORT;
  const creating = target === NEW;
  // The Wealthfolio account chosen in the menu, whose Spending tracking the dialog tells.
  const chosen = target && !ignoring && !creating ? target : undefined;
  const warning = app.warningFor(chosen);
  const edited =
    target !== initial ||
    (creating && name !== defaultAccountName(connection.aspsp.name, account)) ||
    (!ignoring && (syncEnabled !== (account.syncEnabled !== false) || importFrom !== (account.importFrom ?? '')));
  const ready = target !== '' && !looking && (!creating || name.trim() !== '');

  // What the closed menu shows: "New account" once creating one, else the option chosen. The options keep their
  // own labels, which the bottom sheet lists on a screen of its own.
  const shownValue = (value: unknown) => {
    if (value === NEW) return t('editAccount.newAccount');
    const label = options.find((o) => o.value === value)?.label;
    return label ?? <span className="ebs-muted">{t('editAccount.choose')}</span>;
  };

  const choose = async (value: string) => {
    setTarget(value);
    const current = ++read.current;
    setProposal(undefined);
    // A date saved on this bank account or typed here is the user's: it is never replaced.
    const free = !account.importFrom && start === '';
    const lookup = free && value !== '' && value !== NEW && value !== DONT_IMPORT;
    setLookedUp(lookup ? value : undefined);
    if (!lookup) return;
    const found = await app.suggestImportStart(value);
    if (current !== read.current || !shown.current) return;
    setLookedUp(undefined);
    if (!found || found === 'unread') return;
    setProposal({ ...found, target: value, account: app.wfAccountName(value) ?? '' });
  };

  const type = (value: string) => {
    read.current++;
    setLookedUp(undefined);
    // A typed date is the user's, even one equal to the proposal: no later choice replaces it.
    setProposal(undefined);
    setImportFrom(value);
  };

  // Not saved: a failure keeps the draft; a bank changed in another tab already moved or closed the dialog.
  const store = async () => {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    try {
      const outcome = await app.saveAccount(
        sessionId,
        uid,
        ignoring
          ? { ignored: true }
          : {
              accountId: target || undefined,
              syncEnabled,
              importFrom: importFrom || undefined,
              ...(creating && { name: name.trim() }),
            },
      );
      return outcome === 'saved' && shown.current;
    } finally {
      savingRef.current = false;
      if (shown.current) setSaving(false);
    }
  };

  const save = async () => {
    if (await store()) close();
  };

  // Leaves for Wealthfolio's Spending tracker, saving a change first so the account chosen is not lost: the dialog
  // and Manage bank behind it close, and the user comes back to the overview.
  const openSpending = async () => {
    if (edited && !(await store())) return;
    app.leaveDialog({ kind: 'account', sessionId, uid, ...(from && { from }) });
    void app.openSpending();
  };

  const title = linked ? t('common.editAccount') : t('editAccount.link');

  return (
    <HostDialog keep={edited} onClose={close}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {text(
            sentences(
              msg('editAccount.at', {
                account: accountWithCurrency(account, connection.accounts),
                bank: connection.aspsp.name,
              }),
              msg('editAccount.applies'),
            ),
          )}
        </DialogDescription>
      </DialogHeader>

      <div className="ebs-col">
        <label className="ebs-label" htmlFor={menuId}>
          {t('editAccount.feeds')}
        </label>
        <Select
          value={target === '' ? null : target}
          items={options}
          onValueChange={(value) => {
            // The menu goes back by itself to what is saved once its option is gone: that is no choice of the user.
            if (typeof value === 'string' && value !== target) void choose(value);
          }}
        >
          <SelectTrigger id={menuId} className="ebs-select" aria-describedby={ignoring ? hintId : undefined}>
            <SelectValue>{shownValue}</SelectValue>
          </SelectTrigger>
          <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {creating && (
          <>
            <label className="ebs-label" htmlFor={nameId}>
              {t('editAccount.newName')}
            </label>
            <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} />
            <span className="ebs-small ebs-muted">
              {text(
                sentences(
                  msg('editAccount.newCurrency', { currency: accountCurrency(account.currency).code }),
                  msg('editAccount.newSpending'),
                ),
              )}
            </span>
          </>
        )}
        {ignoring && (
          <span id={hintId} className="ebs-small ebs-muted">
            {text(
              sentences(
                msg('editAccount.ignoredHidden'),
                msg('editAccount.ignoredUnread'),
                account.accountId ? msg('editAccount.ignoredKept') : undefined,
              ),
            )}
          </span>
        )}
        {chosen && warning && (
          <>
            <Note tone="warn">{text(warning)}</Note>
            <button
              className="ebs-btn ebs-btn-sm"
              style={{ alignSelf: 'flex-start' }}
              disabled={saving || (edited && looking)}
              onClick={openSpending}
            >
              {edited ? t('spending.saveAndOpen') : t('spending.open')}
            </button>
          </>
        )}
        {chosen && !warning && app.spending && (
          <span className="ebs-small ebs-muted">{t('editAccount.spendingOn')}</span>
        )}
      </div>

      {!ignoring && (
        <>
          <div className="ebs-col">
            <label className="ebs-row" style={{ gap: '0.75rem', flexWrap: 'nowrap' }}>
              <Switch on={syncEnabled} label={t('common.syncThisAccount')} onChange={setSyncEnabled} />
              {t('common.syncThisAccount')}
            </label>
            <span className="ebs-small ebs-muted">
              {syncEnabled ? t('editAccount.syncOn') : t('editAccount.syncPaused')}
            </span>
          </div>
          <div className="ebs-col">
            <span className="ebs-label">{t('editAccount.importFromShort')}</span>
            <DatePickerInput
              aria-label={t('editAccount.importFrom')}
              value={importFrom || undefined}
              name="importFrom"
              onChange={(date) => type(date ? isoDay(date) : '')}
            />
            <span className="ebs-small ebs-muted">{t('editAccount.importFromHint')}</span>
            {proposed && (
              <span className="ebs-small ebs-muted">
                {text(
                  msg('editAccount.importFromSuggested', {
                    account: proposed.account,
                    count: proposed.count,
                    date: calendarDate(proposed.last),
                  }),
                )}
              </span>
            )}
          </div>
        </>
      )}

      <div className="ebs-col" style={{ alignItems: 'flex-start' }}>
        <button
          className="ebs-link"
          aria-expanded={more}
          aria-controls={more ? moreId : undefined}
          onClick={() => setMore(!more)}
        >
          {more ? t('editAccount.less') : t('editAccount.more')}
        </button>
        {more && (
          <span id={moreId} className="ebs-small ebs-muted">
            {text(sentences(msg('editAccount.moreDate'), msg('editAccount.moreNoDate'), msg('editAccount.moreMove')))}
          </span>
        )}
      </div>

      <div
        className="ebs-row"
        style={{ justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: '1.125rem' }}
      >
        <button className="ebs-btn" onClick={close}>
          {t('editAccount.cancel')}
        </button>
        <button className="ebs-btn ebs-btn-primary" disabled={!ready || saving} onClick={save}>
          {linked || ignoring ? t('editAccount.save') : t('editAccount.link')}
        </button>
      </div>
    </HostDialog>
  );
}
