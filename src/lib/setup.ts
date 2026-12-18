import type { CheckedApplication } from './credentials';
import { accountState, type Connection, type LinkedAccount } from './state';

export type SetupStep = 1 | 2 | 3 | 4;
export type StepStatus = 'done' | 'current' | 'upcoming';
export type ConnectReason = 'noCredentials' | 'notChecked' | 'undeclared' | 'inactive';
export type BankReason = 'noBank' | 'noAccounts' | 'toLink';

export interface SetupInput {
  configured?: boolean;
  application: CheckedApplication | undefined;
  redirectUrl: string;
  connections: Connection[];
}

export interface SetupProgress {
  mode: 'guide' | 'daily';
  /** The first step not done, `undefined` once all four are. */
  current: SetupStep | undefined;
  steps: {
    1: { status: StepStatus };
    2: { status: StepStatus; reason?: ConnectReason };
    3: { status: StepStatus; reason?: BankReason };
    4: { status: StepStatus };
  };
  linkedAccounts: number;
}

/** Exact comparison, as Enable Banking does. An unchecked application or an empty address is never undeclared. */
export function redirectUndeclared(application: CheckedApplication | undefined, redirectUrl: string): boolean {
  return !!application && !!redirectUrl && !application.redirectUrls.includes(redirectUrl);
}

function connectReason(input: SetupInput): ConnectReason | undefined {
  const { configured, application, redirectUrl } = input;
  if (!configured) return 'noCredentials';
  if (!application) return 'notChecked';
  if (!redirectUrl || redirectUndeclared(application, redirectUrl)) return 'undeclared';
  if (!application.active) return 'inactive';
  return undefined;
}

function bankReason(connections: Connection[], linked: number): BankReason | undefined {
  if (linked > 0) return undefined;
  if (connections.length === 0) return 'noBank';
  return connections.some((c) => c.accounts.length > 0) ? 'toLink' : 'noAccounts';
}

const isLinked = (a: LinkedAccount) => accountState(a) === 'linked';
const isSynced = (a: LinkedAccount) => a.lastSyncedAt !== undefined || a.lastSyncedOn !== undefined;

/** Where the user stands in the setup guide, from what is saved. Step 4 done ends the guide whatever steps 1 to 3 say. */
export function setupProgress(input: SetupInput): SetupProgress {
  const linkedList = input.connections.flatMap((c) => c.accounts).filter(isLinked);
  const linkedAccounts = linkedList.length;

  const reason2 = connectReason(input);
  const reason3 = bankReason(input.connections, linkedAccounts);
  const done: Record<SetupStep, boolean> = {
    1: !!input.redirectUrl,
    2: reason2 === undefined,
    3: reason3 === undefined,
    4: linkedList.some(isSynced),
  };

  const current = ([1, 2, 3, 4] as const).find((n) => !done[n]);
  const status = (n: SetupStep): StepStatus => (done[n] ? 'done' : n === current ? 'current' : 'upcoming');

  return {
    mode: done[4] ? 'daily' : 'guide',
    current,
    steps: {
      1: { status: status(1) },
      2: { status: status(2), ...(reason2 && { reason: reason2 }) },
      3: { status: status(3), ...(reason3 && { reason: reason3 }) },
      4: { status: status(4) },
    },
    linkedAccounts,
  };
}
