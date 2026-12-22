import { useEffect, useState } from 'react';
import type { BankSync } from '../hooks/useBankSync';
import type { Wording } from '../lib/message';
import type { CredentialsWork } from './CheckButton';

/** Longer than the last mark takes to come back. */
const ANSWERED_MS = 650;

/** The page's calls to Enable Banking about the credentials, one at a time, whichever part of the page asks. */
export function useCredentialsWork(app: Pick<BankSync, 'checkSavedCredentials' | 'saveCredentials'>) {
  const [work, setWork] = useState<CredentialsWork>();
  /** Why the last check got no verdict, for the part that asked. */
  const [failed, setFailed] = useState<{ from: CredentialsWork; problem: Wording }>();
  /** Set for a moment by each answer: the marks and the alerts then confirm it, and nothing moves otherwise. */
  const [answered, setAnswered] = useState<object>();
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setAnswered(undefined), ANSWERED_MS);
    return () => clearTimeout(timer);
  }, [answered]);

  const run = async <T>(from: CredentialsWork, call: () => Promise<T>) => {
    setWork(from);
    setFailed(undefined);
    setAnswered(undefined);
    try {
      return await call();
    } finally {
      setWork(undefined);
      setAnswered({});
    }
  };

  return {
    work,
    answered: answered !== undefined,
    check: async (from: CredentialsWork) => {
      const outcome = await run(from, app.checkSavedCredentials);
      if (typeof outcome === 'object') setFailed({ from, problem: outcome.problem });
    },
    save: ((candidate, confirmed) =>
      run('save', () => app.saveCredentials(candidate, confirmed))) satisfies BankSync['saveCredentials'],
    problemFrom: (from: CredentialsWork) => (failed?.from === from ? failed.problem : undefined),
  };
}
