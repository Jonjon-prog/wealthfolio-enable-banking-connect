import { describe, expect, it } from 'vitest';
import { DONT_IMPORT, savedSettings } from './account-draft';
import { saveOver, type AccountPatch } from './account-save';
import type { Absence, Connection, LinkedAccount } from './state';

const bank = (account: Partial<LinkedAccount>): Connection[] => [
  {
    sessionId: 's1',
    aspsp: { name: 'Demo Bank', country: 'FR' },
    validUntil: '2027-03-01T00:00:00Z',
    accounts: [
      { uid: 'u0', name: 'OTHER', currency: 'EUR', accountId: 'wf-0' },
      { uid: 'u1', name: 'JANE DOE', currency: 'EUR', ...account },
    ],
  },
];
const PRESENT = new Map<string, Absence>();
/** Saves `patch` over what is stored, from a screen that showed `shown`. */
const over = (stored: Partial<LinkedAccount>, shown: Partial<LinkedAccount>, patch: AccountPatch, absent = PRESENT) => {
  const list = bank(stored);
  const result = saveOver(list, {
    sessionId: 's1',
    uid: 'u1',
    patch,
    shown: savedSettings(bank(shown)[0].accounts[1]),
    absent,
  });
  return { ...result, untouched: result.list === list, account: result.list[0].accounts[1] };
};
const june = { accountId: 'wf-1', importFrom: '2026-06-01' };

describe('saveOver', () => {
  it('writes over an account still as the screen showed it', () => {
    const saved = over(june, june, { accountId: 'wf-2', importFrom: '2026-12-01' });
    expect(saved.verdict).toBe('written');
    expect(saved.account).toMatchObject({ accountId: 'wf-2', importFrom: '2026-12-01' });
  });

  it.each<[string, Partial<LinkedAccount>]>([
    ['link', { ...june, accountId: 'wf-3' }],
    ['start', { ...june, importFrom: '2026-09-01' }],
    ['pause', { ...june, syncEnabled: false }],
    ['choice to leave it out', { ignored: true, importFrom: '2026-06-01' }],
  ])('writes nothing over a %s changed elsewhere', (_, stored) => {
    expect(over(stored, june, { accountId: 'wf-2', syncEnabled: true, importFrom: '2026-06-01' })).toMatchObject({
      verdict: 'changed',
      untouched: true,
    });
    expect(over(stored, june, { ignored: true })).toMatchObject({
      verdict: 'ignored' in stored ? 'kept' : 'changed',
      untouched: true,
    });
  });

  it('writes nothing for an account left as it was, whatever changed elsewhere', () => {
    expect(over({ accountId: 'wf-3' }, june, june)).toMatchObject({ verdict: 'kept', untouched: true });
    expect(over({ accountId: 'wf-3' }, { ignored: true }, { ignored: true })).toMatchObject({ verdict: 'kept' });
  });

  it('takes the same choice saved elsewhere for no conflict', () => {
    const wanted = { accountId: 'wf-2', importFrom: '2026-12-01' };
    expect(over(wanted, june, wanted)).toMatchObject({ verdict: 'kept', untouched: true });
  });

  it.each<[string, Partial<LinkedAccount>]>([
    ['a sync', { lastSyncedAt: 5, lastResult: { at: 5, accountId: 'wf-1', imported: 3 } }],
    ['a hash', { identificationHash: 'h' }],
  ])('takes %s written meanwhile for no change of the settings, and keeps it', (_, written) => {
    const saved = over({ ...june, ...written }, june, { ...june, importFrom: '2026-12-01' });
    expect(saved.verdict).toBe('written');
    expect(saved.account).toMatchObject({ ...written, importFrom: '2026-12-01' });
  });

  it('leaves the pause aside for a screen that does not show it, and keeps it', () => {
    const list = bank({ ...june, syncEnabled: false });
    const { verdict, list: next } = saveOver(list, {
      sessionId: 's1',
      uid: 'u1',
      patch: { accountId: 'wf-1', importFrom: '2026-12-01' },
      shown: { target: 'wf-1', importFrom: '2026-06-01' },
      absent: PRESENT,
    });
    expect(verdict).toBe('written');
    expect(next[0].accounts[1]).toMatchObject({ syncEnabled: false, importFrom: '2026-12-01' });
  });

  it('links again an account whose Wealthfolio account was deleted, which the screen shows without its link', () => {
    const deleted = new Map<string, Absence>([['wf-1', 'deleted']]);
    const stored = { ...june, syncEnabled: false };
    const saved = over(stored, { importFrom: '2026-06-01' }, { accountId: 'wf-2', importFrom: '2026-06-01' }, deleted);
    expect(saved.verdict).toBe('written');
    expect(saved.account).toMatchObject({ accountId: 'wf-2' });
    expect(saved.account.syncEnabled).toBeUndefined();
    // Found deleted after the screen showed its link.
    expect(over(stored, stored, { accountId: 'wf-2' }, deleted).verdict).toBe('written');
  });

  it('refuses a link made elsewhere to another account over a deleted one', () => {
    const deleted = new Map<string, Absence>([['wf-1', 'deleted']]);
    expect(over({ accountId: 'wf-3' }, {}, { accountId: 'wf-2' }, deleted).verdict).toBe('changed');
  });

  it('refuses to link an account left out over a start changed elsewhere meanwhile', () => {
    const shown = { ignored: true, importFrom: '2026-06-01' };
    expect(over({ ...shown, importFrom: '2026-09-01' }, shown, june).verdict).toBe('changed');
  });

  it('finds no account on a bank the list no longer holds', () => {
    const list = bank({});
    const asked = { uid: 'u1', patch: { ignored: true } as const, shown: savedSettings(list[0].accounts[1]) };
    expect(saveOver(list, { ...asked, sessionId: 's2', absent: PRESENT })).toEqual({ verdict: 'gone', list });
    expect(saveOver(list, { ...asked, sessionId: 's1', uid: 'u9', absent: PRESENT }).verdict).toBe('gone');
  });

  it('reads an account left out as Do not import', () => {
    expect(savedSettings(over(june, june, { ignored: true }).account).target).toBe(DONT_IMPORT);
  });
});
