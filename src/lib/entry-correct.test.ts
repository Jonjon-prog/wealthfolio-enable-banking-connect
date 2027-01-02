import type { ActivityUpdate } from '@wealthfolio/addon-sdk';
import { describe, expect, it, vi } from 'vitest';
import { foreign, wealthfolio } from '../test-utils/wealthfolio';
import { inAccountTurn } from './account-turn';
import type { BankTransaction } from './bank-transaction';
import {
  correctAlone,
  erasesSplit,
  linkOf,
  needsLink,
  offerOf,
  restoreFailure,
  restoreProblem,
  type CorrectDeps,
  type HostActivity,
  type OtherSide,
} from './entry-correct';
import type { EntryItem } from './entry-list';
import { formatEnglish, type Message } from './message';
import { toEntryRows } from './entries';
import { identify } from './record-id';
import type { LinkedAccount } from './state';
import { syncConnection } from './sync';

const RAW: BankTransaction = {
  entry_reference: 'A',
  transaction_amount: { amount: '12.00', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  booking_date: '2026-12-10',
  remittance_information: ['TEXT'],
};
const ACTIVITY = {
  id: 'act-1',
  accountId: 'wf-1',
  accountName: 'Main',
  activityType: 'WITHDRAWAL',
  amount: '15',
  currency: 'EUR',
  date: '2026-12-10T12:00:00+00:00',
  assetId: '',
  comment: 'My note',
  description: 'TEXT',
} as unknown as HostActivity;
const activity = (more: Partial<HostActivity> = {}) => ({ ...ACTIVITY, ...more }) as HostActivity;
const item = (more: Partial<HostActivity> = {}, own: Partial<EntryItem> = {}) =>
  ({
    key: 'k',
    accountUid: 'u1',
    accountId: 'wf-1',
    amount: -12,
    currency: 'EUR',
    date: '2026-12-10',
    remittance: 'TEXT',
    counterparty: '',
    raw: RAW,
    given: [RAW],
    activity: activity(more),
    ...own,
  }) as unknown as EntryItem;

const INTERNAL = { flow: { is_external: false } };
const LEG = { activityType: 'TRANSFER_OUT', sourceGroupId: 'g1', metadata: INTERNAL } as Partial<HostActivity>;
const other = (more: Partial<HostActivity> = {}) =>
  activity({ id: 'act-2', accountId: 'wf-2', accountName: 'Savings', ...LEG, activityType: 'TRANSFER_IN', ...more });
const SIDE: OtherSide = {
  id: 'act-2',
  accountId: 'wf-2',
  accountName: 'Savings',
  currency: 'EUR',
  amount: '15',
  after: 12,
};

describe('offerOf: whether the amount of the bank can be restored', () => {
  it('offers it for an amount that is no longer the bank’s, and for nothing else that changed', () => {
    expect(offerOf(item())).toEqual({ state: 'ready' });
    expect(offerOf(item({ amount: null }))).toEqual({ state: 'ready' });
    expect(offerOf(item({ amount: '12.00' }))).toBeUndefined();
    expect(offerOf(item({ amount: '12', date: '2026-12-08T12:00:00+00:00' }))).toBeUndefined();
    expect(offerOf(item({}, { activity: undefined }))).toBeUndefined();
  });

  it('offers it in another currency, even with the same number', () => {
    expect(offerOf(item({ currency: 'USD' }))).toEqual({ state: 'ready' });
    expect(offerOf(item({ currency: 'USD', amount: '12' }))).toEqual({ state: 'ready' });
  });

  it('never puts no currency, nor one badly written, in the place of the one the user gave', () => {
    for (const currency of ['XXX', 'eur']) {
      expect(offerOf(item({ currency: 'EUR' }, { currency }))).toBeUndefined();
      expect(offerOf(item({ currency }, { currency }))).toEqual({ state: 'ready' });
    }
  });

  it('offers nothing on a transfer that may be linked in another currency, which Wealthfolio refuses to change', () => {
    const transfer = item({ ...LEG, currency: 'USD' });
    expect(needsLink(transfer)).toBe(false);
    expect(offerOf(transfer)).toBeUndefined();
    expect(offerOf(transfer, { state: 'linked', other: SIDE })).toBeUndefined();
    expect(offerOf(item({ activityType: 'TRANSFER_OUT', currency: 'USD' }))).toEqual({ state: 'ready' });
  });

  it.each(['DEPOSIT', 'WITHDRAWAL', 'TRANSFER_IN', 'TRANSFER_OUT', 'CREDIT', 'FEE', 'TAX', 'INTEREST'])(
    'offers it on the type %s, corrected on purpose or not',
    (activityType) => expect(offerOf(item({ activityType } as Partial<HostActivity>))).toEqual({ state: 'ready' }),
  );

  it('offers nothing on a trade, a conversion, nor what moves a security', () => {
    for (const activityType of ['BUY', 'SELL', 'ADJUSTMENT', 'SPLIT']) {
      expect(offerOf(item({ activityType } as Partial<HostActivity>))).toBeUndefined();
    }
    expect(offerOf(item({ activityType: 'TRANSFER_IN', assetId: 'sec-1' }))).toBeUndefined();
    expect(offerOf(item({ assetId: 'CASH:EUR' }))).toEqual({ state: 'ready' });
  });

  it('is off while Wealthfolio could not be read again', () => {
    expect(offerOf(item({}, { outdated: true }))).toEqual({ state: 'unread' });
    expect(offerOf(item(LEG), { state: 'unread' })).toEqual({ state: 'unread' });
  });

  it('waits for the other side of a transfer that may be linked, and gives it', () => {
    expect(needsLink(item(LEG))).toBe(true);
    expect(needsLink(item({ ...LEG, amount: '12' }))).toBe(false);
    expect(needsLink(item({ ...LEG, sourceGroupId: ' ' }))).toBe(false);
    // A group on another type links nothing.
    expect(needsLink(item({ sourceGroupId: 'g1' }))).toBe(false);
    expect(offerOf(item(LEG))).toBeUndefined();
    expect(offerOf(item(LEG), { state: 'linked', other: SIDE })).toEqual({ state: 'ready', other: SIDE });
    expect(offerOf(item(LEG), { state: 'unclear' })).toEqual({ state: 'unclear' });
  });
});

describe('erasesSplit', () => {
  it('is so once the number changes, never for the currency alone', () => {
    expect(erasesSplit(item())).toBe(true);
    expect(erasesSplit(item({ amount: null }))).toBe(true);
    expect(erasesSplit(item({ currency: 'USD' }))).toBe(true);
    expect(erasesSplit(item({ currency: 'USD', amount: '-12.00' }))).toBe(false);
  });
});

describe('linkOf: the other side of a linked transfer', () => {
  const mine = activity(LEG);
  const link = (...all: HostActivity[]) => linkOf(all[0], all, 12);

  it('finds it by the group, and gives the amount Wealthfolio will write there', () => {
    expect(link(mine, activity({ id: 'x' }), other())).toEqual({ state: 'linked', other: SIDE });
  });

  it('gives the amount in proportion in another currency', () => {
    expect(link(mine, other({ currency: 'USD', amount: '16.50' }))).toMatchObject({
      state: 'linked',
      other: { currency: 'USD', amount: '16.50', after: 13.2 },
    });
    for (const amount of [null, '0']) {
      expect(link(mine, other({ currency: 'USD', amount }))).toEqual({ state: 'unclear' });
    }
    expect(link({ ...mine, amount: null }, other({ currency: 'USD' }))).toEqual({ state: 'unclear' });
    // One currency needs no proportion.
    expect(link({ ...mine, amount: null }, other({ amount: null }))).toMatchObject({ state: 'linked' });
  });

  it('reads the mark of a linked transfer as Wealthfolio does, as an object or as text', () => {
    const marks: Array<Partial<HostActivity>> = [
      { metadata: { transfer: { source: 'wealthfolio' } } },
      { metadata: JSON.stringify(INTERNAL) as never },
    ];
    for (const mark of marks) expect(link(mine, other(mark))).toMatchObject({ state: 'linked' });
    const legacy = { sourceGroupId: 'wf-transfer-1', metadata: undefined };
    expect(link({ ...mine, ...legacy }, other(legacy))).toMatchObject({ state: 'linked' });
  });

  it('proves nothing by a group alone', () => {
    // Its account archived, Wealthfolio gives one side only.
    expect(link(mine)).toEqual({ state: 'unclear' });
    expect(link(mine, other(), other({ id: 'act-3' }))).toEqual({ state: 'unclear' });
    expect(link(mine, other({ activityType: 'TRANSFER_OUT' }))).toEqual({ state: 'unclear' });
    expect(link(mine, other({ accountId: 'wf-1' }))).toEqual({ state: 'unclear' });
    expect(link(mine, other({ metadata: { flow: { is_external: true } } }))).toEqual({ state: 'unclear' });
    expect(link(mine, other({ metadata: undefined }))).toEqual({ state: 'unclear' });
    expect(link(mine, other({ assetId: 'sec-1' }))).toEqual({ state: 'unclear' });
    // Wealthfolio leaves the other side as it is once either has an asset, cash included.
    expect(link(mine, other({ assetId: 'CASH:EUR' }))).toEqual({ state: 'unclear' });
    expect(link({ ...mine, assetId: 'CASH:EUR' }, other())).toEqual({ state: 'unclear' });
  });
});

const LINKED: LinkedAccount = { uid: 'u1', name: 'Checking', currency: 'EUR', accountId: 'wf-1' };

function start(...held: HostActivity[]) {
  const now: { account?: LinkedAccount; held: HostActivity[] } = { account: LINKED, held };
  const deps = {
    account: () => now.account,
    hostAccount: vi.fn<CorrectDeps['hostAccount']>(async () => ({})),
    getActivities: vi.fn<CorrectDeps['getActivities']>(async (id) =>
      now.held.filter((a) => !id || a.accountId === id).map((a) => ({ ...a })),
    ),
    update: vi.fn(async (patch: ActivityUpdate): Promise<unknown> => {
      now.held = now.held.map((a) =>
        a.id === patch.id ? { ...a, amount: String(patch.amount), currency: patch.currency! } : a,
      );
      return undefined;
    }),
  };
  return { now, deps };
}

describe('correctAlone', () => {
  it('writes the amount, and gives back the rest of what must be sent as Wealthfolio holds it', async () => {
    const { deps } = start(activity({ activityType: 'FEE' } as Partial<HostActivity>));
    expect(await correctAlone(item({ activityType: 'FEE' } as Partial<HostActivity>), undefined, deps)).toEqual({
      state: 'corrected',
    });
    // Nothing else, not even as undefined: Wealthfolio keeps what is left out.
    expect(deps.update.mock.calls).toStrictEqual([
      [
        {
          id: 'act-1',
          accountId: 'wf-1',
          activityType: 'FEE',
          activityDate: '2026-12-10T12:00:00+00:00',
          currency: 'EUR',
          amount: '12',
        },
      ],
    ]);
    expect(deps.getActivities.mock.calls).toEqual([['wf-1']]);
  });

  it('sets the currency back with the amount, and drops the rate kept for the other one', async () => {
    for (const amount of ['15', '12']) {
      const { now, deps } = start(activity({ currency: 'USD', amount, fxRate: '0.9' }));
      const line = item({ currency: 'USD', amount, fxRate: '0.9' });
      expect(await correctAlone(line, undefined, deps)).toEqual({ state: 'corrected' });
      expect(deps.update.mock.calls[0][0]).toMatchObject({ currency: 'EUR', amount: '12', fxRate: null });
      expect(now.held).toMatchObject([{ currency: 'EUR', amount: '12' }]);
    }
  });

  it('writes a linked transfer once, as Wealthfolio writes its other side itself', async () => {
    const { deps } = start(activity(LEG), other());
    expect(await correctAlone(item(LEG), SIDE, deps)).toEqual({ state: 'corrected' });
    expect(deps.update).toHaveBeenCalledTimes(1);
    expect(deps.update.mock.calls[0][0]).toMatchObject({ id: 'act-1', activityType: 'TRANSFER_OUT' });
  });

  it.each<[string, Partial<HostActivity>]>([
    ['amount', { amount: '16' }],
    ['currency', { currency: 'USD' }],
    ['day', { date: '2026-12-11T12:00:00+00:00' }],
    ['type', { activityType: 'FEE' }],
    ['link', LEG],
    ['asset', { assetId: 'sec-1' }],
  ])('writes nothing once its %s is no longer the one shown', async (_, more) => {
    const { deps } = start(activity(more));
    expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'moved' });
    expect(deps.update).not.toHaveBeenCalled();
  });

  it('takes an amount written otherwise for the same one', async () => {
    const { deps } = start(activity({ amount: '15.00' }));
    expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'corrected' });
  });

  it('writes nothing once the other side is no longer the one agreed to', async () => {
    for (const held of [[other({ amount: '16' })], [other({ accountId: 'wf-3' })], [other({ id: 'act-9' })], []]) {
      const { deps } = start(activity(LEG), ...held);
      expect(await correctAlone(item(LEG), SIDE, deps)).toEqual({ state: 'moved' });
      expect(deps.update).not.toHaveBeenCalled();
    }
    // Unlinked meanwhile: nothing of the other side would change, which is not what was agreed to.
    const { deps } = start(activity({ activityType: 'TRANSFER_OUT' }), other());
    expect(await correctAlone(item(LEG), SIDE, deps)).toEqual({ state: 'moved' });
  });

  it('never writes a transfer that may be linked without its other side agreed to', async () => {
    const { deps } = start(activity(LEG), other());
    expect(await correctAlone(item(LEG), undefined, deps)).toEqual({ state: 'moved' });
    expect(deps.update).not.toHaveBeenCalled();
  });

  it('writes nothing once the activity is deleted, or in another account', async () => {
    for (const held of [[], [activity({ accountId: 'wf-2' })]]) {
      const { deps } = start(...held);
      expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'gone' });
      expect(deps.update).not.toHaveBeenCalled();
    }
  });

  it('tells an account archived or not found, whose activities Wealthfolio hides, and one deleted', async () => {
    for (const [absent, expected] of [
      ['archived', { state: 'absent', absent: 'archived' }],
      ['unknown', { state: 'absent', absent: 'unknown' }],
      ['deleted', { state: 'changed' }],
    ] as const) {
      const { deps } = start();
      deps.hostAccount.mockResolvedValue({ absent });
      expect(await correctAlone(item(), undefined, deps)).toEqual(expected);
      expect(deps.update).not.toHaveBeenCalled();
    }
  });

  it('writes nothing once its bank account feeds another one, before or while it is read', async () => {
    const { now, deps } = start(activity());
    deps.hostAccount.mockImplementation(async () => {
      now.account = { ...LINKED, accountId: 'wf-2' };
      return {};
    });
    expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'changed' });
    now.account = undefined;
    deps.getActivities.mockClear();
    expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'changed' });
    expect(deps.getActivities).not.toHaveBeenCalled();
    expect(deps.update).not.toHaveBeenCalled();
  });

  it('waits for the import under way in that account', async () => {
    const { deps } = start(activity());
    let free = () => {};
    const held = new Promise<void>((resolve) => (free = resolve));
    const importing = inAccountTurn('wf-1', () => held);
    const fixing = correctAlone(item(), undefined, deps);
    try {
      await Promise.resolve();
      expect(deps.getActivities).not.toHaveBeenCalled();
    } finally {
      free();
    }
    await importing;
    expect(await fixing).toEqual({ state: 'corrected' });
  });

  it('counts a write that Wealthfolio made before it failed to say so', async () => {
    const { deps } = start(activity());
    const write = deps.update.getMockImplementation()!;
    deps.update.mockImplementation(async (patch) => {
      await write(patch);
      throw new Error('No answer');
    });
    expect(await correctAlone(item(), undefined, deps)).toEqual({ state: 'corrected' });
  });

  it('does not take the amount alone for a write, when the currency is still the other one', async () => {
    const { deps } = start(activity({ currency: 'USD', amount: '12' }));
    deps.update.mockRejectedValue(new Error('No'));
    await expect(correctAlone(item({ currency: 'USD', amount: '12' }), undefined, deps)).rejects.toThrow('No');
  });

  it('passes on a refusal, and a write whose result cannot be read', async () => {
    const { deps } = start(activity());
    deps.update.mockRejectedValue(new Error('No'));
    await expect(correctAlone(item(), undefined, deps)).rejects.toThrow('No');
    deps.getActivities.mockResolvedValueOnce([activity()]).mockRejectedValueOnce(new Error('Locked'));
    await expect(correctAlone(item(), undefined, deps)).rejects.toThrow('No');
  });
});

