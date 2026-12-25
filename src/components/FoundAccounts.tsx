import {
  DatePickerInput,
  Icons,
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
import { accountWithCurrency, defaultAccountName, maskIban, numbersUnnamed, offeredAccounts } from '../lib/accounts';
import { bankInitials, connectionColor } from '../lib/bank';
import { calendarDate, isoDay } from '../lib/formatting';
import type { ImportStart } from '../lib/import-start';
import { msg } from '../lib/message';
import { linkedBanks } from '../lib/setup-guide';
import { accountState, type Connection, type LinkedAccount } from '../lib/state';
import { GuideActions, GuideContinue } from './GuideActions';
import { StepHead } from './StepHead';
import { BankMark, DONT_IMPORT, Note } from './ui';

/** The choice of the menu that creates a Wealthfolio account: never a Wealthfolio id, a UUID. */
const NEW = 'new';

/**
 * What the user chose for one bank account, not saved yet. `typed`: the date is the user's, which no later choice
 * replaces; `kept`: it is the one saved, the user's too unless it is the start proposed for the account linked, which
 * another account outdates; `proposal`: the start proposed for the Wealthfolio account chosen, which the date holds
 * until then; `dated`: the user asked for a start, whose date may still be missing.
 */
interface Draft {
  target: string;
  name: string;
  importFrom: string;
  typed: boolean;
  kept: boolean;
  dated?: boolean;
  proposal?: ImportStart & { account: string };
  /** The start proposed for the account chosen is being read: linking now would import from no start. */
  looking?: boolean;
}

/** By bank account. A field left out follows what is saved. */
type Drafts = Record<string, Partial<Draft>>;

const initialDraft = (connection: Connection, account: LinkedAccount): Draft => ({
  target: account.accountId ?? (accountState(account) === 'ignored' ? DONT_IMPORT : ''),
  name: defaultAccountName(connection.aspsp.name, account),
  importFrom: account.importFrom ?? '',
  typed: false,
  kept: account.importFrom !== undefined,
});

/** A choice that links the account: an existing Wealthfolio account or a new one. */
const links = (draft: Draft) => draft.target !== '' && draft.target !== DONT_IMPORT;

/** Whether the account starts from a date, given or still to give, rather than from its full history. */
const starts = (draft: Draft) => draft.dated === true || draft.importFrom !== '';

/** A start asked for without its date: linking now would import the full history. */
const undated = (draft: Draft) => links(draft) && starts(draft) && draft.importFrom === '';

/**
 * The accounts a new bank sent, each with the Wealthfolio account it is to feed, a new one, or none. Nothing is
 * saved before the filled button: then each choice is saved in turn, and the bank syncs, but in the setup guide, whose
 * import comes next. A guide reopened goes on without saving while every account is as it was. Back keeps the bank, its accounts to link. `onChosen`: told how many accounts would be linked.
 */
export function FoundAccounts({
  app,
  sessionId,
  onChosen,
}: {
  app: BankSync;
  sessionId: string;
  onChosen?: (count: number | undefined) => void;
}) {
  const { t, text } = useI18n();
  const id = useId();
  const connection = app.connections.find((c) => c.sessionId === sessionId);
  const [drafts, setDrafts] = useState<Drafts>({});
  // A save under way: a second click would save again. The ref holds it at once, before React renders the button off.
  const [saving, setLinking] = useState(false);
  // The hook's too: another tab may renew the bank meanwhile, which starts this screen afresh on its new session.
  const linking = saving || app.linking !== undefined;
  const linkingRef = useRef(false);
  // Each choice outdates the proposal read for that account before it.
  const reads = useRef(new Map<string, number>());
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  // What is saved, under what the user chose or typed.
  const draftIn = (from: Drafts, bank: Connection, account: LinkedAccount): Draft => ({
    ...initialDraft(bank, account),
    ...from[account.uid],
  });
  // An account chosen here, then archived in Wealthfolio, is no choice any more: back to what is saved, for good, as
  // restored meanwhile it would be chosen again unseen. What the user typed stays, as for any other choice.
  const lost = (connection?.accounts ?? []).filter((a) => {
    const target = drafts[a.uid]?.target;
    return (
      target &&
      target !== NEW &&
      target !== DONT_IMPORT &&
      !offeredAccounts(app.accounts, a.accountId).some((o) => o.id === target)
    );
  });
  if (lost.length > 0) {
    const typedIn = lost.map((a): [string, Partial<Draft>] => {
      const { name, typed, dated, importFrom } = drafts[a.uid];
      return [a.uid, { name, dated, ...(typed && { typed, kept: false, importFrom }) }];
    });
    setDrafts({ ...drafts, ...Object.fromEntries(typedIn) });
  }
  const count = connection
    ? connection.accounts.filter((a) => links(draftIn(drafts, connection, a))).length
    : undefined;
  useEffect(() => {
    onChosen?.(count);
    return () => onChosen?.(undefined);
  }, [count, onChosen]);
  if (!connection || count === undefined) return null;

  const draftOf = (account: LinkedAccount) => draftIn(drafts, connection, account);
  const update = (uid: string, change: (draft: Draft) => Draft) =>
    setDrafts((now) => {
      const account = connection.accounts.find((a) => a.uid === uid)!;
      return { ...now, [uid]: change(draftIn(now, connection, account)) };
    });

  const choose = async (account: LinkedAccount, target: string) => {
    const read = (reads.current.get(account.uid) ?? 0) + 1;
    reads.current.set(account.uid, read);
    const { typed, kept } = draftOf(account);
    const former = kept ? account.accountId : undefined;
    const looking =
      !typed &&
      (kept ? former !== undefined && former !== target : target !== NEW) &&
      target !== '' &&
      target !== DONT_IMPORT;
    update(account.uid, (d) => ({
      ...d,
      target,
      proposal: undefined,
      importFrom: d.typed || d.kept ? d.importFrom : '',
      looking,
    }));
    if (!looking) return;
    const [found, before] = await Promise.all([
      // A new account holds nothing yet.
      target === NEW ? undefined : app.suggestImportStart(target),
      former === undefined ? undefined : app.suggestImportStart(former),
    ]);
    if (reads.current.get(account.uid) !== read || !shown.current) return;
    // Read or not, a saved start is dropped only once known to come from the former account, with one to replace it.
    const unread = found === 'unread' || before === 'unread';
    const users = kept && (unread || before?.suggested !== account.importFrom);
    setDrafts((now) => {
      const draft = now[account.uid];
      // Archived in Wealthfolio meanwhile, it is no choice any more: nothing is written over what is saved now.
      if (draft?.target !== target) return now;
      return {
        ...now,
        [account.uid]: {
          ...draft,
          looking: false,
          ...(!users && { kept: false, importFrom: '' }),
          ...(!users &&
            found &&
            found !== 'unread' && {
              importFrom: found.suggested,
              proposal: { ...found, account: app.wfAccountName(target) ?? '' },
            }),
        },
      };
    });
  };

  /**
   * The user's own start, or none, over any proposal still being read. Only a date outlives the choice of another
   * account: one that holds transactions still has its start proposed after the full history of this one.
   */
  const startFrom = (uid: string, importFrom: string, dated: boolean) => {
    reads.current.set(uid, (reads.current.get(uid) ?? 0) + 1);
    update(uid, (d) => ({ ...d, typed: importFrom !== '', kept: false, looking: false, importFrom, dated }));
  };

  const accounts = connection.accounts;
  const named = (a: LinkedAccount) => text(accountWithCurrency(a, accounts));
  const optionsFor = (account: LinkedAccount) => [
    ...offeredAccounts(app.accounts, account.accountId).map((a) => ({
      value: a.id,
      label: a.name || t('common.feedsUnnamed'),
    })),
    { value: NEW, label: t('editAccount.createCash') },
    { value: DONT_IMPORT, label: t('common.dontImport') },
  ];
  const labelIn = (options: ReturnType<typeof optionsFor>) => (value: unknown) =>
    options.find((o) => o.value === value)?.label ?? <span className="ebs-muted">{t('editAccount.choose')}</span>;
  const ready =
    count > 0 &&
    !linking &&
    accounts.every((a) => {
      const d = draftOf(a);
      return !d.looking && !undated(d) && (d.target !== NEW || d.name.trim());
    });

  /** The guide reopened over accounts all settled before, none changed: there is nothing to save. */
  const settled =
    app.reopened &&
    linkedBanks(app.connections).length > 0 &&
    accounts.every((a) => {
      const [saved, d] = [initialDraft(connection, a), draftOf(a)];
      return (
        accountState(a) !== 'toLink' && d.target === saved.target && d.importFrom === saved.importFrom && !undated(d)
      );
    });

  const link = async () => {
    if (linkingRef.current) return;
    linkingRef.current = true;
    setLinking(true);
    try {
      await app.linkAccounts(
        sessionId,
        accounts.flatMap((a): Array<{ uid: string; patch: Parameters<BankSync['saveAccount']>[2] }> => {
          const d = draftOf(a);
          if (d.target === '') return [];
          if (d.target === DONT_IMPORT) return [{ uid: a.uid, patch: { ignored: true } }];
          return [
            {
              uid: a.uid,
              patch: {
                accountId: d.target,
                importFrom: d.importFrom || undefined,
                ...(d.target === NEW && { name: d.name.trim() }),
              },
            },
          ];
        }),
      );
    } finally {
      linkingRef.current = false;
      if (shown.current) setLinking(false);
    }
  };

  const histories = [
    { value: 'full', label: t('addBank.found.fullHistory') },
    { value: 'from', label: t('addBank.found.startingFrom') },
  ];
  const someFull = accounts.map(draftOf).some((d) => links(d) && !starts(d));

  return (
    <>
      <StepHead
        app={app}
        title={t('addBank.found.title', { count: accounts.length, bank: connection.aspsp.name })}
        intro={msg('addBank.found.hint')}
      />
      <section className="ebs-card ebs-af-card">
        {numbersUnnamed(accounts) && (
          <Note tone="info">{t('addBank.found.unnamed', { bank: connection.aspsp.name })}</Note>
        )}
        <ul className="ebs-found">
          {accounts.map((account) => {
            const d = draftOf(account);
            const options = optionsFor(account);
            const existing = links(d) && d.target !== NEW ? d.target : undefined;
            const warning = app.warningFor(existing, { button: true });
            const iban = maskIban(account.iban);
            const linked = links(d);
            const dated = linked && starts(d);
            const proposed = d.proposal !== undefined && d.importFrom === d.proposal.suggested;
            const menuId = `${id}-${account.uid}-menu`;
            // Two accounts may share a name: what tells them apart on screen tells them apart when read aloud.
            const whoId = `${id}-${account.uid}-who`;
            const ibanId = `${id}-${account.uid}-iban`;
            return (
              <li key={account.uid} className={`ebs-found-row${linked ? ' linked' : ''}`}>
                <div className="ebs-found-who">
                  <BankMark
                    initials={bankInitials(connection.aspsp.name)}
                    color={connectionColor(connection, app.connections.indexOf(connection))}
                  />
                  <div id={whoId}>
                    <strong>{named(account)}</strong>
                    {iban && (
                      <span id={ibanId} className="ebs-mono ebs-muted">
                        {iban}
                      </span>
                    )}
                  </div>
                </div>
                <div className="ebs-col ebs-found-menu">
                  <span className="ebs-label" aria-hidden="true">
                    {t('addBank.found.menu')}
                  </span>
                  <Select
                    value={d.target === '' ? null : d.target}
                    items={options}
                    onValueChange={(value) => {
                      // As in the account dialog: the menu goes back by itself to what is saved.
                      if (typeof value === 'string' && value !== d.target) void choose(account, value);
                    }}
                    disabled={linking}
                  >
                    <SelectTrigger
                      id={menuId}
                      className="ebs-select"
                      aria-label={t('addBank.found.menuFor', { account: named(account) })}
                      aria-describedby={iban ? ibanId : undefined}
                    >
                      <SelectValue>{labelIn(options)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
                      {options.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {linked && (
                  <div className="ebs-col ebs-found-date">
                    <span className="ebs-label" aria-hidden="true">
                      {t('addBank.found.history')}
                    </span>
                    <Select
                      value={dated ? 'from' : 'full'}
                      items={histories}
                      onValueChange={(value) => {
                        if (value === 'full' && (dated || d.looking)) startFrom(account.uid, '', false);
                        // The start being read for the account chosen may still fill the date.
                        if (value === 'from' && !dated) update(account.uid, (now) => ({ ...now, dated: true }));
                      }}
                      disabled={linking}
                    >
                      <SelectTrigger
                        className="ebs-select"
                        aria-label={t('addBank.found.historyFor', { account: named(account) })}
                        aria-describedby={
                          [iban && ibanId, !dated && `${id}-history`].filter(Boolean).join(' ') || undefined
                        }
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="ebs-menu" alignItemWithTrigger={false} align="start">
                        {histories.map((o) => (
                          <SelectItem key={o.value} value={o.value}>
                            {o.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {dated && (
                      <DatePickerInput
                        aria-label={t('editAccount.importFrom')}
                        aria-describedby={whoId}
                        value={d.importFrom || undefined}
                        name={`importFrom-${account.uid}`}
                        disabled={linking}
                        onChange={(date) => startFrom(account.uid, date ? isoDay(date) : '', true)}
                      />
                    )}
                  </div>
                )}
                {(d.target === NEW || proposed || warning) && (
                  <div className="ebs-col ebs-found-more">
                    {d.target === NEW && (
                      <div className="ebs-col">
                        <label className="ebs-label" htmlFor={`${id}-${account.uid}-name`}>
                          {t('editAccount.newName')}
                        </label>
                        <Input
                          id={`${id}-${account.uid}-name`}
                          value={d.name}
                          disabled={linking}
                          onChange={(e) => update(account.uid, (now) => ({ ...now, name: e.target.value }))}
                        />
                      </div>
                    )}
                    {proposed && (
                      <p className="ebs-small ebs-muted">
                        {text(
                          msg('editAccount.importFromSuggested', {
                            account: d.proposal!.account,
                            count: d.proposal!.count,
                            date: calendarDate(d.proposal!.last),
                          }),
                        )}
                      </p>
                    )}
                    {warning && (
                      <div className="ebs-col" style={{ alignItems: 'flex-start' }}>
                        <Note tone="warn">{text(warning)}</Note>
                        <button
                          className="ebs-btn ebs-btn-sm"
                          aria-label={t('overview.account.openSpending', { account: named(account) })}
                          onClick={() => void app.openSpending()}
                        >
                          {t('spending.open')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {someFull && (
          <p id={`${id}-history`} className="ebs-small ebs-muted ebs-found-hint">
            {t('addBank.found.historyHint')}
          </p>
        )}
      </section>
      <GuideActions
        locked={linking}
        onBack={() => (app.guideOpen ? app.setFlow({ step: 'choose' }) : app.leaveFoundAccounts(sessionId))}
      >
        {count === 0 && !settled && (
          <span id={`${id}-none`} className="ebs-small ebs-muted">
            {t('addBank.found.atLeastOne')}
          </span>
        )}
        {settled ? (
          <GuideContinue
            disabled={linking || accounts.some((a) => draftOf(a).looking)}
            onContinue={app.continueFromBank}
          />
        ) : (
          <button
            className="ebs-btn ebs-btn-primary"
            disabled={!ready}
            aria-describedby={count === 0 ? `${id}-none` : undefined}
            onClick={() => void link()}
          >
            {app.guideOpen ? t('guide.bank.link', { count }) : t('addBank.found.link', { count })}
            {app.guideOpen && <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />}
          </button>
        )}
      </GuideActions>
    </>
  );
}
