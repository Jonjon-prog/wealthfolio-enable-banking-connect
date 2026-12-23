// @vitest-environment jsdom
import type { AddonContext } from '@wealthfolio/addon-sdk';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BankSync } from '../hooks/useBankSync';
import { installTestI18n } from '../test-utils/i18n';
import { BankSyncApp } from './BankSyncApp';

const hook = vi.hoisted(() => ({ app: {} as unknown }));
vi.mock('../hooks/useBankSync', () => ({ useBankSync: () => hook.app }));
vi.mock('./GuideView', () => ({ GuideView: () => <p>the guide</p> }));
vi.mock('./AddBankView', () => ({ AddBankView: () => <p>the bank page</p> }));
vi.mock('./OverviewView', () => ({ OverviewView: () => <p>the overview</p> }));
vi.mock('./OpeningView', () => ({ OpeningView: () => <p>opening</p> }));
vi.mock('../components/OpenDialog', () => ({ OpenDialog: () => null }));

beforeAll(() => installTestI18n());

afterEach(cleanup);

const shown = (view: BankSync['view'], guideOpen: boolean | undefined) => {
  hook.app = { view, guideOpen };
  render(<BankSyncApp ctx={{} as AddonContext} search="" />);
  const texts = screen.getAllByText(/./, { selector: 'p' }).map((p) => p.textContent);
  cleanup();
  return texts;
};

describe('BankSyncApp', () => {
  it('shows a bank sign-in in the guide while the guide is open, else on its own page', () => {
    for (const view of ['add', 'renew'] as const) {
      expect(shown(view, true)).toEqual(['the guide']);
      expect(shown(view, false)).toEqual(['the bank page']);
    }
    expect(shown('guide', true)).toEqual(['the guide']);
    expect(shown('overview', false)).toEqual(['the overview']);
  });

  it('shows the wheel alone until it knows whether the guide is open, over an answer read on load too', () => {
    expect(shown('opening', undefined)).toEqual(['opening']);
    expect(shown('add', undefined)).toEqual(['opening']);
    expect(shown('renew', undefined)).toEqual(['opening']);
  });
});
