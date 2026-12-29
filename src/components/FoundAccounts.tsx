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
import { DONT_IMPORT, NEW_ACCOUNT, savedSettings } from '../lib/account-draft';
import {
  accountFacts,
  accountHeading,
  accountNumber,
  accountWithCurrency,
  defaultAccountName,
  currencyNote,
  numbersAlike,
  offeredAccounts,
} from '../lib/accounts';
import { bankInitials, connectionColor } from '../lib/bank';
import { calendarDate, isoDay } from '../lib/formatting';
import { ownStart, readsStart, startRead, type ImportStart, type OwnStarts } from '../lib/import-start';
import { msg } from '../lib/message';
import { absenceHint } from '../lib/overview';
import { linkedBanks } from '../lib/setup-guide';
import { accountState, type Connection, type LinkedAccount } from '../lib/state';
import { AccountFacts } from './AccountFacts';
import { GuideActions, GuideContinue } from './GuideActions';
import { StepHead } from './StepHead';
import { BankMark, Note, Sentences } from './ui';

/** What the user chose for one bank account, not saved yet. */
interface Draft {
  target: string;
  name: string;
  /** The starts set here, each for the Wealthfolio account it was set for, which alone shows it. */
  own: OwnStarts;
  /** The Wealthfolio accounts the user asked to start from a date, which may still be missing. */
  dated: Readonly<Record<string, boolean>>;
  /** The start of the account chosen when none was set here for it: the one read, or the one it had when chosen. */
  found?: { date: string; proposal?: ImportStart & { account: string } };
  /** The last start shown that was set here or saved. Left out, the one of the account saved. */
  last?: string;
  /** The start proposed for the account chosen is being read: linking now would import from no start. */
  looking?: boolean;
}

/** A draft with the start its account shows. */
interface Choice extends Draft {
  importFrom: string;
}

/** By bank account. A field left out follows what is saved. */
type Drafts = Record<string, Partial<Draft>>;

const initialDraft = (connection: Connection, account: LinkedAccount): Draft => ({
  target: savedSettings(account).target,
  name: defaultAccountName(connection.aspsp.name, account, connection.accounts),
  own: {},
  dated: {},
});

/** A choice that links the account: an existing Wealthfolio account or a new one. */
const links = (draft: Draft) => draft.target !== '' && draft.target !== DONT_IMPORT;

/** Whether the account starts from a date, given or still to give, rather than from its full history. */
const starts = (draft: Choice) => draft.dated[draft.target] === true || draft.importFrom !== '';

