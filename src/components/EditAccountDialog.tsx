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
import {
  asShown,
  choiceLost,
  DONT_IMPORT,
  NEW_ACCOUNT,
  sameSettings,
  savedSettings,
  type AccountSettings,
} from '../lib/account-draft';
import {
  accountCurrency,
  accountWithCurrency,
  currencyNote,
  defaultAccountName,
  offeredAccounts,
} from '../lib/accounts';
import { calendarDate, isoDay } from '../lib/formatting';
import { ownStart, readsStart, startRead, type ImportStart, type OwnStarts } from '../lib/import-start';
import { msg } from '../lib/message';
import { absenceHint, sentences } from '../lib/overview';
import { spendingCanTrack } from '../lib/spending-check';
import { AccountFacts } from './AccountFacts';
import { HostDialog, Note, Sentences, Switch } from './ui';

/** What the user changed, not saved yet. A field left out follows what is saved. */
interface Draft {
  target?: string;
  syncEnabled?: boolean;
  /** The name of the Wealthfolio account to create. */
  name?: string;
  /** The import starts set here, each for the Wealthfolio account it was set for, which alone shows it. */
  own?: OwnStarts;
  /** The start of the account chosen, once read: it has none of its own. */
  found?: { date: string; proposal?: ImportStart & { account: string } };
  /** The last start shown that was set here or saved. Left out, the one of the account saved. */
  last?: string;
  /** The start proposed for the account chosen is being read: saving it now would import from no start. */
  looking?: boolean;
}

