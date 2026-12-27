import { Icons } from '@wealthfolio/ui';
import type { ReactNode } from 'react';
import type { Wording } from '../lib/message';
import { Sentences } from './ui';

/**
 * What needs the user in a card: a title, why, then what to do. `calm`: nothing does. `boxed`: inside a form, rather
 * than across a card.
 */
export function AlertBox({
  tone,
  title,
  text,
  role = 'alert',
  boxed = false,
  actions,
  children,
}: {
  tone: 'warn' | 'bad' | 'calm';
  title: string;
  text?: Wording;
  role?: 'alert' | 'status';
  boxed?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const Icon = tone === 'bad' ? Icons.XCircle : tone === 'calm' ? Icons.Info : Icons.AlertTriangle;
  return (
    <div className={`ebs-lctl ${tone}${boxed ? ' boxed' : ''}`}>
      <div className="ebs-lctl-m" role={role}>
        <Icon aria-hidden="true" />
        <div className="ebs-col">
          <strong>{title}</strong>
          {text !== undefined && (
            <span>
              <Sentences wording={text} />
            </span>
          )}
          {children}
        </div>
      </div>
      {actions && <div className="ebs-lctl-a">{actions}</div>}
    </div>
  );
}
