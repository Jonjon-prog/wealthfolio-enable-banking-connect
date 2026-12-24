import { Icons } from '@wealthfolio/ui';
import { AppWindow, Download, KeyRound, Landmark, Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import type { SetupStep } from '../lib/setup';
import {
  headerMotion,
  headerWires,
  type AccountsChip,
  type HeaderMotion,
  type HeaderView,
  type Points,
  type StepState,
  type Wire,
} from '../lib/setup-guide';

const STEPS = [1, 2, 3, 4] as const;

const sameView = (a: HeaderView, b: HeaderView) =>
  a.screen === b.screen && STEPS.every((n) => a.states[n] === b.states[n]);

/** What the state of a step shows on its icon, which tells it without its color. */
function Sign({ state }: { state: StepState }) {
  if (state === 'done') return <Icons.Check className="ebs-gh-ok" />;
  if (state === 'redo') return <Icons.AlertTriangle className="ebs-gh-warn" />;
  if (state === 'fail') return <Icons.X className="ebs-gh-bad" />;
  if (state === 'wait') return <Icons.Spinner className="ebs-spin" />;
  return null;
}

const Dots = ({ points, late }: { points: Points | undefined; late: boolean }) =>
  points && (
    <span className={`ebs-gh-dots ${points}${late ? ' late' : ''}`}>
      <i />
      <i />
    </span>
  );

const Segment = ({ wire, run }: { wire: Wire; run: boolean }) => (
  <span className={`ebs-gh-seg ${wire}${run ? ' run' : ''}`} />
);

/**
 * The four steps, each with its state, on the wire that joins the application, the bank and Wealthfolio, the key
 * halfway, the accounts to feed after the bank. A step done or to fix is a way back to it, and the accounts linked to
 * where they were. Going on to a later step confirms the one just done; nothing else moves but the points on the wire,
 * and the accounts as they come and change number.
 */
export function GuideHeader({
  screen,
  states,
  accounts,
  locked,
  onGo,
  onAccounts,
}: HeaderView & {
  accounts: AccountsChip | undefined;
  /** Something is being saved or checked: no way out until it ends. */
  locked: boolean;
  onGo: (screen: SetupStep) => void;
  onAccounts: () => void;
}) {
  const { t } = useI18n();
  const view: HeaderView = { screen, states };
  const [seen, setSeen] = useState(view);
  const [motion, setMotion] = useState<HeaderMotion>();
  if (!sameView(seen, view)) {
    setSeen(view);
    // A change on the same step shows at once, but for the last one: what the last move still plays would delay it.
    setMotion(headerMotion(seen, view));
  }
  const wires = headerWires(states);

  const names: Record<SetupStep, string> = {
    1: t('guide.names.application'),
    2: t('guide.names.key'),
    3: t('guide.names.bank'),
    4: t('guide.names.import'),
  };
  const titles: Record<SetupStep, string> = {
    1: t('guide.titles.application'),
    2: t('guide.titles.key'),
    3: t('guide.titles.bank'),
    4: t('guide.titles.import'),
  };
  const words: Record<StepState, string> = {
    todo: t('guide.states.todo'),
    current: t('guide.states.current'),
    wait: t('guide.states.wait'),
    done: t('guide.states.done'),
    redo: t('guide.states.redo'),
    fail: t('guide.states.fail'),
  };

  const step = (n: SetupStep, icon: ReactNode) => {
    const state = states[n];
    // The import, once done, ends the guide: there is nothing to go back to.
    const reachable = n !== 4 && n !== screen && ['done', 'redo', 'fail'].includes(state);
    const played = `${motion?.done.includes(n) ? ' just-done' : ''}${motion?.lit.includes(n) ? ' just-lit' : ''}`;
    const sign = <Sign state={state} />;
    return (
      <button
        className={`${n === 2 ? 'ebs-gh-chip' : 'ebs-gh-node'} ${state}${played}`}
        aria-label={t('guide.step', { number: n, step: titles[n], state: words[state] })}
        aria-current={n === screen ? 'step' : undefined}
        disabled={!reachable || locked}
        onClick={() => onGo(n)}
      >
        {n === 2 ? (
          <>
            {icon}
            <span className="ebs-gh-t">{names[n]}</span>
            <span className="ebs-gh-sign">{sign}</span>
          </>
        ) : (
          <>
            <span className="ebs-gh-bub">
              {icon}
              <span className="ebs-gh-badge">{sign}</span>
            </span>
            <span className="ebs-gh-name">{names[n]}</span>
          </>
        )}
      </button>
    );
  };

  return (
    <nav className={motion?.over ? 'ebs-gh over' : 'ebs-gh'} aria-label={t('guide.label')}>
      {step(1, <AppWindow aria-hidden="true" />)}
      <span className="ebs-gh-wire">
        <Segment wire={wires.key} run={!!motion?.run.includes('key')} />
        {step(2, <KeyRound aria-hidden="true" />)}
        <Segment wire={wires.bank} run={!!motion?.run.includes('bank')} />
        <Dots points={wires.first} late={!!motion} />
      </span>
      {step(3, <Landmark aria-hidden="true" />)}
      <span className="ebs-gh-wire">
        <Segment wire={wires.import} run={!!motion?.run.includes('import')} />
        <button
          className={`ebs-gh-chip ebs-gh-acc${accounts ? (accounts.done ? ' done' : ' chosen') : ' gone'}${accounts?.done && motion?.done.includes(3) ? ' just-done' : ''}`}
          aria-hidden={accounts ? undefined : true}
          aria-label={
            accounts &&
            (accounts.done
              ? t('guide.accounts.linked', { count: accounts.count })
              : t('guide.accounts.chosen', { count: accounts.count }))
          }
          disabled={!accounts?.done || accounts.held || locked}
          onClick={onAccounts}
        >
          <Wallet aria-hidden="true" />
          <span key={accounts?.count} className="ebs-gh-n">
            {accounts?.count}
          </span>
          <span className="ebs-gh-sign">{accounts?.done && <Sign state="done" />}</span>
        </button>
        <Segment wire={wires.import} run={!!motion?.run.includes('import')} />
        <Dots points={wires.second} late={!!motion} />
      </span>
      {step(4, <Download aria-hidden="true" />)}
    </nav>
  );
}