/** A start asked for without its date: linking now would import the full history. */
const undated = (draft: Choice) => links(draft) && starts(draft) && draft.importFrom === '';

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
  const draftIn = (from: Drafts, bank: Connection, account: LinkedAccount): Choice => {
    const draft = { ...initialDraft(bank, account), ...from[account.uid] };
    const saved = savedSettings(account);
    // A start read for the account chosen gives way to its own only: left out of imports in another tab meanwhile,
    // the bank account holds the former one's without a link.
    const found = draft.own[draft.target] === undefined && draft.target !== saved.target ? draft.found : undefined;
    return { ...draft, found, importFrom: found?.date ?? ownStart(saved, draft.own, draft.target) ?? '' };
  };
  // An account chosen here, then archived in Wealthfolio, is no choice any more: back to what is saved, for good, as
  // restored meanwhile it would be chosen again unseen. The start goes with it, unless one was set for that account.
  const lost = (connection?.accounts ?? []).filter((a) => {
    const target = drafts[a.uid]?.target;
    return (
      target &&
      target !== NEW_ACCOUNT &&
      target !== DONT_IMPORT &&
      !offeredAccounts(app.accounts, a.accountId).some((o) => o.id === target)
    );
  });
  if (lost.length > 0) {
    const left = lost.map((a): [string, Partial<Draft>] => {
      const { target: _gone, found: _start, last: _last, looking: _read, ...rest } = drafts[a.uid];
      return [a.uid, rest];
    });
    setDrafts({ ...drafts, ...Object.fromEntries(left) });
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
  const update = (uid: string, change: (draft: Draft) => Partial<Draft>) =>
    setDrafts((now) => {
      const account = connection.accounts.find((a) => a.uid === uid)!;
      return { ...now, [uid]: { ...now[uid], ...change({ ...initialDraft(connection, account), ...now[uid] }) } };
    });

  const choose = async (account: LinkedAccount, target: string) => {
    const read = (reads.current.get(account.uid) ?? 0) + 1;
    reads.current.set(account.uid, read);
    const saved = savedSettings(account);
    const draft = draftOf(account);
    const looking = readsStart(saved, draft.own, target);
    const given = target === DONT_IMPORT ? undefined : ownStart(saved, draft.own, target);
    // A date erased is still to give: it is no start, and the one saved stays the last.
    const shownAt = (id: string) => {
      const start = ownStart(saved, draft.own, id);
      return start === '' && draft.dated[id] ? undefined : start;
    };
    const last =
      (target === DONT_IMPORT ? undefined : shownAt(target)) ?? draft.last ?? shownAt(saved.target) ?? saved.importFrom;
    // Kept in the draft, as the bank account may be linked elsewhere meanwhile; on that very account, the one saved shows.
    const found = given === undefined ? undefined : { date: given };
    // A first try links a new account under another id, and the next try still needs the start it was given.
    const own = found && target === NEW_ACCOUNT ? { ...draft.own, [target]: found.date } : draft.own;
    update(account.uid, () => ({ target, own, found, last, looking }));
    if (!looking) return;
    const answer = await app.suggestImportStart(target);
    if (reads.current.get(account.uid) !== read || !shown.current) return;
    const { date, proposal } = startRead(answer, last);
    setDrafts((now) => {
      const held = now[account.uid];
      // Archived in Wealthfolio meanwhile, it is no choice any more: nothing is written over what is saved now.
      if (held?.target !== target) return now;
      const found = { date, ...(proposal && { proposal: { ...proposal, account: app.wfAccountName(target) ?? '' } }) };
      return { ...now, [account.uid]: { ...held, looking: false, found } };
    });
  };

  /** The user's own start for the account chosen, or none, over any proposal still being read. */
  const startFrom = (uid: string, target: string, date: string, dated: boolean) => {
    reads.current.set(uid, (reads.current.get(uid) ?? 0) + 1);
    update(uid, (d) => ({
      looking: false,
      found: undefined,
      own: { ...d.own, [target]: date },
      dated: { ...d.dated, [target]: dated },
      last: date === '' && dated ? d.last : date,
    }));
  };

  const accounts = connection.accounts;
  const named = (a: LinkedAccount) => text(accountWithCurrency(a, accounts));
  const optionsFor = (account: LinkedAccount) => [
    ...offeredAccounts(app.accounts, account.accountId).map((a) => ({
      value: a.id,
      label: a.name || t('common.feedsUnnamed'),
    })),
    { value: NEW_ACCOUNT, label: t('editAccount.createCash') },
    { value: DONT_IMPORT, label: t('common.dontImport') },
  ];
  const labelIn = (options: ReturnType<typeof optionsFor>) => (value: unknown) =>
    options.find((o) => o.value === value)?.label ?? <span className="ebs-muted">{t('editAccount.choose')}</span>;
  const ready =
    count > 0 &&
    !linking &&
    accounts.every((a) => {
      const d = draftOf(a);
      return !d.looking && !undated(d) && (d.target !== NEW_ACCOUNT || d.name.trim());
    });

  /** The guide reopened over accounts all settled before, none changed: there is nothing to save. */
  const settled =
    app.reopened &&
    linkedBanks(app.connections).length > 0 &&
    accounts.every((a) => {
      const [saved, d] = [savedSettings(a), draftOf(a)];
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
                ...(d.target === NEW_ACCOUNT && { name: d.name.trim() }),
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
  const currency = currencyNote(accounts);
  const someFull = accounts.map(draftOf).some((d) => links(d) && !starts(d));

  return (
    <>
      <StepHead
        app={app}
        title={t('addBank.found.title', { count: accounts.length, bank: connection.aspsp.name })}
        intro={msg('addBank.found.hint')}
      />
      <section className="ebs-card ebs-af-card">
        {numbersAlike(accounts) && <Note tone="info">{t('addBank.found.alike', { bank: connection.aspsp.name })}</Note>}
        <ul className="ebs-found">
          {accounts.map((account) => {
            const d = draftOf(account);
            const options = optionsFor(account);
            const existing = links(d) && d.target !== NEW_ACCOUNT ? d.target : undefined;
            const warning = app.warningFor(existing, { button: true });
            const absence = absenceHint(account, d.target);
            const described = !!accountFacts(account, accounts, text) || !!accountNumber(account, accounts);
            const linked = links(d);
            const dated = linked && starts(d);
            const proposal = d.found?.proposal;
            const menuId = `${id}-${account.uid}-menu`;
            // Two accounts may share a name: what tells them apart on screen tells them apart when read aloud.
            const whoId = `${id}-${account.uid}-who`;
            const factsId = `${id}-${account.uid}-facts`;
            return (
              <li key={account.uid} className={`ebs-found-row${linked ? ' linked' : ''}`}>
                <div className="ebs-found-who">
                  <BankMark
                    initials={bankInitials(connection.aspsp.name)}
                    color={connectionColor(connection, app.connections.indexOf(connection))}
                  />
                  <div id={whoId}>
                    <strong>{text(accountHeading(account, accounts))}</strong>
                    <AccountFacts id={factsId} account={account} bankAccounts={accounts} />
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
                      aria-describedby={described ? factsId : undefined}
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
                        if (value === 'full' && (dated || d.looking)) startFrom(account.uid, d.target, '', false);
                        // The start being read for the account chosen may still fill the date.
                        if (value === 'from' && !dated) {
                          update(account.uid, (now) => ({ dated: { ...now.dated, [d.target]: true } }));
                        }
                      }}
                      disabled={linking}
                    >
                      <SelectTrigger
                        className="ebs-select"
                        aria-label={t('addBank.found.historyFor', { account: named(account) })}
                        aria-describedby={
                          [described && factsId, !dated && `${id}-history`].filter(Boolean).join(' ') || undefined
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
                        onChange={(date) => startFrom(account.uid, d.target, date ? isoDay(date) : '', true)}
                      />
                    )}
                  </div>
                )}
                {(d.target === NEW_ACCOUNT || absence || proposal || warning) && (
                  <div className="ebs-col ebs-found-more">
                    {absence && (
                      <Note tone="warn">
                        <span>
                          <Sentences wording={absence} />
                        </span>
                      </Note>
                    )}
                    {d.target === NEW_ACCOUNT && (
                      <div className="ebs-col">
                        <label className="ebs-label" htmlFor={`${id}-${account.uid}-name`}>
                          {t('editAccount.newName')}
                        </label>
                        <Input
                          id={`${id}-${account.uid}-name`}
                          value={d.name}
                          disabled={linking}
                          onChange={(e) => update(account.uid, () => ({ name: e.target.value }))}
                        />
                      </div>
                    )}
                    {proposal && (
                      <p className="ebs-small ebs-muted">
                        {text(
                          msg('editAccount.importFromSuggested', {
                            account: proposal.account,
                            count: proposal.count,
                            date: calendarDate(proposal.last),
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
        {currency && <p className="ebs-small ebs-muted ebs-found-hint">{text(currency)}</p>}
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