export function EditAccountDialog({
  app,
  sessionId,
  uid,
  from,
  closing = false,
}: {
  app: BankSync;
  sessionId: string;
  uid: string;
  /** Opened from Manage bank, where closing it goes back. */
  from?: 'bank';
  closing?: boolean;
}) {
  const { t, text } = useI18n();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const account = connection?.accounts.find((a) => a.uid === uid);
  // What was saved when the draft began: the link, the pause and the start change together, never one under the others.
  const [base, setBase] = useState(() => account && savedSettings(account));
  const [kept, setKept] = useState<Draft>({});
  // Another tab changed the account under a draft, which went.
  const [dropped, setDropped] = useState(false);
  const [more, setMore] = useState(false);
  // A save under way: a second one would create a second Wealthfolio account. The ref holds it at once, before
  // React renders the buttons off.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const menuId = useId();
  const hintId = useId();
  const moreId = useId();
  const nameId = useId();
  // Each choice and each typed date outdate the read under way: only the read of the last choice may fill the field.
  const read = useRef(0);
  // A save can end once this editor closes or is gone, after Cancel and a reopen of the same account: it must not
  // close that one, nor open another page. `closeDialog` covers the short moment before React unmounts an editor
  // the hook moved elsewhere.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = !closing;
    return () => {
      shown.current = false;
    };
  }, [closing]);
  if (!connection || !account || !base) return null;

  // Only while the hook still shows this editor; back to Manage bank when it was opened there.
  const close = () => app.closeDialog({ kind: 'account', sessionId, uid, ...(from && { from }) });
  const now = savedSettings(account);
  // Its own save changes the account too: that one is no news, and the dialog stays as it is until it closes.
  const stale = !saving && !asShown(now, base);
  const saved = stale ? now : base;
  if (stale) {
    const target = kept.target ?? base.target;
    const mine: AccountSettings = {
      target,
      syncEnabled: kept.syncEnabled ?? base.syncEnabled,
      importFrom: ownStart(base, kept.own ?? {}, target) ?? kept.found?.date ?? '',
    };
    if (choiceLost(mine, base, now)) setDropped(true);
    setBase(now);
    setKept({});
  }
  const draft: Draft = stale ? {} : kept;
  const linked = saved.target !== '' && saved.target !== DONT_IMPORT;
  const proposedName = defaultAccountName(connection.aspsp.name, account, connection.accounts);
  const options = [
    ...offeredAccounts(app.accounts, linked ? saved.target : undefined).map((a) => ({
      value: a.id,
      label: a.name || t('common.feedsUnnamed'),
    })),
    { value: NEW_ACCOUNT, label: t('editAccount.createCash') },
    { value: DONT_IMPORT, label: t('common.dontImport') },
  ];
  // An account chosen here, then archived in Wealthfolio, is no choice any more: back to what is saved, for good, as
  // restored meanwhile it would be chosen again unseen. The start goes with it, unless one was set for that account.
  const picked = draft.target;
  const lost = picked !== undefined && picked !== saved.target && !options.some((o) => o.value === picked);
  if (lost) setKept((d) => ({ ...d, target: undefined, found: undefined, last: undefined, looking: false }));
  const target = lost || picked === undefined ? saved.target : picked;
  const syncEnabled = draft.syncEnabled ?? saved.syncEnabled;
  const ownDate = ownStart(saved, draft.own ?? {}, target);
  const found = lost || ownDate !== undefined ? undefined : draft.found;
  const importFrom = ownDate ?? found?.date ?? '';
  const name = draft.name ?? proposedName;
  const looking = !lost && draft.looking === true;
  const proposal = found?.proposal;
  const ignoring = target === DONT_IMPORT;
  const creating = target === NEW_ACCOUNT;
  // The Wealthfolio account chosen in the menu, whose Spending tracking the dialog tells.
  const chosen = target && !ignoring && !creating ? target : undefined;
  const warning = app.warningFor(chosen);
  // No warning is no proof of tracking: nothing is said of an account Spending cannot track.
  const canTrack = spendingCanTrack(app.accounts.find((a) => a.id === chosen)?.accountType);
  const absence = absenceHint(account, target);
  const edited = !sameSettings({ target, syncEnabled, importFrom }, saved);
  const ready = target !== '' && !looking && (!creating || name.trim() !== '');

  // What the closed menu shows: "New account" once creating one, else the option chosen. The options keep their
  // own labels, which the bottom sheet lists on a screen of its own.
  const shownValue = (value: unknown) => {
    if (value === NEW_ACCOUNT) return t('editAccount.newAccount');
    const label = options.find((o) => o.value === value)?.label;
    return label ?? <span className="ebs-muted">{t('editAccount.choose')}</span>;
  };

  const choose = async (value: string) => {
    const current = ++read.current;
    const own = draft.own ?? {};
    const lookup = readsStart(saved, own, value);
    const given = value === DONT_IMPORT ? undefined : ownStart(saved, own, value);
    const last = given ?? draft.last ?? ownStart(saved, own, saved.target) ?? '';
    setKept((d) => ({ ...d, target: value, found: undefined, last, looking: lookup }));
    if (!lookup) return;
    const answer = await app.suggestImportStart(value);
    if (current !== read.current || !shown.current) return;
    const { date, proposal } = startRead(answer, last);
    setKept((d) => {
      // No choice any more: nothing is written over what is saved now.
      if (d.target !== value) return d;
      return {
        ...d,
        looking: false,
        found: { date, ...(proposal && { proposal: { ...proposal, account: app.wfAccountName(value) ?? '' } }) },
      };
    });
  };

  const type = (date: string) => {
    read.current++;
    // A typed date is the user's, even one equal to the proposal: this account keeps it.
    setKept((d) => ({ ...d, looking: false, found: undefined, own: { ...d.own, [target]: date }, last: date }));
  };

  // Not saved: a failure keeps the draft; an account changed elsewhere shows as saved, above, with a note; a bank changed in
  // another tab already moved or closed the dialog.
  const store = async () => {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    let stored = false;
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
        saved,
      );
      stored = outcome === 'saved';
      if (outcome === 'changed' && shown.current) {
        // The account may be back by now to what the dialog showed: the change made here goes all the same, and is told.
        setKept({});
        setDropped(true);
      } else if (outcome === 'changed') {
        // Closed meanwhile, the dialog cannot say it.
        const name = accountWithCurrency(account, connection.accounts);
        app.api.toast.warning(text(msg('changedElsewhere.notSaved', { account: name })));
      }
      return stored && shown.current;
    } finally {
      // Once stored, the dialog closes: a second click meanwhile would save again.
      if (!stored) {
        savingRef.current = false;
        if (shown.current) setSaving(false);
      }
    }
  };

  const save = async () => {
    // Nothing to write: what another tab saved since the last read stays.
    if (!edited || (await store())) close();
  };

  // Leaves for Wealthfolio's Spending tracker, saving a change first so the account chosen is not lost: the dialog
  // and Manage bank behind it close, and the user comes back to the overview.
  const openSpending = async () => {
    if (edited && !(await store())) return;
    app.leaveDialog({ kind: 'account', sessionId, uid, ...(from && { from }) });
    void app.openSpending();
  };

  // Leaves for Wealthfolio's accounts. A change not saved stays in the dialog, which is there on return.
  const openAccounts = () => {
    if (!edited) app.leaveDialog({ kind: 'account', sessionId, uid, ...(from && { from }) });
    void app.openAccounts();
  };

  const title = linked ? t('common.editAccount') : t('editAccount.link');

  return (
    <HostDialog closing={closing} keep={edited} onClose={close}>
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
        <AccountFacts account={account} bankAccounts={connection.accounts} />
      </DialogHeader>
      {dropped && (
        <div role="status">
          <Note tone="info">
            <span>{text(sentences(msg('changedElsewhere.account'), msg('changedElsewhere.accountReplaced')))}</span>
          </Note>
        </div>
      )}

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
        {absence && (
          <Note tone="warn">
            <span>
              <Sentences wording={absence} />
            </span>
          </Note>
        )}
        {absence && account.absent === 'archived' && (
          <button className="ebs-btn ebs-btn-sm" style={{ alignSelf: 'flex-start' }} onClick={openAccounts}>
            {t('editAccount.openAccounts')}
          </button>
        )}
        {creating && (
          <>
            <label className="ebs-label" htmlFor={nameId}>
              {t('editAccount.newName')}
            </label>
            <Input id={nameId} value={name} onChange={(e) => setKept((d) => ({ ...d, name: e.target.value }))} />
            <span className="ebs-small ebs-muted">
              {text(
                sentences(
                  msg('editAccount.newCurrency', { currency: accountCurrency(account.currency).code }),
                  currencyNote([account]),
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
                linked ? msg('editAccount.ignoredKept') : undefined,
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
        {chosen && !absence && !warning && canTrack && app.spending && (
          <span className="ebs-small ebs-muted">{t('editAccount.spendingOn')}</span>
        )}
      </div>

      {!ignoring && (
        <>
          <div className="ebs-col">
            <label className="ebs-row" style={{ gap: '0.75rem', flexWrap: 'nowrap' }}>
              <Switch
                on={syncEnabled}
                label={t('common.syncThisAccount')}
                onChange={(on) => setKept((d) => ({ ...d, syncEnabled: on }))}
              />
              {t('common.syncThisAccount')}
            </label>
            {!(chosen && absence) && (
              <span className="ebs-small ebs-muted">
                {syncEnabled ? t('editAccount.syncOn') : t('editAccount.syncPaused')}
              </span>
            )}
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
            {proposal && (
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
