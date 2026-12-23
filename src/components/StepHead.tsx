import type { ReactNode } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import type { Wording } from '../lib/message';
import { Sentences } from './ui';

/**
 * The title of a step: the page's own in the setup guide, which gives it the focus as the user moves; under the title
 * of the page on Add a bank and Renew.
 */
export function StepTitle({
  app,
  id,
  role,
  children,
}: {
  app: BankSync;
  id?: string;
  role?: 'status';
  children: ReactNode;
}) {
  const Title = app.guideOpen ? 'h1' : 'h2';
  return (
    <Title id={id} tabIndex={-1} className="ebs-focus">
      {role ? <span role={role}>{children}</span> : children}
    </Title>
  );
}

/** What a step is about, above its card. */
export function StepHead({ app, title, intro }: { app: BankSync; title: string; intro?: Wording }) {
  return (
    <div className="ebs-g-head">
      <StepTitle app={app}>{title}</StepTitle>
      {intro && (
        <p className="ebs-g-lede">
          <Sentences wording={intro} />
        </p>
      )}
    </div>
  );
}
