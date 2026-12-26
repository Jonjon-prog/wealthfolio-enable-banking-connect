import { describe, expect, it } from 'vitest';
import { DONT_IMPORT, sameSettings, savedSettings } from './account-draft';

const account = { uid: 'u1', name: 'JANE DOE', currency: 'EUR' };

describe('savedSettings', () => {
  it('reads the link, the pause and the start of an account together', () => {
    expect(savedSettings({ ...account, accountId: 'wf-1', syncEnabled: false, importFrom: '2026-10-01' })).toEqual({
      target: 'wf-1',
      syncEnabled: false,
      importFrom: '2026-10-01',
    });
  });

  it('tells an account left out from one to link, which is no choice', () => {
    expect(savedSettings({ ...account, ignored: true }).target).toBe(DONT_IMPORT);
    expect(savedSettings(account)).toEqual({ target: '', syncEnabled: true, importFrom: '' });
  });
});

describe('sameSettings', () => {
  const linked = savedSettings({ ...account, accountId: 'wf-1' });

  it('compares all three', () => {
    expect(sameSettings(linked, { ...linked })).toBe(true);
    expect(sameSettings(linked, { ...linked, target: 'wf-2' })).toBe(false);
    expect(sameSettings(linked, { ...linked, syncEnabled: false })).toBe(false);
    expect(sameSettings(linked, { ...linked, importFrom: '2026-10-01' })).toBe(false);
  });

  it('leaves the pause and the start of an account left out aside, as nothing is imported', () => {
    const out = { target: DONT_IMPORT, syncEnabled: true, importFrom: '' };
    expect(sameSettings(out, { target: DONT_IMPORT, syncEnabled: false, importFrom: '2026-10-01' })).toBe(true);
  });
});