describe('a sync after the amount was restored', () => {
  it('finds its activity all the same, whatever the addon kept with it: nothing comes twice', async () => {
    for (const [kept, currency] of [
      [true, 'EUR'],
      [false, 'EUR'],
      [true, 'USD'],
      [false, 'USD'],
    ] as const) {
      const host = wealthfolio();
      const sync = async () => {
        const { reports } = await syncConnection(
          {
            sessionId: 's1',
            aspsp: { name: 'Example Bank', country: 'FR' },
            validUntil: '2027-06-01T00:00:00Z',
            accounts: [LINKED],
          },
          {
            getTransactions: async () => [RAW],
            getActivities: host.getActivities,
            checkImport: async (rows) => rows,
            importActivities: host.importActivities,
            today: () => '2026-12-15',
            now: () => Date.parse('2026-12-15T12:00:00Z'),
          },
        );
        return [reports[0].imported, reports[0].duplicates];
      };
      expect(await sync()).toEqual([1, 0]);
      const [made] = host.held;
      if (!kept) delete made.metadata;
      const before = { ...made };
      Object.assign(made, { amount: '15', currency });

      const [line] = identify([RAW], await host.getActivities('wf-1'));
      const outcome = await correctAlone(
        item({}, { activity: { ...line.activity } as unknown as HostActivity }),
        undefined,
        {
          account: () => LINKED,
          hostAccount: async () => ({}),
          getActivities: async (id) => (await host.getActivities(id!)) as unknown as HostActivity[],
          update: host.update,
        },
      );

      expect(outcome).toEqual({ state: 'corrected' });
      expect(host.held).toEqual([{ ...before, currency: 'EUR' }]);
      expect(await sync()).toEqual([0, 1]);
      expect(host.held).toHaveLength(1);
    }
  });
});

