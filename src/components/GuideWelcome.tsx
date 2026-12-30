import { Icons } from '@wealthfolio/ui';
import { AppWindow, Download, KeyRound, Landmark, Plug } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { msg } from '../lib/message';
import { Sentences } from './ui';

const Node = ({ icon, name, sub, safe }: { icon: ReactNode; name: string; sub: string; safe?: boolean }) => (
  <span className={safe ? 'ebs-gw-node safe' : 'ebs-gw-node'}>
    <span className="ebs-gw-bub">{icon}</span>
    <strong>{name}</strong>
    <span className="ebs-gw-sub">{sub}</span>
  </span>
);

const Wire = () => (
  <span className="ebs-gw-wire">
    <i />
    <i />
  </span>
);

/**
 * What the addon does and the four steps ahead. `again`: the setup is over, so how long it takes is no longer said.
 */
export function GuideWelcome({ again, onStart }: { again: boolean; onStart: () => void }) {
  const { t } = useI18n();
  const steps = [
    { icon: <AppWindow />, name: t('guide.welcome.application'), text: msg('guide.welcome.applicationText') },
    { icon: <KeyRound />, name: t('guide.welcome.key'), text: msg('guide.welcome.keyText') },
    { icon: <Landmark />, name: t('guide.welcome.bank'), text: msg('guide.welcome.bankText') },
    { icon: <Download />, name: t('guide.welcome.import'), text: msg('guide.welcome.importText') },
  ];
  return (
    <>
      <div className="ebs-gw-head">
        <span className="ebs-badge ebs-ok ebs-gw-ro">
          <Icons.Eye aria-hidden="true" />
          {t('guide.welcome.readOnly')}
        </span>
        <h1 tabIndex={-1} className="ebs-focus">
          {t('guide.welcome.title')}
        </h1>
        <p className="ebs-g-lede">
          <Sentences wording={msg('guide.welcome.text')} />
        </p>
      </div>
      <div className="ebs-gw-flow" role="img" aria-label={t('guide.welcome.diagram')}>
        <Node icon={<Landmark />} name={t('guide.welcome.yourBank')} sub={t('guide.welcome.readOnly')} />
        <Wire />
        <Node icon={<Plug />} name="Enable Banking" sub={t('guide.welcome.ownAccess')} />
        <Wire />
        <Node icon={<Icons.ShieldCheck />} name="Wealthfolio" sub={t('guide.welcome.staysHere')} safe />
      </div>
      <section className="ebs-panel ebs-lcard">
        <div className="ebs-lrow">
          <h2 className="ebs-lgrow">{t('guide.welcome.steps')}</h2>
          {!again && (
            <span className="ebs-gw-time ebs-muted">
              <Icons.Clock aria-hidden="true" />
              {t('guide.welcome.duration')}
            </span>
          )}
        </div>
        <ol className="ebs-gw-steps">
          {steps.map(({ icon, name, text }) => (
            <li key={name} className="ebs-lrow">
              <span className="ebs-bub" aria-hidden="true">
                {icon}
              </span>
              <span className="ebs-lgrow">
                <strong>{name}</strong> <Sentences wording={text} />
              </span>
            </li>
          ))}
        </ol>
      </section>
      <button className="ebs-btn ebs-btn-primary ebs-gw-start" onClick={onStart}>
        {t('guide.welcome.start')}
        <Icons.ArrowRight className="ebs-flip" aria-hidden="true" />
      </button>
    </>
  );
}
