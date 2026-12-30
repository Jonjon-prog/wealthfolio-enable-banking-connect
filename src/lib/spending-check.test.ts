import { describe, expect, it } from 'vitest';
import { formatEnglish } from './message';
import { spendingCanTrack, spendingWarning } from './spending-check';

const english = (warning: ReturnType<typeof spendingWarning>) => warning && formatEnglish(warning);

describe('spendingCanTrack', () => {
  it.each(['CASH', 'CREDIT_CARD', 'A_TYPE_TO_COME', undefined])('takes an account of type %s', (type) => {
    expect(spendingCanTrack(type)).toBe(true);
  });

  it.each(['SECURITIES', 'CRYPTOCURRENCY'])('takes no account of type %s', (type) => {
    expect(spendingCanTrack(type)).toBe(false);
  });
});

describe('spendingWarning', () => {
  it.each(['CASH', 'CREDIT_CARD', 'A_TYPE_TO_COME', undefined])(
    'warns of an untracked account of type %s, and of Spending turned off',
    (accountType) => {
      expect(spendingWarning({ enabled: true, accountIds: [] }, 'a1', { accountType })).not.toBeNull();
      expect(spendingWarning({ enabled: false, accountIds: [] }, 'a1', { accountType })).not.toBeNull();
      expect(spendingWarning({ enabled: true, accountIds: ['a1'] }, 'a1', { accountType })).toBeNull();
    },
  );

  it.each(['SECURITIES', 'CRYPTOCURRENCY'])(
    'says nothing of an account of type %s, which Spending cannot track',
    (accountType) => {
      expect(spendingWarning({ enabled: true, accountIds: [] }, 'a1', { accountType })).toBeNull();
      expect(spendingWarning({ enabled: false, accountIds: [] }, 'a1', { accountType })).toBeNull();
      expect(spendingWarning({ enabled: false, accountIds: [] }, 'a1', { accountType, button: true })).toBeNull();
    },
  );

  it('warns when Spending is disabled', () => {
    expect(english(spendingWarning({ enabled: false, accountIds: [] }, 'a1'))).toBe(
      'Spending is disabled: enable it in Settings → Spending tracker.',
    );
  });

  it('warns when the account is not tracked by Spending', () => {
    expect(english(spendingWarning({ enabled: true, accountIds: ['a2'] }, 'a1'))).toBe(
      'This account is not tracked by Spending, so its transactions show under Investments. Turn it on in Settings → Spending tracker.',
    );
  });

  it('leaves the way to Settings to the button that opens it, where the page shows one', () => {
    expect(english(spendingWarning({ enabled: false, accountIds: [] }, 'a1', { button: true }))).toBe(
      'Spending is disabled in Wealthfolio.',
    );
    expect(english(spendingWarning({ enabled: true, accountIds: ['a2'] }, 'a1', { button: true }))).toBe(
      'This account is not tracked by Spending, so its transactions show under Investments.',
    );
  });

  it('is silent when the account is tracked', () => {
    expect(spendingWarning({ enabled: true, accountIds: ['a1'] }, 'a1')).toBeNull();
  });

  it('is silent when context is unavailable (older Wealthfolio)', () => {
    expect(spendingWarning(null, 'a1')).toBeNull();
  });
});