describe('beside an activity of the other addon, under a reference the bank repeats', () => {
  const before = { ...RAW, booking_date: '2026-01-10' };
  const now = { ...RAW, transaction_amount: { amount: '7.50', currency: 'EUR' } };
  const held = (more = {}) => ({ ...ACTIVITY, ...foreign(before, 'wf-1', more) });
  const line = (raw: BankTransaction, activity: ReturnType<typeof held>) => {
    const [row] = toEntryRows('u1', [raw], [activity], 'CASH', '2026-12-01');
    return { ...row, accountId: 'wf-1' } as unknown as EntryItem;
  };

  it('offers nothing on a new transaction: that activity is of another one, and its amount is right', () => {
    const shown = line(now, held());
    expect(shown.status).toBe('not-imported');
    expect(offerOf(shown)).toBeUndefined();
  });

  it('still offers the amount of the bank on the activity of the transaction, once the user changed it', () => {
    const shown = line(before, held({ amount: '15' }));
    expect(shown.status).toBe('imported');
    expect(offerOf(shown)).toBeDefined();
  });
});

describe('what a failure says', () => {
  const said = (message?: Message) => message && formatEnglish(message);

  it('tells why nothing was written, and nothing for a success', () => {
    expect(restoreFailure({ state: 'corrected' })).toBeUndefined();
    expect(said(restoreFailure({ state: 'moved' }) as Message)).toBe(
      'This activity changed in Wealthfolio meanwhile: nothing was written.',
    );
    expect(said(restoreFailure({ state: 'gone' }) as Message)).toMatch(/no longer in this Wealthfolio account/);
    expect(said(restoreFailure({ state: 'changed' }) as Message)).toMatch(/link of this account changed/);
    expect(said(restoreFailure({ state: 'absent', absent: 'archived' }) as Message)).toMatch(/archived/);
    expect(restoreFailure({ state: 'failed', problem: 'Locked' })).toBe('Locked');
  });

  it('names the transaction once its detail is gone', () => {
    expect(restoreProblem(item(), { state: 'corrected' })).toBeUndefined();
    expect(said(restoreProblem(item(), { state: 'failed', problem: 'Locked' }))).toBe(
      'The amount of the transaction TEXT of 2026-12-10 could not be restored. Locked',
    );
    expect(said(restoreProblem(item({}, { remittance: '' }), { state: 'moved' }))).toMatch(
      /^The amount of the transaction of 2026-12-10 could not be restored\. This activity changed/,
    );
  });
});
