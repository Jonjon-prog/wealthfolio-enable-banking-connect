import { describe, expect, it } from 'vitest';
import type { Connection } from './state';
import { closedAll, closedTo, dialogOn, sameDialog, type Dialog } from './dialog';

const bank = (sessionId: string, uids: string[] = ['u1']): Connection => ({
  sessionId,
  aspsp: { name: 'Example Bank', country: 'FR' },
  validUntil: '2027-03-01T00:00:00Z',
  accounts: uids.map((uid) => ({ uid, name: uid, currency: 'EUR' })),
});

const fromLine: Dialog = { kind: 'account', sessionId: 's1', uid: 'u1' };
const fromBank: Dialog = { kind: 'account', sessionId: 's1', uid: 'u1', from: 'bank' };
const manage: Dialog = { kind: 'bank', sessionId: 's1' };
const removal: Dialog = { kind: 'remove', sessionId: 's1' };

describe('sameDialog', () => {
  it('matches a dialog by what it shows, wherever it was opened from', () => {
    expect(sameDialog(fromBank, fromLine)).toBe(true);
    expect(sameDialog(fromLine, { kind: 'account', sessionId: 's1', uid: 'u2' })).toBe(false);
    expect(sameDialog(manage, removal)).toBe(false);
    expect(sameDialog(manage, { kind: 'bank', sessionId: 's2' })).toBe(false);
    expect(sameDialog(null, manage)).toBe(false);
  });
});

describe('closedTo', () => {
  it('goes back to Manage bank from an account dialog opened there', () => {
    expect(closedTo(fromBank, fromBank)).toEqual(manage);
  });

  it('closes an account dialog opened from a line of the overview', () => {
    expect(closedTo(fromLine, fromLine)).toBeNull();
  });

  it('goes back to Manage bank from the removal', () => {
    expect(closedTo(removal, removal)).toEqual(manage);
  });

  it('closes Manage bank', () => {
    expect(closedTo(manage, manage)).toBeNull();
  });

  it('goes where the dialog shown came from, not the one asking', () => {
    expect(closedTo(fromBank, fromLine)).toEqual(manage);
  });

  it('leaves another dialog shown as it is', () => {
    const other: Dialog = { kind: 'account', sessionId: 's2', uid: 'u1', from: 'bank' };
    expect(closedTo(other, fromBank)).toBe(other);
    expect(closedTo(manage, fromBank)).toBe(manage);
    expect(closedTo(null, fromBank)).toBeNull();
  });
});

describe('closedAll', () => {
  it('closes the dialog shown and Manage bank behind it, as the user leaves the page', () => {
    expect(closedAll(fromBank, fromBank)).toBeNull();
    expect(closedAll(fromLine, fromLine)).toBeNull();
  });

  it('leaves another dialog shown as it is', () => {
    const other: Dialog = { kind: 'account', sessionId: 's2', uid: 'u1', from: 'bank' };
    expect(closedAll(other, fromBank)).toBe(other);
    expect(closedAll(manage, fromBank)).toBe(manage);
    expect(closedAll(null, fromBank)).toBeNull();
  });
});

describe('dialogOn', () => {
  const renewed = bank('s2', ['n1']);

  it('moves each dialog to the session that took over, keeping where it was opened from', () => {
    expect(dialogOn(manage!, { connection: renewed })).toEqual({ kind: 'bank', sessionId: 's2' });
    expect(dialogOn(removal!, { connection: renewed })).toEqual({ kind: 'remove', sessionId: 's2' });
    const account = renewed.accounts[0];
    expect(dialogOn(fromBank!, { connection: renewed, account })).toEqual({
      kind: 'account',
      sessionId: 's2',
      uid: 'n1',
      from: 'bank',
    });
    expect(dialogOn(fromLine!, { connection: renewed, account })).toEqual({
      kind: 'account',
      sessionId: 's2',
      uid: 'n1',
    });
  });

  it('goes back to Manage bank of the renewed bank when the account opened there has no successor', () => {
    expect(dialogOn(fromBank!, { connection: renewed })).toEqual({ kind: 'bank', sessionId: 's2' });
  });

  it('closes an account dialog opened from the overview when its account has no successor', () => {
    expect(dialogOn(fromLine!, { connection: renewed })).toBeNull();
  });

  it('closes every dialog once the bank was removed', () => {
    for (const open of [manage, removal, fromBank, fromLine]) expect(dialogOn(open!, {})).toBeNull();
  });
});
